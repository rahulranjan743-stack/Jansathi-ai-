import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createApiApp } from '../../server.ts';
import type { SupabaseOpportunityRow } from '../utils/supabaseOpportunities.ts';

function createMockSupabaseForRelated(rows: SupabaseOpportunityRow[]): SupabaseClient {
  const matchOr = (row: Record<string, any>, expr: string): boolean => {
    const clauses = expr.split(',').map((c) => c.trim()).filter(Boolean);
    return clauses.some((clause) => {
      const parts = clause.split('.');
      if (parts.length < 3) return false;
      const col = parts[0];
      const op = parts[1];
      const rawVal = parts.slice(2).join('.');
      const val = String(row[col] ?? '').toLowerCase();
      if (op === 'ilike') {
        const pattern = rawVal.toLowerCase();
        if (pattern.startsWith('%') && pattern.endsWith('%')) {
          return val.includes(pattern.slice(1, -1));
        }
        return val === pattern;
      }
      if (op === 'eq') return String(row[col] ?? '') === rawVal;
      return false;
    });
  };

  return {
    from(table: string) {
      const filters: Array<(r: Record<string, any>) => boolean> = [];
      let rangeStart = 0;
      let rangeEnd = 100;

      const run = () => {
        if (table !== 'opportunities') return { data: [], error: null, count: 0 };
        const matched = rows.filter((r) => filters.every((f) => f(r as unknown as Record<string, any>)));
        const sliced = matched.slice(rangeStart, rangeEnd + 1);
        return { data: sliced, error: null, count: matched.length };
      };

      const builder: any = {
        select: () => builder,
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
        or: (expr: string) => {
          filters.push((r) => matchOr(r, expr));
          return builder;
        },
        order: () => builder,
        range: (start: number, end: number) => {
          rangeStart = start;
          rangeEnd = end;
          return builder;
        },
        maybeSingle: async () => {
          const res = run();
          return { data: res.data[0] || null, error: null };
        },
        then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
          Promise.resolve(run()).then(resolve, reject),
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

const TARGET_NEW_SCHOLARSHIP: SupabaseOpportunityRow = {
  id: 'aaaa1111-1111-4111-8111-000000000001',
  category: 'scheme',
  title: 'PM-Vidyalaxmi Higher Education Scholarship &#038; Loan Support 2026',
  description:
    'Financial assistance and tuition fee subsidy for meritorious college students from economically weaker families.',
  department: 'Department of Higher Education, Ministry of Education',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: {
    topical_category: 'Education',
    summary: 'Meritorious college students with family income below Rs. 4.5 lakh per annum.',
    income_limit_inr: 450000,
    _sourceMeta: {
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=2071001',
    },
  },
  benefits: {
    summary: 'Interest subvention and scholarship support for tuition fees.',
  },
  application_url: 'https://pmvidyalaxmi.gov.in/',
  application_deadline: '2027-03-31',
  source_id: null,
  verification_status: 'pending',
  status: 'active',
  last_verified_at: null,
  created_at: '2026-12-10T01:00:00Z',
  updated_at: '2026-12-10T01:00:00Z',
  sources: {
    id: 'src-pib',
    name: 'PIB Education Feed',
    website_url: 'https://pib.gov.in',
    source_type: 'rss_feed',
    is_active: true,
    last_checked_at: '2026-12-10T01:00:00Z',
    created_at: '2026-12-01T00:00:00Z',
  },
};

const EXISTING_VERIFIED_SCHOLARSHIP: SupabaseOpportunityRow = {
  id: 'bbbb2222-2222-4222-8222-000000000002',
  category: 'scheme',
  title: 'Central Sector Scheme of Scholarship for College and University Students (CSSS)',
  description: 'Verified scholarship for economically weaker college students pursuing higher education.',
  department: 'Department of Higher Education, Ministry of Education',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: {
    topical_category: 'Education',
    summary: 'Students from economically weaker families with parental income up to Rs. 4.5 lakh.',
  },
  benefits: {
    summary: 'Rs. 12,000 to Rs. 20,000 per annum scholarship directly into bank account.',
  },
  application_url: 'https://scholarships.gov.in/',
  application_deadline: '2026-12-31',
  source_id: null,
  verification_status: 'verified',
  status: 'active',
  last_verified_at: '2026-11-01T00:00:00Z',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  sources: null,
};

const HISTORICAL_EXPIRED_SCHOLARSHIP: SupabaseOpportunityRow = {
  id: 'cccc3333-3333-4333-8333-000000000003',
  category: 'scheme',
  title: 'Post-Matric EWS Student Scholarship 2025',
  description: 'Historical scholarship supporting EWS college students with tuition assistance.',
  department: 'Ministry of Social Justice and Empowerment',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: {
    topical_category: 'Education',
    summary: 'EWS students enrolled in recognized colleges.',
  },
  benefits: {
    summary: 'Annual tuition scholarship.',
  },
  application_url: 'https://scholarships.gov.in/ews-2025',
  application_deadline: '2025-09-30',
  source_id: null,
  verification_status: 'verified',
  status: 'expired',
  last_verified_at: '2025-05-01T00:00:00Z',
  created_at: '2025-05-01T00:00:00Z',
  updated_at: '2025-10-01T00:00:00Z',
  sources: null,
};

const DUPLICATE_BY_URL_SCHOLARSHIP: SupabaseOpportunityRow = {
  ...EXISTING_VERIFIED_SCHOLARSHIP,
  id: 'dddd4444-4444-4444-8444-000000000004',
  title: 'Duplicate NSP Scholarship Mirror',
  application_url: 'https://scholarships.gov.in/?utm_source=mirror',
};

const UNRELATED_FARMER_SCHEME: SupabaseOpportunityRow = {
  id: 'eeee5555-5555-4555-8555-000000000005',
  category: 'scheme',
  title: 'Minimum Support Price for Milling Copra 2026',
  description: 'MSP procurement support for coconut farmers.',
  department: 'Ministry of Agriculture and Farmers Welfare',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: { topical_category: 'Agriculture', summary: 'Coconut farmers selling copra.' },
  benefits: { summary: 'MSP procurement guarantee.' },
  application_url: 'https://agricoop.gov.in/',
  application_deadline: null,
  source_id: null,
  verification_status: 'pending',
  status: 'active',
  last_verified_at: null,
  created_at: '2026-12-05T00:00:00Z',
  updated_at: '2026-12-05T00:00:00Z',
  sources: null,
};

const ACTIVE_JOB_ROW: SupabaseOpportunityRow = {
  id: 'ffff6666-6666-4666-8666-000000000006',
  category: 'job',
  title: 'NCS Official Employment Portal',
  description: 'Job portal.',
  department: 'Ministry of Labour and Employment',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: { topical_category: 'Employment', summary: 'Jobseekers.' },
  benefits: { summary: 'Career portal.' },
  application_url: 'https://ncs.gov.in/',
  application_deadline: null,
  source_id: null,
  verification_status: 'verified',
  status: 'active',
  last_verified_at: '2026-11-01T00:00:00Z',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  sources: null,
};

test('related scheme API routes surface verified and historical schemes without duplicates while preserving active defaults', async () => {
  const dataset = [
    TARGET_NEW_SCHOLARSHIP,
    EXISTING_VERIFIED_SCHOLARSHIP,
    HISTORICAL_EXPIRED_SCHOLARSHIP,
    DUPLICATE_BY_URL_SCHOLARSHIP,
    UNRELATED_FARMER_SCHEME,
    ACTIVE_JOB_ROW,
  ];
  const app = createApiApp({
    isSupabaseConfiguredFn: () => true,
    createSupabaseClient: () => createMockSupabaseForRelated(dataset),
  });

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Default GET /api/opportunities keeps active-only default & decodes entities
    const activeOnlyRes = await fetch(`${baseUrl}/api/opportunities?category=scheme`);
    const activeOnlyJson = (await activeOnlyRes.json()) as any;
    assert.equal(activeOnlyRes.status, 200);
    assert.equal(
      activeOnlyJson.opportunities.some((o: any) => o.id === HISTORICAL_EXPIRED_SCHOLARSHIP.id),
      false,
    );
    const decodedTarget = activeOnlyJson.opportunities.find(
      (o: any) => o.id === TARGET_NEW_SCHOLARSHIP.id,
    );
    assert.equal(
      decodedTarget?.title,
      'PM-Vidyalaxmi Higher Education Scholarship & Loan Support 2026',
    );

    // 2. include_expired=true returns historical expired record alongside active rows
    const withExpiredRes = await fetch(`${baseUrl}/api/opportunities?category=scheme&include_expired=true`);
    const withExpiredJson = (await withExpiredRes.json()) as any;
    assert.equal(withExpiredRes.status, 200);
    assert.equal(
      withExpiredJson.opportunities.some((o: any) => o.id === HISTORICAL_EXPIRED_SCHOLARSHIP.id),
      true,
    );
    assert.equal(withExpiredJson.expiredCount, 1);

    // 3. GET /api/opportunities/:id returns historical expired scheme cleanly
    const detailExpiredRes = await fetch(`${baseUrl}/api/opportunities/${HISTORICAL_EXPIRED_SCHOLARSHIP.id}`);
    const detailExpiredJson = (await detailExpiredRes.json()) as any;
    assert.equal(detailExpiredRes.status, 200);
    assert.equal(detailExpiredJson.opportunity.status, 'expired');

    // 4. GET /api/opportunities/:id/related matches verified & expired scholarships without duplicates or self
    const relatedRes = await fetch(`${baseUrl}/api/opportunities/${TARGET_NEW_SCHOLARSHIP.id}/related`);
    const relatedJson = (await relatedRes.json()) as any;
    assert.equal(relatedRes.status, 200);
    assert.equal(relatedJson.ok, true);
    const relatedIds = relatedJson.related.map((r: any) => r.opportunity.id);
    assert.equal(relatedIds.includes(TARGET_NEW_SCHOLARSHIP.id), false);
    assert.equal(relatedIds.includes(EXISTING_VERIFIED_SCHOLARSHIP.id), true);
    assert.equal(relatedIds.includes(HISTORICAL_EXPIRED_SCHOLARSHIP.id), true);
    assert.equal(relatedIds.includes(DUPLICATE_BY_URL_SCHOLARSHIP.id), false);
    assert.equal(relatedIds.includes(UNRELATED_FARMER_SCHEME.id), false);
    assert.equal(relatedIds.includes(ACTIVE_JOB_ROW.id), false);
    assert.ok(relatedJson.related[0].matchReasons.length > 0);

    // 5. GET /api/schemes/related?id=<uuid> alias also works; invalid UUID returns 400
    const aliasRes = await fetch(`${baseUrl}/api/schemes/related?id=${TARGET_NEW_SCHOLARSHIP.id}`);
    assert.equal(aliasRes.status, 200);
    const badRes = await fetch(`${baseUrl}/api/opportunities/not-a-uuid/related`);
    assert.equal(badRes.status, 400);

    // 6. Existing Jobs API stays untouched
    const jobsRes = await fetch(`${baseUrl}/api/opportunities?category=job`);
    const jobsJson = (await jobsRes.json()) as any;
    assert.equal(jobsRes.status, 200);
    assert.equal(jobsJson.opportunities.length, 1);
    assert.equal(jobsJson.opportunities[0].id, ACTIVE_JOB_ROW.id);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});
