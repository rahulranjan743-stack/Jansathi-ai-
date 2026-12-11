import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assessCandidateEvidence,
  buildCanonicalSlug,
  classifyCatalogRecordType,
  classifyCatalogTopicalCategory,
  classifyHistoricalSchemeCategory,
  detectCandidateDuplicates,
  deterministicCandidateUuid,
  extractBeneficiaryGroups,
  extractSchemeAliases,
  inferJurisdictionFromText,
  type CatalogCandidateRecord,
  type CatalogScope,
  type ExistingCatalogFingerprint,
} from '../../utils/agricultureCatalog.ts';
import { SCHEME_CATEGORIES } from '../../data/constants.ts';
import type { SchemeCategory } from '../../types/index.ts';
import {
  extractSchemeFromHtmlDocument,
  extractSchemeFromPdfBuffer,
  parseCsvRecords,
  parseIsoDateOrNull,
  parseRssOrAtomFeedItems,
  parseSitemapXmlUrls,
  sha256Hex,
} from './documentExtractor.ts';
import {
  getDefaultOfficialSourceRegistry,
  isOfficialCatalogUrl,
  isScrapingProhibitedHost,
  parseRobotsTxtBlocksRootOrPath,
} from './sourceRegistry.ts';
import { isValidOptionalCredential } from '../integrationsStatus.ts';
import type {
  CatalogBatchManifest,
  OfficialSourceRegistryEntry,
  SourceCollectionOutcome,
  StagedCatalogBatch,
} from './types.ts';

export interface RunCatalogAcquisitionOptions {
  phase?: 'agriculture_first' | 'multi_sector';
  sourceIds?: string[];
  maxDocsPerSource?: number;
  dataGovResourceIds?: string[];
  fetchImpl?: typeof fetch;
  supabaseReadClient?: SupabaseClient | null;
  env?: Record<string, string | undefined>;
  warnFn?: (message: string) => void;
}

const SCHEME_DISCOVERY_KEYWORDS_REGEX =
  /\b(scheme|schemes|yojana|mission|programme|program|abhiyan|subsidy|assistance|grant|loan|credit|insurance|bima|scholarship|fellowship|stipend|pension|awas|awaas|kisan|krishi|fpo|horticulture|fisheries|aquaculture|livestock|dairy|irrigation|machinery|smam|seed|fertilizer|organic|entrepreneur|training|skill|apprentice|employment|women|mahila|divyang|disability|tribal|minority|guideline|circular|benefit)\b/i;

function inferLifecycleStatus(text: string, deadline: string | null): CatalogCandidateRecord['lifecycleStatus'] {
  const lower = text.toLowerCase();
  if (/\b(discontinued|withdrawn|subsumed into|merged with|closed permanently)\b/i.test(lower)) {
    return 'discontinued';
  }
  if (deadline) {
    const ms = Date.parse(deadline);
    if (!Number.isNaN(ms) && ms < Date.now() - 86_400_000) {
      return 'expired';
    }
  }
  if (/\b(archived|inactive|suspended|on hold)\b/i.test(lower)) {
    return 'inactive';
  }
  return 'active';
}

