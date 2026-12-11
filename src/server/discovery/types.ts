export type DiscoverySourceType = 'rss_feed' | 'atom_feed' | 'official_api' | 'authorized_portal';

export interface DiscoverySourceDefinition {
  id: string;
  name: string;
  websiteUrl: string;
  feedUrl?: string;
  sourceType: DiscoverySourceType;
  defaultCategoryHint?: 'scheme' | 'job';
  enabled: boolean;
  requiresCredentials?: boolean;
  statusNote?: string;
}

export interface RawDiscoveredItem {
  title: string;
  description: string;
  sourceContent?: string;
  link: string;
  sourceUrl: string;
  publicationDateRaw: string | null;
  categories: string[];
  feedId: string;
  feedName: string;
  feedWebsiteUrl: string;
  sourceType: DiscoverySourceType;
  rawMetadata?: Record<string, unknown>;
}

export interface SourceFetchResult {
  source: DiscoverySourceDefinition;
  ok: boolean;
  items: RawDiscoveredItem[];
  skippedReason?: string;
  error?: string;
}

export interface ExistingOpportunityFingerprint {
  id: string;
  title: string;
  description?: string | null;
  department?: string | null;
  category: string;
  status: string | null;
  verification_status: string | null;
  application_url: string | null;
  application_deadline: string | null;
  eligibility?: unknown;
  benefits?: unknown;
}

export interface RejectedDiscoveryRecord {
  title: string;
  sourceUrl: string;
  feedName: string;
  reason: string;
}

export interface ProcessedOpportunityCandidate {
  id: string;
  category: 'scheme' | 'job';
  isEmploymentPortal: boolean;
  title: string;
  description: string;
  department: string;
  stateScope: 'national' | 'state';
  state: string;
  eligibility: Record<string, unknown>;
  benefits: Record<string, unknown>;
  applicationUrl: string;
  sourceUrl: string;
  canonicalApplicationUrl: string;
  canonicalSourceUrl: string;
  applicationDeadline: string | null;
  publicationDate: string | null;
  verificationStatus: 'pending';
  status: 'active' | 'expired';
  sourceIdRef: string;
  sourceName: string;
  sourceWebsiteUrl: string;
  sourceType: DiscoverySourceType;
  matchedKeywordGroups?: string[];
  matchedKeywords?: string[];
  relevanceScore?: number;
  priorityScore?: number;
  priorityTier?: 'high' | 'medium' | 'standard';
}

export interface PendingOpportunityUpdate {
  existingId: string;
  candidate: ProcessedOpportunityCandidate;
}

export interface ExpiredOpportunityUpdate {
  id: string;
  title: string;
  applicationDeadline: string;
}

export interface DiscoveryProcessOutput {
  candidates: ProcessedOpportunityCandidate[];
  pendingUpdates: PendingOpportunityUpdate[];
  expiredUpdates: ExpiredOpportunityUpdate[];
  duplicatesSkipped: number;
  rejected: RejectedDiscoveryRecord[];
}

export type SupabaseWriteMode = 'curator_jwt' | 'curator_env' | 'service_role' | 'read_only_discovery';

export interface DiscoverySyncReport {
  sourcesIntegrated: string[];
  sourcesDisabledOptional?: string[];
  sourcesSucceeded: string[];
  sourcesFailed: Array<{ id: string; name: string; reason: string }>;
  rawItemsFetched: number;
  opportunitiesDiscovered: number;
  insertedCount: number;
  updatedCount: number;
  expiredDetectedCount: number;
  expiredUpdatedCount: number;
  duplicatesSkippedCount: number;
  rejectedCount: number;
  pendingVerificationCount: number;
  prioritizedCount?: number;
  matchedGroupCounts?: Record<string, number>;
  keywordConfigVersion?: number;
  writeMode: SupabaseWriteMode;
  writeBlockedReason: string | null;
  paidServiceRequired: false;
  googleSearchUsed: false;
}
