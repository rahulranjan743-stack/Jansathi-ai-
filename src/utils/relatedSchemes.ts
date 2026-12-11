import type { RelatedSchemeMatch, Scheme } from '../types/index.ts';
import type { FormattedOpportunity } from './supabaseOpportunities.ts';

export interface NormalizedSchemeSignals {
  id: string;
  title: string;
  category: string;
  secondaryCategories: string[];
  department: string;
  departmentKeywords: string[];
  level: 'Central' | 'State';
  state: string;
  description: string;
  eligibilityText: string;
  benefitsText: string;
  beneficiaries: string[];
  benefitThemes: string[];
  keywords: string[];
  canonicalUrls: string[];
  normalizedTitleKey: string;
  isVerified: boolean;
  isExpired: boolean;
  isInactive: boolean;
  createdAt: string;
}

const GENERIC_STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'have', 'in', 'into',
  'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'under', 'via', 'with', 'all',
  'india', 'indian', 'government', 'govt', 'central', 'state', 'ministry', 'department', 'dept',
  'scheme', 'schemes', 'yojana', 'abhiyan', 'abhiyaan', 'mission', 'programme', 'program',
  'portal', 'official', 'union', 'cabinet', 'approves', 'approved', 'launches', 'launched',
  'announces', 'announced', 'notifies', 'new', 'pradhan', 'mantri', 'pm', 'mukhyamantri',
  'auto', 'discovered', 'verification', 'pending', 'refer', 'guidelines', 'announcement',
  'benefit', 'benefits', 'eligibility', 'eligible', 'citizen', 'citizens', 'criteria', 'feed',
  'rss', 'press', 'information', 'bureau', 'release', 'pib', 'details', 'review', 'check',
  'india’s', 'indias', 'strengthen', 'strengthens', 'strengthening', 'boost', 'modalities',
  'meeting', 'chairs', 'minister', 'says', 'crore', 'lakh', 'year', 'years', 'per', 'annum',
  'support', 'assistance', 'sector', 'national', 'central', 'eligible', 'section', 'sections',
  'pursuing', 'provided', 'including', 'across', 'country', '2024', '2025', '2026', '2027',
  'prasar', 'bharati', 'akashvani', 'newsonair', 'source', 'independent', 'beneficiary',
  'beneficiaries', 'portal', 'guideline', 'guidelines', 'refer', 'season', 'notice', 'inspect',
  'policy', 'transform', 'strengthened', 'strengthens', 'release', 'ministry', 'releases',
]);