function buildCandidateFromExtracted(params: {
  source: OfficialSourceRegistryEntry;
  sourceDocUrl: string;
  title: string;
  description: string | null;
  benefits: string[];
  eligibility: string | null;
  applicationProcess: string[];
  applicationUrl: string | null;
  publicationDate: string | null;
  mimeType: string;
  contentSha256: string | null;
  rawText: string;
  retrievedAt: string;
}): CatalogCandidateRecord {
  const fullText = `${params.title} ${params.description || ''} ${params.rawText.slice(0, 2000)}`;
  const hintCategory: SchemeCategory | undefined =
    params.source.sectorFocus !== 'All Sectors' ? params.source.sectorFocus : undefined;
  const classified = classifyCatalogTopicalCategory(fullText, hintCategory);
  const department = params.source.departmentOrMinistry || params.source.name;
  const historicalCategory = classifyHistoricalSchemeCategory(
    fullText,
    classified.topicalCategory,
    department,
  );
  const recordClassification = classifyCatalogRecordType({
    title: params.title,
    description: `${params.description || ''} ${params.benefits.join(' ')} ${params.eligibility || ''}`.trim(),
    url: params.sourceDocUrl,
    mimeType: params.mimeType,
  });
  const jurisdiction = inferJurisdictionFromText(
    `${params.title} ${params.description || ''}`,
    params.source.state !== 'All India' ? params.source.state : undefined,
    params.source.stateScope,
  );
  const aliases = extractSchemeAliases(params.title);
  const canonicalSlug = buildCanonicalSlug(params.title, jurisdiction.stateScope, jurisdiction.state);
  const beneficiaryGroups = extractBeneficiaryGroups(fullText);
  const cleanTitle = params.title.replace(/\s+/g, ' ').trim().slice(0, 240);
  const cleanDesc = params.description ? params.description.replace(/\s+/g, ' ').trim().slice(0, 2000) : null;

  const evidence = assessCandidateEvidence({
    title: cleanTitle,
    department,
    description: cleanDesc,
    benefits: params.benefits,
    eligibility: params.eligibility,
    applicationProcess: params.applicationProcess,
    officialSourceUrl: params.sourceDocUrl,
    applicationUrl: params.applicationUrl,
  });

  const lifecycleStatus = inferLifecycleStatus(fullText, null);

  return {
    candidateId: deterministicCandidateUuid(`${jurisdiction.stateScope}::${params.sourceDocUrl}::${canonicalSlug}`),
    canonicalSlug,
    aliases,
    title: cleanTitle,
    department,
    stateScope: jurisdiction.stateScope,
    state: jurisdiction.state,
    topicalCategory: classified.topicalCategory,
    historicalCategory,
    recordType: recordClassification.recordType,
    isCitizenBenefitOpportunity: recordClassification.isCitizenBenefitOpportunity,
    classificationReason: recordClassification.classificationReason,
    subcategory: classified.agricultureSubcategory,
    beneficiaryGroups,
    description: cleanDesc,
    benefits: params.benefits.slice(0, 6),
    eligibility: params.eligibility,
    applicationProcess: params.applicationProcess.slice(0, 6),
    applicationUrl: params.applicationUrl,
    officialSourceUrl: params.sourceDocUrl,
    sourceName: params.source.name,
    sourceId: params.source.id,
    sourcePublicationDate: params.publicationDate,
    lastCheckedAt: params.retrievedAt,
    applicationDeadline: null,
    verificationStatus: 'pending',
    lifecycleStatus,
    originalDocumentRef: {
      url: params.sourceDocUrl,
      mimeType: params.mimeType,
      documentTitle: cleanTitle,
      contentSha256: params.contentSha256,
    },
    evidenceStatus: evidence.evidenceStatus,
    missingFields: evidence.missingFields,
    duplicateStatus: 'unique',
    duplicateMatchId: null,
    duplicateMatchReason: null,
  };
}

export async function loadFullCatalogFingerprints(
  readClient: SupabaseClient | null | undefined,
): Promise<ExistingCatalogFingerprint[]> {
  if (!readClient) return [];
  const rows: ExistingCatalogFingerprint[] = [];
  const pageSize = 1000;
  try {
    for (let offset = 0; offset < 50000; offset += pageSize) {
      const { data, error } = await readClient
        .from('opportunities')
        .select('id, title, state_scope, state, application_url, eligibility')
        .range(offset, offset + pageSize - 1);
      if (error || !Array.isArray(data) || data.length === 0) break;
      for (const r of data as Array<{
        id: string;
        title: string;
        state_scope?: string | null;
        state?: string | null;
        application_url?: string | null;
        eligibility?: { _sourceMeta?: { sourceUrl?: string } } | null;
      }>) {
        rows.push({
          id: r.id,
          title: r.title,
          state_scope: r.state_scope ?? null,
          state: r.state ?? null,
          application_url: r.application_url ?? null,
          original_source_url: r.eligibility?._sourceMeta?.sourceUrl ?? null,
        });
      }
      if (data.length < pageSize) break;
    }
  } catch {
    return rows;
  }
  return rows;
}

async function fetchDocumentWithCompliance(
  docUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs = 8000,
): Promise<{ ok: boolean; status: number; contentType: string; buffer?: Buffer; error?: string }> {
  if (isScrapingProhibitedHost(docUrl) || !isOfficialCatalogUrl(docUrl)) {
    return { ok: false, status: 0, contentType: '', error: 'URL blocked by official source policy.' };
  }
  try {
    const res = await fetchImpl(docUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'JanSathiAI-OfficialCatalogCollector/1.0',
        Accept: 'text/html,application/xml,text/xml,application/pdf,application/json,text/csv,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      return { ok: false, status: res.status, contentType: ct, error: `HTTP ${res.status}` };
    }
    const ab = await res.arrayBuffer();
    // Bound single-document download size to 2.5 MB for memory safety
    if (ab.byteLength > 2.5 * 1024 * 1024) {
      return { ok: false, status: res.status, contentType: ct, error: 'Document exceeded 2.5MB cap' };
    }
    return { ok: true, status: res.status, contentType: ct, buffer: Buffer.from(ab) };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      contentType: '',
      error: err instanceof Error ? err.message.slice(0, 120) : 'Network failure',
    };
  }
}

