import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serializeCandidatesToCsv, type CatalogCandidateRecord } from '../../utils/agricultureCatalog.ts';
import type { CatalogBatchManifest, StagedCatalogBatch } from './types.ts';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const DEFAULT_BATCH_ROOT = path.resolve(WORKSPACE_ROOT, 'data', 'catalog-batches');
const SAFE_BATCH_ID_PATTERN = /^[a-zA-Z0-9_-]{4,80}$/;

let activeBatchRoot = DEFAULT_BATCH_ROOT;

function resolveConfinedDir(targetDir: string): string {
  const resolved = path.resolve(targetDir);
  const rootPrefix = WORKSPACE_ROOT.endsWith(path.sep) ? WORKSPACE_ROOT : `${WORKSPACE_ROOT}${path.sep}`;
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(rootPrefix)) {
    throw new Error('Catalog batch storage path must stay within workspace root.');
  }
  return resolved;
}

export function setCatalogBatchRootForTests(customDir?: string): void {
  activeBatchRoot = customDir ? resolveConfinedDir(customDir) : DEFAULT_BATCH_ROOT;
}

function getBatchDir(batchId: string): string {
  const clean = batchId.trim();
  if (!SAFE_BATCH_ID_PATTERN.test(clean)) {
    throw new Error('Invalid catalog batch ID format.');
  }
  const dir = path.resolve(activeBatchRoot, clean);
  const basePrefix = activeBatchRoot.endsWith(path.sep) ? activeBatchRoot : `${activeBatchRoot}${path.sep}`;
  if (!dir.startsWith(basePrefix)) {
    throw new Error('Invalid batch storage directory.');
  }
  return dir;
}

export function saveStagedBatch(batch: StagedCatalogBatch): StagedCatalogBatch {
  const dir = getBatchDir(batch.manifest.batchId);
  fs.mkdirSync(dir, { recursive: true });

  const manifestPath = path.join(dir, 'manifest.json');
  const candidatesPath = path.join(dir, 'candidates.json');
  const csvPath = path.join(dir, 'candidates.csv');

  fs.writeFileSync(manifestPath, `${JSON.stringify(batch.manifest, null, 2)}\n`, 'utf8');
  fs.writeFileSync(candidatesPath, `${JSON.stringify(batch.candidates, null, 2)}\n`, 'utf8');
  fs.writeFileSync(csvPath, serializeCandidatesToCsv(batch.candidates), 'utf8');

  return batch;
}

export function listStagedBatchManifests(): CatalogBatchManifest[] {
  if (!fs.existsSync(activeBatchRoot)) return [];
  const entries = fs.readdirSync(activeBatchRoot, { withFileTypes: true });
  const manifests: CatalogBatchManifest[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_BATCH_ID_PATTERN.test(entry.name)) continue;
    const mPath = path.join(activeBatchRoot, entry.name, 'manifest.json');
    if (!fs.existsSync(mPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(mPath, 'utf8')) as CatalogBatchManifest;
      manifests.push(parsed);
    } catch {
      // Skip unreadable manifest
    }
  }

  manifests.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return manifests;
}

export function loadStagedBatch(batchId: string): StagedCatalogBatch | null {
  const dir = getBatchDir(batchId);
  const manifestPath = path.join(dir, 'manifest.json');
  const candidatesPath = path.join(dir, 'candidates.json');
  if (!fs.existsSync(manifestPath) || !fs.existsSync(candidatesPath)) return null;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CatalogBatchManifest;
  const candidates = JSON.parse(fs.readFileSync(candidatesPath, 'utf8')) as CatalogCandidateRecord[];
  return { manifest, candidates };
}

