import {
  getOptionalIntegrationsStatus,
  isValidNcsFeedUrl,
  isValidOptionalCredential,
} from '../integrationsStatus.ts';
import { isStrictOfficialGovUrl, parseOfficialFeedXml } from './processor.ts';
import type { DiscoverySourceDefinition, SourceFetchResult } from './types.ts';

export function getConfiguredDiscoverySources(
  env: Record<string, string | undefined> = process.env,
): DiscoverySourceDefinition[] {
  const integrationStatus = getOptionalIntegrationsStatus(env);

  const sources: DiscoverySourceDefinition[] = [
    {
      id: 'pib-national-releases',
      name: 'Press Information Bureau (PIB India) — National Releases',
      websiteUrl: 'https://pib.gov.in/',
      feedUrl: 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=3',
      sourceType: 'rss_feed',
      defaultCategoryHint: 'scheme',
      enabled: true,
    },
    {
      id: 'pib-central-ministries',
      name: 'Press Information Bureau (PIB India) — Central Ministries',
      websiteUrl: 'https://pib.gov.in/',
      feedUrl: 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=1',
      sourceType: 'rss_feed',
      defaultCategoryHint: 'scheme',
      enabled: true,
    },
    {
      id: 'newsonair-gov-national',
      name: 'Prasar Bharati / Akashvani News (newsonair.gov.in)',
      websiteUrl: 'https://www.newsonair.gov.in/',
      feedUrl: 'https://www.newsonair.gov.in/rss-feeds/',
      sourceType: 'rss_feed',
      defaultCategoryHint: 'scheme',
      enabled: true,
    },
  ];

  // Permitted National Career Service announcement feed (runs ONLY when a valid official feed URL is configured)
  sources.push({
    id: 'ncs-official-portal',
    name: 'National Career Service (NCS) — Ministry of Labour & Employment',
    websiteUrl: 'https://www.ncs.gov.in/',
    feedUrl: integrationStatus.ncs.available ? integrationStatus.ncs.configuredUrl : undefined,
    sourceType: integrationStatus.ncs.available ? 'rss_feed' : 'authorized_portal',
    defaultCategoryHint: 'job',
    enabled: integrationStatus.ncs.available,
    statusNote: integrationStatus.ncs.available ? undefined : integrationStatus.ncs.reason,
  });

  // Authorized myScheme / API Setu integration — strictly optional and disabled unless explicitly enabled & credentialed
  sources.push({
    id: 'apisetu-myscheme',
    name: 'API Setu / myScheme Authorized Gateway',
    websiteUrl: 'https://www.myscheme.gov.in/',
    feedUrl: integrationStatus.apiSetu.available
      ? integrationStatus.apiSetu.configuredUrl
      : undefined,
    sourceType: 'official_api',
    defaultCategoryHint: 'scheme',
    enabled: integrationStatus.apiSetu.available,
    requiresCredentials: true,
    statusNote: integrationStatus.apiSetu.available
      ? undefined
      : integrationStatus.apiSetu.reason,
  });

  // Optional admin-configured extra official .gov.in / .nic.in RSS/Atom URLs
  const extraRaw = (env.EXTRA_GOV_RSS_URLS || '').trim();
  if (extraRaw) {
    const urls = extraRaw
      .split(',')
      .map((u) => u.trim())
      .filter((u) => isStrictOfficialGovUrl(u))
      .slice(0, 6);

    urls.forEach((feedUrl, idx) => {
      const parsed = new URL(feedUrl);
      sources.push({
        id: `custom-gov-rss-${idx + 1}`,
        name: `Official Gov Feed (${parsed.hostname})`,
        websiteUrl: parsed.origin,
        feedUrl,
        sourceType: 'rss_feed',
        enabled: true,
      });
    });
  }

  return sources;
}

