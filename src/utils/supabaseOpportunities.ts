export type SupportedProfileLanguage = 'en' | 'hi' | 'kn';

export interface SupabaseSourceRow {
  id: string;
  name: string;
  website_url: string | null;
  source_type: string | null;
  is_active: boolean | null;
  last_checked_at: string | null;
  created_at: string | null;
}

export interface SupabaseOpportunityRow {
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
  last_verified_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  sources?: SupabaseSourceRow | SupabaseSourceRow[] | null;
}

export interface SupabaseProfileRow {
  id: string;
  full_name: string | null;
  state: string | null;
  district: string | null;
  preferred_language: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface SupabaseSavedOpportunityRow {
  id: string;
  user_id: string;
  opportunity_id: string;
  saved_at: string | null;
  opportunities?: SupabaseOpportunityRow | SupabaseOpportunityRow[] | null;
}

export type VerificationStatusFilter = 'all' | 'verified' | 'pending';

export type OpportunityStatusFilter = 'active' | 'all' | 'expired' | 'inactive' | 'discontinued';

export interface OpportunityQueryFilters {
  category?: string;
  topicalCategory?: string;
  subcategory?: string;
  beneficiaryGroup?: string;
  state?: string;
  district?: string;
  stateScope?: string;
  includeNational: boolean;
  includeSources: boolean;
  includeExpired: boolean;
  status: OpportunityStatusFilter;
  verificationStatus: VerificationStatusFilter;
  q?: string;
  limit: number;
  offset: number;
}

export interface FormattedSource {
  id: string;
  name: string;
  website_url: string | null;
  source_type: string | null;
  is_active: boolean | null;
  last_checked_at: string | null;
}

export interface FormattedOpportunity {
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
  is_pending: boolean;
  is_active: boolean;
  original_source_url: string | null;
  last_verified_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  source: FormattedSource | null;
}

export interface ProfileUpdatePayload {
  full_name?: string;
  state?: string;
  district?: string | null;
  preferred_language?: SupportedProfileLanguage;
}

const VALID_LANGUAGES = new Set<SupportedProfileLanguage>(['en', 'hi', 'kn']);
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
};

