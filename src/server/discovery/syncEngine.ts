import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scheme, SchemeFeedHeadline, SchemeFeedState } from '../../types/index.ts';
import {
  normalizeSchemeForFirestore,
  sanitizeSchemeCategory,
  truncateAtWordBoundary,
} from '../../utils/schemeSync.ts';
import {
  sanitizeHttpUrl,
  type FormattedOpportunity,
} from '../../utils/supabaseOpportunities.ts';
import {
  createSupabaseServerClient,
  isSupabaseConfigured,
} from '../supabaseClient.ts';
import {
  fetchAllDiscoverySources,
  getConfiguredDiscoverySources,
  enrichItemsWithOfficialSourceContent,
} from './connectors.ts';
import { loadDiscoveryKeywordConfig } from './keywordConfigStore.ts';
import type { KeywordDiscoveryConfig } from '../../utils/discoveryKeywords.ts';
import { processDiscoveredItems } from './processor.ts';
import {
  fetchPersistedPendingOpportunities,
  fetchPersistedSourcesSummary,
  loadExistingOpportunitiesForDedup,
  persistDiscoveryChangesToSupabase,
  resetCuratorSessionForTests,
  resolveSupabaseDiscoveryClients,
} from './supabaseWriter.ts';
import type {
  DiscoverySourceDefinition,
  DiscoverySyncReport,
  ProcessedOpportunityCandidate,
  RawDiscoveredItem,
  SupabaseWriteMode,
} from './types.ts';

const MIN_INTERVAL_HOURS = 6;
const MAX_INTERVAL_HOURS = 12;
const DEFAULT_INTERVAL_HOURS = 6;
const AUTO_SYNC_COOLDOWN_MS = 15 * 60 * 1000; // Prevent duplicate cron/boot bursts within 15 minutes

export function parseSyncIntervalMs(rawHours: string | undefined = process.env.SYNC_INTERVAL_HOURS): number {
  const numeric = Number(rawHours);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_INTERVAL_HOURS * 60 * 60 * 1000;
  }
  const clampedHours = Math.min(MAX_INTERVAL_HOURS, Math.max(MIN_INTERVAL_HOURS, numeric));
  return Math.round(clampedHours * 60 * 60 * 1000);
}

export function candidateToPendingScheme(candidate: ProcessedOpportunityCandidate): Scheme {
  const today = new Date().toISOString().slice(0, 10);
  const shortTitle = truncateAtWordBoundary(candidate.title, 60);
  const topicalFromElig =
    typeof candidate.eligibility?.topical_category === 'string'
      ? candidate.eligibility.topical_category
      : undefined;

  const base = normalizeSchemeForFirestore(
    {
      id: candidate.id,
      title: candidate.title,
      shortTitle,
      category: sanitizeSchemeCategory(
        topicalFromElig || `${candidate.title} ${candidate.description}`,
      ),
      department: candidate.department,
      level: candidate.stateScope === 'state' ? 'State' : 'Central',
      state: candidate.state,
      description: candidate.description,
      benefits: [
        typeof candidate.benefits.summary === 'string'
          ? candidate.benefits.summary
          : 'Auto-discovered from official government feed — verification pending.',
      ],
      eligibilitySummary:
        typeof candidate.eligibility.summary === 'string'
          ? candidate.eligibility.summary
          : 'Refer to the official source announcement (verification pending).',
      requiredDocuments: [],
      applicationSteps: [
        `Inspect the official source notice at ${candidate.sourceUrl || candidate.applicationUrl} (verification pending).`,
      ],
      deadline: candidate.applicationDeadline || 'Ongoing',
      applicationStatus: candidate.status === 'expired' ? 'Expired' : 'Open',
      lifecycleStatus: candidate.status === 'expired' ? 'expired' : 'active',
      officialWebsite: candidate.applicationUrl,
      sourceName: candidate.sourceName,
      sourceUrl: candidate.sourceUrl,
      // Strict honesty: RSS/API discoveries auto-publish with pending verification, never marked verified
      verifiedSource: false,
      verificationLabel: 'Auto-discovered — Verification Pending',
      isDemoSample: false,
      isPublished: candidate.status === 'active',
      lastUpdated: candidate.publicationDate || today,
    },
    {
      isPublished: candidate.status === 'active',
      sourceFeed: candidate.sourceName,
      discoveredAt: candidate.publicationDate || today,
    },
  );

  return {
    ...base,
    matchedKeywordGroups: candidate.matchedKeywordGroups,
    matchedKeywords: candidate.matchedKeywords,
    relevanceScore: candidate.relevanceScore,
    priorityScore: candidate.priorityScore,
    priorityTier: candidate.priorityTier,
  };
}