function stripDiscoveryBoilerplate(text: string): string {
  if (!text) return '';
  return text
    .replace(/Official announcement from [^:]{2,120}:/gi, ' ')
    .replace(/Auto-discovered from official government (?:feed|announcement feed|source)[^.]*\.?/gi, ' ')
    .replace(/Auto-discovered from an official government (?:source|announcement feed)[^.]*\.?/gi, ' ')
    .replace(/independent verification pending\.?/gi, ' ')
    .replace(/verification pending\.?/gi, ' ')
    .replace(/Refer to the official (?:government announcement and portal guidelines|source announcement|portal guidelines)[^.]*\.?/gi, ' ')
    .replace(/Inspect the official source notice at [^\s)]+[^.]*\.?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface PatternGroup {
  label: string;
  patterns: RegExp[];
}

const BENEFICIARY_GROUPS: PatternGroup[] = [
  {
    label: 'Students',
    patterns: [/\bstudent[s]?\b/i, /\bscholarship[s]?\b/i, /\bfellowship[s]?\b/i, /\bcollege\b/i, /\buniversity\b/i, /\bpost[- ]matric\b/i, /\bpre[- ]matric\b/i, /\bschool\b/i, /\btuition\b/i, /\bmerit\b/i, /\bvidyalaxmi\b/i],
  },
  {
    label: 'Economically Weaker Sections (EWS)',
    patterns: [/\bews\b/i, /\beconomically weaker\b/i, /\bbpl\b/i, /\bbelow poverty\b/i, /\bpoverty\b/i, /\blow[- ]income\b/i, /\bunbanked\b/i, /\bvulnerable\b/i, /\bsecc\b/i, /\bpoorest\b/i, /\bincome[- ]limit\b/i, /\bincome ceiling\b/i, /\bmeans[- ]tested\b/i, /\bmerit[- ]cum[- ]means\b/i],
  },
  {
    label: 'Women & Girl Child',
    patterns: [/\bwomen\b/i, /\bwoman\b/i, /\bgirl[s]?\b/i, /\bfemale\b/i, /\bmahila\b/i, /\bladli\b/i, /\bmatri\b/i, /\bsukanya\b/i, /\bwidow\b/i, /\bmaternity\b/i],
  },
  {
    label: 'Farmers & Rural Producers',
    patterns: [/\bfarmer[s]?\b/i, /\bkisan\b/i, /\bagricultur/i, /\bcrop[s]?\b/i, /\bmsp\b/i, /\bcopra\b/i, /\birrigation\b/i, /\bkharif\b/i, /\brabi\b/i, /\bfishermen\b/i],
  },
  {
    label: 'Senior Citizens & Elderly',
    patterns: [/\bsenior citizen[s]?\b/i, /\belderly\b/i, /\bold age\b/i, /\bsamavesh\b/i, /\bretired\b/i, /\b70\+/i],
  },
  {
    label: 'Workers & Sanitation Staff',
    patterns: [/\bworker[s]?\b/i, /\bsanitation\b/i, /\bsafai\b/i, /\bnamaste\b/i, /\blabour\b/i, /\blabor\b/i, /\bunorganised\b/i, /\bshram\b/i, /\bartisan[s]?\b/i, /\bvishwakarma\b/i],
  },
  {
    label: 'Youth & Apprentices',
    patterns: [/\byouth\b/i, /\bapprentice/i, /\bskill[s]?\b/i, /\btraining\b/i, /\bkaushal\b/i, /\bjobseeker[s]?\b/i, /\binternship\b/i],
  },
  {
    label: 'MSMEs & Entrepreneurs',
    patterns: [/\bmsme[s]?\b/i, /\bentrepreneur/i, /\bstartup[s]?\b/i, /\bmudra\b/i, /\bstreet vendor/i, /\bsvanidhi\b/i, /\bsmall business/i],
  },
  {
    label: 'Children & Minors',
    patterns: [/\bchild(?:ren)?\b/i, /\bminor[s]?\b/i, /\bjuvenile\b/i, /\borphan\b/i],
  },
  {
    label: 'Households & Families',
    patterns: [/\bhousehold[s]?\b/i, /\bfamil(?:y|ies)\b/i, /\brooftop\b/i, /\bhousing\b/i, /\bawas\b/i, /\bdomestic\b/i],
  },
];

const BENEFIT_THEMES: PatternGroup[] = [
  {
    label: 'Scholarship & Education Aid',
    patterns: [/\bscholarship[s]?\b/i, /\bfellowship[s]?\b/i, /\btuition\b/i, /\beducation loan\b/i, /\bmerit\b/i],
  },
  {
    label: 'Financial Inclusion & Banking',
    patterns: [/\bbank(?:ing)?\b/i, /\bsavings account\b/i, /\bbsbd\b/i, /\bjan[- ]?dhan\b/i, /\brupay\b/i, /\bcredit\b/i, /\bloan[s]?\b/i, /\boverdraft\b/i, /\bfinancial inclusion\b/i],
  },
  {
    label: 'Direct Benefit & Subsidy',
    patterns: [/\bdbt\b/i, /\bdirect benefit transfer\b/i, /\bsubsid(?:y|ies)\b/i, /\bmsp\b/i, /\bfinancial assistance\b/i, /\bgrant[s]?\b/i, /\bfree electricity\b/i, /\bmuft bijli\b/i],
  },
  {
    label: 'Pension & Social Security',
    patterns: [/\bpension\b/i, /\bsocial security\b/i, /\binsurance\b/i, /\baccident cover\b/i, /\bfamily pension\b/i, /\bwelfare\b/i],
  },
  {
    label: 'Healthcare & Safety Protection',
    patterns: [/\bhealth(?:care)?\b/i, /\bhospital/i, /\bmedical\b/i, /\bprotective\b/i, /\bsafety\b/i, /\bayushman\b/i],
  },
  {
    label: 'Skill & Livelihood Support',
    patterns: [/\bskill\b/i, /\btraining\b/i, /\bapprentice/i, /\bemployment\b/i, /\blivelihood\b/i],
  },
  {
    label: 'Housing & Clean Energy',
    patterns: [/\bhousing\b/i, /\bawas\b/i, /\bsolar\b/i, /\brooftop\b/i, /\bbijli\b/i, /\benergy\b/i],
  },
];

const TOPIC_HINTS: Array<{ category: string; patterns: RegExp[] }> = [
  { category: 'Education', patterns: [/\bscholarship\b/i, /\bstudent/i, /\beducation\b/i, /\bcollege\b/i, /\buniversity\b/i, /\bvidyalaxmi\b/i] },
  { category: 'Healthcare', patterns: [/\bhealth/i, /\bmedical\b/i, /\bhospital\b/i, /\bayushman\b/i, /\bsanitation\b/i] },
  { category: 'Agriculture', patterns: [/\bfarmer/i, /\bkisan\b/i, /\bagricultur/i, /\bcrop\b/i, /\bmsp\b/i, /\bcopra\b/i] },
  { category: 'Pension', patterns: [/\bpension\b/i, /\bsenior citizen/i, /\belderly\b/i, /\bsamavesh\b/i] },
  { category: 'Women and Child Development', patterns: [/\bwomen\b/i, /\bgirl/i, /\bchild/i, /\bminor\b/i, /\bmahila\b/i, /\bfamily pension\b/i] },
  { category: 'Housing', patterns: [/\bhousing\b/i, /\bawas\b/i, /\brooftop solar\b/i, /\bhousehold/i, /\bsurya ghar\b/i] },
  { category: 'Skill Development', patterns: [/\bskill\b/i, /\btraining\b/i, /\bkaushal\b/i, /\bapprentice/i] },
  { category: 'Business', patterns: [/\bmsme\b/i, /\bmudra\b/i, /\bstartup\b/i, /\bentrepreneur/i, /\btrade\b/i] },
  { category: 'Financial Assistance', patterns: [/\bfinancial\b/i, /\bdbt\b/i, /\bbank/i, /\bpoverty\b/i, /\bsubsid/i, /\bjan[- ]?dhan\b/i] },
];

const DEPT_NOISE = new Set([
  'ministry', 'ministries', 'department', 'dept', 'government', 'govt', 'india', 'office', 'division',
  'national', 'central', 'state', 'board', 'commission', 'council', 'directorate', 'general',
  'press', 'information', 'bureau', 'prasar', 'bharati', 'akashvani', 'newsonair', 'releases',
  'news', 'gov', 'nic', 'pib', 'feed', 'portal', 'all', 'official', 'org',
]);

function normalizeUrlForDedup(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '#') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    const kept: Array<[string, string]> = [];
    parsed.searchParams.forEach((v, k) => {
      if (!k.toLowerCase().startsWith('utm_') && k.toLowerCase() !== 'fbclid' && k.toLowerCase() !== 'gclid') {
        kept.push([k, v]);
      }
    });
    kept.sort(([ak, av], [bk, bv]) => (ak === bk ? av.localeCompare(bv) : ak.localeCompare(bk)));
    parsed.search = '';
    for (const [k, v] of kept) parsed.searchParams.append(k, v);
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeTitleForMatch(title: string): string {
  return title
    .toLowerCase()
    .replace(/^(cabinet approves|union cabinet approves|union minister.*?chairs|pm.*?launches)\s+/i, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenizeKeywords(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^-+|-+$/g, ''))
    .filter((tok) => tok.length >= 3 && !GENERIC_STOPWORDS.has(tok) && !/^\d+$/.test(tok));

  return Array.from(new Set(raw));
}

function extractMatchingLabels(text: string, groups: PatternGroup[]): string[] {
  const matched: string[] = [];
  for (const grp of groups) {
    if (grp.patterns.some((re) => re.test(text))) {
      matched.push(grp.label);
    }
  }
  return matched;
}

function extractSecondaryCategories(primary: string, text: string): string[] {
  const result = new Set<string>();
  for (const hint of TOPIC_HINTS) {
    if (hint.category !== primary && hint.patterns.some((re) => re.test(text))) {
      result.add(hint.category);
    }
  }
  return Array.from(result);
}

function extractDeptKeywords(dept: string): string[] {
  const lower = dept.toLowerCase();
  if (
    lower.includes('prasar bharati') ||
    lower.includes('akashvani') ||
    lower.includes('newsonair') ||
    lower.includes('press information bureau')
  ) {
    return [];
  }
  return Array.from(
    new Set(
      lower
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !DEPT_NOISE.has(w)),
    ),
  );
}

function normalizeTextRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

function flattenOpportunityEligibilityText(opp: FormattedOpportunity): {
  topicalCategory: string;
  text: string;
} {
  const elig = normalizeTextRecord(opp.eligibility);
  const parts: string[] = [];
  let topicalCategory = '';

  if (elig) {
    if (typeof elig.topical_category === 'string') topicalCategory = elig.topical_category.trim();
    if (typeof elig.summary === 'string') parts.push(elig.summary);
    if (typeof elig.education_requirement === 'string') parts.push(elig.education_requirement);
    if (typeof elig.reservation === 'string') parts.push(elig.reservation);
    if (typeof elig.renewal_criteria === 'string') parts.push(elig.renewal_criteria);
    if (Array.isArray(elig.criteria)) parts.push(...elig.criteria.map((c) => String(c)));
    if (typeof elig.income_limit_inr === 'number') {
      parts.push(`income limit Rs ${elig.income_limit_inr} economically weaker low income`);
    }
  } else if (typeof opp.eligibility === 'string') {
    parts.push(opp.eligibility);
  }

  return {
    topicalCategory: topicalCategory || 'Financial Assistance',
    text: parts.join(' '),
  };
}

function flattenOpportunityBenefitsText(opp: FormattedOpportunity): string {
  if (Array.isArray(opp.benefits)) {
    return opp.benefits.map((b) => String(b)).join(' ');
  }
  const ben = normalizeTextRecord(opp.benefits);
  if (!ben) return typeof opp.benefits === 'string' ? opp.benefits : '';
  const parts: string[] = [];
  if (typeof ben.summary === 'string') parts.push(ben.summary);
  if (Array.isArray(ben.items)) parts.push(...ben.items.map((i) => String(i)));
  if (Array.isArray(ben.covered_expenses)) parts.push(...ben.covered_expenses.map((i) => String(i)));
  if (typeof ben.disbursement_mode === 'string') parts.push(ben.disbursement_mode);
  return parts.join(' ');
}