function summarizeBatchManifest(
  batchId: string,
  createdAt: string,
  phase: CatalogBatchManifest['phase'],
  targetCategories: SchemeCategory[],
  sourcesAccessed: SourceCollectionOutcome[],
  candidates: CatalogCandidateRecord[],
  nonSchemeAnnouncementCount = 0,
): CatalogBatchManifest {
  const subcategoryCounts: Record<string, number> = {};
  const stateScopeCounts: Record<string, number> = {};
  const recordTypeCounts: Record<string, number> = {};
  const historicalCategoryCounts: Record<string, number> = {};

  let completeEvidenceCount = 0;
  let incompleteEvidenceCount = 0;
  let inaccessibleCount = 0;
  let uniqueNewCount = 0;
  let duplicateInCatalogCount = 0;
  let duplicateInBatchCount = 0;
  let citizenBenefitCount = 0;

  for (const c of candidates) {
    if (c.evidenceStatus === 'complete') completeEvidenceCount++;
    else if (c.evidenceStatus === 'incomplete') incompleteEvidenceCount++;
    else inaccessibleCount++;

    if (c.duplicateStatus === 'unique') uniqueNewCount++;
    else if (c.duplicateStatus === 'duplicate_in_catalog') duplicateInCatalogCount++;
    else duplicateInBatchCount++;

    if (c.isCitizenBenefitOpportunity !== false) {
      citizenBenefitCount++;
    }

    const rType = c.recordType || 'Scheme';
    recordTypeCounts[rType] = (recordTypeCounts[rType] || 0) + 1;

    const hCat = c.historicalCategory || c.topicalCategory;
    historicalCategoryCounts[hCat] = (historicalCategoryCounts[hCat] || 0) + 1;

    const subKey = c.subcategory || c.topicalCategory;
    subcategoryCounts[subKey] = (subcategoryCounts[subKey] || 0) + 1;
    stateScopeCounts[c.stateScope] = (stateScopeCounts[c.stateScope] || 0) + 1;
  }

  return {
    batchId,
    createdAt,
    phase,
    status: 'staged_pending_review',
    targetCategories,
    sourcesAccessed,
    summary: {
      totalCandidates: candidates.length,
      completeEvidenceCount,
      incompleteEvidenceCount,
      inaccessibleCount,
      uniqueNewCount,
      duplicateInCatalogCount,
      duplicateInBatchCount,
      citizenBenefitCount,
      nonSchemeAnnouncementCount,
      recordTypeCounts,
      historicalCategoryCounts,
      subcategoryCounts,
      stateScopeCounts,
    },
    approvedBy: null,
    approvedAt: null,
    importLog: null,
    rollbackLog: null,
  };
}

