import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { Request } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createApiApp } from '../../../server.ts';
import { isUuid, type SupabaseOpportunityRow } from '../../utils/supabaseOpportunities.ts';
import {
  canonicalizeUrl,
  classifyDiscoveryItem,
  extractDeadlineIso,
  isDeadlineExpired,
  isStrictOfficialGovUrl,
  parseFlexibleDate,
  parseOfficialFeedXml,
  processDiscoveredItems,
  toDeterministicOpportunityUuid,
} from './processor.ts';
import {
  enrichItemsWithOfficialSourceContent,
  fetchAllDiscoverySources,
  getConfiguredDiscoverySources,
} from './connectors.ts';
import { authorizeDiscoverySyncRequest } from './syncAuth.ts';
import {
  resetKeywordConfigMemoryForTests,
  setKeywordConfigStorePathForTests,
} from './keywordConfigStore.ts';
import { createDefaultKeywordConfig } from '../../utils/discoveryKeywords.ts';
import {
  candidateToFormattedOpportunity,
  candidateToPendingScheme,
  getPersistedSchemeFeedState,
  parseSyncIntervalMs,
  resetSyncStateForTests,
  runFreeGovDiscoverySync,
} from './syncEngine.ts';
import {
  persistDiscoveryChangesToSupabase,
  resetCuratorSessionForTests,
} from './supabaseWriter.ts';
import type {
  DiscoverySourceDefinition,
  ExistingOpportunityFingerprint,
  RawDiscoveredItem,
} from './types.ts';

// ---------------------------------------------------------------------------
// Stateful In-Memory Supabase Mock Enforcing Migration Constraints & Triggers
// ---------------------------------------------------------------------------
interface InMemorySourceRow {
  id: string;
  name: string;
  website_url: string;
  source_type: string;
  is_active: boolean;
  last_checked_at: string;
  created_at: string;
}

class InMemorySupabaseStore {
  sources: InMemorySourceRow[] = [];
  opportunities: SupabaseOpportunityRow[] = [];
  savedOpportunities: Array<{ id: string; user_id: string; opportunity_id: string; saved_at: string }> = [];

  seedVerifiedOpportunity(partial: Partial<SupabaseOpportunityRow> & { id: string; title: string }) {
    const now = '2026-10-01T00:00:00.000Z';
    this.opportunities.push({
      id: partial.id,
      category: partial.category || 'scheme',
      title: partial.title,
      description: partial.description ?? 'Verified government scheme.',
      department: partial.department ?? 'Ministry of Finance',
      state_scope: partial.state_scope ?? 'national',
      state: partial.state ?? 'All India',
      district: partial.district ?? null,
      eligibility: partial.eligibility ?? { summary: 'All eligible citizens' },
      benefits: partial.benefits ?? { summary: 'Official benefit' },
      application_url: partial.application_url ?? 'https://myscheme.gov.in/',
      application_deadline: partial.application_deadline ?? null,
      source_id: partial.source_id ?? null,
      verification_status: 'verified',
      status: partial.status ?? 'active',
      last_verified_at: partial.last_verified_at ?? now,
      created_at: partial.created_at ?? now,
      updated_at: partial.updated_at ?? now,
    });
  }