export function extractSignalsFromOpportunity(opp: FormattedOpportunity): NormalizedSchemeSignals {
  const elig = flattenOpportunityEligibilityText(opp);
  const benefitsTextRaw = flattenOpportunityBenefitsText(opp);
  const cleanTitle = opp.title || '';
  const cleanDescription = stripDiscoveryBoilerplate(opp.description || '');
  const cleanEligText = stripDiscoveryBoilerplate(elig.text);
  const cleanBenefitsText = stripDiscoveryBoilerplate(benefitsTextRaw);
  const deptText = extractDeptKeywords(opp.department || opp.source?.name || '').join(' ');
  const combined = `${cleanTitle} ${cleanDescription} ${cleanEligText} ${cleanBenefitsText} ${deptText}`;

  const rawPrimaryCategory = elig.topicalCategory;
  const secondaryAll = extractSecondaryCategories(rawPrimaryCategory, `${cleanTitle} ${cleanDescription}`);
  const explicitFinancialCore = /\b(jan[- ]?dhan|pmjdy|bank(?:ing)?|financial inclusion|poverty|credit|loan|microfinance|overdraft)\b/i.test(
    `${cleanTitle} ${cleanDescription}`,
  );
  const effectiveCategory =
    rawPrimaryCategory === 'Financial Assistance' &&
    !explicitFinancialCore &&
    secondaryAll.length > 0
      ? secondaryAll[0]
      : rawPrimaryCategory;
  const secondaryCategories = extractSecondaryCategories(effectiveCategory, combined);

  const rawScope = (opp.state_scope || '').trim().toLowerCase();
  const rawState = (opp.state || '').trim();
  const isNational =
    rawScope === 'national' ||
    rawScope === 'central' ||
    rawState.toLowerCase() === 'all india' ||
    rawState === '';

  const statusLower = (opp.status || 'active').trim().toLowerCase();
  const deadlinePassed =
    typeof opp.application_deadline === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(opp.application_deadline) &&
    opp.application_deadline.slice(0, 10) < new Date().toISOString().slice(0, 10);

  const isExpired = statusLower === 'expired' || deadlinePassed;
  const isInactive = !isExpired && (statusLower === 'inactive' || statusLower === 'archived');

  const urls = Array.from(
    new Set(
      [
        normalizeUrlForDedup(opp.application_url),
        normalizeUrlForDedup(opp.original_source_url),
      ].filter((u): u is string => Boolean(u)),
    ),
  );

  return {
    id: opp.id,
    title: opp.title,
    category: effectiveCategory,
    secondaryCategories,
    department: opp.department || opp.source?.name || '',
    departmentKeywords: extractDeptKeywords(opp.department || opp.source?.name || ''),
    level: isNational ? 'Central' : 'State',
    state: rawState || 'All India',
    description: cleanDescription,
    eligibilityText: cleanEligText,
    benefitsText: cleanBenefitsText,
    beneficiaries: extractMatchingLabels(combined, BENEFICIARY_GROUPS),
    benefitThemes: extractMatchingLabels(combined, BENEFIT_THEMES),
    keywords: tokenizeKeywords(combined),
    canonicalUrls: urls,
    normalizedTitleKey: `${normalizeTitleForMatch(opp.title)}|${effectiveCategory.toLowerCase()}|${(rawState || 'all india').toLowerCase()}`,
    isVerified: Boolean(opp.is_verified),
    isExpired,
    isInactive,
    createdAt: (opp.created_at || opp.updated_at || '').slice(0, 10),
  };
}

