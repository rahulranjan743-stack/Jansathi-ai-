import type { Scheme, SchemeFeedHeadline, SchemeFeedState } from '../../types/index.ts';
import {
  deduplicateSchemes,
  normalizeSchemeForFirestore,
  sanitizeSchemeCategory,
  toSafeSchemeId,
  truncateAtWordBoundary,
} from '../../utils/schemeSync.ts';
import { fetchAllDiscoverySources, getConfiguredDiscoverySources } from './connectors.ts';
import { processDiscoveredItems } from './processor.ts';
import {
  loadExistingOpportunitiesForDedup,
  persistDiscoveryChangesToSupabase,
  resolveSupabaseDiscoveryClients,
} from './supabaseWriter.ts';
import type {
  DiscoverySyncReport,
  ProcessedOpportunityCandidate,
  RawDiscoveredItem,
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
  return normalizeSchemeForFirestore(
    {
      id: toSafeSchemeId(`gov-${candidate.title}`, 'gov'),
      title: candidate.title,
      shortTitle,
      category: sanitizeSchemeCategory(`${candidate.title} ${candidate.description}`),
      department: candidate.department,
      level: candidate.stateScope === 'state' ? 'State' : 'Central',
      state: candidate.state,
      description: candidate.description,
      benefits: [
        typeof candidate.benefits.summary === 'string'
          ? candidate.benefits.summary
          : 'Discovered from official government feed — pending verification.',
      ],
      eligibilitySummary:
        typeof candidate.eligibility.summary === 'string'
          ? candidate.eligibility.summary
          : 'Pending verification against official circular.',
      requiredDocuments: [],
      applicationSteps: [
        `Inspect the official source notice at ${candidate.applicationUrl} (pending verification).`,
      ],
      deadline: candidate.applicationDeadline || 'Ongoing',
      applicationStatus: candidate.status === 'expired' ? 'Closing Soon' : 'Open',
      officialWebsite: candidate.applicationUrl,
      // Strict honesty: RSS discoveries remain pending & unpublished until verified
      verifiedSource: false,
      verificationLabel: 'Pending Verification',
      isDemoSample: false,
      isPublished: false,
      lastUpdated: candidate.publicationDate || today,
    },
    {
      isPublished: false,
      sourceFeed: candidate.sourceName,
      discoveredAt: candidate.publicationDate || today,
    },
  );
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
  sourcesChecked: getConfiguredDiscoverySources().map((s) => s.name),
  rssHeadlines: [],
  groundingSources: [],
  discoveredSchemes: [],
  discoveryReport: undefined,
  error: null,
};

export function getSchemeFeedState(): SchemeFeedState {
  return feedState;
}

export function resetSyncStateForTests(): void {
  inFlightSync = null;
  lastCompletedSyncMs = 0;
}

export async function runFreeGovDiscoverySync(options: {
  trigger: 'startup' | 'scheduled' | 'manual';
  existingTitles?: string[];
  existingIds?: string[];
  callerSupabaseToken?: string;
  force?: boolean;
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
    const prevDiscovered = feedState.discoveredSchemes;
    feedState = {
      ...feedState,
      status: 'syncing',
      error: null,
    };

    try {
      const configuredSources = getConfiguredDiscoverySources();
      const sourceResults = await fetchAllDiscoverySources(configuredSources);

      const sourcesSucceeded: string[] = [];
      const sourcesFailed: Array<{ id: string; name: string; reason: string }> = [];
      const rawItems: RawDiscoveredItem[] = [];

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

      const { readClient, writeClient, writeMode, writeNote } =
        await resolveSupabaseDiscoveryClients({
          callerAccessToken: options.callerSupabaseToken,
        });

      const existingDbRecords = await loadExistingOpportunitiesForDedup(readClient);
      const processed = processDiscoveredItems(rawItems, existingDbRecords, new Date());

      const persistResult = await persistDiscoveryChangesToSupabase({
        writeClient,
        writeMode,
        checkedSources: configuredSources.filter((s) => s.enabled),
        candidates: processed.candidates,
        expiredUpdates: processed.expiredUpdates,
      });

      const pendingSchemes = processed.candidates
        .filter((c) => c.category === 'scheme')
        .map(candidateToPendingScheme);

      const clientExistingStubs: Scheme[] = [
        ...(options.existingIds || []).map((id) => normalizeSchemeForFirestore({ id, title: id })),
        ...(options.existingTitles || []).map((title) => normalizeSchemeForFirestore({ title })),
      ];

      const mergedPendingSchemes = deduplicateSchemes(
        [...pendingSchemes, ...prevDiscovered],
        clientExistingStubs,
      ).slice(0, 20);

      const report: DiscoverySyncReport = {
        sourcesIntegrated: configuredSources.map((s) => s.name),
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
        pendingVerificationCount: processed.candidates.length,
        writeMode,
        writeBlockedReason: persistResult.writeBlockedReason || writeNote,
        paidServiceRequired: false,
        googleSearchUsed: false,
      };

      const nowIso = new Date().toISOString();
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
        sourcesChecked: configuredSources.map((s) => s.name),
        rssHeadlines: rawItems.slice(0, 12).map(rawItemToHeadline),
        // Zero Google Search grounding calls in free sync pipeline
        groundingSources: [],
        discoveredSchemes: mergedPendingSchemes,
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