  createClient(role: 'anon' | 'discovery_sync' | 'citizen', opts?: { useRpc?: boolean; userId?: string }): SupabaseClient {
    const store = this;
    const useRpc = opts?.useRpc ?? true;
    const userId = opts?.userId || 'citizen-user-1';

    const buildQuery = (table: string) => {
      type FilterFn = (row: Record<string, any>) => boolean;
      const filters: FilterFn[] = [];
      let orderRules: Array<{ col: string; ascending: boolean }> = [];
      let rangeStart = 0;
      let rangeEnd = 9999;
      let limitCount: number | null = null;
      let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
      let writePayload: any = null;
      let wantSingle: 'single' | 'maybeSingle' | null = null;
      let onConflictIgnore = false;

      const matchesOrExpr = (row: Record<string, any>, expr: string): boolean => {
        const clauses = expr.split(',').map((c) => c.trim()).filter(Boolean);
        return clauses.some((clause) => {
          const parts = clause.split('.');
          if (parts.length < 3) return false;
          const col = parts[0];
          const oper = parts[1];
          const rawVal = parts.slice(2).join('.');
          const val = String(row[col] ?? '').toLowerCase();
          if (oper === 'ilike') {
            const pattern = rawVal.toLowerCase();
            if (pattern.startsWith('%') && pattern.endsWith('%')) {
              return val.includes(pattern.slice(1, -1));
            }
            return val === pattern;
          }
          if (oper === 'eq') {
            return String(row[col] ?? '') === rawVal;
          }
          return false;
        });
      };

      const execute = async (): Promise<{ data: any; error: any; count?: number }> => {
        if (table === 'sources') {
          if (op === 'select') {
            const matched = store.sources.filter((r) => filters.every((f) => f(r)));
            return { data: matched, error: null, count: matched.length };
          }
          if (role !== 'discovery_sync') {
            return { data: null, error: { code: '42501', message: 'row-level security violation on sources' } };
          }
          if (op === 'insert') {
            const rows = Array.isArray(writePayload) ? writePayload : [writePayload];
            const inserted = rows.map((p) => {
              const row: InMemorySourceRow = {
                id: crypto.randomUUID(),
                name: p.name,
                website_url: p.website_url,
                source_type: p.source_type || 'rss_feed',
                is_active: true,
                last_checked_at: p.last_checked_at || new Date().toISOString(),
                created_at: new Date().toISOString(),
              };
              store.sources.push(row);
              return row;
            });
            return { data: wantSingle ? inserted[0] : inserted, error: null };
          }
          if (op === 'update') {
            const matched = store.sources.filter((r) => filters.every((f) => f(r)));
            for (const row of matched) Object.assign(row, writePayload);
            return { data: matched, error: null };
          }
        }

        if (table === 'opportunities') {
          if (op === 'select') {
            let rows = store.opportunities
              .map((row) => {
                const src = row.source_id ? store.sources.find((s) => s.id === row.source_id) || null : null;
                return { ...row, sources: src };
              })
              .filter((r) => {
                // Simulate anon/citizen RLS: active/expired/inactive + verified/pending
                if (role !== 'discovery_sync') {
                  const statusLower = String(r.status || '').toLowerCase();
                  const readableStatus =
                    statusLower === 'active' || statusLower === 'expired' || statusLower === 'inactive';
                  const v = String(r.verification_status || '').toLowerCase();
                  if (!readableStatus || (v !== 'verified' && v !== 'pending')) return false;
                }
                return filters.every((f) => f(r));
              });

            for (const rule of [...orderRules].reverse()) {
              rows.sort((a: any, b: any) => {
                const av = String(a[rule.col] ?? '');
                const bv = String(b[rule.col] ?? '');
                return rule.ascending ? av.localeCompare(bv) : bv.localeCompare(av);
              });
            }

            const totalCount = rows.length;
            rows = rows.slice(rangeStart, rangeEnd + 1);
            if (limitCount !== null) rows = rows.slice(0, limitCount);

            if (wantSingle) {
              return { data: rows[0] || null, error: null, count: totalCount };
            }
            return { data: rows, error: null, count: totalCount };
          }

          if (op === 'delete') {
            return { data: null, error: { code: '42501', message: 'permission denied for DELETE on opportunities' } };
          }

          if (role !== 'discovery_sync') {
            return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
          }

          if (op === 'insert' || op === 'upsert') {
            const payloads = Array.isArray(writePayload) ? writePayload : [writePayload];
            const affected: SupabaseOpportunityRow[] = [];
            for (const p of payloads) {
              if (!isStrictOfficialGovUrl(String(p.application_url || ''))) {
                return { data: null, error: { code: '42501', message: 'Official .gov.in/.nic.in URL required' } };
              }
              if (String(p.verification_status || 'pending').toLowerCase() !== 'pending' || p.last_verified_at) {
                return { data: null, error: { code: '42501', message: 'Discovery sync cannot mark opportunities verified' } };
              }
              const existing = store.opportunities.find((o) => o.id === p.id);
              if (existing) {
                if (!onConflictIgnore) {
                  if (String(existing.verification_status).toLowerCase() === 'verified') {
                    return { data: null, error: { code: '42501', message: 'Cannot overwrite verified opportunity' } };
                  }
                  Object.assign(existing, { ...p, verification_status: 'pending', last_verified_at: null });
                  affected.push(existing);
                }
              } else {
                const nowIso = new Date().toISOString();
                const row: SupabaseOpportunityRow = {
                  ...p,
                  verification_status: 'pending',
                  last_verified_at: null,
                  created_at: nowIso,
                  updated_at: p.updated_at || nowIso,
                };
                store.opportunities.push(row);
                affected.push(row);
              }
            }
            return { data: affected, error: null };
          }

          if (op === 'update') {
            const matched = store.opportunities.filter((r) => filters.every((f) => f(r)));
            for (const existing of matched) {
              if (String(existing.verification_status).toLowerCase() === 'verified') {
                if (
                  String(writePayload.status || '').toLowerCase() === 'expired' &&
                  String(existing.status || '').toLowerCase() === 'active'
                ) {
                  existing.status = 'expired';
                  existing.updated_at = new Date().toISOString();
                  continue;
                }
                return { data: null, error: { code: '42501', message: 'Cannot modify verified opportunity' } };
              }
              if (
                writePayload.verification_status !== undefined &&
                String(writePayload.verification_status).toLowerCase() !== 'pending'
              ) {
                return { data: null, error: { code: '42501', message: 'Discovery sync cannot mark pending opportunities as verified' } };
              }
              Object.assign(existing, writePayload);
            }
            return { data: matched, error: null };
          }
        }

        if (table === 'saved_opportunities') {
          if (role !== 'citizen') {
            return { data: null, error: { code: '42501', message: 'permission denied for saved_opportunities' } };
          }
          if (op === 'select') {
            const rows = store.savedOpportunities
              .filter((s) => s.user_id === userId && filters.every((f) => f(s)))
              .map((s) => ({
                ...s,
                opportunities: store.opportunities.find((o) => o.id === s.opportunity_id) || null,
              }));
            return { data: wantSingle ? rows[0] || null : rows, error: null };
          }
          if (op === 'insert') {
            const p = writePayload;
            const oppExists = store.opportunities.some((o) => o.id === p.opportunity_id);
            if (!oppExists) {
              return { data: null, error: { code: '23503', message: 'violates foreign key constraint saved_opportunities_opportunity_id_fkey' } };
            }
            const row = {
              id: crypto.randomUUID(),
              user_id: userId,
              opportunity_id: p.opportunity_id,
              saved_at: p.saved_at || new Date().toISOString(),
            };
            store.savedOpportunities.push(row);
            return { data: wantSingle ? row : [row], error: null };
          }
        }

        return { data: [], error: null };
      };

      const builder: any = {
        select: (_fields?: string) => builder,
        eq: (col: string, val: unknown) => {
          filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
          return builder;
        },
        ilike: (col: string, val: string) => {
          const pattern = String(val || '').toLowerCase();
          filters.push((r) => {
            const raw = String(r[col] ?? '').toLowerCase();
            if (pattern.startsWith('%') && pattern.endsWith('%')) {
              return raw.includes(pattern.slice(1, -1));
            }
            return raw === pattern;
          });
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          const set = new Set(vals.map((v) => String(v)));
          filters.push((r) => set.has(String(r[col] ?? '')));
          return builder;
        },
        or: (expr: string) => {
          filters.push((r) => matchesOrExpr(r, expr));
          return builder;
        },
        order: (col: string, o?: { ascending?: boolean }) => {
          orderRules.push({ col, ascending: o?.ascending ?? true });
          return builder;
        },
        range: (start: number, end: number) => {
          rangeStart = start;
          rangeEnd = end;
          return builder;
        },
        limit: (n: number) => {
          limitCount = n;
          return builder;
        },
        insert: (payload: unknown) => {
          op = 'insert';
          writePayload = payload;
          return builder;
        },
        upsert: (payload: unknown, o?: { ignoreDuplicates?: boolean }) => {
          op = 'upsert';
          writePayload = payload;
          onConflictIgnore = Boolean(o?.ignoreDuplicates);
          return builder;
        },
        update: (payload: unknown) => {
          op = 'update';
          writePayload = payload;
          return builder;
        },
        delete: () => {
          op = 'delete';
          return builder;
        },
        single: () => {
          wantSingle = 'single';
          return execute();
        },
        maybeSingle: () => {
          wantSingle = 'maybeSingle';
          return execute();
        },
        then: (resolve: (val: any) => void, reject?: (err: any) => void) =>
          execute().then(resolve, reject),
      };

      return builder;
    };

    const clientMock: any = {
      from: (table: string) => buildQuery(table),
      auth: {
        getUser: async () =>
          role === 'citizen'
            ? { data: { user: { id: userId, email: 'citizen@example.com' } }, error: null }
            : { data: { user: null }, error: { message: 'Invalid token' } },
      },
      rpc: async (fnName: string, args: Record<string, any>) => {
        if (!useRpc) {
          return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fnName}` } };
        }
        if (role !== 'discovery_sync') {
          return { data: null, error: { code: '42501', message: 'Unauthorized: discovery_sync role required' } };
        }

        if (fnName === 'sync_upsert_discovery_source') {
          const cleanUrl = canonicalizeUrl(args.p_website_url);
          const existing = store.sources.find(
            (s) =>
              s.name.toLowerCase() === String(args.p_name || '').trim().toLowerCase() ||
              canonicalizeUrl(s.website_url) === cleanUrl,
          );
          if (existing) {
            existing.last_checked_at = args.p_checked_at || new Date().toISOString();
            existing.is_active = true;
            return { data: existing.id, error: null };
          }
          const created: InMemorySourceRow = {
            id: crypto.randomUUID(),
            name: args.p_name,
            website_url: args.p_website_url,
            source_type: args.p_source_type || 'rss_feed',
            is_active: true,
            last_checked_at: args.p_checked_at || new Date().toISOString(),
            created_at: new Date().toISOString(),
          };
          store.sources.push(created);
          return { data: created.id, error: null };
        }

        if (fnName === 'sync_upsert_pending_opportunity') {
          if (!isStrictOfficialGovUrl(String(args.p_application_url || ''))) {
            return { data: null, error: { code: '42501', message: 'Official .gov.in/.nic.in URL required' } };
          }
          const appUrlCanon = canonicalizeUrl(args.p_application_url);
          const srcUrlCanon = canonicalizeUrl(args.p_eligibility?._sourceMeta?.sourceUrl);
          const titleNorm = String(args.p_title || '').trim().toLowerCase().replace(/\s+/g, ' ');

          const existing = store.opportunities.find(
            (o) =>
              o.id === args.p_id ||
              (appUrlCanon && canonicalizeUrl(o.application_url) === appUrlCanon) ||
              (srcUrlCanon &&
                canonicalizeUrl((o.eligibility as any)?._sourceMeta?.sourceUrl) === srcUrlCanon) ||
              o.title.trim().toLowerCase().replace(/\s+/g, ' ') === titleNorm,
          );

          if (existing) {
            const existingVerif = String(existing.verification_status).toLowerCase();
            if (existingVerif === 'verified') {
              return { data: [{ opportunity_id: existing.id, action: 'skipped_verified' }], error: null };
            }
            if (existingVerif !== 'pending') {
              return { data: [{ opportunity_id: existing.id, action: 'skipped_non_pending' }], error: null };
            }
            const todayIso = new Date().toISOString().slice(0, 10);
            const effectiveDeadline = args.p_application_deadline ?? existing.application_deadline;
            let nextStatus = args.p_status === 'expired' ? 'expired' : 'active';
            if (effectiveDeadline && effectiveDeadline < todayIso) {
              nextStatus = 'expired';
            } else if (
              String(existing.status).toLowerCase() === 'expired' &&
              ((existing.application_deadline && existing.application_deadline < todayIso) ||
                !args.p_application_deadline ||
                args.p_application_deadline < todayIso)
            ) {
              nextStatus = 'expired';
            }
            existing.description = args.p_description || existing.description;
            existing.department = args.p_department || existing.department;
            existing.state_scope = args.p_state_scope || existing.state_scope;
            existing.state = args.p_state || existing.state;
            existing.eligibility = args.p_eligibility || existing.eligibility;
            existing.benefits = args.p_benefits || existing.benefits;
            existing.application_url = args.p_application_url;
            existing.application_deadline = effectiveDeadline;
            existing.source_id = args.p_source_id ?? existing.source_id;
            existing.status = nextStatus;
            existing.verification_status = 'pending';
            existing.last_verified_at = null;
            existing.updated_at = new Date().toISOString();
            return { data: [{ opportunity_id: existing.id, action: 'updated_pending' }], error: null };
          }

          const nowIso = new Date().toISOString();
          store.opportunities.push({
            id: args.p_id,
            category: args.p_category,
            title: args.p_title,
            description: args.p_description,
            department: args.p_department,
            state_scope: args.p_state_scope,
            state: args.p_state,
            district: null,
            eligibility: args.p_eligibility,
            benefits: args.p_benefits,
            application_url: args.p_application_url,
            application_deadline: args.p_application_deadline,
            source_id: args.p_source_id,
            verification_status: 'pending',
            status: args.p_status === 'expired' ? 'expired' : 'active',
            last_verified_at: null,
            created_at: nowIso,
            updated_at: nowIso,
          });
          return { data: [{ opportunity_id: args.p_id, action: 'inserted_pending' }], error: null };
        }

        if (fnName === 'sync_mark_expired_opportunities') {
          const ids = new Set<string>(args.p_ids || []);
          let count = 0;
          for (const opp of store.opportunities) {
            if (ids.has(opp.id) && String(opp.status).toLowerCase() === 'active') {
              opp.status = 'expired';
              opp.updated_at = new Date().toISOString();
              count++;
            }
          }
          return { data: count, error: null };
        }

        return { data: null, error: { code: 'PGRST202', message: `Unknown RPC ${fnName}` } };
      },
    };

    return clientMock as SupabaseClient;
  }
}

async function withHttpServer<T>(
  app: ReturnType<typeof createApiApp>,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const TEST_SOURCE: DiscoverySourceDefinition = {
  id: 'pib-national-releases',
  name: 'Press Information Bureau (PIB India)',
  websiteUrl: 'https://pib.gov.in/',
  feedUrl: 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=3',
  sourceType: 'rss_feed',
  enabled: true,
};

// ---------------------------------------------------------------------------
// Unit & Persistence/Security Scenarios (Covering all 11 audit requirements)
// ---------------------------------------------------------------------------

test('strict official URL validation allows .gov.in/.nic.in and blocks .org.in, SSRF loopback, and unsafe schemes', () => {
  assert.equal(isStrictOfficialGovUrl('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=123'), true);
  assert.equal(isStrictOfficialGovUrl('https://www.ncs.gov.in/'), true);
  assert.equal(isStrictOfficialGovUrl('https://karnataka.nic.in/portal'), true);
  assert.equal(isStrictOfficialGovUrl('https://unofficial-welfare.org.in/apply'), false);
  assert.equal(isStrictOfficialGovUrl('https://gov.in.attacker.com/login'), false);
  assert.equal(isStrictOfficialGovUrl('http://127.0.0.1:3000/admin'), false);
  assert.equal(isStrictOfficialGovUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isStrictOfficialGovUrl('javascript:alert(1)'), false);
  assert.equal(isStrictOfficialGovUrl('not-a-valid-url'), false);
});

test('deterministic UUID generator produces stable RFC-4122 v4 UUIDs', () => {
  const id1 = toDeterministicOpportunityUuid('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=9001');
  const id2 = toDeterministicOpportunityUuid('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=9001');
  const id3 = toDeterministicOpportunityUuid('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=9002');
  assert.equal(isUuid(id1), true);
  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
});

test('date & deadline parsing handles RFC2822, NewsOnAir DD-MM-YYYY, ISO, and rejects invalid dates', () => {
  assert.equal(parseFlexibleDate('04-12-2026 | 12:22 pm'), '2026-12-04');
  assert.equal(parseFlexibleDate('Thu, 20 Nov 2026 10:00:00 GMT'), '2026-11-20');
  assert.equal(parseFlexibleDate('31 December 2026'), '2026-12-31');
  assert.equal(parseFlexibleDate('2026-02-31'), null);
  assert.equal(parseFlexibleDate('99-99-2026'), null);

  assert.equal(
    extractDeadlineIso('Applications are invited online. Last date to apply is 15-01-2027 via ssc.gov.in.'),
    '2027-01-15',
  );
  assert.equal(isDeadlineExpired('2026-11-30', '2026-12-04'), true);
  assert.equal(isDeadlineExpired('2026-12-20', '2026-12-04'), false);
  assert.equal(isDeadlineExpired(null, '2026-12-04'), false);
});

test('RSS & Atom parser and vacancy classification work cleanly', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item>
      <title><![CDATA[Ministry of Education launches PM Vidyalaxmi Scholarship Scheme]]></title>
      <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=9001</link>
      <description><![CDATA[Financial assistance for students. Last date to apply: 2027-03-31.]]></description>
      <pubDate>04-12-2026 | 10:00 am</pubDate>
    </item>
  </channel></rss>`;

  const rssItems = parseOfficialFeedXml(rss, TEST_SOURCE);
  assert.equal(rssItems.length, 1);

  const vacancyClass = classifyDiscoveryItem({
    title: 'UPSC Invites Direct Recruitment Applications for 450 Engineering Posts',
    description: 'Submit online recruitment form before closing date.',
    link: 'https://upsc.gov.in/recruitment-2027',
    sourceUrl: 'https://upsc.gov.in/recruitment-2027',
    publicationDateRaw: '2026-12-01',
    categories: [],
    feedId: 'pib',
    feedName: 'PIB',
    feedWebsiteUrl: 'https://pib.gov.in/',
    sourceType: 'rss_feed',
  });
  assert.equal(vacancyClass.relevant, true);
  assert.equal(vacancyClass.category, 'job');
  assert.equal(vacancyClass.isEmploymentPortal, false);
});

test('processDiscoveredItems deduplicates, detects in-place pending updates, detects expiry, rejects unofficial links, and never overwrites verified records', () => {
  const verifiedUuid = '11111111-1111-4111-8111-111111111111';
  const expiredUuid = '22222222-2222-4222-8222-222222222222';
  const pendingUuid = '33333333-3333-4333-8333-333333333333';

  const existingDb: ExistingOpportunityFingerprint[] = [
    {
      id: verifiedUuid,
      title: 'Pradhan Mantri Jan-Dhan Yojana (PMJDY)',
      description: 'Official financial inclusion scheme.',
      department: 'Ministry of Finance',
      category: 'scheme',
      status: 'active',
      verification_status: 'verified',
      application_url: 'https://pmjdy.gov.in/scheme/',
      application_deadline: null,
    },
    {
      id: expiredUuid,
      title: 'Expired Scholarship 2026',
      description: 'Old scholarship notice.',
      category: 'scheme',
      status: 'active',
      verification_status: 'verified',
      application_url: 'https://scholarships.gov.in/old',
      application_deadline: '2026-11-30',
      eligibility: {
        _sourceMeta: {
          sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=777',
        },
      },
    },
    {
      id: pendingUuid,
      title: 'National Youth Internship Scheme 2027',
      description: 'Original short description.',
      department: 'Ministry of Youth Affairs',
      category: 'scheme',
      status: 'active',
      verification_status: 'pending',
      application_url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=888',
      application_deadline: null,
      eligibility: {
        _sourceMeta: {
          sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=888',
        },
      },
    },
  ];

  const rawItems: RawDiscoveredItem[] = [
    // 1. Duplicate of VERIFIED record -> must skip without overwriting
    {
      title: 'PMJDY Financial Inclusion Yojana Update',
      description: 'Changed Jan-Dhan Yojana description that must NOT overwrite verified record.',
      link: 'https://pmjdy.gov.in/scheme?utm_source=rss',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=800',
      publicationDateRaw: '2026-12-03',
      categories: [],
      feedId: 'pib',
      feedName: 'PIB India',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
    },
    // 2. Existing PENDING record with new deadline -> queued as in-place update preserving pendingUuid
    {
      title: 'National Youth Internship Scheme 2027',
      description: 'Updated description with extended window. Last date to apply: 2027-04-15.',
      link: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=888',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=888',
      publicationDateRaw: '2026-12-04',
      categories: [],
      feedId: 'pib',
      feedName: 'PIB India',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
    },
    // 3. Unofficial URL -> rejected
    {
      title: 'PM Free Laptop Yojana',
      description: 'Apply for laptop subsidy scheme.',
      link: 'https://pm-laptop-yojana.org.in/apply',
      sourceUrl: 'https://pm-laptop-yojana.org.in/apply',
      publicationDateRaw: '2026-12-03',
      categories: [],
      feedId: 'unofficial',
      feedName: 'External',
      feedWebsiteUrl: 'https://pm-laptop-yojana.org.in/',
      sourceType: 'rss_feed',
    },
    // 4. Brand-new official scheme -> candidate with deterministic UUID and verificationStatus = 'pending'
    {
      title: 'Ministry of Skill Development launches National Apprenticeship Stipend Scheme 2027',
      description:
        'Ministry of Skill Development announces stipend support for youth. Last date to apply: 2027-02-28.',
      link: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99991',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99991',
      publicationDateRaw: '04-12-2026 | 12:22 pm',
      categories: [],
      feedId: 'pib-national-releases',
      feedName: 'Press Information Bureau (PIB India)',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
    },
  ];

  const output = processDiscoveredItems(rawItems, existingDb, new Date('2026-12-04T00:00:00Z'));

  assert.equal(output.duplicatesSkipped, 1);
  assert.equal(output.pendingUpdates.length, 1);
  assert.equal(output.pendingUpdates[0].existingId, pendingUuid);
  assert.equal(output.pendingUpdates[0].candidate.applicationDeadline, '2027-04-15');
  assert.equal(output.rejected.length, 1);
  assert.equal(output.expiredUpdates.length, 1);
  assert.equal(output.expiredUpdates[0].id, expiredUuid);

  assert.equal(output.candidates.length, 1);
  const candidate = output.candidates[0];
  assert.equal(isUuid(candidate.id), true);
  assert.equal(candidate.verificationStatus, 'pending');
  assert.equal(candidate.status, 'active');

  const schemeView = candidateToPendingScheme(candidate);
  assert.equal(schemeView.id, candidate.id);
  assert.equal(schemeView.verifiedSource, false);
  assert.equal(schemeView.verificationLabel, 'Auto-discovered — Verification Pending');

  const oppView = candidateToFormattedOpportunity(candidate);
  assert.equal(oppView.id, candidate.id);
  assert.equal(oppView.is_verified, false);
  assert.equal(oppView.is_pending, true);
});

test('END-TO-END PERSISTENCE: sync inserts pending UUID record, survives server restart, survives RSS rollover, prevents duplicates, updates expiry, preserves verified rows, supports saved_opportunities, and is multi-instance consistent', async () => {
  resetSyncStateForTests();
  resetCuratorSessionForTests();

  const store = new InMemorySupabaseStore();
  const verifiedId = '11111111-1111-4111-8111-111111111111';
  const expiredVerifiedId = '22222222-2222-4222-8222-222222222222';

  store.seedVerifiedOpportunity({
    id: verifiedId,
    title: 'PM Kisan Samman Nidhi (PM-KISAN)',
    application_url: 'https://pmkisan.gov.in/',
    application_deadline: null, // No deadline -> must NEVER be marked expired
  });
  store.seedVerifiedOpportunity({
    id: expiredVerifiedId,
    title: 'Past Deadline Verified Scholarship 2025',
    application_url: 'https://scholarships.gov.in/past-2025',
    application_deadline: '2025-12-31',
  });

  const syncClient = store.createClient('discovery_sync');
  const anonClient = store.createClient('anon');
  const citizenClient = store.createClient('citizen', { userId: 'user-abc' });

  let feedPhase: 'sync1' | 'sync2_updated_and_rolled_over' = 'sync1';

  const mockFetch: typeof fetch = async () => {
    if (feedPhase === 'sync1') {
      return new Response(
        `<rss version="2.0"><channel>
          <item>
            <title>Ministry of Agriculture launches Digital Crop Insurance Subsidy Scheme 2027</title>
            <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=50001</link>
            <description>Direct crop insurance subsidy for farmers. Last date to apply: 2027-06-30.</description>
            <pubDate>04-12-2026 | 11:00 am</pubDate>
          </item>
          <item>
            <title>PM Kisan Samman Nidhi (PM-KISAN) Portal Reminder</title>
            <link>https://pmkisan.gov.in/?utm_source=pib</link>
            <description>Routine reminder about PM-KISAN verified scheme.</description>
            <pubDate>04-12-2026 | 10:00 am</pubDate>
          </item>
        </channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml' } },
      );
    }

    // Phase 2: PRID=50001 rolled off the RSS feed completely; brand-new PRID=50002 appears
    return new Response(
      `<rss version="2.0"><channel>
        <item>
          <title>Staff Selection Commission Announces Junior Engineer Recruitment 2027</title>
          <link>https://ssc.gov.in/je-recruitment-2027</link>
          <description>Online recruitment application invited. Last date to apply: 2027-05-15.</description>
          <pubDate>05-12-2026 | 09:00 am</pubDate>
        </item>
      </channel></rss>`,
      { status: 200, headers: { 'content-type': 'text/xml' } },
    );
  };

  // Scenario 1 & 2 & 6 & 9: First sync inserts PRID=50001 permanently into Supabase, expires 2025 verified row, skips verified PM-KISAN
  const sync1 = await runFreeGovDiscoverySync({
    trigger: 'manual',
    force: true,
    _testOverrides: {
      fetchImpl: mockFetch,
      readClient: anonClient,
      writeClient: syncClient,
      writeMode: 'curator_env',
      checkedSources: [TEST_SOURCE],
    },
  });

  assert.equal(sync1.status, 'ready');
  assert.equal(sync1.discoveryReport?.insertedCount, 1);
  assert.equal(sync1.discoveryReport?.expiredUpdatedCount, 1);
  assert.equal(sync1.discoveryReport?.duplicatesSkippedCount, 1);

  const expectedId1 = toDeterministicOpportunityUuid(
    'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=50001',
  );
  assert.equal(isUuid(expectedId1), true);
  assert.equal(sync1.discoveredSchemes.some((s) => s.id === expectedId1 && !s.verifiedSource), true);

  // Verify past-deadline verified row became 'expired' while ongoing verified PM-KISAN remained 'active' & 'verified'
  const pastRow = store.opportunities.find((o) => o.id === expiredVerifiedId);
  assert.equal(pastRow?.status, 'expired');
  assert.equal(pastRow?.verification_status, 'verified');
  const ongoingVerified = store.opportunities.find((o) => o.id === verifiedId);
  assert.equal(ongoingVerified?.status, 'active');
  assert.equal(ongoingVerified?.title, 'PM Kisan Samman Nidhi (PM-KISAN)');

  // Scenario 3 & 11: Simulate FULL server restart + SEPARATE instance B reading shared Supabase DB
  resetSyncStateForTests();
  resetCuratorSessionForTests();

  const persistedFeedAfterRestart = await getPersistedSchemeFeedState({ readClient: anonClient });
  assert.equal(persistedFeedAfterRestart.status, 'ready');
  assert.equal(
    persistedFeedAfterRestart.discoveredSchemes.some((s) => s.id === expectedId1),
    true,
    'Restarted instance must read persisted pending scheme immediately from Supabase',
  );

  // Spin up Instance B with completely wiped local server state, reading from shared DB store
  const appB = createApiApp({
    isSupabaseConfiguredFn: () => true,
    createSupabaseClient: (token) => (token ? citizenClient : anonClient),
  });

  await withHttpServer(appB, async (baseUrl) => {
    const feedRes = await fetch(`${baseUrl}/api/schemes/feed`);
    const feedJson = (await feedRes.json()) as any;
    assert.equal(feedRes.status, 200);
    assert.equal(feedJson.discoveredSchemes.some((s: any) => s.id === expectedId1), true);

    const listRes = await fetch(`${baseUrl}/api/opportunities?verification_status=pending`);
    const listJson = (await listRes.json()) as any;
    assert.equal(listRes.status, 200);
    assert.equal(listJson.opportunities.some((o: any) => o.id === expectedId1), true);
    assert.equal(
      listJson.opportunities.find((o: any) => o.id === expectedId1)?.original_source_url,
      'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=50001',
    );

    const detailRes = await fetch(`${baseUrl}/api/opportunities/${expectedId1}`);
    const detailJson = (await detailRes.json()) as any;
    assert.equal(detailRes.status, 200);
    assert.equal(detailJson.opportunity.id, expectedId1);
    assert.equal(detailJson.opportunity.verification_status, 'pending');

    // Scenario 10: saved_opportunities FK reference works cleanly across restarts using persisted pending UUID
    const saveRes = await fetch(`${baseUrl}/api/saved-opportunities`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer citizen-jwt',
      },
      body: JSON.stringify({ opportunity_id: expectedId1 }),
    });
    assert.equal(saveRes.status, 201);
    const savedListRes = await fetch(`${baseUrl}/api/saved-opportunities`, {
      headers: { Authorization: 'Bearer citizen-jwt' },
    });
    const savedListJson = (await savedListRes.json()) as any;
    assert.equal(savedListJson.count, 1);
    assert.equal(savedListJson.saved_opportunities[0].opportunity.id, expectedId1);
  });

  // Scenario 5: Re-running sync with identical feed creates ZERO duplicates
  const duplicateRun = await runFreeGovDiscoverySync({
    trigger: 'manual',
    force: true,
    _testOverrides: {
      fetchImpl: mockFetch,
      readClient: anonClient,
      writeClient: syncClient,
      writeMode: 'curator_env',
      checkedSources: [TEST_SOURCE],
    },
  });
  assert.equal(duplicateRun.discoveryReport?.insertedCount, 0);
  assert.equal(duplicateRun.discoveryReport?.expiredUpdatedCount, 0);

  // Scenario 4: Phase 2 feed drops PRID=50001 completely and introduces job PRID SSC-JE-2027
  feedPhase = 'sync2_updated_and_rolled_over';
  const sync2 = await runFreeGovDiscoverySync({
    trigger: 'manual',
    force: true,
    _testOverrides: {
      fetchImpl: mockFetch,
      readClient: anonClient,
      writeClient: syncClient,
      writeMode: 'curator_env',
      checkedSources: [TEST_SOURCE],
    },
  });
  assert.equal(sync2.discoveryReport?.insertedCount, 1);

  // Old pending record PRID=50001 MUST still be in Supabase after falling off RSS feed!
  const stillPersistedOld = store.opportunities.find((o) => o.id === expectedId1);
  assert.ok(stillPersistedOld);
  assert.equal(stillPersistedOld.status, 'active');
  assert.equal(stillPersistedOld.verification_status, 'pending');
});

test('FALLBACK WRITE PATH & SECURITY: fallback upsert/update without RPCs works, and sync account is blocked from verifying pending records', async () => {
  const store = new InMemorySupabaseStore();
  const fallbackClient = store.createClient('discovery_sync', { useRpc: false });

  // Simulate RPCs absent -> fallback table write path triggers and enforces pending-only
  const validId = toDeterministicOpportunityUuid('https://ncs.gov.in/notice-fallback');
  const writeRes = await persistDiscoveryChangesToSupabase({
    writeClient: fallbackClient,
    writeMode: 'curator_env',
    checkedSources: [TEST_SOURCE],
    candidates: [
      {
        id: validId,
        category: 'job',
        title: 'NCS Direct Recruitment Drive 2027',
        description: 'Official employment notice.',
        department: 'Ministry of Labour & Employment (NCS)',
        stateScope: 'national',
        state: 'All India',
        eligibility: { summary: 'Graduates', _sourceMeta: { sourceUrl: 'https://ncs.gov.in/notice-fallback' } },
        benefits: { summary: 'Govt vacancy' },
        applicationUrl: 'https://ncs.gov.in/notice-fallback',
        sourceUrl: 'https://ncs.gov.in/notice-fallback',
        canonicalApplicationUrl: 'https://ncs.gov.in/notice-fallback',
        canonicalSourceUrl: 'https://ncs.gov.in/notice-fallback',
        applicationDeadline: '2027-07-01',
        publicationDate: '2026-12-04',
        verificationStatus: 'pending',
        status: 'active',
        isEmploymentPortal: false,
        sourceIdRef: TEST_SOURCE.id,
        sourceName: TEST_SOURCE.name,
        sourceWebsiteUrl: TEST_SOURCE.websiteUrl,
        sourceType: 'rss_feed',
      },
    ],
    expiredUpdates: [],
  });

  assert.equal(writeRes.insertedCount, 1);
  assert.equal(writeRes.writeBlockedReason, null);
  assert.equal(store.opportunities[0].verification_status, 'pending');

  // Scenario 8: Attempt by sync role to promote pending record to verified MUST fail with 42501
  const { error: promoteErr } = await fallbackClient
    .from('opportunities')
    .update({ verification_status: 'verified' })
    .eq('id', validId);
  assert.equal(promoteErr?.code, '42501');
  assert.equal(store.opportunities[0].verification_status, 'pending');

  // Attempt to DELETE from opportunities MUST fail with 42501
  const { error: deleteErr } = await fallbackClient.from('opportunities').delete().eq('id', validId);
  assert.equal(deleteErr?.code, '42501');

  // Verify expired past-deadline pending record CANNOT be reactivated via RPC with omitted/past deadline
  const expiredPendingId = toDeterministicOpportunityUuid('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=expired-99');
  store.opportunities.push({
    id: expiredPendingId,
    category: 'scheme',
    title: 'Expired Pending Scheme 2025',
    description: 'Closed scheme.',
    department: 'Ministry of Finance',
    state_scope: 'national',
    state: 'All India',
    district: null,
    eligibility: { summary: 'Citizens' },
    benefits: { summary: 'Closed' },
    application_url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=expired-99',
    application_deadline: '2025-10-01',
    source_id: null,
    verification_status: 'pending',
    status: 'expired',
    last_verified_at: null,
    created_at: '2025-09-01T00:00:00Z',
    updated_at: '2025-10-02T00:00:00Z',
  });
  const rpcSyncClient = store.createClient('discovery_sync', { useRpc: true });
  await rpcSyncClient.rpc('sync_upsert_pending_opportunity', {
    p_id: expiredPendingId,
    p_category: 'scheme',
    p_title: 'Expired Pending Scheme 2025',
    p_description: 'Attempted reactivation without deadline.',
    p_department: 'Ministry of Finance',
    p_state_scope: 'national',
    p_state: 'All India',
    p_eligibility: { summary: 'Citizens' },
    p_benefits: { summary: 'Closed' },
    p_application_url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=expired-99',
    p_application_deadline: null,
    p_source_id: null,
    p_status: 'active',
  });
  assert.equal(store.opportunities.find((o) => o.id === expiredPendingId)?.status, 'expired');

  // Verify SQL migration enforces zero direct write grants, search_path = pg_catalog, REVOKE CREATE ON SCHEMA public,
  // scoped title deduplication, RETURNING insert check, expiry reactivation guard, and zero profiles/saved_opportunities access
  const migrationSql = fs.readFileSync(
    path.resolve('supabase/migrations/20261204_discovery_sync_persistence.sql'),
    'utf8',
  );
  const nonCommentSql = migrationSql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  assert.match(nonCommentSql, /REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated/i);
  assert.match(nonCommentSql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public\.opportunities FROM PUBLIC, anon, authenticated/i);
  assert.match(nonCommentSql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public\.sources FROM PUBLIC, anon, authenticated/i);
  assert.match(nonCommentSql, /SET search_path = pg_catalog\b/i);
  assert.equal(/SET search_path\s*=\s*[^;\n]*\bpublic\b/i.test(nonCommentSql), false);
  assert.equal(/\bpg_temp\b/i.test(nonCommentSql), false);
  assert.match(nonCommentSql, /o\.source_id IS NOT DISTINCT FROM p_source_id/i);
  assert.match(nonCommentSql, /RETURNING id INTO v_inserted_id/i);
  assert.match(nonCommentSql, /'skipped_existing'::text/i);
  assert.match(nonCommentSql, /OWNER TO postgres/i);
  assert.equal(/pg_catalog\.(coalesce|nullif)\s*\(/i.test(nonCommentSql), false);
  assert.match(nonCommentSql, /RAISE EXCEPTION 'Discovery sync cannot mark pending opportunities as verified'/i);
  assert.match(nonCommentSql, /RAISE EXCEPTION 'Discovery sync cannot reactivate an expired opportunity whose deadline has passed'/i);
  assert.equal(/\bprofiles\b/i.test(nonCommentSql), false);
  assert.equal(/\bsaved_opportunities\b/i.test(nonCommentSql), false);
  assert.equal(/service_role/i.test(nonCommentSql), false);
});

test('POSTGRESQL RUNTIME: migration executes cleanly, enforces search_path=pg_catalog, rejects unauthorized callers, inserts pending, scopes title dedup, and protects verified records', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN CREATE ROLE postgres SUPERUSER; END IF;
      END
      $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
      LANGUAGE sql STABLE AS $$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim', true), ''),
          NULLIF(current_setting('request.jwt.claims', true), ''),
          '{}'
        )::jsonb;
      $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text
      LANGUAGE sql STABLE AS $$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim.role', true), ''),
          (auth.jwt() ->> 'role'),
          current_user::text
        );
      $$;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$
        SELECT NULLIF(
          COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (auth.jwt() ->> 'sub')),
          ''
        )::uuid;
      $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      GRANT EXECUTE ON FUNCTION auth.jwt(), auth.role(), auth.uid() TO anon, authenticated;

      CREATE TABLE public.sources (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        website_url text,
        source_type text NOT NULL DEFAULT 'rss_feed',
        is_active boolean NOT NULL DEFAULT true,
        last_checked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE public.opportunities (
        id uuid PRIMARY KEY,
        category text NOT NULL,
        title text NOT NULL,
        description text,
        department text,
        state_scope text,
        state text,
        district text,
        eligibility jsonb,
        benefits jsonb,
        application_url text,
        application_deadline date,
        source_id uuid REFERENCES public.sources(id),
        verification_status text NOT NULL DEFAULT 'pending',
        status text NOT NULL DEFAULT 'active',
        last_verified_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const migrationSql = fs.readFileSync(
      path.resolve('supabase/migrations/20261204_discovery_sync_persistence.sql'),
      'utf8',
    );
    await db.exec(migrationSql);

    // 1. Verify pg_proc metadata: owner=postgres, search_path=pg_catalog, prosecdef
    const procRes = await db.query<{
      proname: string;
      owner: string;
      prosecdef: boolean;
      proconfig: string[];
    }>(`
      SELECT proname, pg_catalog.pg_get_userbyid(proowner) AS owner, prosecdef, proconfig
      FROM pg_catalog.pg_proc
      WHERE pronamespace = 'public'::regnamespace
        AND proname IN (
          'is_discovery_sync_user',
          'is_catalog_admin_user',
          'is_official_indian_gov_url',
          'enforce_discovery_sync_opportunity_guard',
          'sync_upsert_discovery_source',
          'sync_upsert_pending_opportunity',
          'sync_mark_expired_opportunities',
          'admin_review_opportunity'
        )
      ORDER BY proname
    `);
    assert.equal(procRes.rows.length, 8);
    for (const fn of procRes.rows) {
      assert.equal(fn.owner, 'postgres');
      assert.deepEqual(fn.proconfig, ['search_path=pg_catalog']);
      if (fn.proname.startsWith('sync_') || fn.proname.startsWith('admin_')) {
        assert.equal(fn.prosecdef, true);
      }
    }

    // Seed verified, rejected, and past-deadline active/expired rows as privileged admin
    const verifiedId = '11111111-1111-4111-8111-111111111111';
    const rejectedId = '22222222-2222-4222-8222-222222222222';
    const expiredVerifiedId = '33333333-3333-4333-8333-333333333333';
    const expiredPendingId = '44444444-4444-4444-8444-444444444444';

    await db.exec(`
      INSERT INTO public.opportunities (
        id, category, title, description, department, state_scope, state,
        eligibility, benefits, application_url, application_deadline,
        verification_status, status, last_verified_at
      )
      VALUES
      (
        '${verifiedId}', 'scheme', 'PM Kisan Verified Scheme', 'Original verified description.',
        'Ministry of Agriculture', 'national', 'All India',
        '{"summary":"Farmers"}'::jsonb, '{"summary":"Rs 6000"}'::jsonb,
        'https://pmkisan.gov.in/', '2028-12-31', 'verified', 'active', '2026-12-01T00:00:00Z'
      ),
      (
        '${rejectedId}', 'scheme', 'Moderator Rejected Scheme', 'Rejected by admin.',
        'Ministry of Finance', 'national', 'All India',
        '{"summary":"None"}'::jsonb, '{"summary":"None"}'::jsonb,
        'https://finmin.gov.in/rejected-notice', '2028-12-31', 'rejected', 'expired', NULL
      ),
      (
        '${expiredVerifiedId}', 'scheme', 'Past Deadline Verified Scheme', 'Should be expired.',
        'Ministry of Education', 'national', 'All India',
        '{"summary":"Students"}'::jsonb, '{"summary":"Aid"}'::jsonb,
        'https://education.gov.in/past-verified', '2025-01-15', 'verified', 'active', '2025-01-01T00:00:00Z'
      ),
      (
        '${expiredPendingId}', 'scheme', 'Past Deadline Expired Pending Scheme', 'Already expired.',
        'Ministry of Labour', 'national', 'All India',
        '{"summary":"Workers"}'::jsonb, '{"summary":"Aid"}'::jsonb,
        'https://labour.gov.in/expired-pending', '2025-06-01', 'pending', 'expired', NULL
      );
    `);

    const setSession = async (role: 'anon' | 'authenticated', claims?: Record<string, unknown>) => {
      await db.exec(`SET LOCAL ROLE ${role}`);
      if (claims) {
        await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
        await db.query(`SELECT set_config('request.jwt.claim.role', $1, true)`, [String(claims.role ?? role)]);
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [String(claims.sub ?? '')]);
      } else {
        await db.query(`SELECT set_config('request.jwt.claims', '', true)`);
        await db.query(`SELECT set_config('request.jwt.claim.role', '', true)`);
        await db.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
      }
    };

    // 2. Reject anon RPC calls (EXECUTE revoked from PUBLIC and anon)
    await db.exec('BEGIN');
    await setSession('anon');
    await assert.rejects(
      () => db.query(`SELECT public.sync_upsert_discovery_source('PIB', 'https://pib.gov.in/rss.xml', 'rss_feed')`),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    // 3. Reject regular authenticated user without discovery_sync app_metadata AND reject CREATE ON SCHEMA public
    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      app_metadata: { role: 'citizen' },
    });
    await assert.rejects(
      () => db.exec(`CREATE TABLE public.shadow_opportunities (id uuid)`),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      app_metadata: { role: 'citizen' },
    });
    await assert.rejects(
      () => db.query(`SELECT public.sync_upsert_discovery_source('PIB', 'https://pib.gov.in/rss.xml', 'rss_feed')`),
      (err: { code?: string; message?: string }) =>
        err?.code === '42501' && String(err?.message).includes('Unauthorized: discovery_sync role required'),
    );
    await db.exec('ROLLBACK');

    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      app_metadata: { role: 'citizen' },
    });
    await assert.rejects(
      () =>
        db.query(
          `SELECT * FROM public.sync_upsert_pending_opportunity(
            '55555555-5555-4555-8555-555555555555'::uuid, 'scheme', 'Unauthorized Scheme', 'Desc',
            'Dept', 'national', 'All India', '{}'::jsonb, '{}'::jsonb,
            'https://pib.gov.in/test', '2028-01-01', NULL, 'active'
          )`,
        ),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    // 4. Discovery sync session: direct writes blocked, RPC writes work & preserve invariants
    const syncClaims = {
      role: 'authenticated',
      sub: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      app_metadata: { role: 'discovery_sync' },
    };

    await db.exec('BEGIN');
    await setSession('authenticated', syncClaims);
    await assert.rejects(
      () =>
        db.exec(`
          INSERT INTO public.opportunities (id, category, title, application_url, verification_status, status)
          VALUES ('66666666-6666-4666-8666-666666666666', 'scheme', 'Direct Bypass', 'https://pib.gov.in/x', 'verified', 'active')
        `),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    await db.exec('BEGIN');
    await setSession('authenticated', syncClaims);

    const src1Res = await db.query<{ id: string }>(
      `SELECT public.sync_upsert_discovery_source('PIB Central Releases', 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=3', 'rss_feed') AS id`,
    );
    const src2Res = await db.query<{ id: string }>(
      `SELECT public.sync_upsert_discovery_source('NCS Employment Portal', 'https://ncs.gov.in/Pages/default.aspx', 'official_api') AS id`,
    );
    const src1Id = src1Res.rows[0].id;
    const src2Id = src2Res.rows[0].id;
    assert.ok(isUuid(src1Id));
    assert.ok(isUuid(src2Id));

    // Pending insertion works
    const pendingId1 = '77777777-7777-4777-8777-777777777777';
    const insRes = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'State Merit Scholarship 2027', 'Initial scholarship release.',
        'Department of Higher Education', 'state', 'Karnataka',
        $2::jsonb, $3::jsonb, 'https://scholarships.gov.in/karnataka-2027', '2027-08-31', $4::uuid, 'active'
      )`,
      [
        pendingId1,
        JSON.stringify({ summary: 'Students', _sourceMeta: { sourceUrl: 'https://pib.gov.in/PressRelease.aspx?PRID=701' } }),
        JSON.stringify({ summary: 'Tuition grant' }),
        src1Id,
      ],
    );
    assert.deepEqual(insRes.rows[0], { opportunity_id: pendingId1, action: 'inserted_pending' });

    // Re-running same item updates pending record
    const updRes = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'State Merit Scholarship 2027', 'Updated scholarship release.',
        'Department of Higher Education', 'state', 'Karnataka',
        $2::jsonb, $3::jsonb, 'https://scholarships.gov.in/karnataka-2027', '2027-09-15', $4::uuid, 'active'
      )`,
      [
        pendingId1,
        JSON.stringify({ summary: 'Students', _sourceMeta: { sourceUrl: 'https://pib.gov.in/PressRelease.aspx?PRID=701' } }),
        JSON.stringify({ summary: 'Tuition grant' }),
        src1Id,
      ],
    );
    assert.deepEqual(updRes.rows[0], { opportunity_id: pendingId1, action: 'updated_pending' });

    // Same title in a DIFFERENT state / source_id MUST NOT falsely deduplicate globally
    const pendingId2 = '88888888-8888-4888-8888-888888888888';
    const scopedRes = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'State Merit Scholarship 2027', 'Separate state release.',
        'Department of Higher Education', 'state', 'Maharashtra',
        $2::jsonb, $3::jsonb, 'https://mahadbt.maharashtra.gov.in/merit-2027', '2027-09-30', $4::uuid, 'active'
      )`,
      [
        pendingId2,
        JSON.stringify({ summary: 'Students', _sourceMeta: { sourceUrl: 'https://ncs.gov.in/notice-802' } }),
        JSON.stringify({ summary: 'Tuition grant' }),
        src2Id,
      ],
    );
    assert.deepEqual(scopedRes.rows[0], { opportunity_id: pendingId2, action: 'inserted_pending' });

    // Verified records cannot be modified by sync
    const verAttempt = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'PM Kisan Verified Scheme', 'Tampered description',
        'Ministry of Agriculture', 'national', 'All India',
        '{"summary":"Tampered"}'::jsonb, '{"summary":"0"}'::jsonb,
        'https://pmkisan.gov.in/', '2028-12-31', $2::uuid, 'active'
      )`,
      [verifiedId, src1Id],
    );
    assert.deepEqual(verAttempt.rows[0], { opportunity_id: verifiedId, action: 'skipped_verified' });

    // Moderator-rejected records cannot be overwritten
    const rejAttempt = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'Moderator Rejected Scheme', 'Attempt revive',
        'Ministry of Finance', 'national', 'All India',
        '{"summary":"All"}'::jsonb, '{"summary":"All"}'::jsonb,
        'https://finmin.gov.in/rejected-notice', '2028-12-31', $2::uuid, 'active'
      )`,
      [rejectedId, src1Id],
    );
    assert.deepEqual(rejAttempt.rows[0], { opportunity_id: rejectedId, action: 'skipped_non_pending' });

    // Already-expired past-deadline pending row stays expired even if sync omits deadline
    const expPendingRes = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'Past Deadline Expired Pending Scheme', 'Omitted deadline follow-up',
        'Ministry of Labour', 'national', 'All India',
        '{"summary":"Workers"}'::jsonb, '{"summary":"Aid"}'::jsonb,
        'https://labour.gov.in/expired-pending', NULL, $2::uuid, 'active'
      )`,
      [expiredPendingId, src1Id],
    );
    assert.deepEqual(expPendingRes.rows[0], { opportunity_id: expiredPendingId, action: 'updated_pending' });