export function extractSignalsFromScheme(scheme: Scheme): NormalizedSchemeSignals {
  const eligParts = [
    scheme.eligibilitySummary,
    scheme.apiEligibility?.summary || '',
    scheme.apiEligibility?.educationRequirement || '',
    scheme.apiEligibility?.reservation || '',
    ...(scheme.apiEligibility?.criteria || []),
    typeof scheme.eligibilityRules?.maxIncome === 'number'
      ? `income limit ${scheme.eligibilityRules.maxIncome} economically weaker low income`
      : '',
  ].filter(Boolean);

  const benefitsText = [
    ...scheme.benefits,
    scheme.apiBenefits?.summary || '',
    ...(scheme.apiBenefits?.items || []),
    scheme.apiBenefits?.disbursementMode || '',
  ]
    .filter(Boolean)
    .join(' ');

  const cleanDescription = stripDiscoveryBoilerplate(scheme.description || '');
  const cleanEligText = stripDiscoveryBoilerplate(eligParts.join(' '));
  const cleanBenefitsText = stripDiscoveryBoilerplate(benefitsText);
  const deptText = extractDeptKeywords(scheme.department || '').join(' ');
  const combined = `${scheme.title} ${cleanDescription} ${cleanEligText} ${cleanBenefitsText} ${deptText}`;

  const urls = Array.from(
    new Set(
      [
        normalizeUrlForDedup(scheme.officialWebsite),
        normalizeUrlForDedup(scheme.sourceUrl),
      ].filter((u): u is string => Boolean(u)),
    ),
  );

  const isExpired =
    scheme.applicationStatus === 'Expired' || scheme.lifecycleStatus === 'expired';
  const isInactive =
    scheme.applicationStatus === 'Inactive' ||
    scheme.lifecycleStatus === 'inactive' ||
    scheme.isPublished === false;

  const secondaryAll = extractSecondaryCategories(scheme.category, `${scheme.title} ${cleanDescription}`);
  const explicitFinancialCore = /\b(jan[- ]?dhan|pmjdy|bank(?:ing)?|financial inclusion|poverty|credit|loan|microfinance|overdraft)\b/i.test(
    `${scheme.title} ${cleanDescription}`,
  );
  const effectiveCategory =
    scheme.category === 'Financial Assistance' && !explicitFinancialCore && secondaryAll.length > 0
      ? secondaryAll[0]
      : scheme.category;

  return {
    id: scheme.id,
    title: scheme.title,
    category: effectiveCategory,
    secondaryCategories: extractSecondaryCategories(effectiveCategory, combined),
    department: scheme.department || '',
    departmentKeywords: extractDeptKeywords(scheme.department || ''),
    level: scheme.level,
    state: scheme.state || 'All India',
    description: cleanDescription,
    eligibilityText: cleanEligText,
    benefitsText: cleanBenefitsText,
    beneficiaries: extractMatchingLabels(combined, BENEFICIARY_GROUPS),
    benefitThemes: extractMatchingLabels(combined, BENEFIT_THEMES),
    keywords: tokenizeKeywords(combined),
    canonicalUrls: urls,
    normalizedTitleKey: `${normalizeTitleForMatch(scheme.title)}|${effectiveCategory.toLowerCase()}|${(scheme.state || 'all india').toLowerCase()}`,
    isVerified: Boolean(scheme.verifiedSource),
    isExpired,
    isInactive,
    createdAt: scheme.discoveredAt || scheme.lastUpdated || '',
  };
}

