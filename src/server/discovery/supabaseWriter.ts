import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  createSupabaseServerClient,
  isSupabaseConfigured,
} from '../supabaseClient.ts';
import { canonicalizeUrl } from './processor.ts';
import type {
  DiscoverySourceDefinition,
  ExistingOpportunityFingerprint,
  ExpiredOpportunityUpdate,
  ProcessedOpportunityCandidate,
  SupabaseWriteMode,
} from './types.ts';

interface CachedCuratorSession {
  accessToken: string;
  expiresAtMs: number;
}

let cachedCuratorSession: CachedCuratorSession | null = null;

function getSupabaseUrlAndAnonKey(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}

export async function resolveSupabaseDiscoveryClients(options?: {
  callerAccessToken?: string;
}): Promise<{
  readClient: SupabaseClient | null;
  writeClient: SupabaseClient | null;
  writeMode: SupabaseWriteMode;
  writeNote: string | null;
}> {
  if (!isSupabaseConfigured()) {
    return {
      readClient: null,
      writeClient: null,
      writeMode: 'read_only_discovery',
      writeNote: 'Supabase is not configured in server environment.',
    };
  }

  const readClient = createSupabaseServerClient(options?.callerAccessToken);

  // 1. Caller-authenticated Supabase Bearer JWT (least-privilege interactive admin session)
  if (options?.callerAccessToken) {
    return {
      readClient,
      writeClient: createSupabaseServerClient(options.callerAccessToken),
      writeMode: 'curator_jwt',
      writeNote: null,
    };
  }

  // 2. Dedicated least-privilege Supabase curator user credentials (subject to RLS, no bypass)
  const syncEmail = (process.env.SUPABASE_SYNC_EMAIL || '').trim();
  const syncPassword = (process.env.SUPABASE_SYNC_PASSWORD || '').trim();
  if (syncEmail && syncPassword) {
    const now = Date.now();
    if (cachedCuratorSession && cachedCuratorSession.expiresAtMs - 60_000 > now) {
      return {
        readClient,
        writeClient: createSupabaseServerClient(cachedCuratorSession.accessToken),
        writeMode: 'curator_env',
        writeNote: null,
      };
    }

    try {
      const authClient = createSupabaseServerClient();
      const { data, error } = await authClient.auth.signInWithPassword({
        email: syncEmail,
        password: syncPassword,
      });
      if (!error && data.session?.access_token) {
        const expiresInSec = data.session.expires_in || 3600;
        cachedCuratorSession = {
          accessToken: data.session.access_token,
          expiresAtMs: now + expiresInSec * 1000,
        };
        return {
          readClient,
          writeClient: createSupabaseServerClient(data.session.access_token),
          writeMode: 'curator_env',
          writeNote: null,
        };
      }
    } catch {
      // Fall through cleanly without exposing credentials
    }
  }

  // 3. Optional server-only elevated key if explicitly provided by host environment
  const cfg = getSupabaseUrlAndAnonKey();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (cfg && serviceKey) {
    const elevatedClient = createClient(cfg.url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    return {
      readClient,
      writeClient: elevatedClient,
      writeMode: 'service_role',
      writeNote: null,
    };
  }

  // 4. Default safe read-only discovery mode (no privileged database credentials configured)
  return {
    readClient,
    writeClient: null,
    writeMode: 'read_only_discovery',
    writeNote:
      'Running with read-only publishable Supabase access. Discovery, deduplication, and expiry checks completed without privileged DB writes.',
  };
}

export async function loadExistingOpportunitiesForDedup(
  readClient: SupabaseClient | null,
): Promise<ExistingOpportunityFingerprint[]> {
  if (!readClient) return [];

  try {
    const { data, error } = await readClient
      .from('opportunities')
      .select(
        'id, title, category, status, verification_status, application_url, application_deadline, eligibility, benefits',
      )
      .limit(500);

    if (error || !Array.isArray(data)) {
      return [];
    }

    return data as ExistingOpportunityFingerprint[];
  } catch {
    return [];
  }
}

export interface PersistDiscoveryParams {
  writeClient: SupabaseClient | null;
  writeMode: SupabaseWriteMode;
  checkedSources: DiscoverySourceDefinition[];
  candidates: ProcessedOpportunityCandidate[];
  expiredUpdates: ExpiredOpportunityUpdate[];
}

export interface PersistDiscoveryResult {
  insertedCount: number;
  updatedCount: number;
  expiredUpdatedCount: number;
  writeBlockedReason: string | null;
}

export async function persistDiscoveryChangesToSupabase(
  params: PersistDiscoveryParams,
): Promise<PersistDiscoveryResult> {
  const { writeClient, writeMode, checkedSources, candidates, expiredUpdates } = params;

  if (!writeClient || writeMode === 'read_only_discovery') {
    return {
      insertedCount: 0,
      updatedCount: 0,
      expiredUpdatedCount: 0,
      writeBlockedReason:
        'Supabase write access is not configured on the server; discovered records remain pending in server feed.',
    };
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let expiredUpdatedCount = 0;
  let writeBlockedReason: string | null = null;
  const nowIso = new Date().toISOString();

  // Map source definitions to Supabase sources table rows (reuse existing rows where URL/name matches)
  const sourceIdMap = new Map<string, string>();
  try {
    const { data: existingSources, error: srcLoadErr } = await writeClient
      .from('sources')
      .select('id, name, website_url, source_type');

    if (srcLoadErr) {
      if (srcLoadErr.code === '42501') {
        return {
          insertedCount: 0,
          updatedCount: 0,
          expiredUpdatedCount: 0,
          writeBlockedReason:
            'Supabase RLS blocked write access to sources table (42501). Restrictive curator/RPC permission required.',
        };
      }
    }

    const existingList = (existingSources || []) as Array<{
      id: string;
      name: string;
      website_url: string | null;
    }>;

    for (const src of checkedSources) {
      if (!src.enabled) continue;
      const srcCanonical = canonicalizeUrl(src.websiteUrl);
      const matched = existingList.find((row) => {
        const rowCanonical = canonicalizeUrl(row.website_url);
        return (
          (rowCanonical && srcCanonical && rowCanonical === srcCanonical) ||
          row.name.trim().toLowerCase() === src.name.trim().toLowerCase()
        );
      });

      if (matched) {
        sourceIdMap.set(src.id, matched.id);
        const { error: updErr } = await writeClient
          .from('sources')
          .update({ last_checked_at: nowIso, is_active: true })
          .eq('id', matched.id);
        if (!updErr) updatedCount++;
      } else {
        const { data: insertedSrc, error: insErr } = await writeClient
          .from('sources')
          .insert({
            name: src.name,
            website_url: src.websiteUrl,
            source_type: src.sourceType,
            is_active: true,
            last_checked_at: nowIso,
          })
          .select('id')
          .maybeSingle();

        if (insErr) {
          if (insErr.code === '42501') {
            writeBlockedReason =
              'Supabase RLS prevented writing to sources/opportunities (42501). Grant scoped curator/RPC permissions.';
            break;
          }
        } else if (insertedSrc?.id) {
          sourceIdMap.set(src.id, insertedSrc.id);
        }
      }
    }

    // Insert newly discovered opportunities ALWAYS as pending verification
    if (!writeBlockedReason && candidates.length > 0) {
      const insertPayloads = candidates.map((c) => ({
        category: c.category,
        title: c.title,
        description: c.description,
        department: c.department,
        state_scope: c.stateScope,
        state: c.state,
        district: null,
        eligibility: c.eligibility,
        benefits: c.benefits,
        application_url: c.applicationUrl,
        application_deadline: c.applicationDeadline,
        source_id: sourceIdMap.get(c.sourceIdRef) || null,
        verification_status: 'pending' as const,
        status: c.status,
        last_verified_at: null,
        updated_at: nowIso,
      }));

      const { data: insertedRows, error: oppInsertErr } = await writeClient
        .from('opportunities')
        .insert(insertPayloads)
        .select('id');

      if (oppInsertErr) {
        if (oppInsertErr.code === '42501') {
          writeBlockedReason =
            'Supabase RLS blocked inserting newly discovered pending opportunities (42501).';
        } else {
          writeBlockedReason = oppInsertErr.message.slice(0, 180);
        }
      } else {
        insertedCount = Array.isArray(insertedRows) ? insertedRows.length : insertPayloads.length;
      }
    }

    // Mark expired opportunities appropriately without deleting historical records
    if (!writeBlockedReason && expiredUpdates.length > 0) {
      const expiredIds = expiredUpdates.map((item) => item.id);
      const { data: updatedExpired, error: expireErr } = await writeClient
        .from('opportunities')
        .update({ status: 'expired', updated_at: nowIso })
        .in('id', expiredIds)
        .select('id');

      if (!expireErr) {
        expiredUpdatedCount = Array.isArray(updatedExpired) ? updatedExpired.length : expiredIds.length;
        updatedCount += expiredUpdatedCount;
      }
    }
  } catch (err) {
    writeBlockedReason =
      err instanceof Error ? err.message.slice(0, 180) : 'Supabase discovery persistence failed.';
  }

  return {
    insertedCount,
    updatedCount,
    expiredUpdatedCount,
    writeBlockedReason,
  };
}