export function decodeHtmlEntities(raw: string | null | undefined): string {
  if (typeof raw !== 'string' || !raw) return '';
  return raw
    .replace(/&#(\d{1,6});/g, (_full, codeStr: string) => {
      const code = Number(codeStr);
      if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    })
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_full, hexStr: string) => {
      const code = Number.parseInt(hexStr, 16);
      if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => {
      const replacement = NAMED_HTML_ENTITIES[name.toLowerCase()];
      return replacement !== undefined ? replacement : full;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizePostgrestSearchTerm(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[(),*\\;"'%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

export function isValidIdentifier(raw: unknown): raw is string {
  return typeof raw === 'string' && SAFE_ID_PATTERN.test(raw.trim());
}

export function isUuid(raw: unknown): raw is string {
  return typeof raw === 'string' && UUID_PATTERN.test(raw.trim());
}

export function isOpportunityVerified(row: Pick<SupabaseOpportunityRow, 'verification_status'>): boolean {
  return String(row.verification_status ?? '')
    .trim()
    .toLowerCase() === 'verified';
}

export function isOpportunityPending(row: Pick<SupabaseOpportunityRow, 'verification_status'>): boolean {
  return String(row.verification_status ?? '')
    .trim()
    .toLowerCase() === 'pending';
}

export function isOpportunityActive(row: Pick<SupabaseOpportunityRow, 'status'>): boolean {
  return String(row.status ?? '')
    .trim()
    .toLowerCase() === 'active';
}

function readSourceMetaUrl(container: unknown): string | null {
  if (!container || typeof container !== 'object' || Array.isArray(container)) return null;
  const meta = (container as Record<string, unknown>)._sourceMeta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  return sanitizeHttpUrl((meta as Record<string, unknown>).sourceUrl);
}

export function extractOriginalSourceUrl(row: Pick<SupabaseOpportunityRow, 'eligibility' | 'benefits' | 'sources' | 'application_url'>): string | null {
  const fromElig = readSourceMetaUrl(row.eligibility);
  if (fromElig) return fromElig;
  const fromBenefits = readSourceMetaUrl(row.benefits);
  if (fromBenefits) return fromBenefits;
  const formattedSource = formatSourceRecord(row.sources);
  if (formattedSource?.website_url) return formattedSource.website_url;
  return sanitizeHttpUrl(row.application_url);
}

function normalizeFilterString(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'all') return undefined;
  return trimmed.slice(0, maxLen);
}

export function normalizeVerificationStatusFilter(raw: unknown): VerificationStatusFilter {
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (normalized === 'verified') return 'verified';
  if (normalized === 'pending' || normalized === 'auto-discovered' || normalized === 'autodiscovered') {
    return 'pending';
  }
  return 'all';
}

export function parseOpportunityQueryParams(query: Record<string, unknown>): OpportunityQueryFilters {
  const category = normalizeFilterString(query.category, 80);
  const topicalCategory = normalizeFilterString(query.topical_category ?? query.topicalCategory, 80);
  const subcategory = normalizeFilterString(query.subcategory, 100);
  const beneficiaryGroup = normalizeFilterString(
    query.beneficiary_group ?? query.beneficiaryGroup,
    80,
  );
  const state = normalizeFilterString(query.state, 80);
  const district = normalizeFilterString(query.district, 100);
  const stateScope = normalizeFilterString(query.state_scope ?? query.stateScope, 40);
  const verificationStatus = normalizeVerificationStatusFilter(
    query.verification_status ?? query.verificationStatus,
  );
  const q = sanitizePostgrestSearchTerm(query.q ?? query.search);

  const includeNationalRaw = String(query.include_national ?? query.includeNational ?? '')
    .trim()
    .toLowerCase();
  const includeNational = includeNationalRaw === 'true' || includeNationalRaw === '1';

  const includeSourcesRaw = String(query.include_sources ?? query.includeSources ?? '')
    .trim()
    .toLowerCase();
  const includeSources = includeSourcesRaw !== 'false' && includeSourcesRaw !== '0';

  const includeExpiredRaw = String(query.include_expired ?? query.includeExpired ?? '')
    .trim()
    .toLowerCase();
  const includeExpired = includeExpiredRaw === 'true' || includeExpiredRaw === '1';

  const statusRaw = String(query.status ?? '').trim().toLowerCase();
  let status: OpportunityStatusFilter = 'active';
  if (statusRaw === 'all') status = 'all';
  else if (statusRaw === 'expired') status = 'expired';
  else if (statusRaw === 'inactive' || statusRaw === 'archived') status = 'inactive';
  else if (statusRaw === 'discontinued') status = 'discontinued';
  else if (includeExpired) status = 'all';

  const parsedLimit = Number(query.limit);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(100, Math.max(1, Math.floor(parsedLimit)))
    : 50;

  const parsedOffset = Number(query.offset);
  const offset = Number.isFinite(parsedOffset)
    ? Math.min(50000, Math.max(0, Math.floor(parsedOffset)))
    : 0;

  return {
    category,
    topicalCategory,
    subcategory,
    beneficiaryGroup,
    state,
    district,
    stateScope,
    includeNational,
    includeSources,
    includeExpired: includeExpired || status !== 'active',
    status,
    verificationStatus,
    q: q || undefined,
    limit,
    offset,
  };
}

export function formatSourceRecord(rawSource: SupabaseSourceRow | SupabaseSourceRow[] | null | undefined): FormattedSource | null {
  const src = Array.isArray(rawSource) ? rawSource[0] : rawSource;
  if (!src || !src.id) return null;

  return {
    id: src.id,
    name: src.name,
    website_url: sanitizeHttpUrl(src.website_url),
    source_type: src.source_type ?? null,
    is_active: typeof src.is_active === 'boolean' ? src.is_active : null,
    last_checked_at: src.last_checked_at ?? null,
  };
}

export function formatOpportunityRecord(row: SupabaseOpportunityRow): FormattedOpportunity {
  const formattedSource = formatSourceRecord(row.sources);
  return {
    id: row.id,
    category: row.category,
    title: decodeHtmlEntities(row.title) || row.title,
    description: row.description ? decodeHtmlEntities(row.description) : null,
    department: row.department ? decodeHtmlEntities(row.department) : null,
    state_scope: row.state_scope ?? null,
    state: row.state ?? null,
    district: row.district ?? null,
    eligibility: row.eligibility ?? null,
    benefits: row.benefits ?? null,
    application_url: sanitizeHttpUrl(row.application_url),
    application_deadline: row.application_deadline ?? null,
    source_id: row.source_id ?? null,
    // Preserve exact DB verification_status; never coerce unverified/pending/null to verified
    verification_status: row.verification_status ?? null,
    status: row.status ?? null,
    is_verified: isOpportunityVerified(row),
    is_pending: isOpportunityPending(row),
    is_active: isOpportunityActive(row),
    original_source_url: extractOriginalSourceUrl(row),
    last_verified_at: row.last_verified_at ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    source: formattedSource,
  };
}

export function validateSupabaseProfileUpdate(body: unknown): {
  valid: boolean;
  error?: string;
  updates: ProfileUpdatePayload;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Request body must be a JSON object.', updates: {} };
  }

  const record = body as Record<string, unknown>;
  const updates: ProfileUpdatePayload = {};

  if ('full_name' in record) {
    if (typeof record.full_name !== 'string') {
      return { valid: false, error: 'full_name must be a string.', updates: {} };
    }
    const trimmed = record.full_name.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      return { valid: false, error: 'full_name must be between 2 and 120 characters.', updates: {} };
    }
    updates.full_name = trimmed;
  }

  if ('state' in record) {
    if (typeof record.state !== 'string') {
      return { valid: false, error: 'state must be a string.', updates: {} };
    }
    const trimmed = record.state.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      return { valid: false, error: 'state must be between 2 and 80 characters.', updates: {} };
    }
    updates.state = trimmed;
  }

  if ('district' in record) {
    if (record.district === null) {
      updates.district = null;
    } else if (typeof record.district === 'string') {
      const trimmed = record.district.trim();
      if (trimmed.length > 100) {
        return { valid: false, error: 'district must be 100 characters or fewer.', updates: {} };
      }
      updates.district = trimmed || null;
    } else {
      return { valid: false, error: 'district must be a string or null.', updates: {} };
    }
  }

  if ('preferred_language' in record) {
    if (typeof record.preferred_language !== 'string') {
      return { valid: false, error: 'preferred_language must be one of: en, hi, kn.', updates: {} };
    }
    const lang = record.preferred_language.trim().toLowerCase() as SupportedProfileLanguage;
    if (!VALID_LANGUAGES.has(lang)) {
      return { valid: false, error: 'preferred_language must be one of: en, hi, kn.', updates: {} };
    }
    updates.preferred_language = lang;
  }

  if (Object.keys(updates).length === 0) {
    return {
      valid: false,
      error: 'Provide at least one profile field to update: full_name, state, district, or preferred_language.',
      updates: {},
    };
  }

  return { valid: true, updates };
}

