import { SCHEME_CATEGORIES } from '../data/constants';
import type {
  ApiBenefitsDetails,
  ApiEligibilityDetails,
  ApiSource,
  EmploymentPortal,
  GovJob,
  JobCategory,
  Scheme,
  SchemeCategory,
} from '../types';
import type {
  KeywordDiscoveryConfig,
  KeywordEvaluationResult,
} from '../utils/discoveryKeywords';
import { getDaysRemaining } from '../utils/filterUtils';
import { decodeHtmlEntities } from '../utils/supabaseOpportunities';

import { classifyCatalogTopicalCategory, extractBeneficiaryGroups } from '../utils/agricultureCatalog';
import type {
  CatalogBatchManifest,
  OfficialSourceRegistryEntry,
  StagedCatalogBatch,
} from '../server/catalog/types';

export interface ApiOpportunity {
  id: string;
  category: string;
  title: string;
  description: string | null;
  department: string | null;
  state_scope: string | null;
  state: string | null;
  district: string | null;
  eligibility: unknown;
  benefits: unknown;
  application_url: string | null;
  application_deadline: string | null;
  source_id: string | null;
  verification_status: string | null;
  status: string | null;
  is_verified: boolean;
  is_pending?: boolean;
  is_active: boolean;
  original_source_url?: string | null;
  last_verified_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  source: ApiSource | null;
}

export interface OpportunitiesQueryParams {
  category?: 'scheme' | 'job' | string;
  topical_category?: string;
  subcategory?: string;
  beneficiary_group?: string;
  state?: string;
  district?: string;
  state_scope?: string;
  include_national?: boolean;
  include_sources?: boolean;
  include_expired?: boolean;
  status?: 'active' | 'all' | 'expired' | 'inactive' | 'discontinued';
  verification_status?: 'all' | 'verified' | 'pending';
  q?: string;
  keyword_group?: string;
  prioritize?: boolean;
  limit?: number;
  offset?: number;
}

export interface OpportunitiesListResponse {
  ok: boolean;
  opportunities: ApiOpportunity[];
  count: number;
  totalCount?: number;
  page?: number;
  totalPages?: number;
  verifiedCount?: number;
  pendingCount?: number;
  expiredCount?: number;
  limit: number;
  offset: number;
  filters?: Record<string, unknown>;
  error?: string;
}

export interface CatalogStatsSummary {
  totalOpportunities: number;
  totalSchemes: number;
  totalJobs: number;
  verifiedCount: number;
  pendingCount: number;
  verifiedSchemesCount: number;
  pendingSchemesCount: number;
  centralSchemesCount?: number;
  stateUtSchemesCount?: number;
  centralCount: number;
  stateUtCount: number;
  activeCount: number;
  expiredCount: number;
  inactiveCount: number;
  discontinuedCount: number;
  categoryCounts: Record<string, number>;
  agricultureSubcategoryCounts: Record<string, number>;
}

export interface OpportunityDetailResponse {
  ok: boolean;
  opportunity?: ApiOpportunity;
  error?: string;
}

export interface RelatedOpportunityApiItem {
  opportunity: ApiOpportunity;
  score: number;
  matchReasons: string[];
  sharedBeneficiaries: string[];
  sharedKeywords: string[];
}