export function formattedOpportunityToScheme(opp: FormattedOpportunity): Scheme {
  const today = new Date().toISOString().slice(0, 10);
  const shortTitle = truncateAtWordBoundary(opp.title, 60);
  const eligRecord =
    opp.eligibility && typeof opp.eligibility === 'object' && !Array.isArray(opp.eligibility)
      ? (opp.eligibility as Record<string, unknown>)
      : null;
  const benefitRecord =
    opp.benefits && typeof opp.benefits === 'object' && !Array.isArray(opp.benefits)
      ? (opp.benefits as Record<string, unknown>)
      : null;

  const benefitText = Array.isArray(opp.benefits)
    ? opp.benefits.map((b) => String(b)).filter(Boolean)[0]
    : typeof benefitRecord?.summary === 'string'
      ? benefitRecord.summary
      : undefined;

  const eligibilityText =
    typeof eligRecord?.summary === 'string'
      ? eligRecord.summary
      : 'Refer to the official source announcement (verification pending).';

  const officialUrl = opp.application_url || opp.original_source_url || '';
  const sourceUrl = opp.original_source_url || opp.application_url || '';
  const sourceName = opp.source?.name || 'Official Government Feed';
  const lastUpdated = (opp.updated_at || opp.created_at || today).slice(0, 10);

  const sourceMeta =
    eligRecord?._sourceMeta && typeof eligRecord._sourceMeta === 'object' && !Array.isArray(eligRecord._sourceMeta)
      ? (eligRecord._sourceMeta as Record<string, unknown>)
      : null;

  const matchedKeywordGroups = Array.isArray(sourceMeta?.matchedKeywordGroups)
    ? sourceMeta.matchedKeywordGroups.map((v) => String(v))
    : undefined;
  const matchedKeywords = Array.isArray(sourceMeta?.matchedKeywords)
    ? sourceMeta.matchedKeywords.map((v) => String(v))
    : undefined;
  const relevanceScore =
    typeof sourceMeta?.relevanceScore === 'number' ? sourceMeta.relevanceScore : undefined;
  const priorityScore =
    typeof sourceMeta?.priorityScore === 'number' ? sourceMeta.priorityScore : undefined;
  const priorityTier =
    sourceMeta?.priorityTier === 'high' ||
    sourceMeta?.priorityTier === 'medium' ||
    sourceMeta?.priorityTier === 'standard'
      ? sourceMeta.priorityTier
      : undefined;

  const normalized = normalizeSchemeForFirestore(
    {
      id: opp.id,
      title: opp.title,
      shortTitle,
      category: sanitizeSchemeCategory(
        typeof eligRecord?.topical_category === 'string'
          ? eligRecord.topical_category
          : `${opp.title} ${opp.description || ''}`,
      ),
      department: opp.department || sourceName,
      level: String(opp.state_scope || '').toLowerCase() === 'state' ? 'State' : 'Central',
      state: opp.state || 'All India',
      description: opp.description || opp.title,
      benefits: [
        benefitText || 'Auto-discovered from official government feed — verification pending.',
      ],
      eligibilitySummary: eligibilityText,
      requiredDocuments: [],
      applicationSteps: sourceUrl
        ? [`Inspect the official source notice at ${sourceUrl} (verification pending).`]
        : [],
      deadline: opp.application_deadline || 'Ongoing',
      applicationStatus:
        String(opp.status || '').trim().toLowerCase() === 'expired'
          ? 'Expired'
          : String(opp.status || '').trim().toLowerCase() === 'inactive' ||
              String(opp.status || '').trim().toLowerCase() === 'archived'
            ? 'Inactive'
            : 'Open',
      lifecycleStatus:
        String(opp.status || '').trim().toLowerCase() === 'expired'
          ? 'expired'
          : String(opp.status || '').trim().toLowerCase() === 'inactive' ||
              String(opp.status || '').trim().toLowerCase() === 'archived'
            ? 'inactive'
            : 'active',
      officialWebsite: officialUrl,
      sourceName,
      sourceUrl,
      // Strict honesty: pending DB opportunities are never marked verified
      verifiedSource: Boolean(opp.is_verified),
      verificationLabel: opp.is_verified
        ? 'Verified Official Portal'
        : 'Auto-discovered — Verification Pending',
      isDemoSample: false,
      isPublished: opp.is_active,
      lastUpdated,
    },
    {
      isPublished: opp.is_active,
      sourceFeed: sourceName,
      discoveredAt: (opp.created_at || today).slice(0, 10),
    },
  );

  return {
    ...normalized,
    matchedKeywordGroups,
    matchedKeywords,
    relevanceScore,
    priorityScore,
    priorityTier,
  };
}

