import type { SchemeCategory } from '../types/index.ts';
import { sanitizeSchemeCategory, VALID_SCHEME_CATEGORIES } from './schemeSync.ts';
import type { FormattedOpportunity } from './supabaseOpportunities.ts';

export type KeywordPriorityTier = 'high' | 'medium' | 'standard';

export interface KeywordCategoryConfig {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  priorityWeight: number;
  opportunityCategory: 'scheme' | 'job';
  topicalCategory: SchemeCategory;
  keywords: string[];
  synonyms: string[];
}

export interface KeywordDiscoveryConfig {
  version: number;
  updatedAt: string;
  updatedBy?: string;
  minRelevanceScore: number;
  genericBlocklist: string[];
  groups: KeywordCategoryConfig[];
}

export interface KeywordGroupMatchDetail {
  groupId: string;
  groupLabel: string;
  rawScore: number;
  weightedScore: number;
  priorityWeight: number;
  opportunityCategory: 'scheme' | 'job';
  topicalCategory: SchemeCategory;
  matchedKeywords: string[];
  matchedSynonyms: string[];
  titleHitCount: number;
}

export interface KeywordEvaluationResult {
  matched: boolean;
  relevanceScore: number;
  priorityScore: number;
  priorityTier: KeywordPriorityTier;
  matchedGroups: KeywordGroupMatchDetail[];
  matchedGroupIds: string[];
  matchedGroupLabels: string[];
  matchedKeywords: string[];
  primaryGroupId: string | null;
  primaryGroupLabel: string | null;
  recommendedCategory: 'scheme' | 'job';
  recommendedTopicalCategory: SchemeCategory;
  isEmploymentPortal: boolean;
}

export const DEFAULT_GENERIC_WORD_BLOCKLIST: readonly string[] = [
  'scheme',
  'schemes',
  'program',
  'programs',
  'programme',
  'programmes',
  'assistance',
  'training',
  'support',
  'grant',
  'grants',
  'employment',
  'job',
  'jobs',
  'welfare',
  'mission',
  'yojana',
  'abhiyan',
  'abhiyaan',
  'portal',
  'initiative',
  'benefit',
  'benefits',
];

