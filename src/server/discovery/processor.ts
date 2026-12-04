import { INDIAN_STATES } from '../../data/constants.ts';
import { sanitizeSchemeCategory, truncateAtWordBoundary } from '../../utils/schemeSync.ts';
import type {
  DiscoveryProcessOutput,
  DiscoverySourceDefinition,
  ExistingOpportunityFingerprint,
  ExpiredOpportunityUpdate,
  ProcessedOpportunityCandidate,
  RawDiscoveredItem,
  RejectedDiscoveryRecord,
} from './types.ts';

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
]);

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const SCHEME_DISCOVERY_KEYWORDS = [
  'yojana',
  'scheme',
  'scholarship',
  'fellowship',
  'pradhan mantri',
  'pm-',
  'abhiyaan',
  'abhiyan',
  'nidhi',
  'subsidy',
  'pension',
  'kisan',
  'ayushman',
  'awas',
  'kaushal',
  'livelihood',
  'welfare',
  'grant',
  'beneficiar',
  'financial assistance',
  'credit guarantee',
  'cabinet approves',
  'mudra',
  'svanidhi',
  'vishwakarma',
  'surya ghar',
];

const JOB_VACANCY_KEYWORDS = [
  'recruitment',
  'vacancy',
  'vacancies',
  'notification',
  'combined graduate level',
  'cgl',
  'chsl',
  'ssc ',
  'upsc',
  'ibps',
  'rrb ',
  'railway recruitment',
  'apprentice',
  'apprenticeship',
  'walk-in interview',
  'direct recruitment',
  'posts of',
  'apply online for post',
  'constable',
  'sub-inspector',
  'probationary officer',
];

const EMPLOYMENT_PORTAL_KEYWORDS = [
  'national career service',
  'ncs portal',
  'employment exchange portal',
  'career guidance portal',
  'jobseeker registration',
  'rojgar sangam portal',
  'rozgar mela portal',
  'official employment portal',
];

const REJECTED_NOISE_PATTERNS = [
  /FrontPhotoGallery\.aspx/i,
  /PhotoGallery/i,
  /VideoGallery/i,
];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local')
  ) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4Match) return false;
  const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * Strictly validates official Indian government domains (.gov.in / .nic.in only).
 * Deliberately rejects .org.in, .com, private IPs, and javascript:/data: URLs.
 */
export function isStrictOfficialGovUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || isPrivateOrLoopbackHost(host)) {
      return false;
    }
    return (
      host === 'gov.in' ||
      host.endsWith('.gov.in') ||
      host === 'nic.in' ||
      host.endsWith('.nic.in')
    );
  } catch {
    return false;
  }
}

export function canonicalizeUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    parsed.hash = '';
    const hostname = parsed.hostname.toLowerCase();
    parsed.hostname = hostname;

    const keptParams: Array<[string, string]> = [];
    parsed.searchParams.forEach((val, key) => {
      if (!TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        keptParams.push([key, val]);
      }
    });
    keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
    );
    parsed.search = '';
    for (const [k, v] of keptParams) {
      parsed.searchParams.append(k, v);
    }

    let pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname) pathname = '/';
    parsed.pathname = pathname;
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildValidatedIsoDate(year: number, month: number, day: number): string | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Deterministically parses ISO, RFC 2822, DD-MM-YYYY (e.g. NewsOnAir '04-12-2026 | 12:22 pm'),
 * DD/MM/YYYY, and 'DD Month YYYY' / 'Month DD, YYYY' formats into strict YYYY-MM-DD.
 */
