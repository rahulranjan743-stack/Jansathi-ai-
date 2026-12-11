import type { CatalogCandidateRecord, CatalogScope } from '../../utils/agricultureCatalog.ts';
import type { SchemeCategory } from '../../types/index.ts';

export type OfficialSourceClass =
  | 'data_gov_in'
  | 'igod_directory'
  | 'india_gov_in'
  | 'pib_notifications'
  | 'central_ministry'
  | 'state_ut_portal'
  | 'department_documents'
  | 'restricted_portal';

export type SourceAccessPolicy =
  | 'permitted_rss'
  | 'permitted_sitemap'
  | 'permitted_public_docs'
  | 'requires_free_api_key'
  | 'requires_written_permission'
  | 'blocked_scraping_prohibited';

export type SourceProbeStatus =
  | 'unchecked'
  | 'accessible'
  | 'waf_blocked'
  | 'tls_error'
  | 'timeout'
  | 'permission_required'
  | 'prohibited';

export type OfficialSourceType =
  | 'directory'
  | 'dataset'
  | 'pdf'
  | 'api'
  | 'rss'
  | 'portal';

export type SourceImportPermissionStatus =
  | 'permitted_for_staging'
  | 'permitted_with_attribution'
  | 'api_key_optional_manual_upload'
  | 'requires_written_permission'
  | 'prohibited';

export interface OfficialSourceRegistryEntry {
  id: string;
  name: string;
  departmentOrMinistry: string;
  sourceClass: OfficialSourceClass;
  sourceType: OfficialSourceType;
  baseUrl: string;
  collectionUrls: string[];
  stateScope: CatalogScope;
  state: string;
  sectorFocus: SchemeCategory | 'All Sectors';
  agriculturePriority: boolean;
  accessPolicy: SourceAccessPolicy;
  accessMethod: string;
  importPermissionStatus: SourceImportPermissionStatus;
  licenseOrTerms: string;
  robotsPolicy: string;
  enabledForFreeCollection: boolean;
  requiresEnvKey?: string;
  lastProbeStatus: SourceProbeStatus;
  lastProbeHttpStatus?: number | null;
  lastProbeMessage?: string | null;
  lastProbedAt?: string | null;
}

export interface SourceCollectionOutcome {
  sourceId: string;
  sourceName: string;
  url: string;
  status: 'collected' | 'inaccessible' | 'skipped_policy' | 'prohibited';
  httpStatus?: number | null;
  reason?: string;
  licenseOrTerms: string;
  documentsInspected: number;
  candidatesExtracted: number;
  filteredAnnouncementsCount?: number;
}

export interface CatalogBatchManifest {
  batchId: string;
  createdAt: string;
  phase: 'agriculture_first' | 'multi_sector' | 'manual_dataset_upload';
  status: 'staged_pending_review' | 'approved_ready_to_import' | 'imported' | 'rolled_back';
  targetCategories: SchemeCategory[];
  sourcesAccessed: SourceCollectionOutcome[];
  summary: {
    totalCandidates: number;
    completeEvidenceCount: number;
    incompleteEvidenceCount: number;
    inaccessibleCount: number;
    uniqueNewCount: number;
    duplicateInCatalogCount: number;
    duplicateInBatchCount: number;
    citizenBenefitCount?: number;
    nonSchemeAnnouncementCount?: number;
    recordTypeCounts?: Record<string, number>;
    historicalCategoryCounts?: Record<string, number>;
    subcategoryCounts: Record<string, number>;
    stateScopeCounts: Record<string, number>;
  };
  approvedBy?: string | null;
  approvedAt?: string | null;
  importLog?: {
    importedAt: string;
    importedBy: string;
    dryRun: boolean;
    insertedCount: number;
    updatedCount: number;
    skippedVerifiedCount: number;
    skippedDuplicateCount: number;
    rejectedCount: number;
    insertedOpportunityIds: string[];
    writeBlockedReason: string | null;
  } | null;
  rollbackLog?: {
    rolledBackAt: string;
    rolledBackBy: string;
    deletedPendingCount: number;
    inactivatedCount: number;
    skippedVerifiedCount: number;
    note?: string | null;
  } | null;
}

export interface StagedCatalogBatch {
  manifest: CatalogBatchManifest;
  candidates: CatalogCandidateRecord[];
}
