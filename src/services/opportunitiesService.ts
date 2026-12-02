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
import { getDaysRemaining } from '../utils/filterUtils';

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
  is_active: boolean;
  last_verified_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  source: ApiSource | null;
}

export interface OpportunitiesQueryParams {
  category?: 'scheme' | 'job' | string;
  state?: string;
  district?: string;
  state_scope?: string;
  include_national?: boolean;
  include_sources?: boolean;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface OpportunitiesListResponse {
  ok: boolean;
  opportunities: ApiOpportunity[];
  count: number;
  limit: number;
  offset: number;
  filters?: Record<string, unknown>;
  error?: string;
}

export interface OpportunityDetailResponse {
  ok: boolean;
  opportunity?: ApiOpportunity;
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
  if (params?.q && params.q.trim()) {
    searchParams.set('q', params.q.trim());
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

  return {
    summary: asOptionalString(obj.summary),
    topicalCategory: asOptionalString(obj.topical_category),
    criteria: asStringArray(obj.criteria),
    exclusions: asStringArray(obj.exclusions),
    reservation: asOptionalString(obj.reservation),
    renewalCriteria: asOptionalString(obj.renewal_criteria),
    educationRequirement: asOptionalString(obj.education_requirement),
    incomeLimitInr: asOptionalNumber(obj.income_limit_inr),
    registrationFeeInr: asOptionalNumber(obj.registration_fee_inr),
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

export function mapOpportunityToScheme(opp: ApiOpportunity): Scheme {
  const apiEligibility = extractEligibilityDetails(opp.eligibility);
  const apiBenefits = extractBenefitsDetails(opp.benefits);
  const { level, state } = resolveLevelAndState(opp);
  const benefitsList = buildBenefitsBulletList(apiBenefits);
  const deadline = opp.application_deadline || 'Ongoing';
  const daysLeft = getDaysRemaining(deadline);
  const applicationStatus: Scheme['applicationStatus'] =
    daysLeft !== null && daysLeft >= 0 && daysLeft <= 25 ? 'Closing Soon' : 'Open';

  const eligibilitySummary =
    apiEligibility.summary ||
    apiEligibility.criteria?.[0] ||
    apiEligibility.educationRequirement ||
    opp.description ||
    'Refer to official government portal for full eligibility criteria.';

  const lastUpdatedRaw = opp.last_verified_at || opp.updated_at || opp.created_at || '';
  const lastUpdated = lastUpdatedRaw ? lastUpdatedRaw.slice(0, 10) : '';

  return {
    id: opp.id,
    title: opp.title,
    category: normalizeTopicalCategory(apiEligibility.topicalCategory),
    department: opp.department || opp.source?.name || 'Government Portal',
    level,
    state,
    description: opp.description || '',
    benefits: benefitsList.length > 0 ? benefitsList : [opp.description || 'Refer to official government portal'],
    eligibilitySummary,
    eligibilityRules: {
      maxIncome: apiEligibility.incomeLimitInr,
      allowedGenders: inferAllowedGenders(opp.title, apiEligibility),
      states: [state],
    },
    requiredDocuments: [],
    applicationSteps: [],
    faqs: [],
    deadline,
    applicationStatus,
    officialWebsite: opp.application_url || opp.source?.website_url || '#',
    isDemoSample: false,
    verificationLabel: opp.is_verified ? 'Verified Official Portal' : 'Demonstration Sample',
    verifiedSource: opp.is_verified,
    isPublished: opp.is_active,
    sourceFeed: opp.source?.name,
    lastUpdated,
    sourceName: opp.source?.name,
    sourceUrl: opp.source?.website_url || undefined,
    sourceLastCheckedAt: opp.source?.last_checked_at || undefined,
    lastVerifiedAt: opp.last_verified_at || undefined,
    apiEligibility,
    apiBenefits,
    fromApi: true,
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
    applicationUrl: opp.application_url || opp.source?.website_url || '#',
    sourceName: opp.source?.name,
    sourceUrl: opp.source?.website_url || undefined,
    sourceLastCheckedAt: opp.source?.last_checked_at || undefined,
    lastVerifiedAt: opp.last_verified_at || undefined,
    verifiedSource: opp.is_verified,
    verificationLabel: opp.is_verified ? 'Verified Official Portal' : 'Demonstration Sample',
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
    officialNotificationUrl: opp.source?.website_url || opp.application_url || '#',
    applyUrl: opp.application_url || opp.source?.website_url || '#',
    selectionProcess: asStringArray(eligibilityRec.selection_process),
    description: opp.description || '',
    isDemoSample: false,
    verificationLabel: opp.is_verified ? 'Verified Official Portal' : 'Demonstration Sample',
    verifiedSource: opp.is_verified,
  };
}