export interface RelatedOpportunitiesResponse {
  ok: boolean;
  target?: ApiOpportunity;
  related: RelatedOpportunityApiItem[];
  count: number;
  error?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

function asOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function buildOpportunitiesQueryString(params?: OpportunitiesQueryParams): string {
  const searchParams = new URLSearchParams();
  const includeSources = params?.include_sources !== false;
  searchParams.set('include_sources', includeSources ? 'true' : 'false');

  if (params?.category && params.category !== 'All') {
    searchParams.set('category', params.category);
  }
  if (params?.topical_category && params.topical_category !== 'All') {
    searchParams.set('topical_category', params.topical_category);
  }
  if (params?.subcategory && params.subcategory !== 'All') {
    searchParams.set('subcategory', params.subcategory);
  }
  if (params?.beneficiary_group && params.beneficiary_group !== 'All') {
    searchParams.set('beneficiary_group', params.beneficiary_group);
  }
  if (params?.state && params.state !== 'All') {
    searchParams.set('state', params.state);
  }
  if (params?.district && params.district.trim()) {
    searchParams.set('district', params.district.trim());
  }
  if (params?.state_scope && params.state_scope !== 'All') {
    searchParams.set('state_scope', params.state_scope);
  }
  if (typeof params?.include_national === 'boolean') {
    searchParams.set('include_national', params.include_national ? 'true' : 'false');
  }
  if (typeof params?.include_expired === 'boolean') {
    searchParams.set('include_expired', params.include_expired ? 'true' : 'false');
  }
  if (params?.status) {
    searchParams.set('status', params.status);
  }
  if (params?.verification_status) {
    searchParams.set('verification_status', params.verification_status);
  }
  if (params?.q && params.q.trim()) {
    searchParams.set('q', params.q.trim());
  }
  if (params?.keyword_group && params.keyword_group.trim() && params.keyword_group !== 'All') {
    searchParams.set('keyword_group', params.keyword_group.trim());
  }
  if (typeof params?.prioritize === 'boolean') {
    searchParams.set('prioritize', params.prioritize ? 'true' : 'false');
  }
  if (typeof params?.limit === 'number' && Number.isFinite(params.limit)) {
    searchParams.set('limit', String(params.limit));
  }
  if (typeof params?.offset === 'number' && Number.isFinite(params.offset)) {
    searchParams.set('offset', String(params.offset));
  }

  return searchParams.toString();
}

export async function fetchOpportunities(
  params?: OpportunitiesQueryParams,
  signal?: AbortSignal,
): Promise<OpportunitiesListResponse> {
  const qs = buildOpportunitiesQueryString(params);
  const res = await fetch(`/api/opportunities?${qs}`, { signal });

  let payload: OpportunitiesListResponse | null = null;
  try {
    payload = (await res.json()) as OpportunitiesListResponse;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload?.ok) {
    throw new Error(
      payload?.error || `Failed to load opportunities from server (HTTP ${res.status}).`,
    );
  }

  return payload;
}

export async function fetchOpportunitiesStats(signal?: AbortSignal): Promise<CatalogStatsSummary> {
  const res = await fetch('/api/opportunities/stats', { signal });
  const payload = (await res.json()) as {
    ok: boolean;
    stats?: CatalogStatsSummary;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.stats) {
    throw new Error(payload?.error || `Failed to load catalog statistics (HTTP ${res.status}).`);
  }
  return payload.stats;
}

export async function fetchCatalogSources(signal?: AbortSignal): Promise<{
  sources: OfficialSourceRegistryEntry[];
  agricultureSubcategories: readonly string[];
  beneficiaryGroups: readonly string[];
}> {
  const res = await fetch('/api/catalog/sources', { signal });
  const payload = (await res.json()) as {
    ok: boolean;
    sources?: OfficialSourceRegistryEntry[];
    agricultureSubcategories?: readonly string[];
    beneficiaryGroups?: readonly string[];
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.sources) {
    throw new Error(payload?.error || `Failed to load official source registry (HTTP ${res.status}).`);
  }
  return {
    sources: payload.sources,
    agricultureSubcategories: payload.agricultureSubcategories || [],
    beneficiaryGroups: payload.beneficiaryGroups || [],
  };
}

export async function probeCatalogSourcesApi(
  auth?: { firebaseIdToken?: string; bearerToken?: string },
  sourceIds?: string[],
): Promise<OfficialSourceRegistryEntry[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;
  const res = await fetch('/api/catalog/sources/probe', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sourceIds }),
  });
  const payload = (await res.json()) as {
    ok: boolean;
    sources?: OfficialSourceRegistryEntry[];
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.sources) {
    throw new Error(payload?.error || `Failed to probe official sources (HTTP ${res.status}).`);
  }
  return payload.sources;
}

export async function runCatalogAcquisitionApi(
  params: {
    phase?: 'agriculture_first' | 'multi_sector';
    sourceIds?: string[];
    maxDocsPerSource?: number;
    dataGovResourceIds?: string[];
  },
  auth?: { firebaseIdToken?: string; bearerToken?: string },
): Promise<CatalogBatchManifest> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;
  const res = await fetch('/api/catalog/acquire', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    ok: boolean;
    batch?: CatalogBatchManifest;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.batch) {
    throw new Error(payload?.error || `Catalog acquisition failed (HTTP ${res.status}).`);
  }
  return payload.batch;
}

export async function uploadOfficialDatasetApi(
  params: {
    sourceName: string;
    sourceUrl: string;
    licenseOrTerms: string;
    format: 'csv' | 'json';
    content: string;
    defaultScope?: 'Central' | 'State' | 'UT';
    defaultState?: string;
  },
  auth?: { firebaseIdToken?: string; bearerToken?: string },
): Promise<CatalogBatchManifest> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;
  const res = await fetch('/api/catalog/upload-dataset', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    ok: boolean;
    batch?: CatalogBatchManifest;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.batch) {
    throw new Error(payload?.error || `Dataset staging upload failed (HTTP ${res.status}).`);
  }
  return payload.batch;
}

export async function fetchCatalogBatches(signal?: AbortSignal): Promise<CatalogBatchManifest[]> {
  const res = await fetch('/api/catalog/batches', { signal });
  const payload = (await res.json()) as {
    ok: boolean;
    batches?: CatalogBatchManifest[];
    error?: string;
  };
  if (!res.ok || !payload?.ok) {
    throw new Error(payload?.error || `Failed to load staged catalog batches (HTTP ${res.status}).`);
  }
  return payload.batches || [];
}

