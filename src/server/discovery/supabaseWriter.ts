import type { SupabaseClient } from '@supabase/supabase-js';
import {
  formatOpportunityRecord,
  type FormattedOpportunity,
  type SupabaseOpportunityRow,
} from '../../utils/supabaseOpportunities.ts';
import {
  createSupabaseServerClient,
  isSupabaseConfigured,
} from '../supabaseClient.ts';
import { canonicalizeUrl } from './processor.ts';
import type {
  DiscoverySourceDefinition,
  ExistingOpportunityFingerprint,
  ExpiredOpportunityUpdate,
  PendingOpportunityUpdate,
  ProcessedOpportunityCandidate,
  SupabaseWriteMode,
} from './types.ts';

interface CachedCuratorSession {
  accessToken: string;
  expiresAtMs: number;
}

let cachedCuratorSession: CachedCuratorSession | null = null;

export function resetCuratorSessionForTests(): void {
  cachedCuratorSession = null;
}

function isRpcMissingError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === 'PGRST202' || code === '42883' || msg.includes('could not find the function');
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

  // 1. Caller-authenticated Supabase Bearer JWT (least-privilege interactive curator session)
  if (options?.callerAccessToken) {
    return {
      readClient,
      writeClient: createSupabaseServerClient(options.callerAccessToken),
      writeMode: 'curator_jwt',
      writeNote: null,
    };
  }

  // 2. Dedicated least-privilege Supabase sync user credentials (subject to RLS, never service_role)
  const syncEmail = (process.env.SUPABASE_SYNC_EMAIL || '').trim();
  const syncPassword = (process.env.SUPABASE_SYNC_PASSWORD || '').trim();
  if (syncEmail && syncPassword) {
    const now = Date.now();
    if (cachedCuratorSession && cachedCuratorSession.expiresAtMs - 60_000 > now) {
      const scopedClient = createSupabaseServerClient(cachedCuratorSession.accessToken);
      return {
        readClient: scopedClient,
        writeClient: scopedClient,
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
        const scopedClient = createSupabaseServerClient(data.session.access_token);
        return {
          readClient: scopedClient,
          writeClient: scopedClient,
          writeMode: 'curator_env',
          writeNote: null,
        };
      }
      return {
        readClient,
        writeClient: null,
        writeMode: 'read_only_discovery',
        writeNote: `Supabase sync account authentication failed (${error?.message || 'invalid credentials'}). Database persistence disabled.`,
      };
    } catch {
      return {
        readClient,
        writeClient: null,
        writeMode: 'read_only_discovery',
        writeNote: 'Unable to sign in Supabase sync account; database persistence disabled.',
      };
    }
  }

  // 3. Default safe read-only discovery mode (no SUPABASE_SYNC_EMAIL / SUPABASE_SYNC_PASSWORD configured)
  return {
    readClient,
    writeClient: null,
    writeMode: 'read_only_discovery',
    writeNote:
      'SUPABASE_SYNC_EMAIL / SUPABASE_SYNC_PASSWORD not configured; Supabase writes are disabled (persistence not operational).',
  };
}

export async function loadExistingOpportunitiesForDedup(
  readClient: SupabaseClient | null,
): Promise<ExistingOpportunityFingerprint[]> {
  if (!readClient) return [];

  const results: ExistingOpportunityFingerprint[] = [];
  const pageSize = 1000;
  try {
    for (let offset = 0; offset < 50000; offset += pageSize) {
      const { data, error } = await readClient
        .from('opportunities')
        .select(
          'id, title, department, category, status, verification_status, application_url, application_deadline, eligibility, benefits',
        )
        .range(offset, offset + pageSize - 1);

      if (error || !Array.isArray(data) || data.length === 0) {
        break;
      }

      results.push(...(data as ExistingOpportunityFingerprint[]));
      if (data.length < pageSize) break;
    }
  } catch {
    return results;
  }

  return results;
}