export function parseFlexibleDate(rawDate: string | null | undefined): string | null {
  if (!rawDate || typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  // Strip trailing '| 12:22 pm' time clause used by Indian government RSS feeds
  const withoutPipeTime = trimmed.split('|')[0].trim();

  // 1. YYYY-MM-DD (or leading ISO timestamp)
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T|\s|$)/.exec(withoutPipeTime);
  if (isoMatch) {
    return buildValidatedIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(withoutPipeTime);
  if (dmyMatch) {
    return buildValidatedIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // 3. DD Month YYYY (e.g. 31 December 2026)
  const dMonthYMatch = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(withoutPipeTime);
  if (dMonthYMatch) {
    const month = MONTH_MAP[dMonthYMatch[2].toLowerCase()];
    if (month) {
      return buildValidatedIsoDate(Number(dMonthYMatch[3]), month, Number(dMonthYMatch[1]));
    }
  }

  // 4. Month DD, YYYY (e.g. December 31, 2026)
  const monthDYMatch = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(withoutPipeTime);
  if (monthDYMatch) {
    const month = MONTH_MAP[monthDYMatch[1].toLowerCase()];
    if (month) {
      return buildValidatedIsoDate(Number(monthDYMatch[3]), month, Number(monthDYMatch[2]));
    }
  }

  // 5. RFC 2822 fallback (e.g. Thu, 20 Nov 2026 10:00:00 GMT)
  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    const d = new Date(parsedMs);
    return buildValidatedIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  return null;
}

export function extractDeadlineIso(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const deadlineCueRegex =
    /(?:last\s+date(?:\s+to\s+apply|\s+for\s+submission)?|closing\s+date|apply\s+(?:on\s+or\s+)?before|application\s+deadline|valid\s+(?:till|upto|up\s+to)|deadline)\s*(?:is|:|-|on)?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i;
  const match = deadlineCueRegex.exec(text);
  if (!match || !match[1]) return null;
  return parseFlexibleDate(match[1]);
}

export function isDeadlineExpired(
  deadlineRaw: string | null | undefined,
  todayIso: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (!deadlineRaw || typeof deadlineRaw !== 'string') return false;
  const normalized = parseFlexibleDate(deadlineRaw);
  if (!normalized) return false;
  return normalized < todayIso;
}

function decodeXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFirstTag(block: string, tags: string[]): string {
  for (const tag of tags) {
    const regex = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const match = regex.exec(block);
    if (match && match[1]) {
      const cleaned = decodeXmlText(match[1]);
      if (cleaned) return cleaned;
    }
  }
  return '';
}

function extractAllTags(block: string, tag: string): string[] {
  const regex = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    const cleaned = decodeXmlText(match[1] || '');
    if (cleaned) results.push(cleaned);
  }
  return results;
}

function extractAtomLink(block: string): string {
  const alternateMatch = /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
  if (alternateMatch?.[1]) return alternateMatch[1].trim();
  const hrefMatch = /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
  if (hrefMatch?.[1]) return hrefMatch[1].trim();
  return extractFirstTag(block, ['link', 'guid']);
}

export function parseOfficialFeedXml(
  xml: string,
  source: Pick<DiscoverySourceDefinition, 'id' | 'name' | 'websiteUrl' | 'feedUrl' | 'sourceType'>,
): RawDiscoveredItem[] {
  if (!xml || typeof xml !== 'string') return [];

  const rssItems = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  const atomEntries = xml.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) || [];
  const rawBlocks = rssItems.length > 0 ? rssItems : atomEntries;
  const isAtom = rssItems.length === 0 && atomEntries.length > 0;

  const items: RawDiscoveredItem[] = [];

  for (const block of rawBlocks) {
    const title = extractFirstTag(block, ['title']);
    const link = isAtom ? extractAtomLink(block) : extractFirstTag(block, ['link', 'guid']);
    const description = extractFirstTag(block, ['description', 'summary', 'content', 'content:encoded']);
    const publicationDateRaw =
      extractFirstTag(block, ['pubDate', 'published', 'updated', 'dc:date']) || null;
    const categories = extractAllTags(block, 'category');

    if (!title || !link) continue;

    items.push({
      title,
      description,
      link,
      sourceUrl: link,
      publicationDateRaw,
      categories,
      feedId: source.id,
      feedName: source.name,
      feedWebsiteUrl: source.websiteUrl,
      sourceType: source.sourceType,
    });
  }

  return items;
}