export async function fetchCatalogBatchDetail(
  batchId: string,
  signal?: AbortSignal,
): Promise<StagedCatalogBatch> {
  const res = await fetch(`/api/catalog/batches/${encodeURIComponent(batchId)}`, { signal });
  const payload = (await res.json()) as {
    ok: boolean;
    batch?: StagedCatalogBatch;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.batch) {
    throw new Error(payload?.error || `Failed to load batch detail (HTTP ${res.status}).`);
  }
  return payload.batch;
}

export async function approveCatalogBatchApi(
  batchId: string,
  auth?: { firebaseIdToken?: string; bearerToken?: string },
): Promise<CatalogBatchManifest> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;
  const res = await fetch(`/api/catalog/batches/${encodeURIComponent(batchId)}/approve`, {
    method: 'POST',
    headers,
  });
  const payload = (await res.json()) as {
    ok: boolean;
    manifest?: CatalogBatchManifest;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.manifest) {
    throw new Error(payload?.error || `Failed to approve batch (HTTP ${res.status}).`);
  }
  return payload.manifest;
}

export async function importCatalogBatchApi(
  batchId: string,
  params: { dryRun: boolean; includeIncomplete?: boolean; supabaseCuratorToken?: string },
  auth?: { firebaseIdToken?: string; bearerToken?: string },
): Promise<CatalogBatchManifest> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;
  const res = await fetch(`/api/catalog/batches/${encodeURIComponent(batchId)}/import`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    ok: boolean;
    manifest?: CatalogBatchManifest;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.manifest) {
    throw new Error(payload?.error || `Controlled import failed (HTTP ${res.status}).`);
  }
  return payload.manifest;
}

export async function rollbackCatalogBatchApi(
  batchId: string,
  params: { supabaseCuratorToken?: string },
  auth?: { firebaseIdToken?: string; bearerToken?: string },
): Promise<CatalogBatchManifest> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;
  const res = await fetch(`/api/catalog/batches/${encodeURIComponent(batchId)}/rollback`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    ok: boolean;
    manifest?: CatalogBatchManifest;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.manifest) {
    throw new Error(payload?.error || `Batch rollback failed (HTTP ${res.status}).`);
  }
  return payload.manifest;
}

export async function fetchOpportunityById(
  id: string,
  signal?: AbortSignal,
): Promise<ApiOpportunity> {
  const res = await fetch(`/api/opportunities/${encodeURIComponent(id)}`, { signal });

  let payload: OpportunityDetailResponse | null = null;
  try {
    payload = (await res.json()) as OpportunityDetailResponse;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload?.ok || !payload.opportunity) {
    throw new Error(
      payload?.error || `Failed to load opportunity details (HTTP ${res.status}).`,
    );
  }

  return payload.opportunity;
}

export async function fetchRelatedOpportunities(
  id: string,
  options?: { limit?: number; include_expired?: boolean },
  signal?: AbortSignal,
): Promise<RelatedOpportunitiesResponse> {
  const searchParams = new URLSearchParams();
  if (typeof options?.limit === 'number' && Number.isFinite(options.limit)) {
    searchParams.set('limit', String(options.limit));
  }
  if (typeof options?.include_expired === 'boolean') {
    searchParams.set('include_expired', options.include_expired ? 'true' : 'false');
  }
  const qs = searchParams.toString();
  const res = await fetch(
    `/api/opportunities/${encodeURIComponent(id)}/related${qs ? `?${qs}` : ''}`,
    { signal },
  );

  let payload: RelatedOpportunitiesResponse | null = null;
  try {
    payload = (await res.json()) as RelatedOpportunitiesResponse;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload?.ok) {
    throw new Error(
      payload?.error || `Failed to load related schemes (HTTP ${res.status}).`,
    );
  }

  return payload;
}

export interface DiscoveryKeywordConfigResponse {
  ok: boolean;
  config: KeywordDiscoveryConfig;
  defaults?: KeywordDiscoveryConfig;
  error?: string;
}

export interface KeywordSearchResultItem {
  opportunity: ApiOpportunity;
  evaluation: {
    relevanceScore: number;
    priorityScore: number;
    priorityTier: 'high' | 'medium' | 'standard';
    matchedGroupIds: string[];
    matchedGroupLabels: string[];
    matchedKeywords: string[];
    recommendedCategory: 'scheme' | 'job';
    recommendedTopicalCategory: string;
  };
}

export interface KeywordSearchResponse {
  ok: boolean;
  results: KeywordSearchResultItem[];
  count: number;
  keywordConfigVersion?: number;
  includeExpired?: boolean;
  error?: string;
}

export async function fetchDiscoveryKeywordConfig(
  signal?: AbortSignal,
): Promise<DiscoveryKeywordConfigResponse> {
  const res = await fetch('/api/discovery/keywords', { signal });
  const payload = (await res.json()) as DiscoveryKeywordConfigResponse;
  if (!res.ok || !payload?.ok || !payload.config) {
    throw new Error(payload?.error || `Failed to load discovery keywords (HTTP ${res.status}).`);
  }
  return payload;
}