    // sync_mark_expired_opportunities expires past-deadline active rows only
    const markedExpired = await db.query<{ count: number }>(
      `SELECT public.sync_mark_expired_opportunities($1::uuid[]) AS count`,
      [[expiredVerifiedId, verifiedId, pendingId1]],
    );
    assert.equal(markedExpired.rows[0].count, 1);

    await db.exec('COMMIT');

    // Verify final database state as postgres
    const finalRows = await db.query<{
      id: string;
      description: string;
      verification_status: string;
      status: string;
      last_verified_at: string | null;
    }>(`SELECT id, description, verification_status, status, last_verified_at FROM public.opportunities ORDER BY id`);
    const byId = new Map(finalRows.rows.map((r) => [r.id, r]));

    assert.equal(byId.get(verifiedId)?.verification_status, 'verified');
    assert.equal(byId.get(verifiedId)?.description, 'Original verified description.');
    assert.equal(byId.get(verifiedId)?.status, 'active');
    assert.ok(byId.get(verifiedId)?.last_verified_at);

    assert.equal(byId.get(rejectedId)?.verification_status, 'rejected');
    assert.equal(byId.get(rejectedId)?.status, 'expired');

    assert.equal(byId.get(expiredVerifiedId)?.verification_status, 'verified');
    assert.equal(byId.get(expiredVerifiedId)?.status, 'expired');