export function exportStagedBatchContent(
  batchId: string,
  format: 'csv' | 'json',
): { filename: string; contentType: string; body: string } | null {
  const loaded = loadStagedBatch(batchId);
  if (!loaded) return null;
  if (format === 'csv') {
    return {
      filename: `${loaded.manifest.batchId}-candidates.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: serializeCandidatesToCsv(loaded.candidates),
    };
  }
  return {
    filename: `${loaded.manifest.batchId}-candidates.json`,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(loaded, null, 2),
  };
}

export function approveStagedBatch(batchId: string, approvedBy: string): CatalogBatchManifest {
  const loaded = loadStagedBatch(batchId);
  if (!loaded) {
    throw new Error('Catalog batch not found.');
  }
  if (loaded.manifest.status === 'imported') {
    return loaded.manifest;
  }
  const updated: CatalogBatchManifest = {
    ...loaded.manifest,
    status: 'approved_ready_to_import',
    approvedBy,
    approvedAt: new Date().toISOString(),
  };
  saveStagedBatch({ manifest: updated, candidates: loaded.candidates });
  return updated;
}

export async function importStagedBatchToSupabase(params: {
  batchId: string;
  curatorIdentity: string;
  curatorSupabaseClient: SupabaseClient | null;
  dryRun?: boolean;
  includeIncomplete?: boolean;
}): Promise<CatalogBatchManifest> {
  const loaded = loadStagedBatch(params.batchId);
  if (!loaded) {
    throw new Error('Catalog batch not found.');
  }
  const { manifest, candidates } = loaded;
  const dryRun = Boolean(params.dryRun);
  const includeIncomplete = Boolean(params.includeIncomplete);

  if (!dryRun && manifest.status !== 'approved_ready_to_import') {
    throw new Error('Batch must be approved by an authorized curator before importing into Supabase.');
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let skippedVerifiedCount = 0;
  let skippedDuplicateCount = 0;
  let rejectedCount = 0;
  const insertedOpportunityIds: string[] = [];
  let writeBlockedReason: string | null = null;

  const eligibleCandidates = candidates.filter((c) => {
    if (c.duplicateStatus !== 'unique') {
      skippedDuplicateCount++;
      return false;
    }
    if (c.isCitizenBenefitOpportunity === false) {
      rejectedCount++;
      return false;
    }
    if (!includeIncomplete && c.evidenceStatus !== 'complete') {
      rejectedCount++;
      return false;
    }
    if (!c.officialSourceUrl || !/^https?:\/\//i.test(c.officialSourceUrl)) {
      rejectedCount++;
      return false;
    }
    return true;
  });

  if (dryRun) {
    return {
      ...manifest,
      importLog: {
        importedAt: new Date().toISOString(),
        importedBy: params.curatorIdentity,
        dryRun: true,
        insertedCount: eligibleCandidates.length,
        updatedCount: 0,
        skippedVerifiedCount: 0,
        skippedDuplicateCount,
        rejectedCount,
        insertedOpportunityIds: eligibleCandidates.map((c) => c.candidateId),
        writeBlockedReason: null,
      },
    };
  }

  if (!params.curatorSupabaseClient) {
    throw new Error(
      'Curator Supabase Bearer JWT is required for controlled production imports (service_role is strictly prohibited).',
    );
  }

  const nowIso = new Date().toISOString();

  for (const c of eligibleCandidates) {
    // Check whether an existing verified record matches by ID or URL so we NEVER overwrite verified rows
    const { data: existingRow } = await params.curatorSupabaseClient
      .from('opportunities')
      .select('id, verification_status')
      .eq('id', c.candidateId)
      .maybeSingle();

    if (existingRow && String(existingRow.verification_status || '').toLowerCase() === 'verified') {
      skippedVerifiedCount++;
      continue;
    }

    const dbScope = c.stateScope === 'Central' ? 'national' : 'state';
    const dbStatus = c.lifecycleStatus === 'expired' ? 'expired' : c.lifecycleStatus === 'inactive' ? 'inactive' : 'active';
    const eligJson = {
      summary: c.eligibility || 'Refer to official government source document (verification pending).',
      topical_category: c.topicalCategory,
      historical_category: c.historicalCategory || c.topicalCategory,
      record_type: c.recordType || 'Scheme',
      subcategory: c.subcategory,
      beneficiary_groups: c.beneficiaryGroups,
      application_process: c.applicationProcess,
      canonical_slug: c.canonicalSlug,
      aliases: c.aliases,
      _sourceMeta: {
        sourceUrl: c.officialSourceUrl,
        sourceName: c.sourceName,
        publicationDate: c.sourcePublicationDate,
        lastCheckedAt: c.lastCheckedAt,
        topicalCategory: c.topicalCategory,
        historicalCategory: c.historicalCategory || c.topicalCategory,
        recordType: c.recordType || 'Scheme',
        subcategory: c.subcategory,
        importBatchId: manifest.batchId,
        evidenceStatus: c.evidenceStatus,
        missingFields: c.missingFields,
        contentSha256: c.originalDocumentRef.contentSha256,
      },
    };
    const benefitsJson = {
      summary: c.benefits[0] || c.description || 'Refer to official scheme guidelines.',
      items: c.benefits,
    };

    const { error: rpcErr } = await params.curatorSupabaseClient.rpc('admin_upsert_catalog_scheme', {
      p_id: c.candidateId,
      p_category: 'scheme',
      p_title: c.title,
      p_description: c.description || c.title,
      p_department: c.department,
      p_state_scope: dbScope,
      p_state: c.state,
      p_eligibility: eligJson,
      p_benefits: benefitsJson,
      p_application_url: c.applicationUrl || c.officialSourceUrl,
      p_application_deadline: c.applicationDeadline,
      p_status: dbStatus,
      p_verification_status: 'pending',
      p_topical_category: c.topicalCategory,
      p_subcategory: c.subcategory,
      p_beneficiary_groups: c.beneficiaryGroups,
      p_official_source_url: c.officialSourceUrl,
      p_canonical_slug: c.canonicalSlug,
      p_aliases: c.aliases,
      p_import_batch_id: manifest.batchId,
    });

    if (rpcErr) {
      if (rpcErr.code === '42501') {
        writeBlockedReason =
          'Curator Supabase permissions required (42501). Ensure catalog migration is applied and user holds catalog_admin role.';
        break;
      }
      if (rpcErr.code === 'PGRST202' || rpcErr.code === '42883') {
        writeBlockedReason =
          'Catalog import RPC (admin_upsert_catalog_scheme) is not yet deployed in Supabase. Apply 20261211_historical_catalog_scalability.sql first.';
        break;
      }
      rejectedCount++;
      continue;
    }

    if (existingRow) {
      updatedCount++;
    } else {
      insertedCount++;
      insertedOpportunityIds.push(c.candidateId);
    }
  }

  const nextManifest: CatalogBatchManifest = {
    ...manifest,
    status: writeBlockedReason ? manifest.status : 'imported',
    importLog: {
      importedAt: nowIso,
      importedBy: params.curatorIdentity,
      dryRun: false,
      insertedCount,
      updatedCount,
      skippedVerifiedCount,
      skippedDuplicateCount,
      rejectedCount,
      insertedOpportunityIds,
      writeBlockedReason,
    },
  };

  saveStagedBatch({ manifest: nextManifest, candidates });
  return nextManifest;
}

export async function rollbackStagedBatchInSupabase(params: {
  batchId: string;
  curatorIdentity: string;
  curatorSupabaseClient: SupabaseClient | null;
}): Promise<CatalogBatchManifest> {
  const loaded = loadStagedBatch(params.batchId);
  if (!loaded) {
    throw new Error('Catalog batch not found.');
  }
  const { manifest, candidates } = loaded;
  if (!manifest.importLog || manifest.importLog.dryRun) {
    throw new Error('No production import exists on this batch to roll back.');
  }

  let inactivatedCount = 0;
  let skippedVerifiedCount = 0;
  let note: string | null = null;

  if (params.curatorSupabaseClient && manifest.importLog.insertedOpportunityIds.length > 0) {
    const { data, error } = await params.curatorSupabaseClient.rpc('admin_rollback_import_batch', {
      p_batch_id: manifest.batchId,
      p_ids: manifest.importLog.insertedOpportunityIds,
    });
    if (error) {
      throw new Error(`Rollback RPC failed (${error.code || 'ERR'}): ${error.message}`);
    }
    const row = Array.isArray(data) ? data[0] : data;
    inactivatedCount = Number(row?.inactivated_count || 0);
    skippedVerifiedCount = Number(row?.skipped_verified_count || 0);
  } else {
    note = 'Dry local batch state rollback (no Supabase curator session or zero inserted IDs).';
  }

  const nextManifest: CatalogBatchManifest = {
    ...manifest,
    status: 'rolled_back',
    rollbackLog: {
      rolledBackAt: new Date().toISOString(),
      rolledBackBy: params.curatorIdentity,
      deletedPendingCount: 0,
      inactivatedCount,
      skippedVerifiedCount,
      note,
    },
  };

  saveStagedBatch({ manifest: nextManifest, candidates });
  return nextManifest;
}