export async function updateDiscoveryKeywordConfig(
  config: KeywordDiscoveryConfig,
  auth?: { firebaseIdToken?: string; bearerToken?: string },
): Promise<DiscoveryKeywordConfigResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;

  const res = await fetch('/api/discovery/keywords', {
    method: 'PUT',
    headers,
    body: JSON.stringify(config),
  });
  const payload = (await res.json()) as DiscoveryKeywordConfigResponse;
  if (!res.ok || !payload?.ok) {
    throw new Error(payload?.error || `Failed to update discovery keywords (HTTP ${res.status}).`);
  }
  return payload;
}

export async function resetDiscoveryKeywordConfigApi(auth?: {
  firebaseIdToken?: string;
  bearerToken?: string;
}): Promise<DiscoveryKeywordConfigResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.firebaseIdToken) headers['X-Firebase-Token'] = auth.firebaseIdToken;
  if (auth?.bearerToken) headers.Authorization = `Bearer ${auth.bearerToken}`;

  const res = await fetch('/api/discovery/keywords/reset', {
    method: 'POST',
    headers,
  });
  const payload = (await res.json()) as DiscoveryKeywordConfigResponse;
  if (!res.ok || !payload?.ok) {
    throw new Error(payload?.error || `Failed to reset discovery keywords (HTTP ${res.status}).`);
  }
  return payload;
}

export async function evaluateKeywordMatchPreview(input: {
  title: string;
  description?: string;
  sourceContent?: string;
  config?: KeywordDiscoveryConfig;
}): Promise<KeywordEvaluationResult> {
  const res = await fetch('/api/discovery/keywords/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const payload = (await res.json()) as {
    ok: boolean;
    evaluation?: KeywordEvaluationResult;
    error?: string;
  };
  if (!res.ok || !payload?.ok || !payload.evaluation) {
    throw new Error(payload?.error || `Failed to evaluate keywords (HTTP ${res.status}).`);
  }
  return payload.evaluation;
}

export async function searchOpportunitiesByKeywords(
  params?: {
    group_id?: string;
    q?: string;
    category?: 'scheme' | 'job';
    verification_status?: 'all' | 'verified' | 'pending';
    include_expired?: boolean;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<KeywordSearchResponse> {
  const searchParams = new URLSearchParams();
  if (params?.group_id && params.group_id !== 'all') {
    searchParams.set('group_id', params.group_id);
  }
  if (params?.q && params.q.trim()) {
    searchParams.set('q', params.q.trim());
  }
  if (params?.category) {
    searchParams.set('category', params.category);
  }
  if (params?.verification_status) {
    searchParams.set('verification_status', params.verification_status);
  }
  if (typeof params?.include_expired === 'boolean') {
    searchParams.set('include_expired', params.include_expired ? 'true' : 'false');
  }
  if (typeof params?.limit === 'number' && Number.isFinite(params.limit)) {
    searchParams.set('limit', String(params.limit));
  }
  const qs = searchParams.toString();
  const res = await fetch(`/api/opportunities/keyword-search${qs ? `?${qs}` : ''}`, { signal });
  const payload = (await res.json()) as KeywordSearchResponse;
  if (!res.ok || !payload?.ok) {
    throw new Error(payload?.error || `Failed keyword search (HTTP ${res.status}).`);
  }
  return payload;
}

const TOPICAL_CATEGORY_ALIASES: Record<string, SchemeCategory> = {
  healthcare: 'Healthcare',
  health: 'Healthcare',
  education: 'Education',
  scholarship: 'Education',
  scholarships: 'Education',
  agriculture: 'Agriculture',
  farming: 'Agriculture',
  housing: 'Housing',
  'women and child development': 'Women and Child Development',
  women: 'Women and Child Development',
  employment: 'Employment',
  jobs: 'Employment',
  business: 'Business',
  pension: 'Pension',
  'financial assistance': 'Financial Assistance',
  financial_assistance: 'Financial Assistance',
  finance: 'Financial Assistance',
  'skill development': 'Skill Development',
  skill_development: 'Skill Development',
};

export function normalizeTopicalCategory(raw: unknown): SchemeCategory {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const direct = SCHEME_CATEGORIES.find(
      (cat) => cat.toLowerCase() === trimmed.toLowerCase(),
    );
    if (direct) return direct;
    const aliased = TOPICAL_CATEGORY_ALIASES[trimmed.toLowerCase()];
    if (aliased) return aliased;
  }
  return 'Financial Assistance';
}

export function extractEligibilityDetails(raw: unknown): ApiEligibilityDetails {
  const obj = asRecord(raw);
  if (!obj) {
    return typeof raw === 'string' && raw.trim() ? { summary: raw.trim() } : {};
  }

  const sourceMeta = asRecord(obj._sourceMeta);
  const priorityTierRaw = asOptionalString(sourceMeta?.priorityTier);
  const priorityTier =
    priorityTierRaw === 'high' || priorityTierRaw === 'medium' || priorityTierRaw === 'standard'
      ? priorityTierRaw
      : undefined;

  return {
    summary: asOptionalString(obj.summary),
    topicalCategory: asOptionalString(obj.topical_category),
    subcategory: asOptionalString(obj.subcategory) || asOptionalString(sourceMeta?.subcategory),
    beneficiaryGroups: asStringArray(obj.beneficiary_groups),
    criteria: asStringArray(obj.criteria),
    exclusions: asStringArray(obj.exclusions),
    reservation: asOptionalString(obj.reservation),
    renewalCriteria: asOptionalString(obj.renewal_criteria),
    educationRequirement: asOptionalString(obj.education_requirement),
    incomeLimitInr: asOptionalNumber(obj.income_limit_inr),
    registrationFeeInr: asOptionalNumber(obj.registration_fee_inr),
    matchedKeywordGroups: asStringArray(sourceMeta?.matchedKeywordGroups),
    matchedKeywords: asStringArray(sourceMeta?.matchedKeywords),
    relevanceScore: asOptionalNumber(sourceMeta?.relevanceScore),
    priorityScore: asOptionalNumber(sourceMeta?.priorityScore),
    priorityTier,
    canonicalSlug: asOptionalString(obj.canonical_slug),
    aliases: asStringArray(obj.aliases),
  };
}

export function extractBenefitsDetails(raw: unknown): ApiBenefitsDetails {
  if (Array.isArray(raw)) {
    return { items: asStringArray(raw) };
  }

  const obj = asRecord(raw);
  if (!obj) {
    return typeof raw === 'string' && raw.trim() ? { summary: raw.trim() } : {};
  }

  let amountsInr: Record<string, number> | undefined;
  const rawAmounts = asRecord(obj.amounts_inr);
  if (rawAmounts) {
    const parsed: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawAmounts)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        parsed[k] = v;
      }
    }
    if (Object.keys(parsed).length > 0) amountsInr = parsed;
  }

  let maxDurationYears: Record<string, number> | undefined;
  const rawDuration = asRecord(obj.max_duration_years);
  if (rawDuration) {
    const parsed: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawDuration)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        parsed[k] = v;
      }
    }
    if (Object.keys(parsed).length > 0) maxDurationYears = parsed;
  }

  const annualSlots =
    typeof obj.annual_slots === 'string' || typeof obj.annual_slots === 'number'
      ? obj.annual_slots
      : typeof obj.annual_fresh_slots === 'string' || typeof obj.annual_fresh_slots === 'number'
        ? obj.annual_fresh_slots
        : undefined;

  return {
    summary: asOptionalString(obj.summary),
    items: asStringArray(obj.items),
    coveredExpenses: asStringArray(obj.covered_expenses),
    disbursementMode: asOptionalString(obj.disbursement_mode),
    annualSlots,
    helpline: asStringArray(obj.helpline),
    amountsInr,
    amountPerAnnumInr: asOptionalNumber(obj.amount_per_annum_inr),
    maxDurationYears,
  };
}