export async function runFreeCatalogAcquisition(
  options: RunCatalogAcquisitionOptions = {},
): Promise<StagedCatalogBatch> {
  const phase = options.phase || 'agriculture_first';
  const fetchImpl = options.fetchImpl ?? fetch;
  const env = options.env ?? process.env;
  const maxDocsPerSource = Math.max(1, Math.min(25, options.maxDocsPerSource ?? 10));
  const nowIso = new Date().toISOString();
  const batchId = `batch-${nowIso.replace(/[:.]/g, '-').slice(0, 19)}-${sha256Hex(nowIso + Math.random()).slice(0, 6)}`;

  const registry = getDefaultOfficialSourceRegistry(env);
  const selectedSources = options.sourceIds?.length
    ? registry.filter((s) => options.sourceIds!.includes(s.id))
    : phase === 'agriculture_first'
      ? registry.filter((s) => s.agriculturePriority)
      : registry;

  const sourcesAccessed: SourceCollectionOutcome[] = [];
  const rawCandidates: CatalogCandidateRecord[] = [];
  const robotsBlockedCache = new Map<string, boolean>();
  let totalFilteredAnnouncements = 0;

  const isRobotsDisallowed = async (targetUrl: string): Promise<boolean> => {
    try {
      const parsed = new URL(targetUrl);
      const cacheKey = `${parsed.origin}${parsed.pathname}`;
      if (robotsBlockedCache.has(cacheKey)) {
        return robotsBlockedCache.get(cacheKey)!;
      }
      const robotsUrl = new URL('/robots.txt', parsed.origin).toString();
      const res = await fetchImpl(robotsUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'JanSathiAI-OfficialCatalogCollector/1.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const body = await res.text();
        const blocked = parseRobotsTxtBlocksRootOrPath(body, parsed.pathname);
        robotsBlockedCache.set(cacheKey, blocked);
        return blocked;
      }
      robotsBlockedCache.set(cacheKey, false);
      return false;
    } catch {
      return false;
    }
  };

  for (const source of selectedSources) {
    if (source.accessPolicy === 'blocked_scraping_prohibited' || isScrapingProhibitedHost(source.baseUrl)) {
      sourcesAccessed.push({
        sourceId: source.id,
        sourceName: source.name,
        url: source.baseUrl,
        status: 'prohibited',
        reason: 'Scraping explicitly prohibited by Terms of Use (requires API Setu approval).',
        licenseOrTerms: source.licenseOrTerms,
        documentsInspected: 0,
        candidatesExtracted: 0,
        filteredAnnouncementsCount: 0,
      });
      continue;
    }

    if (source.accessPolicy === 'requires_written_permission') {
      sourcesAccessed.push({
        sourceId: source.id,
        sourceName: source.name,
        url: source.baseUrl,
        status: 'skipped_policy',
        httpStatus: source.lastProbeHttpStatus ?? null,
        reason: source.lastProbeMessage || 'Requires written permission or blocked by portal WAF.',
        licenseOrTerms: source.licenseOrTerms,
        documentsInspected: 0,
        candidatesExtracted: 0,
        filteredAnnouncementsCount: 0,
      });
      continue;
    }

    if (source.accessPolicy === 'requires_free_api_key') {
      const warn = options.warnFn ?? console.warn;
      const apiKeyValid = isValidOptionalCredential(env.DATA_GOV_IN_API_KEY);
      const apiKey = apiKeyValid ? env.DATA_GOV_IN_API_KEY!.trim() : '';
      const resourceIds = options.dataGovResourceIds || [];
      if (!apiKey || resourceIds.length === 0) {
        const reason = !apiKey
          ? 'Optional data.gov.in OGD API disabled (key not configured); manual GODL CSV/JSON dataset upload and public ministry sources remain active.'
          : 'No data.gov.in resource_id specified for this acquisition run.';
        if (!apiKey) {
          warn(`[JanSathi AI][Optional Integration Unavailable] ${source.name}: ${reason}`);
        }
        sourcesAccessed.push({
          sourceId: source.id,
          sourceName: source.name,
          url: source.baseUrl,
          status: 'skipped_policy',
          reason,
          licenseOrTerms: source.licenseOrTerms,
          documentsInspected: 0,
          candidatesExtracted: 0,
          filteredAnnouncementsCount: 0,
        });
        continue;
      }

      let docsInspected = 0;
      let extractedCount = 0;
      let filteredOut = 0;
      for (const resId of resourceIds.slice(0, 3)) {
        const apiUrl = `https://api.data.gov.in/resource/${encodeURIComponent(resId)}?api-key=${encodeURIComponent(apiKey)}&format=json&limit=50`;
        const doc = await fetchDocumentWithCompliance(apiUrl, fetchImpl, 9000);
        docsInspected++;
        if (!doc.ok || !doc.buffer) {
          sourcesAccessed.push({
            sourceId: source.id,
            sourceName: source.name,
            url: `https://api.data.gov.in/resource/${encodeURIComponent(resId)}`,
            status: 'inaccessible',
            httpStatus: doc.status,
            reason: doc.error || 'OGD API request failed.',
            licenseOrTerms: source.licenseOrTerms,
            documentsInspected: docsInspected,
            candidatesExtracted: extractedCount,
            filteredAnnouncementsCount: filteredOut,
          });
          continue;
        }
        try {
          const parsed = JSON.parse(doc.buffer.toString('utf8')) as { records?: Array<Record<string, unknown>> };
          const recs = Array.isArray(parsed.records) ? parsed.records : [];
          for (const rec of recs.slice(0, maxDocsPerSource)) {
            const title = String(rec.scheme_name || rec.scheme || rec.title || rec.name || '').trim();
            if (title.length < 5) continue;
            const desc = String(rec.description || rec.objective || rec.details || '').trim() || null;
            const cand = buildCandidateFromExtracted({
              source,
              sourceDocUrl: `https://data.gov.in/resource/${encodeURIComponent(resId)}`,
              title,
              description: desc,
              benefits: rec.benefits ? [String(rec.benefits)] : [],
              eligibility: rec.eligibility ? String(rec.eligibility) : null,
              applicationProcess: rec.application_process ? [String(rec.application_process)] : [],
              applicationUrl: typeof rec.url === 'string' && isOfficialCatalogUrl(rec.url) ? rec.url : null,
              publicationDate: parseIsoDateOrNull(typeof rec.updated_date === 'string' ? rec.updated_date : null),
              mimeType: 'application/json',
              contentSha256: sha256Hex(JSON.stringify(rec)),
              rawText: JSON.stringify(rec),
              retrievedAt: nowIso,
            });
            if (cand.isCitizenBenefitOpportunity === false) {
              filteredOut++;
              totalFilteredAnnouncements++;
              continue;
            }
            if (phase !== 'agriculture_first' || cand.topicalCategory === 'Agriculture') {
              rawCandidates.push(cand);
              extractedCount++;
            }
          }
        } catch {
          // Skip invalid JSON payload
        }
      }
      sourcesAccessed.push({
        sourceId: source.id,
        sourceName: source.name,
        url: source.baseUrl,
        status: extractedCount > 0 ? 'collected' : 'inaccessible',
        licenseOrTerms: source.licenseOrTerms,
        documentsInspected: docsInspected,
        candidatesExtracted: extractedCount,
        filteredAnnouncementsCount: filteredOut,
      });
      continue;
    }

    // Permitted RSS, Sitemap, or Public Docs
    let docsInspected = 0;
    let extractedCount = 0;
    let filteredOut = 0;
    let robotsSkipped = false;
    let lastHttpStatus: number | null = null;
    let failureReason: string | undefined;

    for (const entryUrl of source.collectionUrls) {
      if (source.accessPolicy === 'permitted_public_docs' && (await isRobotsDisallowed(entryUrl))) {
        robotsSkipped = true;
        failureReason = `robots.txt disallows automated access for ${new URL(entryUrl).pathname}`;
        continue;
      }

      const entryDoc = await fetchDocumentWithCompliance(entryUrl, fetchImpl, 8500);
      docsInspected++;
      lastHttpStatus = entryDoc.status;
      if (!entryDoc.ok || !entryDoc.buffer) {
        failureReason = entryDoc.error;
        continue;
      }

      if (source.accessPolicy === 'permitted_rss') {
        const items = parseRssOrAtomFeedItems(entryDoc.buffer.toString('utf8'));
        for (const item of items.slice(0, maxDocsPerSource * 3)) {
          if (extractedCount >= maxDocsPerSource) break;
          if (!isOfficialCatalogUrl(item.link) || isScrapingProhibitedHost(item.link)) continue;

          const combined = `${item.title} ${item.description}`;
          if (!SCHEME_DISCOVERY_KEYWORDS_REGEX.test(combined)) continue;

          const prelimClass = classifyCatalogRecordType({
            title: item.title,
            description: item.description,
            url: item.link,
            mimeType: 'application/rss+xml',
          });
          if (!prelimClass.isCitizenBenefitOpportunity) {
            filteredOut++;
            totalFilteredAnnouncements++;
            continue;
          }

          const prelimCat = classifyCatalogTopicalCategory(combined);
          if (phase === 'agriculture_first' && prelimCat.topicalCategory !== 'Agriculture') {
            continue;
          }

          let detailText = item.description;
          let benefits: string[] = [];
          let eligibility: string | null = null;
          let applicationProcess: string[] = [];
          let applicationUrl: string | null = item.link;
          let mimeType = 'application/rss+xml';
          let docHash = sha256Hex(combined);

          if (item.description.length < 180) {
            const linked = await fetchDocumentWithCompliance(item.link, fetchImpl, 6000);
            docsInspected++;
            if (linked.ok && linked.buffer && linked.contentType.includes('html')) {
              const ext = extractSchemeFromHtmlDocument(linked.buffer.toString('utf8'), item.link);
              detailText = ext.description || item.description;
              benefits = ext.benefits;
              eligibility = ext.eligibility;
              applicationProcess = ext.applicationProcess;
              applicationUrl = ext.applicationUrl || item.link;
              mimeType = 'text/html';
              docHash = ext.contentSha256;
            }
          }

          const cand = buildCandidateFromExtracted({
            source,
            sourceDocUrl: item.link,
            title: item.title,
            description: detailText || null,
            benefits,
            eligibility,
            applicationProcess,
            applicationUrl,
            publicationDate: item.publicationDate,
            mimeType,
            contentSha256: docHash,
            rawText: detailText || item.title,
            retrievedAt: nowIso,
          });
          if (cand.isCitizenBenefitOpportunity === false) {
            filteredOut++;
            totalFilteredAnnouncements++;
            continue;
          }
          rawCandidates.push(cand);
          extractedCount++;
        }
      } else if (source.accessPolicy === 'permitted_sitemap') {
        const urls = parseSitemapXmlUrls(entryDoc.buffer.toString('utf8'));
        const schemeUrls = urls.filter(
          (u) =>
            isOfficialCatalogUrl(u.url) &&
            SCHEME_DISCOVERY_KEYWORDS_REGEX.test(u.url) &&
            !/\.(jpg|jpeg|png|gif|svg|xlsx|docx)$/i.test(u.url),
        );

        for (const target of schemeUrls.slice(0, maxDocsPerSource)) {
          const page = await fetchDocumentWithCompliance(target.url, fetchImpl, 7500);
          docsInspected++;
          if (!page.ok || !page.buffer) continue;

          const ext =
            page.contentType.includes('pdf') || target.url.toLowerCase().endsWith('.pdf')
              ? extractSchemeFromPdfBuffer(page.buffer, target.url)
              : extractSchemeFromHtmlDocument(page.buffer.toString('utf8'), target.url);

          if (!ext.title || ext.title.length < 6) continue;
          const cand = buildCandidateFromExtracted({
            source,
            sourceDocUrl: target.url,
            title: ext.title,
            description: ext.description,
            benefits: ext.benefits,
            eligibility: ext.eligibility,
            applicationProcess: ext.applicationProcess,
            applicationUrl: ext.applicationUrl,
            publicationDate: ext.publicationDate || target.lastmod,
            mimeType: ext.mimeType,
            contentSha256: ext.contentSha256,
            rawText: ext.rawText,
            retrievedAt: nowIso,
          });
          if (cand.isCitizenBenefitOpportunity === false) {
            filteredOut++;
            totalFilteredAnnouncements++;
            continue;
          }
          if (phase !== 'agriculture_first' || cand.topicalCategory === 'Agriculture') {
            rawCandidates.push(cand);
            extractedCount++;
          }
        }
      } else if (source.accessPolicy === 'permitted_public_docs') {
        if (entryDoc.contentType.includes('pdf') || entryUrl.toLowerCase().endsWith('.pdf')) {
          const ext = extractSchemeFromPdfBuffer(entryDoc.buffer, entryUrl);
          if (ext.title) {
            const cand = buildCandidateFromExtracted({
              source,
              sourceDocUrl: entryUrl,
              title: ext.title,
              description: ext.description,
              benefits: ext.benefits,
              eligibility: ext.eligibility,
              applicationProcess: ext.applicationProcess,
              applicationUrl: ext.applicationUrl,
              publicationDate: ext.publicationDate,
              mimeType: ext.mimeType,
              contentSha256: ext.contentSha256,
              rawText: ext.rawText,
              retrievedAt: nowIso,
            });
            if (cand.isCitizenBenefitOpportunity === false) {
              filteredOut++;
              totalFilteredAnnouncements++;
            } else if (phase !== 'agriculture_first' || cand.topicalCategory === 'Agriculture') {
              rawCandidates.push(cand);
              extractedCount++;
            }
          }
        } else {
          const html = entryDoc.buffer.toString('utf8');
          const baseOrigin = new URL(source.baseUrl).origin;
          const linkMatches = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
          const discoveredLinks: Array<{ url: string; label: string }> = [];
          const seenHref = new Set<string>();

          for (const m of linkMatches) {
            const rawHref = m[1].trim();
            const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
            if (!SCHEME_DISCOVERY_KEYWORDS_REGEX.test(`${rawHref} ${label}`)) continue;
            let resolved: string;
            try {
              resolved = new URL(rawHref, entryUrl.startsWith('http') ? entryUrl : baseOrigin).toString();
            } catch {
              continue;
            }
            if (!isOfficialCatalogUrl(resolved) || isScrapingProhibitedHost(resolved)) continue;
            if (/\.(xlsx|xls|doc|docx|zip|jpg|png)$/i.test(resolved)) continue;
            if (seenHref.has(resolved)) continue;
            seenHref.add(resolved);
            discoveredLinks.push({ url: resolved, label });
          }

          if (discoveredLinks.length === 0) {
            const selfExt = extractSchemeFromHtmlDocument(html, entryUrl);
            if (selfExt.title && selfExt.rawText.length >= 120 && SCHEME_DISCOVERY_KEYWORDS_REGEX.test(selfExt.title)) {
              const cand = buildCandidateFromExtracted({
                source,
                sourceDocUrl: entryUrl,
                title: selfExt.title,
                description: selfExt.description,
                benefits: selfExt.benefits,
                eligibility: selfExt.eligibility,
                applicationProcess: selfExt.applicationProcess,
                applicationUrl: selfExt.applicationUrl,
                publicationDate: selfExt.publicationDate,
                mimeType: selfExt.mimeType,
                contentSha256: selfExt.contentSha256,
                rawText: selfExt.rawText,
                retrievedAt: nowIso,
              });
              if (cand.isCitizenBenefitOpportunity === false) {
                filteredOut++;
                totalFilteredAnnouncements++;
              } else if (phase !== 'agriculture_first' || cand.topicalCategory === 'Agriculture') {
                rawCandidates.push(cand);
                extractedCount++;
              }
            } else {
              failureReason = 'No machine-readable scheme links found in static HTML (SPA/client-rendered portal).';
            }
          } else {
            for (const target of discoveredLinks.slice(0, maxDocsPerSource)) {
              const doc = await fetchDocumentWithCompliance(target.url, fetchImpl, 7500);
              docsInspected++;
              if (!doc.ok || !doc.buffer) continue;
              const ext =
                doc.contentType.includes('pdf') || target.url.toLowerCase().endsWith('.pdf')
                  ? extractSchemeFromPdfBuffer(doc.buffer, target.url, target.label)
                  : extractSchemeFromHtmlDocument(doc.buffer.toString('utf8'), target.url);
              const bestTitle =
                target.label && target.label.length >= 8 && target.label.length <= 180
                  ? target.label
                  : ext.title;
              if (!bestTitle || bestTitle.length < 6) continue;
              const cand = buildCandidateFromExtracted({
                source,
                sourceDocUrl: target.url,
                title: bestTitle,
                description: ext.description,
                benefits: ext.benefits,
                eligibility: ext.eligibility,
                applicationProcess: ext.applicationProcess,
                applicationUrl: ext.applicationUrl,
                publicationDate: ext.publicationDate,
                mimeType: ext.mimeType,
                contentSha256: ext.contentSha256,
                rawText: ext.rawText,
                retrievedAt: nowIso,
              });
              if (cand.isCitizenBenefitOpportunity === false) {
                filteredOut++;
                totalFilteredAnnouncements++;
                continue;
              }
              if (phase !== 'agriculture_first' || cand.topicalCategory === 'Agriculture') {
                rawCandidates.push(cand);
                extractedCount++;
              }
            }
          }
        }
      }
    }

    sourcesAccessed.push({
      sourceId: source.id,
      sourceName: source.name,
      url: source.collectionUrls[0] || source.baseUrl,
      status: robotsSkipped && extractedCount === 0
        ? 'skipped_policy'
        : extractedCount > 0 || !failureReason
          ? 'collected'
          : 'inaccessible',
      httpStatus: lastHttpStatus,
      reason: failureReason,
      licenseOrTerms: source.licenseOrTerms,
      documentsInspected: docsInspected,
      candidatesExtracted: extractedCount,
      filteredAnnouncementsCount: filteredOut,
    });
  }

  const existingCatalog = await loadFullCatalogFingerprints(options.supabaseReadClient);
  const deduplicated = detectCandidateDuplicates(rawCandidates, existingCatalog);

  const targetCategories: SchemeCategory[] =
    phase === 'agriculture_first' ? ['Agriculture'] : [...SCHEME_CATEGORIES];

  const manifest = summarizeBatchManifest(
    batchId,
    nowIso,
    phase,
    targetCategories,
    sourcesAccessed,
    deduplicated,
    totalFilteredAnnouncements,
  );

  return { manifest, candidates: deduplicated };
}