export interface RelatedScoreDetails {
  score: number;
  matchReasons: string[];
  sharedBeneficiaries: string[];
  sharedKeywords: string[];
}

export function scoreSchemeSimilarity(
  target: NormalizedSchemeSignals,
  candidate: NormalizedSchemeSignals,
): RelatedScoreDetails {
  let score = 0;
  const reasons: string[] = [];

  // 1. Category match (primary & secondary topical alignment)
  const targetCat = target.category.toLowerCase();
  const candCat = candidate.category.toLowerCase();
  const candTopics = new Set([candCat, ...candidate.secondaryCategories.map((c) => c.toLowerCase())]);
  const targetTopics = new Set([targetCat, ...target.secondaryCategories.map((c) => c.toLowerCase())]);

  if (targetCat === candCat) {
    if (targetCat === 'financial assistance') {
      score += 10;
    } else {
      score += 30;
    }
    reasons.push(`Same category: ${candidate.category}`);
  } else if (candTopics.has(targetCat) || targetTopics.has(candCat)) {
    score += 18;
    reasons.push(`Related topic: ${candidate.category}`);
  }

  // 2. Beneficiary groups match (Students, EWS, Women, Farmers, Seniors, Workers, etc.)
  const sharedBeneficiaries = candidate.beneficiaries.filter((b) =>
    target.beneficiaries.includes(b),
  );
  if (sharedBeneficiaries.length > 0) {
    score += Math.min(36, sharedBeneficiaries.length * 16);
    reasons.push(`Shared beneficiaries: ${sharedBeneficiaries.slice(0, 2).join(', ')}`);
  }

  // 3. Purpose & benefits themes match
  const sharedThemes = candidate.benefitThemes.filter((t) => target.benefitThemes.includes(t));
  if (sharedThemes.length > 0) {
    score += Math.min(24, sharedThemes.length * 12);
    reasons.push(`Similar support: ${sharedThemes[0]}`);
  }

  // 4. Department / Ministry overlap
  const sharedDept = candidate.departmentKeywords.filter((w) =>
    target.departmentKeywords.includes(w),
  );
  if (sharedDept.length > 0) {
    score += Math.min(18, sharedDept.length * 8);
    if (candidate.department) {
      reasons.push(`Ministry / Dept match`);
    }
  }

  // 5. State or Central government classification
  const targetStateNorm = target.state.trim().toLowerCase();
  const candStateNorm = candidate.state.trim().toLowerCase();
  if (target.level === 'State' && candidate.level === 'State' && targetStateNorm === candStateNorm) {
    score += 16;
    reasons.push(`${candidate.state} State Scheme`);
  }

  // 6. Keywords & description overlap
  const targetKwSet = new Set(target.keywords);
  const sharedKeywords = candidate.keywords.filter((kw) => targetKwSet.has(kw));
  if (sharedKeywords.length > 0) {
    score += Math.min(25, sharedKeywords.length * 5);
  }

  // 7. Eligibility criteria token overlap
  const targetEligKw = new Set(tokenizeKeywords(target.eligibilityText));
  const candEligKw = tokenizeKeywords(candidate.eligibilityText);
  const sharedElig = candEligKw.filter((kw) => targetEligKw.has(kw));
  if (sharedElig.length > 0) {
    score += Math.min(14, sharedElig.length * 4);
  }

  // Only boost by national applicability, verified status, and active status when topical/beneficiary relevance exists
  const semanticScore = score;
  if (semanticScore >= 16) {
    if (candidate.level === 'Central' && target.level === 'Central') {
      score += 6;
    } else if (candidate.level === 'Central' && target.level === 'State') {
      score += 4;
    }
    if (candidate.isVerified) score += 8;
    if (!candidate.isExpired && !candidate.isInactive) score += 2;
  }

  if (reasons.length === 0 && sharedKeywords.length > 0) {
    reasons.push(`Related keywords: ${sharedKeywords.slice(0, 3).join(', ')}`);
  }

  return {
    score,
    matchReasons: reasons.slice(0, 3),
    sharedBeneficiaries,
    sharedKeywords: sharedKeywords.slice(0, 6),
  };
}