export const DEFAULT_KEYWORD_GROUPS: readonly KeywordCategoryConfig[] = [
  {
    id: 'education',
    label: 'Education',
    description: 'Scholarships, fellowships, student stipends, tuition waivers, and education grants.',
    enabled: true,
    priorityWeight: 1.5,
    opportunityCategory: 'scheme',
    topicalCategory: 'Education',
    keywords: [
      'scholarship',
      'scholarship programs',
      'fellowship',
      'student financial assistance',
      'stipend',
      'tuition reimbursement',
      'education grant',
    ],
    synonyms: [
      'post-matric scholarship',
      'pre-matric scholarship',
      'merit scholarship',
      'merit-cum-means',
      'research fellowship',
      'doctoral fellowship',
      'student stipend',
      'tuition waiver',
      'fee reimbursement',
      'academic grant',
      'education loan subsidy',
      'vidyalaxmi',
      'vidya lakshmi',
      'national scholarship portal',
      'nsp scholarship',
      'student aid',
      'higher education scholarship',
    ],
  },
  {
    id: 'training',
    label: 'Training',
    description: 'Free training, skill development, vocational programs, apprenticeships, and internships.',
    enabled: true,
    priorityWeight: 1.4,
    opportunityCategory: 'scheme',
    topicalCategory: 'Skill Development',
    keywords: [
      'free training',
      'skill development',
      'vocational training',
      'technical training',
      'apprenticeship',
      'internship',
      'certification',
      'entrepreneurship training',
    ],
    synonyms: [
      'kaushal vikas',
      'pmkvy',
      'skill training',
      'industrial training',
      'iti training',
      'apprenticeship stipend',
      'naps',
      'pm internship',
      'paid internship',
      'skill certification',
      'capacity building',
      'upskilling program',
      'youth training program',
      'vishwakarma training',
    ],
  },
  {
    id: 'employment',
    label: 'Employment',
    description: 'Government recruitment notifications, vacancies, placements, and public sector jobs.',
    enabled: true,
    priorityWeight: 1.15,
    opportunityCategory: 'job',
    topicalCategory: 'Employment',
    keywords: [
      'government recruitment',
      'job vacancy',
      'employment assistance',
      'placement',
      'public sector jobs',
    ],
    synonyms: [
      'direct recruitment',
      'job vacancies',
      'recruitment notification',
      'walk-in interview',
      'rozgar mela',
      'national career service',
      'ncs portal',
      'employment exchange portal',
      'rojgar sangam',
      'apply online for post',
      'staff selection commission',
      'ssc cgl',
      'ssc chsl',
      'upsc',
      'ibps',
      'railway recruitment',
      'rrb recruitment',
      'psu recruitment',
      'constable recruitment',
      'sub-inspector',
      'probationary officer',
      'recruitment applications',
      'announces recruitment',
    ],
  },
  {
    id: 'financial_assistance',
    label: 'Financial Assistance',
    description: 'Subsidies, startup grants, government loan schemes, and self-employment credit support.',
    enabled: true,
    priorityWeight: 1.35,
    opportunityCategory: 'scheme',
    topicalCategory: 'Financial Assistance',
    keywords: [
      'subsidy',
      'startup grant',
      'government loan scheme',
      'self-employment assistance',
    ],
    synonyms: [
      'financial assistance',
      'credit guarantee',
      'interest subvention',
      'collateral-free loan',
      'mudra loan',
      'pm mudra',
      'pm svanidhi',
      'svanidhi',
      'seed fund',
      'capital subsidy',
      'direct benefit transfer',
      'dbt assistance',
      'jan dhan',
      'jan-dhan',
      'solar subsidy',
      'surya ghar',
      'micro-credit',
      'venture grant',
    ],
  },
  {
    id: 'social_welfare',
    label: 'Social Welfare',
    description: 'Pension, women empowerment, farmer aid, housing support, health insurance, and disability aid.',
    enabled: true,
    priorityWeight: 1.1,
    opportunityCategory: 'scheme',
    topicalCategory: 'Financial Assistance',
    keywords: [
      'pension',
      'women empowerment',
      'farmer assistance',
      'housing assistance',
      'health insurance',
      'disability assistance',
    ],
    synonyms: [
      'old age pension',
      'widow pension',
      'atal pension',
      'family pension',
      'mahila empowerment',
      'girl child welfare',
      'maternity benefit',
      'ladli bahin',
      'sukanya samriddhi',
      'kisan samman',
      'pm-kisan',
      'crop insurance',
      'fasal bima',
      'minimum support price',
      'pm awas',
      'awas yojana',
      'affordable housing',
      'ayushman bharat',
      'pm-jay',
      'medical insurance',
      'divyangjan',
      'disability pension',
      'udid card',
      'senior citizen welfare',
    ],
  },
];

const EMPLOYMENT_PORTAL_PHRASES = [
  'national career service',
  'ncs portal',
  'employment exchange portal',
  'career guidance portal',
  'jobseeker registration',
  'rojgar sangam portal',
  'rozgar mela portal',
  'official employment portal',
];

const RECRUITMENT_STRONG_CUES = [
  'government recruitment',
  'direct recruitment',
  'job vacancy',
  'job vacancies',
  'recruitment notification',
  'recruitment applications',
  'walk-in interview',
  'apply online for post',
  'staff selection commission',
  'union public service commission',
  'railway recruitment',
  'public sector jobs',
  'ssc cgl',
  'ssc chsl',
  'upsc',
  'ibps',
  'constable recruitment',
  'sub-inspector',
  'probationary officer',
];