export function candidateToFormattedOpportunity(
  candidate: ProcessedOpportunityCandidate,
  discoveredAtIso: string = new Date().toISOString(),
): FormattedOpportunity {
  const updatedIso = candidate.publicationDate
    ? `${candidate.publicationDate}T00:00:00Z`
    : discoveredAtIso;

  return {
    id: candidate.id,
    category: candidate.category,
    title: candidate.title,
    description: candidate.description,
    department: candidate.department,
    state_scope: candidate.stateScope,
    state: candidate.state,
    district: null,
    eligibility: candidate.eligibility,
    benefits: candidate.benefits,
    application_url: sanitizeHttpUrl(candidate.applicationUrl),
    application_deadline: candidate.applicationDeadline,
    source_id: candidate.sourceIdRef,
    verification_status: 'pending',
    status: candidate.status,
    is_verified: false,
    is_pending: true,
    is_active: candidate.status === 'active',
    original_source_url: sanitizeHttpUrl(candidate.sourceUrl) || sanitizeHttpUrl(candidate.applicationUrl),
    last_verified_at: null,
    created_at: updatedIso,
    updated_at: updatedIso,
    source: {
      id: candidate.sourceIdRef,
      name: candidate.sourceName,
      website_url: sanitizeHttpUrl(candidate.sourceWebsiteUrl),
      source_type: candidate.sourceType,
      is_active: true,
      last_checked_at: discoveredAtIso,
    },
  };
}

function rawItemToHeadline(item: RawDiscoveredItem): SchemeFeedHeadline {
  return {
    title: truncateAtWordBoundary(item.title, 180),
    link: item.link.slice(0, 400),
    pubDate: (item.publicationDateRaw || '').slice(0, 60),
    feedName: item.feedName,
  };
}

let inFlightSync: Promise<SchemeFeedState> | null = null;
let lastCompletedSyncMs = 0;

let feedState: SchemeFeedState = {
  status: 'idle',
  lastCheckedAt: null,
  nextAutoCheckAt: new Date(Date.now() + 4000).toISOString(),
  lastTrigger: null,
  sourcesChecked: getConfiguredDiscoverySources()
    .filter((s) => s.enabled)
    .map((s) => s.name),
  rssHeadlines: [],
  groundingSources: [],
  discoveredSchemes: [],
  discoveryReport: undefined,
  error: null,
};

export function getSchemeFeedState(): SchemeFeedState {
  return feedState;
}

export async function getPersistedSchemeFeedState(options?: {
  readClient?: SupabaseClient | null;
}): Promise<SchemeFeedState> {
  const client =
    options?.readClient !== undefined
      ? options.readClient
      : isSupabaseConfigured()
        ? createSupabaseServerClient()
        : null;

  if (!client) {
    return feedState;
  }

  const [persistedSchemes, persistedSources] = await Promise.all([
    fetchPersistedPendingOpportunities(client, { category: 'scheme', limit: 20 }),
    fetchPersistedSourcesSummary(client),
  ]);

  const discoveredSchemes = persistedSchemes.map(formattedOpportunityToScheme);
  const mergedSourcesChecked =
    persistedSources.sourcesChecked.length > 0
      ? Array.from(new Set([...persistedSources.sourcesChecked, ...feedState.sourcesChecked]))
      : feedState.sourcesChecked;

  const effectiveLastCheckedAt = feedState.lastCheckedAt || persistedSources.lastCheckedAt;
  const effectiveStatus: SchemeFeedState['status'] =
    feedState.status !== 'idle'
      ? feedState.status
      : discoveredSchemes.length > 0 || persistedSources.lastCheckedAt
        ? 'ready'
        : 'idle';

  return {
    ...feedState,
    status: effectiveStatus,
    lastCheckedAt: effectiveLastCheckedAt,
    sourcesChecked: mergedSourcesChecked,
    groundingSources: [],
    discoveredSchemes,
  };
}