export async function fetchPersistedPendingOpportunities(
  readClient: SupabaseClient | null,
  options?: { category?: 'scheme' | 'job'; limit?: number },
): Promise<FormattedOpportunity[]> {
  if (!readClient) return [];

  try {
    let query = readClient
      .from('opportunities')
      .select(
        `
        id, category, title, description, department, state_scope, state, district,
        eligibility, benefits, application_url, application_deadline, source_id,
        verification_status, status, last_verified_at, created_at, updated_at,
        sources (id, name, website_url, source_type, is_active, last_checked_at, created_at)
      `,
      )
      .ilike('status', 'active')
      .ilike('verification_status', 'pending')
      .order('updated_at', { ascending: false })
      .limit(options?.limit ?? 50);

    if (options?.category) {
      query = query.ilike('category', options.category);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return (data as unknown as SupabaseOpportunityRow[]).map((row) =>
      formatOpportunityRecord(row),
    );
  } catch {
    return [];
  }
}

export async function fetchPersistedSourcesSummary(
  readClient: SupabaseClient | null,
): Promise<{
  sourcesChecked: string[];
  lastCheckedAt: string | null;
}> {
  if (!readClient) return { sourcesChecked: [], lastCheckedAt: null };

  try {
    const { data, error } = await readClient
      .from('sources')
      .select('name, is_active, last_checked_at')
      .eq('is_active', true)
      .order('last_checked_at', { ascending: false, nullsFirst: false });

    if (error || !Array.isArray(data)) {
      return { sourcesChecked: [], lastCheckedAt: null };
    }

    const sourcesChecked = data
      .map((row) => (typeof row.name === 'string' ? row.name.trim() : ''))
      .filter(Boolean);

    let lastCheckedAt: string | null = null;
    for (const row of data) {
      if (typeof row.last_checked_at === 'string' && row.last_checked_at.trim()) {
        lastCheckedAt = row.last_checked_at;
        break;
      }
    }

    return { sourcesChecked, lastCheckedAt };
  } catch {
    return { sourcesChecked: [], lastCheckedAt: null };
  }
}

export interface PersistDiscoveryParams {
  writeClient: SupabaseClient | null;
  writeMode: SupabaseWriteMode;
  checkedSources: DiscoverySourceDefinition[];
  candidates: ProcessedOpportunityCandidate[];
  pendingUpdates?: PendingOpportunityUpdate[];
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
  const {
    writeClient,
    writeMode,
    checkedSources,
    candidates,
    pendingUpdates = [],
    expiredUpdates,
  } = params;

  if (!writeClient || writeMode === 'read_only_discovery') {
    return {
      insertedCount: 0,
      updatedCount: 0,
      expiredUpdatedCount: 0,
      writeBlockedReason:
        'Supabase sync write credentials (SUPABASE_SYNC_EMAIL / SUPABASE_SYNC_PASSWORD) are not configured; persistence is not operational.',
    };
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let expiredUpdatedCount = 0;
  let writeBlockedReason: string | null = null;
  const nowIso = new Date().toISOString();
  let useRpcPath = true;

  // 1. Upsert checked official sources
  const sourceIdMap = new Map<string, string>();
  try {
    if (useRpcPath) {
      for (const src of checkedSources) {
        if (!src.enabled) continue;
        const { data: rpcSourceId, error: rpcErr } = await writeClient.rpc(
          'sync_upsert_discovery_source',
          {
            p_name: src.name,
            p_website_url: src.websiteUrl,
            p_source_type: src.sourceType,
            p_checked_at: nowIso,
          },
        );
        if (rpcErr) {
          if (isRpcMissingError(rpcErr)) {
            useRpcPath = false;
            break;
          }
          if (rpcErr.code === '42501') {
            writeBlockedReason =
              'Supabase RLS/trigger denied discovery sync role on sources (42501). Ensure the sync user has app_metadata.role = "discovery_sync".';
            break;
          }
        } else if (typeof rpcSourceId === 'string' && rpcSourceId) {
          sourceIdMap.set(src.id, rpcSourceId);
          updatedCount++;
        }
      }
    }

    if (!useRpcPath && !writeBlockedReason) {
      const { data: existingSources, error: srcLoadErr } = await writeClient
        .from('sources')
        .select('id, name, website_url, source_type');

      if (srcLoadErr?.code === '42501') {
        return {
          insertedCount: 0,
          updatedCount: 0,
          expiredUpdatedCount: 0,
          writeBlockedReason:
            'Supabase RLS blocked access to sources table (42501). Apply the discovery sync migration and assign discovery_sync role.',
        };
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
                'Supabase RLS prevented writing to sources (42501). Apply the discovery sync migration.';
              break;
            }
          } else if (insertedSrc?.id) {
            sourceIdMap.set(src.id, insertedSrc.id);
          }
        }
      }
    }

    // 2. Insert newly discovered opportunities ALWAYS as pending verification with deterministic UUID
    if (!writeBlockedReason && candidates.length > 0) {
      if (useRpcPath) {
        for (const c of candidates) {
          const { data: rpcRows, error: rpcErr } = await writeClient.rpc(
            'sync_upsert_pending_opportunity',
            {
              p_id: c.id,
              p_category: c.category,
              p_title: c.title,
              p_description: c.description,
              p_department: c.department,
              p_state_scope: c.stateScope,
              p_state: c.state,
              p_eligibility: c.eligibility,
              p_benefits: c.benefits,
              p_application_url: c.applicationUrl,
              p_application_deadline: c.applicationDeadline,
              p_source_id: sourceIdMap.get(c.sourceIdRef) || null,
              p_status: c.status,
            },
          );
          if (rpcErr) {
            if (isRpcMissingError(rpcErr)) {
              useRpcPath = false;
              break;
            }
            if (rpcErr.code === '42501') {
              writeBlockedReason =
                'Supabase RLS blocked inserting newly discovered pending opportunities (42501).';
              break;
            }
            writeBlockedReason = rpcErr.message.slice(0, 180);
            break;
          }
          const actionRow = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
          if (actionRow?.action === 'inserted_pending') insertedCount++;
          else if (actionRow?.action === 'updated_pending') updatedCount++;
        }
      }

      if (!useRpcPath && !writeBlockedReason) {
        const insertPayloads = candidates.map((c) => ({
          id: c.id,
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
          .upsert(insertPayloads, { onConflict: 'id', ignoreDuplicates: true })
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
    }

    // 3. Update existing pending opportunities in-place (preserving ID & verification_status = 'pending')
    if (!writeBlockedReason && pendingUpdates.length > 0) {
      for (const upd of pendingUpdates) {
        const c = upd.candidate;
        if (useRpcPath) {
          const { data: rpcRows, error: rpcErr } = await writeClient.rpc(
            'sync_upsert_pending_opportunity',
            {
              p_id: upd.existingId,
              p_category: c.category,
              p_title: c.title,
              p_description: c.description,
              p_department: c.department,
              p_state_scope: c.stateScope,
              p_state: c.state,
              p_eligibility: c.eligibility,
              p_benefits: c.benefits,
              p_application_url: c.applicationUrl,
              p_application_deadline: c.applicationDeadline,
              p_source_id: sourceIdMap.get(c.sourceIdRef) || null,
              p_status: c.status,
            },
          );
          if (!rpcErr) {
            const actionRow = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
            if (actionRow?.action === 'updated_pending') updatedCount++;
            continue;
          }
          if (!isRpcMissingError(rpcErr)) {
            if (rpcErr.code === '42501') {
              writeBlockedReason =
                'Supabase RLS blocked updating pending opportunity (42501).';
            }
            break;
          }
          useRpcPath = false;
        }

        const { error: updErr } = await writeClient
          .from('opportunities')
          .update({
            description: c.description,
            department: c.department,
            state_scope: c.stateScope,
            state: c.state,
            eligibility: c.eligibility,
            benefits: c.benefits,
            application_url: c.applicationUrl,
            application_deadline: c.applicationDeadline,
            source_id: sourceIdMap.get(c.sourceIdRef) || null,
            verification_status: 'pending' as const,
            status: c.status,
            last_verified_at: null,
            updated_at: nowIso,
          })
          .eq('id', upd.existingId)
          .ilike('verification_status', 'pending');

        if (!updErr) {
          updatedCount++;
        }
      }
    }

    // 4. Mark expired opportunities idempotently without deleting historical records
    if (!writeBlockedReason && expiredUpdates.length > 0) {
      const expiredIds = expiredUpdates.map((item) => item.id);
      if (useRpcPath) {
        const { data: expiredCountData, error: rpcExpireErr } = await writeClient.rpc(
          'sync_mark_expired_opportunities',
          { p_ids: expiredIds },
        );
        if (!rpcExpireErr && typeof expiredCountData === 'number') {
          expiredUpdatedCount = expiredCountData;
          updatedCount += expiredUpdatedCount;
        } else if (!rpcExpireErr || isRpcMissingError(rpcExpireErr)) {
          useRpcPath = false;
        }
      }

      if (!useRpcPath) {
        const { data: updatedExpired, error: expireErr } = await writeClient
          .from('opportunities')
          .update({ status: 'expired', updated_at: nowIso })
          .in('id', expiredIds)
          .ilike('status', 'active')
          .select('id');

        if (!expireErr) {
          expiredUpdatedCount = Array.isArray(updatedExpired)
            ? updatedExpired.length
            : expiredIds.length;
          updatedCount += expiredUpdatedCount;
        }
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