    assert.equal(byId.get(expiredPendingId)?.verification_status, 'pending');
    assert.equal(byId.get(expiredPendingId)?.status, 'expired');

    assert.equal(byId.get(pendingId1)?.verification_status, 'pending');
    assert.equal(byId.get(pendingId1)?.description, 'Updated scholarship release.');
    assert.equal(byId.get(pendingId1)?.last_verified_at, null);

    assert.equal(byId.get(pendingId2)?.verification_status, 'pending');
    assert.equal(byId.get(pendingId2)?.status, 'active');

    // 5. Reject discovery_sync & regular citizens from calling admin_review_opportunity
    await db.exec('BEGIN');
    await setSession('authenticated', syncClaims);
    await assert.rejects(
      () =>
        db.query(`SELECT * FROM public.admin_review_opportunity($1::uuid, 'verified')`, [pendingId1]),
      (err: { code?: string; message?: string }) =>
        err?.code === '42501' && String(err?.message).includes('Unauthorized: catalog admin or curator role required'),
    );
    await db.exec('ROLLBACK');

    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      app_metadata: { role: 'citizen' },
    });
    await assert.rejects(
      () =>
        db.query(`SELECT * FROM public.admin_review_opportunity($1::uuid, 'verified')`, [pendingId1]),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    // 6. Legitimate Supabase curator/admin JWT can verify & edit via admin_review_opportunity,
    //    and once verified, discovery_sync still cannot overwrite it.
    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      app_metadata: { role: 'curator' },
    });
    const reviewRes = await db.query<{
      opp_id: string;
      out_verification_status: string;
      out_status: string;
      out_last_verified_at: string | null;
    }>(
      `SELECT * FROM public.admin_review_opportunity(
        $1::uuid,
        'verified',
        'active',
        NULL,
        'Curator-verified Karnataka merit scholarship.'
      )`,
      [pendingId1],
    );
    assert.equal(reviewRes.rows[0].opp_id, pendingId1);
    assert.equal(reviewRes.rows[0].out_verification_status, 'verified');
    assert.equal(reviewRes.rows[0].out_status, 'active');
    assert.ok(reviewRes.rows[0].out_last_verified_at);
    await db.exec('COMMIT');

    await db.exec('BEGIN');
    await setSession('authenticated', syncClaims);
    const postVerifySync = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.sync_upsert_pending_opportunity(
        $1::uuid, 'scheme', 'State Merit Scholarship 2027', 'Overwrite attempt after curator verification.',
        'Department of Higher Education', 'state', 'Karnataka',
        $2::jsonb, $3::jsonb, 'https://scholarships.gov.in/karnataka-2027', '2027-09-15', $4::uuid, 'active'
      )`,
      [
        pendingId1,
        JSON.stringify({ summary: 'Students', _sourceMeta: { sourceUrl: 'https://pib.gov.in/PressRelease.aspx?PRID=701' } }),
        JSON.stringify({ summary: 'Tuition grant' }),
        src1Id,
      ],
    );
    assert.deepEqual(postVerifySync.rows[0], { opportunity_id: pendingId1, action: 'skipped_verified' });
    await db.exec('COMMIT');
  } finally {
    await db.close();
  }
});

test('HTTP AUTH: POST /api/schemes/sync rejects unauthorized requests when SYNC_CRON_SECRET is enforced and invalid UUIDs return 400 cleanly', async () => {
  const prevSecret = process.env.SYNC_CRON_SECRET;
  process.env.SYNC_CRON_SECRET = 'ultra-secure-cron-token-xyz';
  try {
    const app = createApiApp({
      isSupabaseConfiguredFn: () => true,
      createSupabaseClient: () => new InMemorySupabaseStore().createClient('anon'),
    });

    await withHttpServer(app, async (baseUrl) => {
      const unauthRes = await fetch(`${baseUrl}/api/schemes/sync`, { method: 'POST' });
      assert.equal(unauthRes.status, 401);

      const wrongSecretRes = await fetch(`${baseUrl}/api/schemes/sync`, {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token' },
      });
      assert.equal(wrongSecretRes.status, 401);

      const badIdRes = await fetch(`${baseUrl}/api/opportunities/not-a-valid-uuid`);
      assert.equal(badIdRes.status, 400);
    });
  } finally {
    if (prevSecret === undefined) delete process.env.SYNC_CRON_SECRET;
    else process.env.SYNC_CRON_SECRET = prevSecret;
  }

  // Also test unit helper directly
  const validCronReq = {
    headers: { authorization: 'Bearer top-secret-cron-value' },
    socket: {},
  } as unknown as Request;
  const allowed = await authorizeDiscoverySyncRequest(validCronReq, {
    SYNC_CRON_SECRET: 'top-secret-cron-value',
  });
  assert.equal(allowed.authorized, true);
  assert.equal(allowed.reason, 'cron_secret');
});

test('source connector isolates individual failed feeds and timeout errors cleanly', async () => {
  const sources = getConfiguredDiscoverySources({});
  let callIndex = 0;

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    callIndex++;
    if (url.includes('Reg=3')) {
      return new Response(
        `<rss version="2.0"><channel><item><title>PM Kisan Scheme Release</title><link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=555</link></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml' } },
      );
    }
    if (url.includes('Reg=1')) {
      return new Response('Upstream error', { status: 503 });
    }
    throw new Error('Simulated network timeout');
  };

  const results = await fetchAllDiscoverySources(sources, mockFetch, {});
  assert.ok(callIndex >= 3);

  const succeeded = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok && r.error);
  assert.equal(succeeded.length, 1);
  assert.equal(failed.length, 2);
});