export function resetSyncStateForTests(): void {
  inFlightSync = null;
  lastCompletedSyncMs = 0;
  feedState = {
    status: 'idle',
    lastCheckedAt: null,
    nextAutoCheckAt: new Date(Date.now() + 4000).toISOString(),
    lastTrigger: null,
    sourcesChecked: getConfiguredDiscoverySources()
      .filter((s) => s.enabled)
      .map((s) => s.name),
    rssHeadlines: [],
    groundingSources: [],
    discoveredSchemes: [],
    discoveryReport: undefined,
    error: null,
  };
}

export async function runFreeGovDiscoverySync(options: {
  trigger: 'startup' | 'scheduled' | 'manual';
  existingTitles?: string[];
  existingIds?: string[];
  callerSupabaseToken?: string;
  keywordConfig?: KeywordDiscoveryConfig;
  force?: boolean;
  _testOverrides?: {
    fetchImpl?: typeof fetch;
    readClient?: SupabaseClient | null;
    writeClient?: SupabaseClient | null;
    writeMode?: SupabaseWriteMode;
    writeNote?: string | null;
    checkedSources?: DiscoverySourceDefinition[];
    keywordConfig?: KeywordDiscoveryConfig;
    enrichSourceContent?: boolean;
    warnFn?: (message: string) => void;
  };
}): Promise<SchemeFeedState> {
  if (inFlightSync) {
    return inFlightSync;
  }

  const intervalMs = parseSyncIntervalMs();
  const nowMs = Date.now();
  if (
    !options.force &&
    options.trigger !== 'manual' &&
    lastCompletedSyncMs > 0 &&
    nowMs - lastCompletedSyncMs < AUTO_SYNC_COOLDOWN_MS &&
    feedState.status === 'ready'
  ) {
    return feedState;
  }

  inFlightSync = (async () => {
    feedState = {
      ...feedState,
      status: 'syncing',
      error: null,
    };

    try {
      const configuredSources =
        options._testOverrides?.checkedSources || getConfiguredDiscoverySources();
      const sourceResults = await fetchAllDiscoverySources(
        configuredSources,
        options._testOverrides?.fetchImpl,
      );

      const sourcesSucceeded: string[] = [];
      const sourcesFailed: Array<{ id: string; name: string; reason: string }> = [];
      let rawItems: RawDiscoveredItem[] = [];

      for (const result of sourceResults) {
        if (result.ok) {
          sourcesSucceeded.push(result.source.name);
          rawItems.push(...result.items);
        } else if (result.error) {
          sourcesFailed.push({
            id: result.source.id,
            name: result.source.name,
            reason: result.error,
          });
        }
      }

      const shouldEnrichSourceContent =
        options._testOverrides?.enrichSourceContent ??
        !options._testOverrides?.fetchImpl;
      if (shouldEnrichSourceContent && rawItems.length > 0) {
        rawItems = await enrichItemsWithOfficialSourceContent(
          rawItems,
          options._testOverrides?.fetchImpl,
        );
      }

      const clientResolution = options._testOverrides
        ? {
            readClient: options._testOverrides.readClient ?? null,
            writeClient: options._testOverrides.writeClient ?? null,
            writeMode: (options._testOverrides.writeMode ?? 'read_only_discovery') as SupabaseWriteMode,
            writeNote: options._testOverrides.writeNote ?? null,
          }
        : await resolveSupabaseDiscoveryClients({
            callerAccessToken: options.callerSupabaseToken,
          });

      const { readClient, writeClient, writeMode, writeNote } = clientResolution;
      const existingReadClient = writeClient || readClient;

      const existingDbRecords = await loadExistingOpportunitiesForDedup(existingReadClient);
      const nowDate = new Date();
      const nowIso = nowDate.toISOString();
      const activeKeywordConfig =
        options.keywordConfig ||
        options._testOverrides?.keywordConfig ||
        loadDiscoveryKeywordConfig();

      const processed = processDiscoveredItems(
        rawItems,
        existingDbRecords,
        nowDate,
        activeKeywordConfig,
      );

      const persistResult = await persistDiscoveryChangesToSupabase({
        writeClient,
        writeMode,
        checkedSources: configuredSources.filter((s) => s.enabled),
        candidates: processed.candidates,
        pendingUpdates: processed.pendingUpdates,
        expiredUpdates: processed.expiredUpdates,
      });

      if (
        persistResult.writeBlockedReason &&
        /jwt|401|expired/i.test(persistResult.writeBlockedReason)
      ) {
        resetCuratorSessionForTests();
      }

      // Read back persisted pending opportunities directly from Supabase (permanent source of truth)
      const persistedPending = await fetchPersistedPendingOpportunities(existingReadClient, {
        limit: 60,
      });

      const persistedPendingSchemes = persistedPending
        .filter((opp) => opp.category.trim().toLowerCase() === 'scheme')
        .map(formattedOpportunityToScheme)
        .sort((a, b) => {
          const scoreDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
          if (scoreDiff !== 0) return scoreDiff;
          return (b.discoveredAt || b.lastUpdated || '').localeCompare(
            a.discoveredAt || a.lastUpdated || '',
          );
        })
        .slice(0, 20);

      const enabledSources = configuredSources.filter((s) => s.enabled);
      const disabledOptionalSources = configuredSources.filter((s) => !s.enabled);
      const warn = options._testOverrides?.warnFn ?? console.warn;
      for (const disabledSrc of disabledOptionalSources) {
        warn(
          `[JanSathi AI][Optional Integration Unavailable] ${disabledSrc.name}: ${
            disabledSrc.statusNote || 'Disabled when credentials or official feed URL are unavailable.'
          }`,
        );
      }

      const matchedGroupCounts: Record<string, number> = {};
      let prioritizedCount = 0;
      for (const c of processed.candidates) {
        if (c.priorityTier === 'high' || c.priorityTier === 'medium') {
          prioritizedCount++;
        }
        for (const gid of c.matchedKeywordGroups || []) {
          matchedGroupCounts[gid] = (matchedGroupCounts[gid] || 0) + 1;
        }
      }

      const report: DiscoverySyncReport = {
        sourcesIntegrated: enabledSources.map((s) => s.name),
        sourcesDisabledOptional: disabledOptionalSources.map((s) => s.name),
        sourcesSucceeded,
        sourcesFailed,
        rawItemsFetched: rawItems.length,
        opportunitiesDiscovered: processed.candidates.length,
        insertedCount: persistResult.insertedCount,
        updatedCount: persistResult.updatedCount,
        expiredDetectedCount: processed.expiredUpdates.length,
        expiredUpdatedCount: persistResult.expiredUpdatedCount,
        duplicatesSkippedCount: processed.duplicatesSkipped,
        rejectedCount: processed.rejected.length,
        pendingVerificationCount: persistedPending.length,
        prioritizedCount,
        matchedGroupCounts,
        keywordConfigVersion: activeKeywordConfig.version,
        writeMode,
        writeBlockedReason: persistResult.writeBlockedReason || writeNote,
        paidServiceRequired: false,
        googleSearchUsed: false,
      };

      lastCompletedSyncMs = Date.now();

      const allEnabledFailed =
        sourcesSucceeded.length === 0 &&
        sourcesFailed.length > 0 &&
        rawItems.length === 0;

      feedState = {
        status: allEnabledFailed && options.trigger === 'manual' ? 'error' : 'ready',
        lastCheckedAt: nowIso,
        nextAutoCheckAt: new Date(Date.now() + intervalMs).toISOString(),
        lastTrigger: options.trigger,
        sourcesChecked: enabledSources.map((s) => s.name),
        rssHeadlines: rawItems.slice(0, 12).map(rawItemToHeadline),
        // Zero Google Search grounding calls in free sync pipeline
        groundingSources: [],
        discoveredSchemes: persistedPendingSchemes,
        discoveryReport: report,
        error: allEnabledFailed
          ? `Unable to fetch official RSS sources (${sourcesFailed.map((f) => f.reason).join('; ')}).`
          : null,
      };

      return feedState;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Government portal sync failed.';
      feedState = {
        ...feedState,
        status: 'error',
        lastCheckedAt: new Date().toISOString(),
        nextAutoCheckAt: new Date(Date.now() + intervalMs).toISOString(),
        lastTrigger: options.trigger,
        groundingSources: [],
        error: message.slice(0, 220),
      };
      return feedState;
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}