export function classifyDiscoveryItem(item: RawDiscoveredItem): {
  relevant: boolean;
  category: 'scheme' | 'job';
  isEmploymentPortal: boolean;
  reason?: string;
} {
  if (REJECTED_NOISE_PATTERNS.some((re) => re.test(item.link) || re.test(item.sourceUrl))) {
    return {
      relevant: false,
      category: 'scheme',
      isEmploymentPortal: false,
      reason: 'Media gallery link rather than scheme/recruitment announcement',
    };
  }

  const haystack = `${item.title} ${item.description} ${item.categories.join(' ')}`.toLowerCase();

  const isPortal = EMPLOYMENT_PORTAL_KEYWORDS.some((kw) => haystack.includes(kw));
  const hasJobKeyword = JOB_VACANCY_KEYWORDS.some((kw) => haystack.includes(kw));
  const hasSchemeKeyword = SCHEME_DISCOVERY_KEYWORDS.some((kw) => haystack.includes(kw));

  if (isPortal) {
    return {
      relevant: true,
      category: 'job',
      isEmploymentPortal: true,
    };
  }

  if (hasJobKeyword && !hasSchemeKeyword) {
    return {
      relevant: true,
      category: 'job',
      isEmploymentPortal: false,
    };
  }

  if (hasSchemeKeyword) {
    return {
      relevant: true,
      category: 'scheme',
      isEmploymentPortal: false,
    };
  }

  if (hasJobKeyword) {
    return {
      relevant: true,
      category: 'job',
      isEmploymentPortal: false,
    };
  }

  return {
    relevant: false,
    category: 'scheme',
    isEmploymentPortal: false,
    reason: 'Announcement did not match citizen welfare scheme or government recruitment criteria',
  };
}

export function extractDepartment(text: string, fallbackSourceName: string): string {
  const ministryMatch =
    /\b(Ministry\s+of\s+[A-Z][A-Za-z,&\-\s]{2,70}?)(?=\s+(?:launches|approves|invites|releases|announces|for|to|in|under|on|and\s+the)\b|[.,;]|$)/i.exec(
      text,
    );
  if (ministryMatch?.[1]) {
    return truncateAtWordBoundary(ministryMatch[1].trim(), 140);
  }

  const deptMatch =
    /\b(Department\s+of\s+[A-Z][A-Za-z,&\-\s]{2,70}?)(?=\s+(?:launches|approves|invites|releases|announces|for|to|in|under|on)\b|[.,;]|$)/i.exec(
      text,
    );
  if (deptMatch?.[1]) {
    return truncateAtWordBoundary(deptMatch[1].trim(), 140);
  }

  const bodyPatterns: Array<[RegExp, string]> = [
    [/\bUPSC\b/i, 'Union Public Service Commission (UPSC)'],
    [/\bSSC\b/i, 'Staff Selection Commission (SSC)'],
    [/\bIBPS\b/i, 'Institute of Banking Personnel Selection (IBPS)'],
    [/\bAICTE\b/i, 'All India Council for Technical Education (AICTE)'],
    [/\bNational Career Service\b|\bNCS\b/i, 'Ministry of Labour & Employment (NCS)'],
  ];
  for (const [pattern, label] of bodyPatterns) {
    if (pattern.test(text)) return label;
  }

  return truncateAtWordBoundary(fallbackSourceName, 140);
}

export function extractStateScope(text: string): { stateScope: 'national' | 'state'; state: string } {
  const lower = text.toLowerCase();
  for (const stateName of INDIAN_STATES) {
    const stateLower = stateName.toLowerCase();
    if (
      lower.includes(`government of ${stateLower}`) ||
      lower.includes(`${stateLower} government`) ||
      lower.includes(`${stateLower} cabinet`) ||
      lower.includes(`${stateLower} state`)
    ) {
      return { stateScope: 'state', state: stateName };
    }
  }
  return { stateScope: 'national', state: 'All India' };
}