test('security audit: zero googleSearch calls, zero Service Role Key, and AI chat stays strictly verified-only', () => {
  const toolCallRegex = /tools\s*:\s*\[\s*\{\s*googleSearch/;
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.equal(toolCallRegex.test(serverSrc), false);
  assert.equal(serverSrc.includes('discoverSchemesViaGrounding'), false);

  const discoveryDir = path.resolve('src/server/discovery');
  for (const file of fs.readdirSync(discoveryDir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const content = fs.readFileSync(path.join(discoveryDir, file), 'utf8');
    assert.equal(toolCallRegex.test(content), false, `Unexpected googleSearch tool call in ${file}`);
    assert.equal(content.includes('SERVICE_ROLE'), false, `Unexpected SERVICE_ROLE reference in ${file}`);
  }

  const chatSrc = fs.readFileSync(path.resolve('src/server/geminiChatService.ts'), 'utf8');
  assert.match(chatSrc, /\.ilike\(\s*'verification_status'\s*,\s*'verified'\s*\)/);
  assert.equal(parseSyncIntervalMs('6'), 6 * 3600 * 1000);
});

test('NCS and API Setu remain optional and disabled when credentials are missing while PIB + NewsOnAir discovery sync succeeds cleanly', async () => {
  resetSyncStateForTests();
  resetCuratorSessionForTests();

  const configured = getConfiguredDiscoverySources({});
  const ncs = configured.find((s) => s.id === 'ncs-official-portal');
  const apiSetu = configured.find((s) => s.id === 'apisetu-myscheme');
  const enabled = configured.filter((s) => s.enabled);

  assert.equal(ncs?.enabled, false);
  assert.equal(apiSetu?.enabled, false);
  assert.equal(enabled.length, 3);
  assert.equal(enabled.some((s) => s.id === 'pib-national-releases'), true);
  assert.equal(enabled.some((s) => s.id === 'pib-central-ministries'), true);
  assert.equal(enabled.some((s) => s.id === 'newsonair-gov-national'), true);

  const requestedUrls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    requestedUrls.push(url);
    return new Response(
      `<rss version="2.0"><channel>
        <item>
          <title>Union Cabinet approves PM Vidyalaxmi Scholarship Scheme for Higher Education</title>
          <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=91234</link>
          <description>Scholarship and financial support for meritorious students. Last date to apply: 2027-06-30.</description>
          <pubDate>10-12-2026 | 10:00 am</pubDate>
        </item>
      </channel></rss>`,
      { status: 200, headers: { 'content-type': 'text/xml' } },
    );
  };

  const store = new InMemorySupabaseStore();
  const state = await runFreeGovDiscoverySync({
    trigger: 'manual',
    force: true,
    _testOverrides: {
      fetchImpl: mockFetch,
      readClient: store.createClient('anon'),
      writeClient: store.createClient('discovery_sync'),
      writeMode: 'curator_env',
      checkedSources: configured,
    },
  });

  assert.equal(state.status, 'ready');
  assert.equal(state.error, null);
  assert.equal(state.sourcesChecked.length, 3);
  assert.equal(state.sourcesChecked.some((n) => n.includes('API Setu')), false);
  assert.equal(state.sourcesChecked.some((n) => n.includes('National Career Service')), false);
  assert.deepEqual(state.discoveryReport?.sourcesFailed, []);
  assert.equal(state.discoveryReport?.sourcesDisabledOptional?.length, 2);
  assert.equal(requestedUrls.some((u) => u.includes('ncs.gov.in') || u.includes('myscheme')), false);
  assert.equal(state.discoveredSchemes.length, 1);
  assert.equal(state.discoveredSchemes[0].verificationLabel, 'Auto-discovered — Verification Pending');
});

test('SECURITY & RELEVANCE: official .gov.in sourceContent enrichment boosts matching, prioritizes scholarships/training, and NEVER marks pending schemes as verified', async () => {
  resetSyncStateForTests();
  resetCuratorSessionForTests();

  const configured = getConfiguredDiscoverySources({});
  const pibOnly = configured.filter((s) => s.id === 'pib-national-releases');

  const rawRssWithThinSummary = `
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
      <channel>
        <item>
          <title>Higher Education Ministry Launches Yuva Scholars Update</title>
          <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99101</link>
          <description>Official press note for university applicants.</description>
          <content:encoded><![CDATA[<p>Provides a doctoral fellowship, monthly stipend, and tuition reimbursement under the student financial assistance scheme.</p>]]></content:encoded>
          <pubDate>10-12-2026 | 11:00 am</pubDate>
        </item>
        <item>
          <title>Skill Ministry Announces Artisan Drive</title>
          <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99102</link>
          <description>General press update.</description>
          <pubDate>10-12-2026 | 11:30 am</pubDate>
        </item>
      </channel>
    </rss>
  `;

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('PRID=99102')) {
      return new Response(
        `<html><body><main><h1>Free Training &amp; Vocational Certification</h1><p>Youth receive free training, apprenticeship stipend, and entrepreneurship training.</p></main></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html' } },
      );
    }
    return new Response(rawRssWithThinSummary, {
      status: 200,
      headers: { 'content-type': 'text/xml' },
    });
  };

  // Directly verify sourceContent enrichment on thin item & non-gov blocking
  const thinItems: RawDiscoveredItem[] = [
    {
      feedId: 'pib-national-releases',
      feedName: 'PIB',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
      title: 'Skill Ministry Announces Artisan Drive',
      description: 'General press update.',
      link: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99102',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99102',
      publicationDateRaw: null,
      categories: [],
    },
    {
      feedId: 'pib-national-releases',
      feedName: 'PIB',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
      title: 'Third party blog',
      description: 'Should not fetch non-gov domain',
      link: 'https://example.com/blog/scholarship',
      sourceUrl: 'https://example.com/blog/scholarship',
      publicationDateRaw: null,
      categories: [],
    },
  ];
  const enriched = await enrichItemsWithOfficialSourceContent(thinItems, mockFetch);
  assert.match(enriched[0].sourceContent || '', /apprenticeship stipend/i);
  assert.equal(enriched[1].sourceContent, undefined);

  const store = new InMemorySupabaseStore();
  const state = await runFreeGovDiscoverySync({
    trigger: 'manual',
    force: true,
    _testOverrides: {
      fetchImpl: mockFetch,
      readClient: store.createClient('anon'),
      writeClient: store.createClient('discovery_sync'),
      writeMode: 'curator_env',
      checkedSources: pibOnly,
      enrichSourceContent: true,
    },
  });

  assert.equal(state.status, 'ready');
  assert.equal(state.discoveredSchemes.length, 2);
  // Ranked by priorityScore descending (Education 1.5x before Training 1.4x)
  assert.equal(state.discoveredSchemes[0].category, 'Education');
  assert.equal(state.discoveredSchemes[0].priorityTier, 'high');
  assert.ok((state.discoveredSchemes[0].priorityScore || 0) >= (state.discoveredSchemes[1].priorityScore || 0));

  // STRICT INVARIANT: Even with top scholarship keyword matches, verification status MUST stay pending!
  for (const discovered of state.discoveredSchemes) {
    assert.equal(discovered.verifiedSource, false);
    assert.equal(discovered.verificationLabel, 'Auto-discovered — Verification Pending');
  }
  for (const row of store.opportunities) {
    assert.equal(row.verification_status, 'pending');
    assert.equal(row.last_verified_at, null);
  }
});

test('ADMIN KEYWORD CONFIG API & HISTORICAL SEARCH: enforces admin auth, persists edits, updates sync scoring, and searches expired/active catalog', async () => {
  const tempFile = path.resolve('data', `test-discovery-keywords-${Date.now()}.json`);
  setKeywordConfigStorePathForTests(tempFile);
  resetKeywordConfigMemoryForTests();
  resetSyncStateForTests();
  resetCuratorSessionForTests();

  const store = new InMemorySupabaseStore();
  store.seedVerifiedOpportunity({
    id: '55555555-5555-4555-8555-555555555501',
    title: 'Historical National Merit Scholarship 2025',
    description: 'Tuition reimbursement and fellowship for undergraduate students.',
    department: 'Ministry of Education',
    eligibility: { topical_category: 'Education', summary: 'College students.' },
    benefits: { summary: 'Annual student stipend.' },
    status: 'expired',
    application_deadline: '2025-10-31',
    verification_status: 'verified',
  });
  store.seedVerifiedOpportunity({
    id: '55555555-5555-4555-8555-555555555502',
    title: 'Senior Citizen Monthly Pension Support',
    description: 'Old age pension for senior citizens.',
    department: 'Ministry of Social Justice',
    eligibility: { topical_category: 'Pension', summary: 'Senior citizens.' },
    benefits: { summary: 'Monthly pension.' },
    status: 'active',
    verification_status: 'verified',
  });

  const app = createApiApp({
    isSupabaseConfiguredFn: () => true,
    createSupabaseClient: () => store.createClient('anon'),
    verifyFirebaseTokenFn: async (token: string) => {
      if (token === 'valid-admin-fb-token') {
        return { valid: true, uid: 'admin-1', email: 'rahunlsingh743@gmail.com', emailVerified: true };
      }
      if (token === 'citizen-fb-token') {
        return { valid: true, uid: 'cit-1', email: 'citizen@example.com', emailVerified: true };
      }
      return { valid: false };
    },
  });

  try {
    await withHttpServer(app, async (baseUrl) => {
      // 1. GET defaults
      const getRes = await fetch(`${baseUrl}/api/discovery/keywords`);
      assert.equal(getRes.status, 200);
      const getJson = (await getRes.json()) as any;
      assert.equal(getJson.ok, true);
      assert.equal(getJson.config.groups.length, 5);

      // 2. Reject unauthenticated & non-admin mutations
      const unauthPut = await fetch(`${baseUrl}/api/discovery/keywords`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(getJson.config),
      });
      assert.equal(unauthPut.status, 401);

      const citizenPut = await fetch(`${baseUrl}/api/discovery/keywords`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'citizen-fb-token',
        },
        body: JSON.stringify(getJson.config),
      });
      assert.equal(citizenPut.status, 403);

      // 3. Verified Firebase Admin saves custom keyword phrase in Education group
      const updatedPayload = {
        ...getJson.config,
        groups: getJson.config.groups.map((g: any) =>
          g.id === 'education'
            ? { ...g, keywords: [...g.keywords, 'quantum research fellowship'] }
            : g,
        ),
      };

      const adminPut = await fetch(`${baseUrl}/api/discovery/keywords`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'valid-admin-fb-token',
        },
        body: JSON.stringify(updatedPayload),
      });
      assert.equal(adminPut.status, 200);
      const adminPutJson = (await adminPut.json()) as any;
      assert.equal(adminPutJson.ok, true);
      assert.ok(adminPutJson.config.groups[0].keywords.includes('quantum research fellowship'));

      // 4. Simulate server memory clear (restart) -> persisted JSON file still provides updated config
      resetKeywordConfigMemoryForTests();
      const afterRestartGet = await fetch(`${baseUrl}/api/discovery/keywords`);
      const afterRestartJson = (await afterRestartGet.json()) as any;
      assert.ok(
        afterRestartJson.config.groups[0].keywords.includes('quantum research fellowship'),
      );

      // 5. Evaluate preview detects newly added custom keyword phrase and enforces pending invariant
      const evalRes = await fetch(`${baseUrl}/api/discovery/keywords/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Department Launches Quantum Research Fellowship Cohort',
          description: 'Open to eligible postgraduate scholars.',
        }),
      });
      assert.equal(evalRes.status, 200);
      const evalJson = (await evalRes.json()) as any;
      assert.equal(evalJson.evaluation.matched, true);
      assert.equal(evalJson.evaluation.primaryGroupId, 'education');
      assert.equal(evalJson.verificationStatusInvariant, 'pending');

      // 6. Historical Supabase keyword search finds expired scholarship for Education group
      const searchRes = await fetch(
        `${baseUrl}/api/opportunities/keyword-search?group_id=education&include_expired=true`,
      );
      assert.equal(searchRes.status, 200);
      const searchJson = (await searchRes.json()) as any;
      assert.equal(searchJson.ok, true);
      assert.equal(searchJson.count, 1);
      assert.equal(searchJson.results[0].opportunity.id, '55555555-5555-4555-8555-555555555501');

      // 7. Reset endpoint works for verified Firebase Admin
      const resetRes = await fetch(`${baseUrl}/api/discovery/keywords/reset`, {
        method: 'POST',
        headers: { 'X-Firebase-Token': 'valid-admin-fb-token' },
      });
      assert.equal(resetRes.status, 200);
      const resetJson = (await resetRes.json()) as any;
      assert.deepEqual(
        resetJson.config.groups.map((g: any) => g.id),
        createDefaultKeywordConfig().groups.map((g) => g.id),
      );
    });
  } finally {
    setKeywordConfigStorePathForTests(undefined);
    resetKeywordConfigMemoryForTests();
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
  }
});

