import type { FAQItem, Scheme, SchemeCategory, SchemeFeedHeadline } from '../types/index.ts';

export const VALID_SCHEME_CATEGORIES: readonly SchemeCategory[] = [
  'Healthcare',
  'Education',
  'Agriculture',
  'Housing',
  'Women and Child Development',
  'Employment',
  'Business',
  'Pension',
  'Financial Assistance',
  'Skill Development',
];

export const SCHEME_LIMITS = {
  idMax: 128,
  titleMin: 2,
  titleMax: 200,
  shortTitleMax: 80,
  departmentMax: 160,
  stateMax: 80,
  descriptionMax: 1500,
  eligibilitySummaryMax: 500,
  urlMax: 400,
  deadlineMax: 60,
  sourceFeedMax: 160,
  dateMax: 40,
  maxArrayItems: 12,
  maxItemText: 300,
  maxFaqItems: 8,
} as const;

export function toSafeSchemeId(input: string, fallbackPrefix = 'scheme'): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SCHEME_LIMITS.idMax);

  if (slug.length >= 2 && /^[a-zA-Z0-9_\-]+$/.test(slug)) {
    return slug;
  }
  return `${fallbackPrefix}-${Date.now()}`.slice(0, SCHEME_LIMITS.idMax);
}

export function isOfficialGovUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.gov.in') ||
      host === 'gov.in' ||
      host.endsWith('.nic.in') ||
      host === 'nic.in'
    );
  } catch {
    return false;
  }
}

export function sanitizeSchemeCategory(raw?: string): SchemeCategory {
  if (!raw) return 'Financial Assistance';
  const exact = VALID_SCHEME_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  if (exact) return exact;
  const lower = raw.toLowerCase();
  if (lower.includes('health') || lower.includes('medical') || lower.includes('ayushman')) return 'Healthcare';
  if (lower.includes('edu') || lower.includes('scholar') || lower.includes('student')) return 'Education';
  if (
    lower.includes('agri') ||
    lower.includes('farm') ||
    lower.includes('kisan') ||
    /\bmsp\b/.test(lower) ||
    lower.includes('copra') ||
    lower.includes('crop') ||
    lower.includes('kharif') ||
    lower.includes('rabi')
  ) {
    return 'Agriculture';
  }
  if (lower.includes('hous') || lower.includes('awas')) return 'Housing';
  if (lower.includes('women') || lower.includes('child') || lower.includes('matri') || lower.includes('ladli')) {
    return 'Women and Child Development';
  }
  if (lower.includes('job') || lower.includes('employ') || lower.includes('rozgar')) return 'Employment';
  if (lower.includes('busi') || lower.includes('msme') || lower.includes('mudra') || lower.includes('startup')) {
    return 'Business';
  }
  if (lower.includes('pension') || lower.includes('senior') || lower.includes('atal')) return 'Pension';
  if (lower.includes('skill') || lower.includes('kaushal') || /\biti\b/.test(lower)) return 'Skill Development';
  return 'Financial Assistance';
}

function clampStringList(items: unknown, fallback: string[]): string[] {
  if (!Array.isArray(items)) return fallback;
  const cleaned = items
    .map((v) => String(v ?? '').trim())
    .filter((v) => v.length > 0)
    .slice(0, SCHEME_LIMITS.maxArrayItems)
    .map((v) => v.slice(0, SCHEME_LIMITS.maxItemText));
  return cleaned.length > 0 ? cleaned : fallback;
}

function clampFaqs(faqs: unknown): FAQItem[] {
  if (!Array.isArray(faqs)) return [];
  return faqs
    .filter((f): f is { question?: unknown; answer?: unknown } => Boolean(f && typeof f === 'object'))
    .map((f) => ({
      question: String(f.question ?? '').trim().slice(0, 240),
      answer: String(f.answer ?? '').trim().slice(0, 600),
    }))
    .filter((f) => f.question.length > 0 && f.answer.length > 0)
    .slice(0, SCHEME_LIMITS.maxFaqItems);
}