export function extractEligibilityHints(
  text: string,
  category: 'scheme' | 'job',
  isEmploymentPortal: boolean,
): Record<string, unknown> {
  const hints: Record<string, unknown> = {
    summary:
      category === 'job'
        ? isEmploymentPortal
          ? 'Refer to the official employment portal for candidate registration and service eligibility.'
          : 'Refer to the official recruitment notification for post-wise age, education, and category criteria.'
        : 'Refer to the official government announcement and portal guidelines for beneficiary eligibility.',
    topical_category: category === 'job' ? 'Employment' : sanitizeSchemeCategory(text),
    opportunity_kind: category === 'job' ? (isEmploymentPortal ? 'employment_portal' : 'vacancy') : 'scheme',
    ...(category === 'job'
      ? { opportunity_type: isEmploymentPortal ? 'portal' : 'vacancy' }
      : {}),
  };

  const incomeMatch = /(?:income|ceiling|limit)[^.\d]{0,25}(?:rs\.?|inr)\s*([\d.,]+)\s*(lakh|crore)?/i.exec(text);
  if (incomeMatch?.[1]) {
    const base = Number(incomeMatch[1].replace(/,/g, ''));
    if (Number.isFinite(base) && base > 0) {
      const unit = (incomeMatch[2] || '').toLowerCase();
      const inr = unit === 'lakh' ? base * 100000 : unit === 'crore' ? base * 10000000 : base;
      hints.income_limit_inr = Math.round(inr);
    }
  }

  const vacancyMatch = /(\d{1,6})\s+(?:vacancies|posts)\b/i.exec(text);
  if (vacancyMatch?.[1] && category === 'job' && !isEmploymentPortal) {
    const count = Number(vacancyMatch[1]);
    if (Number.isFinite(count) && count > 0) {
      hints.vacancies = count;
    }
  }

  return hints;
}