function isDuplicateCandidate(
  target: NormalizedSchemeSignals,
  candidate: NormalizedSchemeSignals,
  seenIds: Set<string>,
  seenUrls: Set<string>,
  seenTitles: Set<string>,
): boolean {
  const idLower = candidate.id.toLowerCase();
  if (idLower === target.id.toLowerCase() || seenIds.has(idLower)) {
    return true;
  }

  for (const u of candidate.canonicalUrls) {
    if (target.canonicalUrls.includes(u) || seenUrls.has(u)) {
      return true;
    }
  }

  if (
    candidate.normalizedTitleKey &&
    (candidate.normalizedTitleKey === target.normalizedTitleKey ||
      seenTitles.has(candidate.normalizedTitleKey))
  ) {
    return true;
  }

  return false;
}

function recordSeenCandidate(
  candidate: NormalizedSchemeSignals,
  seenIds: Set<string>,
  seenUrls: Set<string>,
  seenTitles: Set<string>,
): void {
  seenIds.add(candidate.id.toLowerCase());
  for (const u of candidate.canonicalUrls) seenUrls.add(u);
  if (candidate.normalizedTitleKey) seenTitles.add(candidate.normalizedTitleKey);
}

export interface RelatedOpportunityMatch {
  opportunity: FormattedOpportunity;
  score: number;
  matchReasons: string[];
  sharedBeneficiaries: string[];
  sharedKeywords: string[];
}