export function validateSavedOpportunityPayload(body: unknown): {
  valid: boolean;
  error?: string;
  opportunityId?: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }
  const rawId = (body as Record<string, unknown>).opportunity_id;
  if (!isValidIdentifier(rawId)) {
    return { valid: false, error: 'A valid opportunity_id is required.' };
  }
  return { valid: true, opportunityId: rawId.trim() };
}

export function classifySupabaseError(err: unknown): {
  status: number;
  code: string;
  message: string;
  rlsOrSchemaHint?: string;
} {
  const pgErr = (err && typeof err === 'object' ? err : {}) as {
    code?: string;
    message?: string;
    details?: string;
  };
  const code = String(pgErr.code || 'SUPABASE_ERROR');
  const rawMsg = String(pgErr.message || 'Database operation failed.');

  const lowerMsg = rawMsg.toLowerCase();
  if (lowerMsg.includes('permission denied')) {
    return {
      status: 403,
      code,
      message: rawMsg.slice(0, 200),
      rlsOrSchemaHint:
        'Check PostgreSQL GRANT privileges (USAGE on schema public and SELECT/INSERT/UPDATE/DELETE on the table) for anon/authenticated roles.',
    };
  }
  if (code === '42501' || lowerMsg.includes('row-level security')) {
    return {
      status: 403,
      code,
      message: rawMsg.includes('row-level security')
        ? rawMsg.slice(0, 200)
        : 'Operation blocked by Supabase Row Level Security policy.',
      rlsOrSchemaHint: 'Verify that an authenticated or public RLS policy exists for this operation on the table.',
    };
  }
  if (code === '23503') {
    return {
      status: 400,
      code,
      message: 'Referenced record does not exist (foreign key constraint).',
      rlsOrSchemaHint: 'Check foreign-key references (e.g., profiles.id -> auth.users.id or opportunity_id -> opportunities.id).',
    };
  }
  if (code === '23505') {
    return {
      status: 409,
      code,
      message: 'Record already exists.',
    };
  }
  if (code === '22P02') {
    return {
      status: 400,
      code,
      message: 'Invalid identifier format.',
    };
  }
  if (code === 'PGRST204' || code === '42703') {
    return {
      status: 500,
      code,
      message: 'Database column mismatch detected against expected Supabase schema.',
    };
  }

  return {
    status: 502,
    code,
    message: rawMsg.slice(0, 200),
  };
}