export function truncateAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, Math.max(1, maxLen - 1)).trimEnd();
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.5) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,:;.\-–—]+$/, '')}…`;
}

export function normalizeSchemeForFirestore(
  input: Partial<Scheme>,
  options?: {
    isPublished?: boolean;
    sourceFeed?: string;
    discoveredAt?: string;
  },
): Scheme {
  const today = new Date().toISOString().slice(0, 10);
  const rawTitle = String(input.title ?? '').trim() || 'Untitled Government Scheme';
  const title = truncateAtWordBoundary(rawTitle, SCHEME_LIMITS.titleMax);
  const id = input.id && /^[a-zA-Z0-9_\-]+$/.test(input.id)
    ? input.id.slice(0, SCHEME_LIMITS.idMax)
    : toSafeSchemeId(title);

  const level: 'Central' | 'State' = input.level === 'State' ? 'State' : 'Central';
  const state =
    level === 'Central'
      ? String(input.state || 'All India').trim().slice(0, SCHEME_LIMITS.stateMax) || 'All India'
      : String(input.state || 'All India').trim().slice(0, SCHEME_LIMITS.stateMax) || 'All India';

  const rawUrl = String(input.officialWebsite ?? '').trim();
  const safeUrl = /^https?:\/\//i.test(rawUrl)
    ? rawUrl.slice(0, SCHEME_LIMITS.urlMax)
    : 'https://www.myscheme.gov.in';

  const officialSource = isOfficialGovUrl(safeUrl);
  const explicitAutoPending =
    input.verificationLabel === 'Auto-discovered — Verification Pending' ||
    input.verificationLabel === 'Pending Verification';
  const verifiedSource = explicitAutoPending ? false : Boolean(input.verifiedSource ?? officialSource);
  const isDemoSample = explicitAutoPending ? false : (input.isDemoSample ?? !verifiedSource);

  const allowedStatus: Scheme['applicationStatus'] =
    input.applicationStatus === 'Closing Soon' ||
    input.applicationStatus === 'Upcoming' ||
    input.applicationStatus === 'Expired' ||
    input.applicationStatus === 'Inactive'
      ? input.applicationStatus
      : 'Open';

  const lifecycleStatus: Scheme['lifecycleStatus'] =
    input.lifecycleStatus ||
    (allowedStatus === 'Expired'
      ? 'expired'
      : allowedStatus === 'Inactive'
        ? 'inactive'
        : 'active');

  const rules = input.eligibilityRules || {};
  const minAge =
    typeof rules.minAge === 'number' && Number.isFinite(rules.minAge)
      ? Math.max(0, Math.min(110, Math.round(rules.minAge)))
      : undefined;
  const maxAge =
    typeof rules.maxAge === 'number' && Number.isFinite(rules.maxAge)
      ? Math.max(0, Math.min(120, Math.round(rules.maxAge)))
      : undefined;
  const maxIncome =
    typeof rules.maxIncome === 'number' && Number.isFinite(rules.maxIncome)
      ? Math.max(0, Math.min(100000000, Math.round(rules.maxIncome)))
      : undefined;

  const cleanRules: Scheme['eligibilityRules'] = {
    ...(minAge !== undefined ? { minAge } : {}),
    ...(maxAge !== undefined ? { maxAge } : {}),
    ...(maxIncome !== undefined ? { maxIncome } : {}),
    allowedGenders: Array.isArray(rules.allowedGenders) && rules.allowedGenders.length > 0
      ? rules.allowedGenders.filter((g): g is 'Male' | 'Female' | 'Other' | 'All' =>
          g === 'Male' || g === 'Female' || g === 'Other' || g === 'All',
        ).slice(0, 4)
      : ['All'],
    educationLevels: clampStringList(rules.educationLevels, ['All']),
    occupations: clampStringList(rules.occupations, ['All']),
    states: clampStringList(rules.states, [state]),
  };

  const normalized: Scheme = {
    id,
    title: title.length >= 2 ? title : 'Government Welfare Scheme',
    ...(input.shortTitle?.trim()
      ? { shortTitle: truncateAtWordBoundary(input.shortTitle.trim(), SCHEME_LIMITS.shortTitleMax) }
      : {}),
    category: sanitizeSchemeCategory(input.category),
    department:
      String(input.department || 'Government Ministry / Department')
        .trim()
        .slice(0, SCHEME_LIMITS.departmentMax) || 'Government Ministry / Department',
    level,
    state,
    description:
      String(input.description || 'Official government citizen welfare and assistance scheme.')
        .trim()
        .slice(0, SCHEME_LIMITS.descriptionMax) || 'Official government citizen welfare and assistance scheme.',
    benefits: clampStringList(input.benefits, ['Refer to the official portal for complete scheme benefit details.']),
    eligibilitySummary:
      String(input.eligibilitySummary || 'Refer to the official portal guidelines for household eligibility.')
        .trim()
        .slice(0, SCHEME_LIMITS.eligibilitySummaryMax) || 'Refer to official portal guidelines.',
    eligibilityRules: cleanRules,
    requiredDocuments: clampStringList(input.requiredDocuments, ['Government Photo ID', 'Bank Passbook / Residence Proof']),
    applicationSteps: clampStringList(input.applicationSteps, [
      `Visit the official government portal (${safeUrl}) to verify criteria and apply online.`,
    ]),
    faqs: clampFaqs(input.faqs),
    deadline: String(input.deadline || 'Ongoing').trim().slice(0, SCHEME_LIMITS.deadlineMax) || 'Ongoing',
    applicationStatus: allowedStatus,
    lifecycleStatus,
    officialWebsite: safeUrl,
    isDemoSample,
    verificationLabel: explicitAutoPending
      ? 'Auto-discovered — Verification Pending'
      : verifiedSource
        ? 'Verified Official Portal'
        : 'Demonstration Sample',
    verifiedSource,
    isPublished: options?.isPublished ?? input.isPublished ?? true,
    ...(options?.sourceFeed || input.sourceFeed
      ? { sourceFeed: String(options?.sourceFeed ?? input.sourceFeed).trim().slice(0, SCHEME_LIMITS.sourceFeedMax) }
      : {}),
    ...(input.sourceName?.trim()
      ? { sourceName: input.sourceName.trim().slice(0, SCHEME_LIMITS.sourceFeedMax) }
      : {}),
    ...(input.sourceUrl && /^https?:\/\//i.test(input.sourceUrl.trim())
      ? { sourceUrl: input.sourceUrl.trim().slice(0, SCHEME_LIMITS.urlMax) }
      : {}),
    ...(options?.discoveredAt || input.discoveredAt
      ? { discoveredAt: String(options?.discoveredAt ?? input.discoveredAt).trim().slice(0, SCHEME_LIMITS.dateMax) }
      : {}),
    lastUpdated: String(input.lastUpdated || today).trim().slice(0, SCHEME_LIMITS.dateMax) || today,
  };

  return normalized;
}

export function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function deduplicateSchemes(candidates: Scheme[], existing: Scheme[]): Scheme[] {
  const seenIds = new Set(existing.map((s) => s.id.toLowerCase()));
  const seenTitles = new Set(existing.map((s) => normalizeTitleKey(s.title)));
  const unique: Scheme[] = [];

  for (const item of candidates) {
    const idKey = item.id.toLowerCase();
    const titleKey = normalizeTitleKey(item.title);
    if (!titleKey || seenIds.has(idKey) || seenTitles.has(titleKey)) {
      continue;
    }
    seenIds.add(idKey);
    seenTitles.add(titleKey);
    unique.push(item);
  }
  return unique;
}

function decodeXmlEntities(raw: string): string {
  const named: Record<string, string> = {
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
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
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
      const replacement = named[name.toLowerCase()];
      return replacement !== undefined ? replacement : full;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : '';
}

const SCHEME_RSS_KEYWORDS = [
  'yojana',
  'scheme',
  'mission',
  'scholarship',
  'pm-',
  'pradhan mantri',
  'abhiyaan',
  'abhiyan',
  'nidhi',
  'subsidy',
  'pension',
  'rozgar',
  'kisan',
  'ayushman',
  'awas',
  'portal',
  'fellowship',
  'cabinet approves',
  'welfare',
  'kaushal',
  'livelihood',
  'shram',
  'cooperative',
  'skill',
  'beneficiar',
  'senior citizens',
  'training',
  'grant',
  'empowerment',
];

export function parseGovRssItems(xml: string, feedName: string): SchemeFeedHeadline[] {
  if (!xml || typeof xml !== 'string') return [];
  const itemMatches = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  const parsed: SchemeFeedHeadline[] = [];

  for (const itemXml of itemMatches) {
    const title = extractXmlTag(itemXml, 'title');
    const link = extractXmlTag(itemXml, 'link');
    const pubDate = extractXmlTag(itemXml, 'pubDate');
    if (!title || !link) continue;

    const lower = `${title} ${extractXmlTag(itemXml, 'description')}`.toLowerCase();
    const relevant = SCHEME_RSS_KEYWORDS.some((kw) => lower.includes(kw));
    if (!relevant) continue;

    parsed.push({
      title: truncateAtWordBoundary(title, 180),
      link: link.slice(0, 400),
      pubDate: pubDate.slice(0, 60),
      feedName,
    });
  }

  return parsed.slice(0, 12);
}

export function rssHeadlineToScheme(headline: SchemeFeedHeadline): Scheme {
  const today = new Date().toISOString().slice(0, 10);
  const cleanTitle = headline.title.replace(/^(Cabinet approves|Union Minister.*?launches|PM.*?launches)\s+/i, '').trim();
  const title = truncateAtWordBoundary(cleanTitle.length >= 6 ? cleanTitle : headline.title, SCHEME_LIMITS.titleMax);

  return normalizeSchemeForFirestore(
    {
      id: toSafeSchemeId(`pib-${title}`, 'pib'),
      title,
      shortTitle: truncateAtWordBoundary(title, 60),
      category: sanitizeSchemeCategory(headline.title),
      department: headline.feedName || 'Press Information Bureau (Government of India)',
      level: 'Central',
      state: 'All India',
      description: `Official government announcement published via ${headline.feedName}: ${headline.title}. Review the official press release and linked ministry portal for eligibility and rollout dates.`,
      benefits: ['Official central announcement — verify citizen benefit & rollout schedule via PIB press release.'],
      eligibilitySummary: 'Refer to the official PIB press release and corresponding ministry portal for citizen criteria.',
      requiredDocuments: ['Government Photo ID', 'Relevant Citizen / Beneficiary Proof'],
      applicationSteps: [`Read the official PIB announcement at ${headline.link} and follow linked ministry instructions.`],
      deadline: 'Ongoing',
      applicationStatus: 'Open',
      officialWebsite: headline.link,
      sourceName: headline.feedName || 'Press Information Bureau (Government of India)',
      sourceUrl: headline.link,
      verifiedSource: false,
      verificationLabel: 'Auto-discovered — Verification Pending',
      isDemoSample: false,
      lastUpdated: today,
    },
    {
      isPublished: true,
      sourceFeed: `${headline.feedName} RSS`,
      discoveredAt: today,
    },
  );
}