export function normalizeTitleFingerprint(title: string): string {
  return title
    .toLowerCase()
    .replace(/^(cabinet approves|union minister.*?launches|pm.*?launches)\s+/i, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function readMetaString(container: unknown, key: string): string | null {
  if (!container || typeof container !== 'object' || Array.isArray(container)) return null;
  const record = container as Record<string, unknown>;
  const meta = record._sourceMeta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const val = (meta as Record<string, unknown>)[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

export function processDiscoveredItems(
  rawItems: RawDiscoveredItem[],
  existingOpportunities: ExistingOpportunityFingerprint[],
  now: Date = new Date(),
): DiscoveryProcessOutput {
  const todayIso = now.toISOString().slice(0, 10);
  const discoveredAtIso = now.toISOString();

  const seenCanonicalUrls = new Set<string>();
  const seenTitleKeys = new Set<string>();

  const expiredUpdates: ExpiredOpportunityUpdate[] = [];
  for (const existing of existingOpportunities) {
    const appCanonical = canonicalizeUrl(existing.application_url);
    if (appCanonical) seenCanonicalUrls.add(appCanonical);

    const metaAppCanonical = canonicalizeUrl(readMetaString(existing.eligibility, 'canonicalUrl'));
    if (metaAppCanonical) seenCanonicalUrls.add(metaAppCanonical);

    const metaSourceCanonical = canonicalizeUrl(readMetaString(existing.eligibility, 'sourceUrl'));
    if (metaSourceCanonical) seenCanonicalUrls.add(metaSourceCanonical);

    const titleKey = normalizeTitleFingerprint(existing.title || '');
    if (titleKey) seenTitleKeys.add(titleKey);

    const isCurrentlyActive = String(existing.status || '').trim().toLowerCase() === 'active';
    if (isCurrentlyActive && isDeadlineExpired(existing.application_deadline, todayIso)) {
      const normalizedDeadline = parseFlexibleDate(existing.application_deadline);
      if (normalizedDeadline) {
        expiredUpdates.push({
          id: existing.id,
          title: existing.title,
          applicationDeadline: normalizedDeadline,
        });
      }
    }
  }

  const candidates: ProcessedOpportunityCandidate[] = [];
  const rejected: RejectedDiscoveryRecord[] = [];
  let duplicatesSkipped = 0;

  for (const item of rawItems) {
    const cleanTitle = truncateAtWordBoundary(item.title, 200);
    if (cleanTitle.length < 6) {
      rejected.push({
        title: item.title || '(Empty title)',
        sourceUrl: item.sourceUrl,
        feedName: item.feedName,
        reason: 'Title too short or missing',
      });
      continue;
    }

    if (!isStrictOfficialGovUrl(item.link) || !isStrictOfficialGovUrl(item.sourceUrl)) {
      rejected.push({
        title: cleanTitle,
        sourceUrl: item.sourceUrl || item.link,
        feedName: item.feedName,
        reason: 'Rejected non-official or invalid URL (strict .gov.in / .nic.in HTTPS/HTTP required)',
      });
      continue;
    }

    const classification = classifyDiscoveryItem(item);
    if (!classification.relevant) {
      rejected.push({
        title: cleanTitle,
        sourceUrl: item.sourceUrl,
        feedName: item.feedName,
        reason: classification.reason || 'Not relevant to citizen schemes or public jobs',
      });
      continue;
    }

    const canonicalApplicationUrl = canonicalizeUrl(item.link);
    const canonicalSourceUrl = canonicalizeUrl(item.sourceUrl);
    if (!canonicalApplicationUrl || !canonicalSourceUrl) {
      rejected.push({
        title: cleanTitle,
        sourceUrl: item.sourceUrl,
        feedName: item.feedName,
        reason: 'URL could not be canonicalized cleanly',
      });
      continue;
    }

    const titleKey = normalizeTitleFingerprint(cleanTitle);
    if (
      seenCanonicalUrls.has(canonicalApplicationUrl) ||
      seenCanonicalUrls.has(canonicalSourceUrl) ||
      (titleKey && seenTitleKeys.has(titleKey))
    ) {
      duplicatesSkipped++;
      continue;
    }

    seenCanonicalUrls.add(canonicalApplicationUrl);
    seenCanonicalUrls.add(canonicalSourceUrl);
    if (titleKey) seenTitleKeys.add(titleKey);

    const combinedText = `${cleanTitle}. ${item.description || ''}`.trim();
    const publicationDate = parseFlexibleDate(item.publicationDateRaw);
    const applicationDeadline = extractDeadlineIso(combinedText);
    const expired = isDeadlineExpired(applicationDeadline, todayIso);
    const department = extractDepartment(combinedText, item.feedName);
    const { stateScope, state } = extractStateScope(combinedText);

    const description = item.description
      ? truncateAtWordBoundary(item.description, 1200)
      : truncateAtWordBoundary(
          `Official announcement from ${item.feedName}: ${cleanTitle}. Pending moderator review against linked government circular.`,
          1200,
        );

    const baseEligibility = extractEligibilityHints(
      combinedText,
      classification.category,
      classification.isEmploymentPortal,
    );

    const sourceMeta = {
      sourceUrl: item.sourceUrl.slice(0, 400),
      canonicalSourceUrl,
      canonicalUrl: canonicalApplicationUrl,
      publicationDate,
      feedId: item.feedId,
      feedName: item.feedName,
      sourceType: item.sourceType,
      discoveredAt: discoveredAtIso,
      opportunityKind: classification.category === 'job'
        ? classification.isEmploymentPortal
          ? 'employment_portal'
          : 'vacancy'
        : 'scheme',
    };

    const eligibility: Record<string, unknown> = {
      ...baseEligibility,
      _sourceMeta: sourceMeta,
    };

    const benefits: Record<string, unknown> = {
      summary:
        classification.category === 'job'
          ? classification.isEmploymentPortal
            ? 'Official government employment portal services and vacancy search.'
            : 'Public-sector recruitment opportunity — review the official notice for pay scale and selection stages.'
          : 'Discovered from an official government announcement feed — pending human verification before publication.',
      items: [description],
      _sourceMeta: sourceMeta,
    };

    candidates.push({
      category: classification.category,
      isEmploymentPortal: classification.isEmploymentPortal,
      title: cleanTitle,
      description,
      department,
      stateScope,
      state,
      eligibility,
      benefits,
      applicationUrl: item.link.slice(0, 400),
      canonicalApplicationUrl,
      canonicalSourceUrl,
      applicationDeadline,
      publicationDate,
      // Strict requirement: newly discovered announcements MUST stay pending verification
      verificationStatus: 'pending',
      status: expired ? 'expired' : 'active',
      sourceIdRef: item.feedId,
      sourceName: item.feedName,
      sourceWebsiteUrl: item.feedWebsiteUrl,
      sourceType: item.sourceType,
    });
  }

  return {
    candidates,
    expiredUpdates,
    duplicatesSkipped,
    rejected,
  };
}