export function createDefaultKeywordConfig(): KeywordDiscoveryConfig {
  return {
    version: 1,
    updatedAt: '2026-12-10T00:00:00.000Z',
    updatedBy: 'system-default',
    minRelevanceScore: 12,
    genericBlocklist: [...DEFAULT_GENERIC_WORD_BLOCKLIST],
    groups: DEFAULT_KEYWORD_GROUPS.map((g) => ({
      ...g,
      keywords: [...g.keywords],
      synonyms: [...g.synonyms],
    })),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePhrase(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

function isMultiWordPhrase(term: string): boolean {
  return term.includes(' ') || term.includes('-');
}

function isBlockedGenericSingleWord(term: string, blocklist: Set<string>): boolean {
  if (isMultiWordPhrase(term)) return false;
  return blocklist.has(term) || term.length < 3;
}

function containsTermWithBoundaries(haystack: string, term: string): boolean {
  if (!haystack || !term) return false;
  const escaped = escapeRegExp(term).replace(/\\[- ]/g, '[-\\s]+');
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return pattern.test(haystack);
}

export function evaluateTextAgainstKeywordConfig(
  input: {
    title: string;
    description?: string | null;
    sourceContent?: string | null;
    categories?: string[] | null;
  },
  config: KeywordDiscoveryConfig = createDefaultKeywordConfig(),
): KeywordEvaluationResult {
  const titleText = String(input.title || '').toLowerCase();
  const descAndCats = `${String(input.description || '')} ${(input.categories || []).join(' ')}`.toLowerCase();
  const sourceBody = String(input.sourceContent || '').toLowerCase();
  const fullText = `${titleText} ${descAndCats} ${sourceBody}`.trim();

  const blocklist = new Set(
    (config.genericBlocklist || DEFAULT_GENERIC_WORD_BLOCKLIST).map((w) => normalizePhrase(w)).filter(Boolean),
  );

  const matchedGroups: KeywordGroupMatchDetail[] = [];

  for (const group of config.groups) {
    if (!group.enabled) continue;

    let rawScore = 0;
    let titleHitCount = 0;
    const matchedKeywords: string[] = [];
    const matchedSynonyms: string[] = [];

    for (const rawKw of group.keywords) {
      const term = normalizePhrase(rawKw);
      if (!term || isBlockedGenericSingleWord(term, blocklist)) continue;

      const multi = isMultiWordPhrase(term);
      const inTitle = containsTermWithBoundaries(titleText, term);
      const inDesc = containsTermWithBoundaries(descAndCats, term);
      const inSource = !inDesc && containsTermWithBoundaries(sourceBody, term);

      if (inTitle || inDesc || inSource) {
        matchedKeywords.push(term);
        if (inTitle) {
          titleHitCount++;
          rawScore += multi ? 26 : 20;
        }
        if (inDesc) {
          rawScore += multi ? 16 : 12;
        } else if (inSource) {
          rawScore += multi ? 12 : 8;
        }
      }
    }

    for (const rawSyn of group.synonyms) {
      const term = normalizePhrase(rawSyn);
      if (!term || isBlockedGenericSingleWord(term, blocklist)) continue;
      if (matchedKeywords.includes(term)) continue;

      const multi = isMultiWordPhrase(term);
      const inTitle = containsTermWithBoundaries(titleText, term);
      const inDesc = containsTermWithBoundaries(descAndCats, term);
      const inSource = !inDesc && containsTermWithBoundaries(sourceBody, term);

      if (inTitle || inDesc || inSource) {
        matchedSynonyms.push(term);
        if (inTitle) {
          titleHitCount++;
          rawScore += multi ? 18 : 13;
        }
        if (inDesc) {
          rawScore += multi ? 12 : 8;
        } else if (inSource) {
          rawScore += multi ? 9 : 6;
        }
      }
    }

    const totalHits = matchedKeywords.length + matchedSynonyms.length;
    if (totalHits > 1) {
      rawScore += Math.min(16, (totalHits - 1) * 4);
    }

    if (rawScore > 0) {
      const clampedWeight = Math.max(0.5, Math.min(3.0, Number(group.priorityWeight) || 1));
      const weightedScore = Math.round(rawScore * clampedWeight);
      matchedGroups.push({
        groupId: group.id,
        groupLabel: group.label,
        rawScore,
        weightedScore,
        priorityWeight: clampedWeight,
        opportunityCategory: group.opportunityCategory,
        topicalCategory: group.topicalCategory,
        matchedKeywords,
        matchedSynonyms,
        titleHitCount,
      });
    }
  }

  matchedGroups.sort((a, b) => {
    if (b.weightedScore !== a.weightedScore) return b.weightedScore - a.weightedScore;
    if (b.titleHitCount !== a.titleHitCount) return b.titleHitCount - a.titleHitCount;
    return b.rawScore - a.rawScore;
  });

  const primary = matchedGroups[0] || null;
  const maxRaw = matchedGroups.reduce((acc, g) => Math.max(acc, g.rawScore), 0);
  const combinedRaw = matchedGroups.reduce((sum, g, idx) => sum + (idx === 0 ? g.rawScore : Math.round(g.rawScore * 0.4)), 0);
  const relevanceScore = Math.min(100, combinedRaw);
  const priorityScore = primary
    ? Math.min(
        150,
        primary.weightedScore +
          matchedGroups.slice(1).reduce((sum, g) => sum + Math.round(g.weightedScore * 0.35), 0),
      )
    : 0;

  const minScore = Math.max(6, Number(config.minRelevanceScore) || 12);
  const isPortal = EMPLOYMENT_PORTAL_PHRASES.some((p) => containsTermWithBoundaries(fullText, p));
  const matched = maxRaw >= minScore || isPortal;

  const priorityTier: KeywordPriorityTier =
    priorityScore >= 38 ||
    (priorityScore >= 24 && Boolean(primary && primary.priorityWeight >= 1.3))
      ? 'high'
      : priorityScore >= 20
        ? 'medium'
        : 'standard';

  const hasStrongRecruitmentCue = RECRUITMENT_STRONG_CUES.some((cue) =>
    containsTermWithBoundaries(fullText, cue),
  );

  let recommendedCategory: 'scheme' | 'job' = 'scheme';
  if (isPortal) {
    recommendedCategory = 'job';
  } else if (primary?.opportunityCategory === 'job') {
    recommendedCategory = 'job';
  } else if (hasStrongRecruitmentCue && !matchedGroups.some((g) => g.groupId === 'education' || g.groupId === 'financial_assistance')) {
    recommendedCategory = 'job';
  }

  let recommendedTopicalCategory: SchemeCategory = primary?.topicalCategory || 'Financial Assistance';
  if (recommendedCategory === 'job') {
    recommendedTopicalCategory = 'Employment';
  } else if (!primary || primary.groupId === 'social_welfare') {
    const inferred = sanitizeSchemeCategory(fullText);
    if (inferred !== 'Financial Assistance') {
      recommendedTopicalCategory = inferred;
    }
  }

  const allMatchedKeywords = Array.from(
    new Set(matchedGroups.flatMap((g) => [...g.matchedKeywords, ...g.matchedSynonyms])),
  ).slice(0, 16);

  return {
    matched,
    relevanceScore,
    priorityScore,
    priorityTier,
    matchedGroups,
    matchedGroupIds: matchedGroups.map((g) => g.groupId),
    matchedGroupLabels: matchedGroups.map((g) => g.groupLabel),
    matchedKeywords: allMatchedKeywords,
    primaryGroupId: primary?.groupId || null,
    primaryGroupLabel: primary?.groupLabel || null,
    recommendedCategory,
    recommendedTopicalCategory,
    isEmploymentPortal: isPortal,
  };
}

function readStringArrayMeta(container: unknown, key: string): string[] {
  if (!container || typeof container !== 'object' || Array.isArray(container)) return [];
  const rec = container as Record<string, unknown>;
  const meta = rec._sourceMeta;
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    const val = (meta as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  }
  const direct = rec[key];
  if (Array.isArray(direct)) return direct.map((v) => String(v).trim()).filter(Boolean);
  return [];
}

function extractOpportunitySearchableBody(opp: FormattedOpportunity): {
  title: string;
  description: string;
  sourceContent: string;
} {
  const eligParts: string[] = [];
  if (opp.eligibility && typeof opp.eligibility === 'object' && !Array.isArray(opp.eligibility)) {
    const e = opp.eligibility as Record<string, unknown>;
    if (typeof e.summary === 'string') eligParts.push(e.summary);
    if (typeof e.topical_category === 'string') eligParts.push(e.topical_category);
    if (typeof e.education_requirement === 'string') eligParts.push(e.education_requirement);
    if (Array.isArray(e.criteria)) eligParts.push(...e.criteria.map((c) => String(c)));
  }

  const benParts: string[] = [];
  if (Array.isArray(opp.benefits)) {
    benParts.push(...opp.benefits.map((b) => String(b)));
  } else if (opp.benefits && typeof opp.benefits === 'object') {
    const b = opp.benefits as Record<string, unknown>;
    if (typeof b.summary === 'string') benParts.push(b.summary);
    if (Array.isArray(b.items)) benParts.push(...b.items.map((i) => String(i)));
  }

  return {
    title: opp.title || '',
    description: `${opp.description || ''} ${opp.department || ''} ${eligParts.join(' ')}`.trim(),
    sourceContent: benParts.join(' ').trim(),
  };
}

export interface KeywordCatalogSearchMatch {
  opportunity: FormattedOpportunity;
  evaluation: KeywordEvaluationResult;
}

export function searchOpportunitiesByKeywordConfig(
  opportunities: FormattedOpportunity[],
  config: KeywordDiscoveryConfig = createDefaultKeywordConfig(),
  options?: {
    groupId?: string;
    query?: string;
    includeExpired?: boolean;
    limit?: number;
  },
): KeywordCatalogSearchMatch[] {
  const groupIdFilter = (options?.groupId || '').trim().toLowerCase();
  const freeTextQuery = (options?.query || '').trim().toLowerCase();
  const includeExpired = options?.includeExpired !== false;
  const limit = Math.max(1, Math.min(100, options?.limit ?? 50));

  const results: KeywordCatalogSearchMatch[] = [];

  for (const opp of opportunities) {
    const statusLower = String(opp.status || 'active').trim().toLowerCase();
    if (!includeExpired && statusLower !== 'active') {
      continue;
    }

    const body = extractOpportunitySearchableBody(opp);
    if (freeTextQuery) {
      const combinedLower = `${body.title} ${body.description} ${body.sourceContent}`.toLowerCase();
      if (!combinedLower.includes(freeTextQuery)) {
        continue;
      }
    }

    const evaluation = evaluateTextAgainstKeywordConfig(body, config);

    // Also include historical items whose stored topical_category directly aligns with selected group
    const storedGroupIds = readStringArrayMeta(opp.eligibility, 'matchedKeywordGroups');
    const groupAligned =
      !groupIdFilter ||
      groupIdFilter === 'all' ||
      evaluation.matchedGroupIds.some((id) => id.toLowerCase() === groupIdFilter) ||
      storedGroupIds.some((id) => id.toLowerCase() === groupIdFilter);

    if (!groupAligned) continue;

    if (groupIdFilter && groupIdFilter !== 'all' && !evaluation.matched) {
      // Allow direct category match if admin selected a group and stored category matches
      const selectedGroup = config.groups.find((g) => g.id.toLowerCase() === groupIdFilter);
      const eligCat =
        opp.eligibility && typeof opp.eligibility === 'object' && !Array.isArray(opp.eligibility)
          ? String((opp.eligibility as Record<string, unknown>).topical_category || '').toLowerCase()
          : '';
      if (!selectedGroup || eligCat !== selectedGroup.topicalCategory.toLowerCase()) {
        continue;
      }
    }

    if (!groupIdFilter && !freeTextQuery && !evaluation.matched) {
      continue;
    }

    results.push({ opportunity: opp, evaluation });
  }

  results.sort((a, b) => {
    if (b.evaluation.priorityScore !== a.evaluation.priorityScore) {
      return b.evaluation.priorityScore - a.evaluation.priorityScore;
    }
    if (b.evaluation.relevanceScore !== a.evaluation.relevanceScore) {
      return b.evaluation.relevanceScore - a.evaluation.relevanceScore;
    }
    if (Boolean(b.opportunity.is_verified) !== Boolean(a.opportunity.is_verified)) {
      return b.opportunity.is_verified ? 1 : -1;
    }
    return (b.opportunity.updated_at || b.opportunity.created_at || '').localeCompare(
      a.opportunity.updated_at || a.opportunity.created_at || '',
    );
  });

  return results.slice(0, limit);
}

function cleanKeywordList(raw: unknown, maxItems = 40): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    const val = normalizePhrase(item);
    if (!val || val.length < 2 || seen.has(val)) continue;
    seen.add(val);
    cleaned.push(val);
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

export function validateKeywordConfigPayload(
  body: unknown,
  currentConfig: KeywordDiscoveryConfig = createDefaultKeywordConfig(),
): {
  valid: boolean;
  config?: KeywordDiscoveryConfig;
  error?: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Keyword configuration payload must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  if (!Array.isArray(record.groups) || record.groups.length === 0) {
    return { valid: false, error: 'groups must be a non-empty array of keyword categories.' };
  }
  if (record.groups.length > 15) {
    return { valid: false, error: 'A maximum of 15 keyword categories is permitted.' };
  }

  const parsedGroups: KeywordCategoryConfig[] = [];
  const seenIds = new Set<string>();

  for (const rawGroup of record.groups) {
    if (!rawGroup || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) {
      return { valid: false, error: 'Each keyword category must be an object.' };
    }
    const g = rawGroup as Record<string, unknown>;
    const rawId = String(g.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);

    if (!rawId || rawId.length < 2) {
      return { valid: false, error: 'Each keyword category requires a valid id.' };
    }
    if (seenIds.has(rawId)) {
      return { valid: false, error: `Duplicate keyword category id "${rawId}".` };
    }
    seenIds.add(rawId);

    const label = String(g.label || '')
      .trim()
      .slice(0, 60);
    if (label.length < 2) {
      return { valid: false, error: `Category "${rawId}" requires a label.` };
    }

    const existingDefault = currentConfig.groups.find((item) => item.id === rawId);
    const description = String(g.description ?? existingDefault?.description ?? '')
      .trim()
      .slice(0, 220);

    const priorityNum = Number(g.priorityWeight ?? existingDefault?.priorityWeight ?? 1);
    if (!Number.isFinite(priorityNum) || priorityNum < 0.5 || priorityNum > 3.0) {
      return {
        valid: false,
        error: `Priority weight for "${label}" must be between 0.5 and 3.0.`,
      };
    }

    const oppCatRaw = String(g.opportunityCategory ?? existingDefault?.opportunityCategory ?? 'scheme')
      .trim()
      .toLowerCase();
    const opportunityCategory: 'scheme' | 'job' = oppCatRaw === 'job' ? 'job' : 'scheme';

    const rawTopical = String(g.topicalCategory ?? existingDefault?.topicalCategory ?? 'Financial Assistance').trim();
    const matchedTopical = VALID_SCHEME_CATEGORIES.find(
      (c) => c.toLowerCase() === rawTopical.toLowerCase(),
    );
    const topicalCategory: SchemeCategory = matchedTopical || sanitizeSchemeCategory(rawTopical);

    const keywords = cleanKeywordList(g.keywords, 40);
    const synonyms = cleanKeywordList(g.synonyms, 60);

    if (keywords.length === 0 && synonyms.length === 0) {
      return {
        valid: false,
        error: `Category "${label}" must contain at least one keyword or synonym.`,
      };
    }

    parsedGroups.push({
      id: rawId,
      label,
      description,
      enabled: typeof g.enabled === 'boolean' ? g.enabled : true,
      priorityWeight: Math.round(priorityNum * 100) / 100,
      opportunityCategory,
      topicalCategory,
      keywords,
      synonyms,
    });
  }

  const minScoreRaw = Number(record.minRelevanceScore ?? currentConfig.minRelevanceScore ?? 12);
  const minRelevanceScore = Number.isFinite(minScoreRaw)
    ? Math.max(6, Math.min(60, Math.round(minScoreRaw)))
    : 12;

  const genericBlocklist =
    Array.isArray(record.genericBlocklist) && record.genericBlocklist.length > 0
      ? cleanKeywordList(record.genericBlocklist, 80)
      : [...(currentConfig.genericBlocklist || DEFAULT_GENERIC_WORD_BLOCKLIST)];

  return {
    valid: true,
    config: {
      version: (currentConfig.version || 1) + 1,
      updatedAt: new Date().toISOString(),
      minRelevanceScore,
      genericBlocklist,
      groups: parsedGroups,
    },
  };
}