export async function fetchDiscoverySource(
  source: DiscoverySourceDefinition,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<SourceFetchResult> {
  if (!source.enabled || !source.feedUrl) {
    return {
      source,
      ok: false,
      items: [],
      skippedReason: source.statusNote || 'Optional source disabled when credentials/feed unavailable.',
    };
  }

  if (!isStrictOfficialGovUrl(source.feedUrl)) {
    return {
      source,
      ok: false,
      items: [],
      error: 'Blocked non-official feed URL.',
    };
  }

  if (source.id === 'ncs-official-portal' && !isValidNcsFeedUrl(source.feedUrl)) {
    return {
      source,
      ok: false,
      items: [],
      skippedReason: 'Optional NCS integration skipped: configured URL is not a valid official feed URL.',
    };
  }

  if (source.id === 'apisetu-myscheme' && !isValidOptionalCredential(env.API_SETU_API_KEY)) {
    return {
      source,
      ok: false,
      items: [],
      skippedReason: 'Optional API Setu integration disabled: credentials not configured.',
    };
  }

  try {
    const headers: Record<string, string> = {
      'User-Agent': 'JanSathiAI-OfficialFeedSync/2.0',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json',
    };

    if (source.id === 'apisetu-myscheme' && isValidOptionalCredential(env.API_SETU_API_KEY)) {
      headers['X-APISETU-APIKEY'] = env.API_SETU_API_KEY!.trim();
      if (isValidOptionalCredential(env.API_SETU_CLIENT_ID)) {
        headers['X-APISETU-CLIENTID'] = env.API_SETU_CLIENT_ID!.trim();
      }
    }

    const res = await fetchImpl(source.feedUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        source,
        ok: false,
        items: [],
        error: `HTTP ${res.status} from ${source.name}`,
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawBody = await res.text();

    if (source.sourceType === 'official_api' || contentType.includes('application/json')) {
      const parsedJson = parseAuthorizedApiPayload(rawBody, source);
      return {
        source,
        ok: true,
        items: parsedJson,
      };
    }

    const items = parseOfficialFeedXml(rawBody, source);
    return {
      source,
      ok: true,
      items,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Feed fetch failed';
    return {
      source,
      ok: false,
      items: [],
      error: message.slice(0, 180),
    };
  }
}

export function parseAuthorizedApiPayload(
  rawBody: string,
  source: DiscoverySourceDefinition,
): ReturnType<typeof parseOfficialFeedXml> {
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    const records: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? ((parsed as Record<string, unknown>).schemes as unknown[]) ||
          ((parsed as Record<string, unknown>).items as unknown[]) ||
          ((parsed as Record<string, unknown>).data as unknown[]) ||
          []
        : [];

    if (!Array.isArray(records)) return [];

    return records
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r) => {
        const title = String(r.title || r.schemeName || r.name || '').trim();
        const description = String(r.description || r.summary || r.briefDescription || '').trim();
        const sourceContent = [
          typeof r.content === 'string' ? r.content : '',
          typeof r.fullText === 'string' ? r.fullText : '',
          typeof r.eligibilityCriteria === 'string' ? r.eligibilityCriteria : '',
          typeof r.benefits === 'string' ? r.benefits : '',
        ]
          .filter(Boolean)
          .join(' ')
          .trim();
        const link = String(r.url || r.officialWebsite || r.applicationUrl || source.websiteUrl).trim();
        const pubDate = r.publishedAt || r.updatedAt || r.pubDate || null;
        return {
          title,
          description,
          ...(sourceContent ? { sourceContent: sourceContent.slice(0, 4000) } : {}),
          link,
          sourceUrl: link,
          publicationDateRaw: pubDate ? String(pubDate) : null,
          categories: Array.isArray(r.tags) ? r.tags.map((t) => String(t)) : [],
          feedId: source.id,
          feedName: source.name,
          feedWebsiteUrl: source.websiteUrl,
          sourceType: source.sourceType,
          rawMetadata: r,
        };
      })
      .filter((item) => item.title.length > 0 && item.link.length > 0);
  } catch {
    return [];
  }
}

export function extractOfficialHtmlText(rawHtml: string, maxChars = 4000): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  return rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

export async function enrichItemsWithOfficialSourceContent(
  items: ReturnType<typeof parseOfficialFeedXml>,
  fetchImpl: typeof fetch = fetch,
  options?: { maxItems?: number; timeoutMs?: number },
): Promise<ReturnType<typeof parseOfficialFeedXml>> {
  const maxItems = Math.max(0, Math.min(20, options?.maxItems ?? 12));
  const timeoutMs = Math.max(500, Math.min(8000, options?.timeoutMs ?? 3500));
  if (maxItems === 0 || items.length === 0) return items;

  const enriched = items.map((item) => ({ ...item }));
  const candidates = enriched
    .filter((item) => {
      if (item.sourceContent && item.sourceContent.trim().length > 80) return false;
      if ((item.description || '').trim().length >= 220) return false;
      const targetUrl = item.sourceUrl || item.link;
      if (!isStrictOfficialGovUrl(targetUrl)) return false;
      if (/PhotoGallery|VideoGallery/i.test(targetUrl)) return false;
      return true;
    })
    .slice(0, maxItems);

  const concurrency = 4;
  for (let i = 0; i < candidates.length; i += concurrency) {
    const chunk = candidates.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (item) => {
        const targetUrl = item.sourceUrl || item.link;
        try {
          const res = await fetchImpl(targetUrl, {
            method: 'GET',
            headers: {
              'User-Agent': 'JanSathiAI-OfficialFeedSync/2.0',
              Accept: 'text/html, application/xhtml+xml, text/plain',
            },
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (!res.ok) return;
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType && !contentType.includes('text/') && !contentType.includes('xml') && !contentType.includes('html')) {
            return;
          }
          const html = await res.text();
          const extracted = extractOfficialHtmlText(html, 4000);
          if (extracted.length > 40) {
            item.sourceContent = extracted;
          }
        } catch {
          // Non-blocking: fall back to RSS title + description cleanly
        }
      }),
    );
  }

  return enriched;
}

export async function fetchAllDiscoverySources(
  sources: DiscoverySourceDefinition[] = getConfiguredDiscoverySources(),
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<SourceFetchResult[]> {
  return Promise.all(sources.map((src) => fetchDiscoverySource(src, fetchImpl, env)));
}