const KNOWN_AMOUNT_LABELS: Record<string, string> = {
  graduation_years_1_to_3_per_annum: 'Graduation Years 1 to 3 (per annum)',
  post_graduation_per_annum: 'Post-Graduation (per annum)',
  btech_beng_4th_year_per_annum: 'B.Tech / B.E. 4th Year (per annum)',
  integrated_5yr_4th_and_5th_year_per_annum: 'Integrated 5-Year Course 4th & 5th Year (per annum)',
};

function formatAmountKeyLabel(key: string): string {
  const mapped = KNOWN_AMOUNT_LABELS[key.toLowerCase()];
  if (mapped) return mapped;
  return key
    .replace(/_per_annum$/i, ' (per annum)')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function buildBenefitsBulletList(details: ApiBenefitsDetails): string[] {
  const list: string[] = [];

  if (details.summary) {
    list.push(details.summary);
  }

  if (details.items?.length) {
    for (const item of details.items) {
      if (!list.includes(item)) list.push(item);
    }
  }

  if (details.amountsInr) {
    for (const [k, amount] of Object.entries(details.amountsInr)) {
      list.push(`${formatAmountKeyLabel(k)}: ₹${amount.toLocaleString('en-IN')}`);
    }
  } else if (typeof details.amountPerAnnumInr === 'number') {
    list.push(`Scholarship / Benefit Amount: ₹${details.amountPerAnnumInr.toLocaleString('en-IN')} per annum`);
  }

  if (details.coveredExpenses?.length) {
    list.push(`Covered Expenses: ${details.coveredExpenses.join(', ')}`);
  }

  if (details.annualSlots !== undefined) {
    const slotText =
      typeof details.annualSlots === 'number'
        ? `${details.annualSlots.toLocaleString('en-IN')} annual slots`
        : String(details.annualSlots);
    list.push(`Annual Allocation: ${slotText}`);
  }

  if (details.disbursementMode) {
    list.push(`Disbursement Mode: ${details.disbursementMode}`);
  }

  if (details.helpline?.length) {
    list.push(`Official Helpline: ${details.helpline.join(', ')}`);
  }

  return list;
}

function inferAllowedGenders(title: string, eligibility: ApiEligibilityDetails): Array<'Male' | 'Female' | 'Other' | 'All'> {
  const text = `${title} ${eligibility.summary || ''} ${(eligibility.criteria || []).join(' ')}`.toLowerCase();
  if (
    text.includes('for girl students') ||
    text.includes('girl candidate') ||
    text.includes('girl students') ||
    text.includes('women only')
  ) {
    return ['Female'];
  }
  return ['All'];
}

function resolveLevelAndState(opp: Pick<ApiOpportunity, 'state_scope' | 'state'>): {
  level: 'Central' | 'State';
  state: string;
} {
  const scope = (opp.state_scope || '').trim().toLowerCase();
  const rawState = (opp.state || '').trim();
  const isNational =
    scope === 'national' ||
    scope === 'central' ||
    rawState.toLowerCase() === 'all india' ||
    rawState === '';

  return {
    level: isNational ? 'Central' : 'State',
    state: rawState || 'All India',
  };
}

export function resolveVerificationDisplay(opp: Pick<ApiOpportunity, 'is_verified' | 'is_pending' | 'verification_status'>): {
  verifiedSource: boolean;
  verificationLabel: 'Verified Official Portal' | 'Auto-discovered — Verification Pending' | 'Demonstration Sample';
} {
  const statusNorm = String(opp.verification_status ?? '').trim().toLowerCase();
  if (opp.is_verified || statusNorm === 'verified') {
    return {
      verifiedSource: true,
      verificationLabel: 'Verified Official Portal',
    };
  }
  if (opp.is_pending || statusNorm === 'pending') {
    return {
      verifiedSource: false,
      verificationLabel: 'Auto-discovered — Verification Pending',
    };
  }
  return {
    verifiedSource: false,
    verificationLabel: 'Demonstration Sample',
  };
}

export function resolveOriginalSourceUrl(
  opp: Pick<ApiOpportunity, 'original_source_url' | 'eligibility' | 'benefits' | 'source' | 'application_url'>,
): string | undefined {
  if (typeof opp.original_source_url === 'string' && /^https?:\/\//i.test(opp.original_source_url)) {
    return opp.original_source_url;
  }
  const eligMeta = asRecord(asRecord(opp.eligibility)?._sourceMeta);
  const eligSourceUrl = asOptionalString(eligMeta?.sourceUrl);
  if (eligSourceUrl && /^https?:\/\//i.test(eligSourceUrl)) return eligSourceUrl;
  const benMeta = asRecord(asRecord(opp.benefits)?._sourceMeta);
  const benSourceUrl = asOptionalString(benMeta?.sourceUrl);
  if (benSourceUrl && /^https?:\/\//i.test(benSourceUrl)) return benSourceUrl;
  if (opp.source?.website_url && /^https?:\/\//i.test(opp.source.website_url)) {
    return opp.source.website_url;
  }
  if (opp.application_url && /^https?:\/\//i.test(opp.application_url)) {
    return opp.application_url;
  }
  return undefined;
}

export function mapOpportunityToScheme(opp: ApiOpportunity): Scheme {
  const apiEligibility = extractEligibilityDetails(opp.eligibility);
  const apiBenefits = extractBenefitsDetails(opp.benefits);
  const { level, state } = resolveLevelAndState(opp);
  const benefitsList = buildBenefitsBulletList(apiBenefits).map((item) => decodeHtmlEntities(item));
  const deadline = opp.application_deadline || 'Ongoing';
  const daysLeft = getDaysRemaining(deadline);

  const rawStatusLower = String(opp.status || '').trim().toLowerCase();
  const lifecycleStatus: Scheme['lifecycleStatus'] =
    rawStatusLower === 'discontinued'
      ? 'discontinued'
      : rawStatusLower === 'expired' || (daysLeft !== null && daysLeft < 0)
        ? 'expired'
        : rawStatusLower === 'inactive' || rawStatusLower === 'archived'
          ? 'inactive'
          : 'active';

  const applicationStatus: Scheme['applicationStatus'] =
    lifecycleStatus === 'discontinued'
      ? 'Discontinued'
      : lifecycleStatus === 'expired'
        ? 'Expired'
        : lifecycleStatus === 'inactive'
          ? 'Inactive'
          : daysLeft !== null && daysLeft >= 0 && daysLeft <= 25
            ? 'Closing Soon'
            : 'Open';

  const verification = resolveVerificationDisplay(opp);
  const originalSourceUrl = resolveOriginalSourceUrl(opp);

  const cleanTitle = decodeHtmlEntities(opp.title) || opp.title;
  const cleanDescription = opp.description ? decodeHtmlEntities(opp.description) : '';
  const cleanDepartment = opp.department
    ? decodeHtmlEntities(opp.department)
    : opp.source?.name || 'Government Portal';

  const eligibilitySummaryRaw =
    apiEligibility.summary ||
    apiEligibility.criteria?.[0] ||
    apiEligibility.educationRequirement ||
    cleanDescription ||
    'Refer to official government portal for full eligibility criteria.';
  const eligibilitySummary = decodeHtmlEntities(eligibilitySummaryRaw);

  const lastUpdatedRaw = opp.last_verified_at || opp.updated_at || opp.created_at || '';
  const lastUpdated = lastUpdatedRaw ? lastUpdatedRaw.slice(0, 10) : '';
  const discoveredAt = opp.created_at ? opp.created_at.slice(0, 10) : undefined;

  const classifiedTopic = classifyCatalogTopicalCategory(
    `${cleanTitle} ${cleanDescription} ${cleanDepartment}`,
    apiEligibility.topicalCategory ? normalizeTopicalCategory(apiEligibility.topicalCategory) : undefined,
  );
  const resolvedCategory = apiEligibility.topicalCategory
    ? normalizeTopicalCategory(apiEligibility.topicalCategory)
    : classifiedTopic.topicalCategory;
  const resolvedSubcategory = apiEligibility.subcategory || classifiedTopic.agricultureSubcategory || undefined;
  const resolvedBeneficiaries =
    apiEligibility.beneficiaryGroups && apiEligibility.beneficiaryGroups.length > 0
      ? apiEligibility.beneficiaryGroups
      : extractBeneficiaryGroups(`${cleanTitle} ${cleanDescription} ${eligibilitySummary}`);

  return {
    id: opp.id,
    title: cleanTitle,
    category: resolvedCategory,
    subcategory: resolvedSubcategory,
    beneficiaryGroups: resolvedBeneficiaries,
    canonicalSlug: apiEligibility.canonicalSlug,
    aliases: apiEligibility.aliases,
    department: cleanDepartment,
    level,
    state,
    description: cleanDescription,
    benefits:
      benefitsList.length > 0
        ? benefitsList
        : [cleanDescription || 'Refer to official government portal'],
    eligibilitySummary,
    eligibilityRules: {
      maxIncome: apiEligibility.incomeLimitInr,
      allowedGenders: inferAllowedGenders(cleanTitle, apiEligibility),
      states: [state],
    },
    requiredDocuments: [],
    applicationSteps: [],
    faqs: [],
    deadline,
    applicationStatus,
    lifecycleStatus,
    officialWebsite: opp.application_url || originalSourceUrl || '#',
    isDemoSample: false,
    verificationLabel: verification.verificationLabel,
    verifiedSource: verification.verifiedSource,
    isPublished: opp.is_active,
    sourceFeed: opp.source?.name,
    discoveredAt,
    lastUpdated,
    sourceName: opp.source?.name,
    sourceUrl: originalSourceUrl,
    sourceLastCheckedAt: opp.source?.last_checked_at || undefined,
    lastVerifiedAt: opp.last_verified_at || undefined,
    apiEligibility,
    apiBenefits,
    fromApi: true,
    matchedKeywordGroups: apiEligibility.matchedKeywordGroups,
    matchedKeywords: apiEligibility.matchedKeywords,
    relevanceScore: apiEligibility.relevanceScore,
    priorityScore: apiEligibility.priorityScore,
    priorityTier: apiEligibility.priorityTier,
  };
}

export function isEmploymentPortalOpportunity(opp: ApiOpportunity): boolean {
  if ((opp.category || '').trim().toLowerCase() !== 'job') {
    return false;
  }

  const eligibilityRec = asRecord(opp.eligibility);
  const benefitsRec = asRecord(opp.benefits);

  if (eligibilityRec?.opportunity_type === 'portal' || benefitsRec?.opportunity_type === 'portal') {
    return true;
  }

  const hasSingleVacancyFields = Boolean(
    eligibilityRec?.vacancies !== undefined ||
      eligibilityRec?.age_limit !== undefined ||
      benefitsRec?.salary !== undefined ||
      benefitsRec?.pay_level !== undefined ||
      opp.application_deadline !== null,
  );

  if (hasSingleVacancyFields) {
    return false;
  }

  const titleAndDesc = `${opp.title} ${opp.description || ''}`.toLowerCase();
  return (
    opp.application_deadline === null &&
    (opp.source?.source_type === 'official_portal' ||
      /portal|employment exchange|career service|employment services/.test(titleAndDesc))
  );
}

export function mapOpportunityToPortal(opp: ApiOpportunity): EmploymentPortal {
  const apiEligibility = extractEligibilityDetails(opp.eligibility);
  const apiBenefits = extractBenefitsDetails(opp.benefits);
  const { level, state } = resolveLevelAndState(opp);
  const verification = resolveVerificationDisplay(opp);
  const originalSourceUrl = resolveOriginalSourceUrl(opp);

  return {
    id: opp.id,
    title: opp.title,
    description: opp.description || '',
    department: opp.department || opp.source?.name || 'Ministry of Labour & Employment',
    topicalCategory: apiEligibility.topicalCategory || 'Employment',
    level,
    state,
    stateScope: opp.state_scope || 'national',
    benefitsSummary: apiBenefits.summary || '',
    services: apiBenefits.items || [],
    disbursementMode: apiBenefits.disbursementMode,
    eligibilitySummary:
      apiEligibility.summary || 'Open to eligible jobseekers through official portal registration.',
    eligibilityCriteria: apiEligibility.criteria || [],
    registrationFeeInr: apiEligibility.registrationFeeInr,
    applicationUrl: opp.application_url || originalSourceUrl || '#',
    sourceName: opp.source?.name,
    sourceUrl: originalSourceUrl,
    sourceLastCheckedAt: opp.source?.last_checked_at || undefined,
    lastVerifiedAt: opp.last_verified_at || undefined,
    verifiedSource: verification.verifiedSource,
    verificationLabel: verification.verificationLabel,
  };
}

function normalizeJobCategory(raw: unknown): JobCategory {
  const text = String(raw || '').toLowerCase();
  if (text.includes('upsc')) return 'UPSC';
  if (text.includes('ssc')) return 'SSC';
  if (text.includes('bank')) return 'Banking';
  if (text.includes('rail') || text.includes('rrb')) return 'Railway';
  if (text.includes('defen') || text.includes('army') || text.includes('navy') || text.includes('air force')) return 'Defence';
  if (text.includes('police')) return 'Police';
  if (text.includes('teach')) return 'Teaching';
  if (text.includes('psu')) return 'PSU';
  if (text.includes('apprentice') || text.includes('naps')) return 'Apprenticeships';
  return 'State Government';
}

export function mapOpportunityToJob(opp: ApiOpportunity): GovJob {
  const eligibilityRec = asRecord(opp.eligibility) || {};
  const benefitsRec = asRecord(opp.benefits) || {};
  const apiEligibility = extractEligibilityDetails(opp.eligibility);
  const apiBenefits = extractBenefitsDetails(opp.benefits);
  const { level, state } = resolveLevelAndState(opp);

  const sectorHint = eligibilityRec.sector ?? eligibilityRec.job_category ?? opp.title;
  const rawQual =
    asOptionalString(eligibilityRec.education_requirement) ||
    apiEligibility.summary ||
    'Refer official notification';

  const qualLower = rawQual.toLowerCase();
  let minQualificationLevel: GovJob['minQualificationLevel'] = 'Graduate';
  if (qualLower.includes('10th') || qualLower.includes('matric')) minQualificationLevel = '10th';
  else if (qualLower.includes('12th') || qualLower.includes('10+2')) minQualificationLevel = '12th';
  else if (qualLower.includes('diploma') || qualLower.includes('iti')) minQualificationLevel = 'Diploma';
  else if (qualLower.includes('postgraduate') || qualLower.includes('master')) minQualificationLevel = 'Postgraduate';

  const vacancies =
    typeof eligibilityRec.vacancies === 'number' || typeof eligibilityRec.vacancies === 'string'
      ? eligibilityRec.vacancies
      : typeof benefitsRec.vacancies === 'number' || typeof benefitsRec.vacancies === 'string'
        ? benefitsRec.vacancies
        : 'Refer official notice';

  const ageLimit = asOptionalString(eligibilityRec.age_limit) || 'Refer official notice';
  const salaryInfo =
    asOptionalString(benefitsRec.salary) ||
    asOptionalString(benefitsRec.pay_level) ||
    apiBenefits.summary ||
    'Refer official notice';

  const openingDate =
    asOptionalString(eligibilityRec.opening_date) ||
    (opp.created_at ? opp.created_at.slice(0, 10) : 'Refer notice');

  const verification = resolveVerificationDisplay(opp);
  const originalSourceUrl = resolveOriginalSourceUrl(opp);
  const lastUpdatedRaw = opp.last_verified_at || opp.updated_at || opp.created_at || '';
  const lastUpdated = lastUpdatedRaw ? lastUpdatedRaw.slice(0, 10) : undefined;

  return {
    id: opp.id,
    title: opp.title,
    organization: opp.department || opp.source?.name || 'Government Authority',
    category: normalizeJobCategory(sectorHint),
    level,
    state,
    vacancies,
    qualification: rawQual,
    minQualificationLevel,
    ageLimit,
    salaryInfo,
    openingDate,
    closingDate: opp.application_deadline || 'Ongoing',
    applicationFee:
      typeof apiEligibility.registrationFeeInr === 'number'
        ? apiEligibility.registrationFeeInr === 0
          ? 'Free (₹0)'
          : `₹${apiEligibility.registrationFeeInr.toLocaleString('en-IN')}`
        : 'Refer official notice',
    officialNotificationUrl: originalSourceUrl || opp.application_url || '#',
    applyUrl: opp.application_url || originalSourceUrl || '#',
    selectionProcess: asStringArray(eligibilityRec.selection_process),
    description: opp.description || '',
    isDemoSample: false,
    verificationLabel: verification.verificationLabel,
    verifiedSource: verification.verifiedSource,
    sourceName: opp.source?.name,
    sourceUrl: originalSourceUrl,
    lastUpdated,
    lastVerifiedAt: opp.last_verified_at || undefined,
  };
}