export async function ingestApprovedDatasetToStagedBatch(params: {
  sourceName: string;
  sourceUrl: string;
  licenseOrTerms: string;
  format: 'csv' | 'json';
  content: string;
  defaultScope?: CatalogScope;
  defaultState?: string;
  supabaseReadClient?: SupabaseClient | null;
}): Promise<StagedCatalogBatch> {
  if (!isOfficialCatalogUrl(params.sourceUrl) || isScrapingProhibitedHost(params.sourceUrl)) {
    throw new Error('Dataset sourceUrl must be an official .gov.in / .nic.in portal URL and not a scraping-prohibited host.');
  }

  const nowIso = new Date().toISOString();
  const batchId = `upload-${nowIso.replace(/[:.]/g, '-').slice(0, 19)}-${sha256Hex(params.content.slice(0, 500) + nowIso).slice(0, 6)}`;

  let rawRows: Array<Record<string, unknown>> = [];
  if (params.format === 'csv') {
    rawRows = parseCsvRecords(params.content);
  } else {
    const parsed = JSON.parse(params.content) as unknown;
    if (Array.isArray(parsed)) {
      rawRows = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const list = obj.records || obj.schemes || obj.data || obj.items;
      if (Array.isArray(list)) {
        rawRows = list.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      }
    }
  }

  const syntheticSource: OfficialSourceRegistryEntry = {
    id: 'curator-dataset-upload',
    name: params.sourceName.trim() || 'Official Open Government Dataset Export',
    departmentOrMinistry: params.sourceName.trim() || 'Official Open Government Dataset Export',
    sourceClass: 'data_gov_in',
    sourceType: 'dataset',
    baseUrl: params.sourceUrl,
    collectionUrls: [params.sourceUrl],
    stateScope: params.defaultScope || 'Central',
    state: params.defaultState || 'All India',
    sectorFocus: 'All Sectors',
    agriculturePriority: true,
    accessPolicy: 'permitted_public_docs',
    accessMethod: params.format === 'csv' ? 'manual_csv_upload' : 'manual_json_upload',
    importPermissionStatus: 'permitted_for_staging',
    licenseOrTerms: params.licenseOrTerms.trim() || 'Government Open Data License - India (GODL)',
    robotsPolicy: 'Curator-uploaded authorized export',
    enabledForFreeCollection: true,
    lastProbeStatus: 'accessible',
  };

  const candidates: CatalogCandidateRecord[] = [];
  for (const row of rawRows.slice(0, 2000)) {
    const title = String(row.title || row.scheme_name || row.schemeName || row.name || '').trim();
    if (title.length < 5) continue;

    const description =
      typeof row.description === 'string' && row.description.trim()
        ? row.description.trim()
        : typeof row.summary === 'string' && row.summary.trim()
          ? row.summary.trim()
          : null;

    const benefitsRaw = row.benefits ?? row.benefit;
    const benefits = Array.isArray(benefitsRaw)
      ? benefitsRaw.map((b) => String(b).trim()).filter(Boolean)
      : typeof benefitsRaw === 'string' && benefitsRaw.trim()
        ? benefitsRaw.split(/\s*\|\s*|\n+/).map((s) => s.trim()).filter(Boolean)
        : [];

    const eligibility =
      typeof row.eligibility === 'string' && row.eligibility.trim() ? row.eligibility.trim() : null;

    const procRaw = row.application_process ?? row.applicationProcess;
    const applicationProcess = Array.isArray(procRaw)
      ? procRaw.map((p) => String(p).trim()).filter(Boolean)
      : typeof procRaw === 'string' && procRaw.trim()
        ? procRaw.split(/\s*\|\s*|\n+/).map((s) => s.trim()).filter(Boolean)
        : [];

    const rawDocUrl = String(row.official_source_url || row.source_url || params.sourceUrl).trim();
    const docUrl = isOfficialCatalogUrl(rawDocUrl) ? rawDocUrl : params.sourceUrl;
    const rawAppUrl = String(row.application_url || row.portal_url || '').trim();
    const appUrl = rawAppUrl && isOfficialCatalogUrl(rawAppUrl) ? rawAppUrl : null;
    const pubDate = parseIsoDateOrNull(
      typeof row.source_publication_date === 'string'
        ? row.source_publication_date
        : typeof row.launch_date === 'string'
          ? row.launch_date
          : null,
    );

    const cand = buildCandidateFromExtracted({
      source: syntheticSource,
      sourceDocUrl: docUrl,
      title,
      description,
      benefits,
      eligibility,
      applicationProcess,
      applicationUrl: appUrl,
      publicationDate: pubDate,
      mimeType: params.format === 'csv' ? 'text/csv' : 'application/json',
      contentSha256: sha256Hex(JSON.stringify(row)),
      rawText: `${title} ${description || ''} ${eligibility || ''} ${benefits.join(' ')}`,
      retrievedAt: nowIso,
    });
    candidates.push(cand);
  }

  const existingCatalog = await loadFullCatalogFingerprints(params.supabaseReadClient);
  const deduplicated = detectCandidateDuplicates(candidates, existingCatalog);

  const manifest = summarizeBatchManifest(
    batchId,
    nowIso,
    'manual_dataset_upload',
    ['Agriculture'],
    [
      {
        sourceId: syntheticSource.id,
        sourceName: syntheticSource.name,
        url: params.sourceUrl,
        status: 'collected',
        licenseOrTerms: syntheticSource.licenseOrTerms,
        documentsInspected: rawRows.length,
        candidatesExtracted: deduplicated.length,
      },
    ],
    deduplicated,
  );

  return { manifest, candidates: deduplicated };
}
