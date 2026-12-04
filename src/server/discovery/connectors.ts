import { isStrictOfficialGovUrl, parseOfficialFeedXml } from './processor.ts';
import type { DiscoverySourceDefinition, SourceFetchResult } from './types.ts';

export function getConfiguredDiscoverySources(
  env: Record<string, string | undefined> = process.env,
): DiscoverySourceDefinition[] {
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

  // Permitted National Career Service announcement feed (only active if official feed URL configured)
  const ncsFeedUrl = (env.NCS_ANNOUNCEMENTS_FEED_URL || '').trim();
  sources.push({
    id: 'ncs-official-portal',
    name: 'National Career Service (NCS) — Ministry of Labour & Employment',
    websiteUrl: 'https://www.ncs.gov.in/',
    feedUrl: ncsFeedUrl && isStrictOfficialGovUrl(ncsFeedUrl) ? ncsFeedUrl : undefined,
    sourceType: ncsFeedUrl ? 'rss_feed' : 'authorized_portal',
    defaultCategoryHint: 'job',
    enabled: Boolean(ncsFeedUrl && isStrictOfficialGovUrl(ncsFeedUrl)),
    statusNote: ncsFeedUrl
      ? undefined
      : 'Portal registered; HTML scraping disabled. Set NCS_ANNOUNCEMENTS_FEED_URL when an official NCS feed is approved.',
  });

  // Authorized myScheme / API Setu integration — strictly disabled unless explicitly enabled & credentialed
  const apiSetuEnabled = (env.API_SETU_ENABLED || '').trim().toLowerCase() === 'true';
  const apiSetuEndpoint = (env.API_SETU_ENDPOINT_URL || '').trim();
  const apiSetuKey = (env.API_SETU_API_KEY || '').trim();
  const apiSetuReady =
    apiSetuEnabled && Boolean(apiSetuKey) && isStrictOfficialGovUrl(apiSetuEndpoint);

  sources.push({
    id: 'apisetu-myscheme',
    name: 'API Setu / myScheme Authorized Gateway',
    websiteUrl: 'https://www.myscheme.gov.in/',
    feedUrl: apiSetuReady ? apiSetuEndpoint : undefined,
    sourceType: 'official_api',
    defaultCategoryHint: 'scheme',
    enabled: apiSetuReady,
    requiresCredentials: true,
    statusNote: apiSetuReady
      ? undefined
      : 'Disabled by default until official API Setu / myScheme access credentials are approved.',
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
      skippedReason: source.statusNote || 'Source disabled or awaiting official feed approval.',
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

  try {
    const headers: Record<string, string> = {
      'User-Agent': 'JanSathiAI-OfficialFeedSync/2.0',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json',
    };

    if (source.id === 'apisetu-myscheme' && env.API_SETU_API_KEY) {
      headers['X-APISETU-APIKEY'] = env.API_SETU_API_KEY.trim();
      if (env.API_SETU_CLIENT_ID) {
        headers['X-APISETU-CLIENTID'] = env.API_SETU_CLIENT_ID.trim();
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
        const link = String(r.url || r.officialWebsite || r.applicationUrl || source.websiteUrl).trim();
        const pubDate = r.publishedAt || r.updatedAt || r.pubDate || null;
        return {
          title,
          description,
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

export async function fetchAllDiscoverySources(
  sources: DiscoverySourceDefinition[] = getConfiguredDiscoverySources(),
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<SourceFetchResult[]> {
  return Promise.all(sources.map((src) => fetchDiscoverySource(src, fetchImpl, env)));
}