export function findRelatedOpportunities(
  target: FormattedOpportunity,
  candidates: FormattedOpportunity[],
  options?: {
    limit?: number;
    includeExpired?: boolean;
    minScore?: number;
  },
): RelatedOpportunityMatch[] {
  const limit = Math.max(1, Math.min(50, options?.limit ?? 8));
  const includeExpired = options?.includeExpired !== false;
  const minScore = options?.minScore ?? 18;

  const targetSignals = extractSignalsFromOpportunity(target);
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();

  const scored: RelatedOpportunityMatch[] = [];

  for (const opp of candidates) {
    if ((opp.category || '').trim().toLowerCase() !== 'scheme') continue;
    const verif = String(opp.verification_status || '').trim().toLowerCase();
    if (verif !== 'verified' && verif !== 'pending') continue;

    const candSignals = extractSignalsFromOpportunity(opp);
    if (!includeExpired && (candSignals.isExpired || candSignals.isInactive)) continue;
    if (isDuplicateCandidate(targetSignals, candSignals, seenIds, seenUrls, seenTitles)) {
      continue;
    }

    const similarity = scoreSchemeSimilarity(targetSignals, candSignals);
    if (similarity.score < minScore) continue;

    recordSeenCandidate(candSignals, seenIds, seenUrls, seenTitles);
    scored.push({
      opportunity: opp,
      score: similarity.score,
      matchReasons: similarity.matchReasons,
      sharedBeneficiaries: similarity.sharedBeneficiaries,
      sharedKeywords: similarity.sharedKeywords,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (Boolean(b.opportunity.is_verified) !== Boolean(a.opportunity.is_verified)) {
      return b.opportunity.is_verified ? 1 : -1;
    }
    return (b.opportunity.created_at || '').localeCompare(a.opportunity.created_at || '');
  });

  return scored.slice(0, limit);
}

export function findRelatedSchemes(
  target: Scheme,
  catalog: Scheme[],
  options?: {
    limit?: number;
    includeExpired?: boolean;
    minScore?: number;
    excludeIds?: Set<string>;
  },
): RelatedSchemeMatch[] {
  const limit = Math.max(1, Math.min(100, options?.limit ?? 12));
  const includeExpired = options?.includeExpired !== false;
  const minScore = options?.minScore ?? 18;

  const targetSignals = extractSignalsFromScheme(target);
  const seenIds = new Set<string>(
    options?.excludeIds ? Array.from(options.excludeIds).map((id) => id.toLowerCase()) : [],
  );
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();

  const scored: RelatedSchemeMatch[] = [];

  for (const scheme of catalog) {
    const candSignals = extractSignalsFromScheme(scheme);
    if (!includeExpired && (candSignals.isExpired || candSignals.isInactive)) continue;
    if (isDuplicateCandidate(targetSignals, candSignals, seenIds, seenUrls, seenTitles)) {
      continue;
    }

    const similarity = scoreSchemeSimilarity(targetSignals, candSignals);
    if (similarity.score < minScore) continue;

    recordSeenCandidate(candSignals, seenIds, seenUrls, seenTitles);
    scored.push({
      scheme,
      score: similarity.score,
      matchReasons: similarity.matchReasons,
      sharedBeneficiaries: similarity.sharedBeneficiaries,
      sharedKeywords: similarity.sharedKeywords,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.scheme.verifiedSource !== a.scheme.verifiedSource) {
      return b.scheme.verifiedSource ? 1 : -1;
    }
    return (b.scheme.discoveredAt || b.scheme.lastUpdated || '').localeCompare(
      a.scheme.discoveredAt || a.scheme.lastUpdated || '',
    );
  });

  return scored.slice(0, limit);
}

export function selectNewlyDiscoveredSchemes(
  schemes: Scheme[],
  maxItems = 12,
): Scheme[] {
  const seenIds = new Set<string>();
  const pendingOnly = schemes.filter((s) => {
    if (s.verifiedSource) return false;
    const idLower = s.id.toLowerCase();
    if (seenIds.has(idLower)) return false;
    seenIds.add(idLower);
    return true;
  });

  pendingOnly.sort((a, b) => {
    const dateA = a.discoveredAt || a.lastUpdated || '';
    const dateB = b.discoveredAt || b.lastUpdated || '';
    if (dateB !== dateA) return dateB.localeCompare(dateA);
    return a.title.localeCompare(b.title);
  });

  return pendingOnly.slice(0, maxItems);
}
