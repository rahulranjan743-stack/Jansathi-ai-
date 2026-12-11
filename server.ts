import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createSupabaseServerClient,
  extractBearerToken,
  getPublicSupabaseConfig,
  isSupabaseConfigured,
  requireSupabaseUser,
  supabaseHealthCheckHandler,
} from './src/server/supabaseClient.ts';
import type { AuthenticatedSupabaseRequest } from './src/server/supabaseClient.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { handleGeminiChat, isSearchGroundingEnabled } from './src/server/geminiChatService.ts';
import { authorizeDiscoverySyncRequest } from './src/server/discovery/syncAuth.ts';
import {
  getPersistedSchemeFeedState,
  getSchemeFeedState,
  parseSyncIntervalMs,
  runFreeGovDiscoverySync,
} from './src/server/discovery/syncEngine.ts';
import {
  classifySupabaseError,
  formatOpportunityRecord,
  isUuid,
  isValidIdentifier,
  parseOpportunityQueryParams,
  sanitizePostgrestSearchTerm,
  validateSavedOpportunityPayload,
  validateSupabaseProfileUpdate,
} from './src/utils/supabaseOpportunities.ts';
import type {
  SupabaseOpportunityRow,
  SupabaseProfileRow,
  SupabaseSavedOpportunityRow,
} from './src/utils/supabaseOpportunities.ts';
import { findRelatedOpportunities } from './src/utils/relatedSchemes.ts';
import {
  createDefaultKeywordConfig,
  evaluateTextAgainstKeywordConfig,
  searchOpportunitiesByKeywordConfig,
  validateKeywordConfigPayload,
} from './src/utils/discoveryKeywords.ts';
import {
  loadDiscoveryKeywordConfig,
  resetDiscoveryKeywordConfig,
  saveDiscoveryKeywordConfig,
} from './src/server/discovery/keywordConfigStore.ts';
import {
  authorizeKeywordAdminRequest,
  type FirebaseIdTokenVerificationResult,
} from './src/server/discovery/keywordAuth.ts';
import { SCHEME_CATEGORIES } from './src/data/constants.ts';
import {
  AGRICULTURE_SUBCATEGORIES,
  BENEFICIARY_GROUPS,
  CATALOG_RECORD_TYPES,
  HISTORICAL_SCHEME_CATEGORIES,
  classifyCatalogTopicalCategory,
  extractBeneficiaryGroups,
} from './src/utils/agricultureCatalog.ts';
import {
  getDefaultOfficialSourceRegistry,
  probeOfficialSourceEntry,
} from './src/server/catalog/sourceRegistry.ts';
import {
  ingestApprovedDatasetToStagedBatch,
  runFreeCatalogAcquisition,
} from './src/server/catalog/acquisitionEngine.ts';
import {
  getOptionalIntegrationsStatus,
  logUnavailableOptionalIntegrations,
} from './src/server/integrationsStatus.ts';
import {
  approveStagedBatch,
  exportStagedBatchContent,
  importStagedBatchToSupabase,
  listStagedBatchManifests,
  loadStagedBatch,
  rollbackStagedBatchInSupabase,
  saveStagedBatch,
} from './src/server/catalog/batchStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

export interface ApiAppDependencies {
  createSupabaseClient?: (accessToken?: string) => SupabaseClient;
  isSupabaseConfiguredFn?: () => boolean;
  verifyFirebaseTokenFn?: (idToken: string) => Promise<FirebaseIdTokenVerificationResult>;
}

export function createApiApp(deps?: ApiAppDependencies) {
  const getSupabaseClient = deps?.createSupabaseClient ?? createSupabaseServerClient;
  const checkSupabaseConfigured = deps?.isSupabaseConfiguredFn ?? isSupabaseConfigured;
  const authUserMiddleware: express.RequestHandler =
    deps?.createSupabaseClient || deps?.isSupabaseConfiguredFn
      ? async (req, res, next) => {
          if (!checkSupabaseConfigured()) {
            res.status(503).json({
              ok: false,
              error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
            });
            return;
          }
          const token = extractBearerToken(req);
          if (!token) {
            res.status(401).json({
              ok: false,
              error: 'Authentication required. Provide a valid Supabase Bearer access token.',
            });
            return;
          }
          const supabase = getSupabaseClient(token);
          const { data, error } = await supabase.auth.getUser(token);
          if (error || !data.user) {
            res.status(401).json({
              ok: false,
              error: 'Invalid or expired Supabase authentication token.',
            });
            return;
          }
          const authReq = req as AuthenticatedSupabaseRequest;
          authReq.supabaseUser = data.user;
          authReq.supabaseAccessToken = token;
          authReq.supabaseClient = supabase;
          next();
        }
      : requireSupabaseUser;
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const allowedOrigins = new Set<string>(
    [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      process.env.APP_URL || '',
      process.env.CORS_ORIGIN || '',
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : '',
    ]
      .map((origin) => origin.trim().replace(/\/$/, ''))
      .filter((origin) => origin.startsWith('http://') || origin.startsWith('https://')),
  );

  app.use((req, res, next) => {
    const requestOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/$/, '') : '';
    if (requestOrigin && allowedOrigins.has(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Sync-Secret, X-Firebase-Token');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const currentFeed = getSchemeFeedState();
    const optionalIntegrations = getOptionalIntegrationsStatus();
    res.json({
      ok: true,
      service: 'jansathi-ai',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      searchGroundingEnabled: isSearchGroundingEnabled(),
      supabaseConfigured: isSupabaseConfigured(),
      optionalIntegrations: {
        ncs: optionalIntegrations.ncs.available,
        apiSetu: optionalIntegrations.apiSetu.available,
        dataGovIn: optionalIntegrations.dataGovIn.available,
      },
      syncIntervalHours: Math.round(parseSyncIntervalMs() / (60 * 60 * 1000)),
      lastSyncStatus: currentFeed.status,
      lastCheckedAt: currentFeed.lastCheckedAt,
    });
  });

  app.get('/api/config/public', (_req, res) => {
    const publicSupabase = getPublicSupabaseConfig();
    res.json({
      ok: true,
      supabaseUrl: publicSupabase.supabaseUrl,
      supabasePublishableKey: publicSupabase.supabasePublishableKey,
    });
  });

  app.get('/api/health/supabase', supabaseHealthCheckHandler);

  app.post('/api/chat', async (req, res) => {
    const token = extractBearerToken(req) ?? undefined;
    const result = await handleGeminiChat({
      body: req.body,
      bearerToken: token,
    });

    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        code: result.code,
      });
      return;
    }

    res.json({
      ok: true,
      response: result.response,
      detectedLanguage: result.detectedLanguage,
      recommendedOpportunities: result.recommendedOpportunities,
      webCitations: result.webCitations,
      webSearchQueries: result.webSearchQueries,
      groundingUsed: result.groundingUsed,
      followUpQuestions: result.followUpQuestions,
      privacyRedacted: result.privacyRedacted,
    });
  });

  const OPPORTUNITY_BASE_FIELDS = `
    id, category, title, description, department, state_scope, state, district,
    eligibility, benefits, application_url, application_deadline, source_id,
    verification_status, status, last_verified_at, created_at, updated_at
  `;

  const OPPORTUNITY_SELECT_FIELDS = `
    id, category, title, description, department, state_scope, state, district,
    eligibility, benefits, application_url, application_deadline, source_id,
    verification_status, status, last_verified_at, created_at, updated_at,
    sources (id, name, website_url, source_type, is_active, last_checked_at, created_at)
  `;

  app.get('/api/opportunities', async (req, res) => {
    if (!checkSupabaseConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
      });
      return;
    }

    const filters = parseOpportunityQueryParams(req.query as Record<string, unknown>);
    const token = extractBearerToken(req) ?? undefined;
    const selectFields = filters.includeSources ? OPPORTUNITY_SELECT_FIELDS : OPPORTUNITY_BASE_FIELDS;

    try {
      const supabase = getSupabaseClient(token);
      let query = supabase
        .from('opportunities')
        .select(selectFields, { count: 'exact' });

      if (filters.status === 'expired') {
        query = query.ilike('status', 'expired');
      } else if (filters.status === 'inactive') {
        query = query.ilike('status', 'inactive');
      } else if (filters.status === 'discontinued') {
        query = query.ilike('status', 'discontinued');
      } else if (filters.status === 'all') {
        query = query.or('status.ilike.active,status.ilike.expired,status.ilike.inactive,status.ilike.discontinued');
      } else {
        query = query.ilike('status', 'active');
      }

      if (filters.verificationStatus === 'verified') {
        query = query.ilike('verification_status', 'verified');
      } else if (filters.verificationStatus === 'pending') {
        query = query.ilike('verification_status', 'pending');
      } else {
        query = query.or('verification_status.ilike.verified,verification_status.ilike.pending');
      }

      if (filters.category) {
        query = query.ilike('category', filters.category);
      }

      if (filters.stateScope) {
        query = query.ilike('state_scope', filters.stateScope);
      }

      if (filters.state) {
        const safeState = sanitizePostgrestSearchTerm(filters.state);
        if (safeState) {
          if (filters.includeNational) {
            query = query.or(
              `state.ilike.${safeState},state_scope.ilike.national,state_scope.ilike.central,state.ilike.All India`,
            );
          } else {
            query = query.ilike('state', safeState);
          }
        }
      }

      if (filters.district) {
        const safeDistrict = sanitizePostgrestSearchTerm(filters.district);
        if (safeDistrict) {
          query = query.ilike('district', `%${safeDistrict}%`);
        }
      }

      if (filters.q) {
        query = query.or(
          `title.ilike.%${filters.q}%,description.ilike.%${filters.q}%,department.ilike.%${filters.q}%,category.ilike.%${filters.q}%`,
        );
      }

      const hasInMemoryCatalogFilter = Boolean(
        filters.topicalCategory || filters.subcategory || filters.beneficiaryGroup,
      );
      const fetchStart = hasInMemoryCatalogFilter ? 0 : filters.offset;
      const fetchEnd = hasInMemoryCatalogFilter ? 4999 : filters.offset + filters.limit - 1;

      const { data, error, count } = await query
        .order('verification_status', { ascending: false })
        .order('last_verified_at', { ascending: false, nullsFirst: false })
        .order('updated_at', { ascending: false })
        .range(fetchStart, fetchEnd);

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      let opportunities = ((data || []) as unknown as SupabaseOpportunityRow[]).map((row) =>
        formatOpportunityRecord(row),
      );

      if (hasInMemoryCatalogFilter) {
        const targetTopical = filters.topicalCategory?.toLowerCase();
        const targetSubcat = filters.subcategory?.toLowerCase();
        const targetBen = filters.beneficiaryGroup?.toLowerCase();

        opportunities = opportunities.filter((opp) => {
          const eligRec =
            opp.eligibility && typeof opp.eligibility === 'object' && !Array.isArray(opp.eligibility)
              ? (opp.eligibility as Record<string, unknown>)
              : {};
          const fullText = `${opp.title} ${opp.description || ''} ${opp.department || ''} ${String(eligRec.summary || '')}`;
          const explicitTopical =
            typeof eligRec.topical_category === 'string' && eligRec.topical_category.trim()
              ? eligRec.topical_category.trim()
              : classifyCatalogTopicalCategory(fullText).topicalCategory;

          if (targetTopical && explicitTopical.toLowerCase() !== targetTopical) {
            return false;
          }

          if (targetSubcat) {
            const explicitSub =
              typeof eligRec.subcategory === 'string' && eligRec.subcategory.trim()
                ? eligRec.subcategory.trim()
                : classifyCatalogTopicalCategory(fullText).agricultureSubcategory || '';
            if (explicitSub.toLowerCase() !== targetSubcat) {
              return false;
            }
          }

          if (targetBen) {
            const explicitGroups = Array.isArray(eligRec.beneficiary_groups)
              ? eligRec.beneficiary_groups.map((g) => String(g).toLowerCase())
              : extractBeneficiaryGroups(fullText).map((g) => g.toLowerCase());
            if (!explicitGroups.includes(targetBen)) {
              return false;
            }
          }

          return true;
        });
      }

      const keywordGroup =
        typeof req.query.keyword_group === 'string' ? req.query.keyword_group.trim().toLowerCase() : '';
      const prioritizeRaw = String(req.query.prioritize ?? '').trim().toLowerCase();
      const shouldPrioritize = prioritizeRaw === 'true' || prioritizeRaw === '1' || Boolean(keywordGroup);

      if (shouldPrioritize) {
        const activeConfig = loadDiscoveryKeywordConfig();
        const ranked = opportunities.map((opp) => {
          const evalRes = evaluateTextAgainstKeywordConfig(
            {
              title: opp.title,
              description: `${opp.description || ''} ${opp.department || ''}`,
            },
            activeConfig,
          );
          return { opp, evalRes };
        });
        const filteredRanked =
          keywordGroup && keywordGroup !== 'all'
            ? ranked.filter((item) =>
                item.evalRes.matchedGroupIds.some((id) => id.toLowerCase() === keywordGroup),
              )
            : ranked;

        filteredRanked.sort((a, b) => {
          if (b.evalRes.priorityScore !== a.evalRes.priorityScore) {
            return b.evalRes.priorityScore - a.evalRes.priorityScore;
          }
          return (b.opp.updated_at || '').localeCompare(a.opp.updated_at || '');
        });
        opportunities = filteredRanked.map((item) => item.opp);
      }

      const preSliceTotal = hasInMemoryCatalogFilter
        ? opportunities.length
        : keywordGroup && keywordGroup !== 'all'
          ? opportunities.length
          : typeof count === 'number'
            ? count
            : opportunities.length;

      if (hasInMemoryCatalogFilter) {
        opportunities = opportunities.slice(filters.offset, filters.offset + filters.limit);
      }

      const verifiedCount = opportunities.filter((o) => o.is_verified).length;
      const pendingCount = opportunities.filter((o) => o.is_pending && !o.is_verified).length;
      const expiredCount = opportunities.filter(
        (o) => String(o.status || '').trim().toLowerCase() === 'expired',
      ).length;
      const page = Math.floor(filters.offset / filters.limit) + 1;
      const totalPages = Math.max(1, Math.ceil(preSliceTotal / filters.limit));

      res.json({
        ok: true,
        opportunities,
        count: preSliceTotal,
        totalCount: preSliceTotal,
        page,
        totalPages,
        verifiedCount,
        pendingCount,
        expiredCount,
        limit: filters.limit,
        offset: filters.offset,
        filters: {
          category: filters.category ?? null,
          topical_category: filters.topicalCategory ?? null,
          subcategory: filters.subcategory ?? null,
          beneficiary_group: filters.beneficiaryGroup ?? null,
          state: filters.state ?? null,
          district: filters.district ?? null,
          state_scope: filters.stateScope ?? null,
          include_national: filters.includeNational,
          include_expired: filters.includeExpired,
          status: filters.status,
          verification_status: filters.verificationStatus,
          q: filters.q ?? null,
          keyword_group: keywordGroup || null,
          prioritized: shouldPrioritize,
        },
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.get('/api/opportunities/stats', async (req, res) => {
    if (!checkSupabaseConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
      });
      return;
    }

    const token = extractBearerToken(req) ?? undefined;
    try {
      const supabase = getSupabaseClient(token);
      const pageSize = 1000;
      const allRows: SupabaseOpportunityRow[] = [];

      for (let offset = 0; offset < 50000; offset += pageSize) {
        const { data, error } = await supabase
          .from('opportunities')
          .select(
            'id, category, title, description, department, state_scope, state, eligibility, status, verification_status',
          )
          .or('verification_status.ilike.verified,verification_status.ilike.pending')
          .or('status.ilike.active,status.ilike.expired,status.ilike.inactive,status.ilike.discontinued')
          .range(offset, offset + pageSize - 1);

        if (error) {
          const classified = classifySupabaseError(error);
          res.status(classified.status).json({
            ok: false,
            error: classified.message,
            code: classified.code,
          });
          return;
        }

        const chunk = (data || []) as unknown as SupabaseOpportunityRow[];
        allRows.push(...chunk);
        if (chunk.length < pageSize) break;
      }

      const categoryCounts: Record<string, number> = {};
      for (const cat of SCHEME_CATEGORIES) {
        categoryCounts[cat] = 0;
      }
      const agricultureSubcategoryCounts: Record<string, number> = {};
      for (const sub of AGRICULTURE_SUBCATEGORIES) {
        agricultureSubcategoryCounts[sub] = 0;
      }

      let totalSchemes = 0;
      let totalJobs = 0;
      let verifiedCount = 0;
      let pendingCount = 0;
      let verifiedSchemesCount = 0;
      let pendingSchemesCount = 0;
      let centralSchemesCount = 0;
      let stateUtSchemesCount = 0;
      let centralCount = 0;
      let stateUtCount = 0;
      let activeCount = 0;
      let expiredCount = 0;
      let inactiveCount = 0;
      let discontinuedCount = 0;

      for (const row of allRows) {
        const catLower = String(row.category || '').trim().toLowerCase();
        const verifLower = String(row.verification_status || '').trim().toLowerCase();
        const statusLower = String(row.status || '').trim().toLowerCase();
        const scopeLower = String(row.state_scope || '').trim().toLowerCase();

        if (verifLower === 'verified') verifiedCount++;
        else if (verifLower === 'pending') pendingCount++;

        if (statusLower === 'expired') expiredCount++;
        else if (statusLower === 'inactive') inactiveCount++;
        else if (statusLower === 'discontinued') discontinuedCount++;
        else activeCount++;

        if (scopeLower === 'state' || scopeLower === 'ut') stateUtCount++;
        else centralCount++;

        if (catLower === 'job') {
          totalJobs++;
        } else {
          totalSchemes++;
          if (verifLower === 'verified') verifiedSchemesCount++;
          else if (verifLower === 'pending') pendingSchemesCount++;
          if (scopeLower === 'state' || scopeLower === 'ut') stateUtSchemesCount++;
          else centralSchemesCount++;

          const eligRec =
            row.eligibility && typeof row.eligibility === 'object' && !Array.isArray(row.eligibility)
              ? (row.eligibility as Record<string, unknown>)
              : {};
          const rawTopical =
            typeof eligRec.topical_category === 'string' && eligRec.topical_category.trim()
              ? eligRec.topical_category.trim()
              : '';
          const fullText = `${row.title || ''} ${row.description || ''} ${row.department || ''}`;
          const classified = classifyCatalogTopicalCategory(fullText);
          const matchedCat =
            SCHEME_CATEGORIES.find((c) => c.toLowerCase() === rawTopical.toLowerCase()) ||
            classified.topicalCategory;
          categoryCounts[matchedCat] = (categoryCounts[matchedCat] || 0) + 1;

          if (matchedCat === 'Agriculture') {
            const rawSub =
              typeof eligRec.subcategory === 'string' && eligRec.subcategory.trim()
                ? eligRec.subcategory.trim()
                : classified.agricultureSubcategory || 'Agricultural Infrastructure';
            const subMatch = AGRICULTURE_SUBCATEGORIES.find(
              (s) => s.toLowerCase() === rawSub.toLowerCase(),
            );
            if (subMatch) {
              agricultureSubcategoryCounts[subMatch] =
                (agricultureSubcategoryCounts[subMatch] || 0) + 1;
            }
          }
        }
      }

      res.json({
        ok: true,
        stats: {
          totalOpportunities: allRows.length,
          totalSchemes,
          totalJobs,
          verifiedCount,
          pendingCount,
          verifiedSchemesCount,
          pendingSchemesCount,
          centralSchemesCount,
          stateUtSchemesCount,
          centralCount,
          stateUtCount,
          activeCount,
          expiredCount,
          inactiveCount,
          discontinuedCount,
          categoryCounts,
          agricultureSubcategoryCounts,
        },
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.get('/api/opportunities/keyword-search', async (req, res) => {
    if (!checkSupabaseConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
      });
      return;
    }

    const token = extractBearerToken(req) ?? undefined;
    const groupIdRaw = String(req.query.group_id ?? req.query.keyword_group ?? '').trim();
    const qRaw = sanitizePostgrestSearchTerm(req.query.q ?? req.query.search);
    const categoryRaw = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const verificationRaw = String(req.query.verification_status ?? 'all').trim().toLowerCase();
    const includeExpiredRaw = String(req.query.include_expired ?? 'true').trim().toLowerCase();
    const includeExpired = includeExpiredRaw !== 'false' && includeExpiredRaw !== '0';
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;

    try {
      const supabase = getSupabaseClient(token);
      let query = supabase
        .from('opportunities')
        .select(OPPORTUNITY_SELECT_FIELDS);

      if (includeExpired) {
        query = query.or('status.ilike.active,status.ilike.expired,status.ilike.inactive');
      } else {
        query = query.ilike('status', 'active');
      }

      if (verificationRaw === 'verified') {
        query = query.ilike('verification_status', 'verified');
      } else if (verificationRaw === 'pending') {
        query = query.ilike('verification_status', 'pending');
      } else {
        query = query.or('verification_status.ilike.verified,verification_status.ilike.pending');
      }

      if (categoryRaw === 'scheme' || categoryRaw === 'job') {
        query = query.ilike('category', categoryRaw);
      }

      const { data, error } = await query
        .order('verification_status', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(0, 299);

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      const formatted = ((data || []) as unknown as SupabaseOpportunityRow[]).map((row) =>
        formatOpportunityRecord(row),
      );
      const activeConfig = loadDiscoveryKeywordConfig();
      const matches = searchOpportunitiesByKeywordConfig(formatted, activeConfig, {
        groupId: groupIdRaw || undefined,
        query: qRaw || undefined,
        includeExpired,
        limit,
      });

      res.json({
        ok: true,
        results: matches.map((m) => ({
          opportunity: m.opportunity,
          evaluation: {
            relevanceScore: m.evaluation.relevanceScore,
            priorityScore: m.evaluation.priorityScore,
            priorityTier: m.evaluation.priorityTier,
            matchedGroupIds: m.evaluation.matchedGroupIds,
            matchedGroupLabels: m.evaluation.matchedGroupLabels,
            matchedKeywords: m.evaluation.matchedKeywords,
            recommendedCategory: m.evaluation.recommendedCategory,
            recommendedTopicalCategory: m.evaluation.recommendedTopicalCategory,
          },
        })),
        count: matches.length,
        keywordConfigVersion: activeConfig.version,
        includeExpired,
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  const handleGetRelatedOpportunities = async (
    opportunityId: string,
    req: express.Request,
    res: express.Response,
  ) => {
    if (!checkSupabaseConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
      });
      return;
    }

    if (!isUuid(opportunityId)) {
      res.status(400).json({
        ok: false,
        error: 'Invalid opportunity id format. Expected a UUID.',
      });
      return;
    }

    const cleanId = opportunityId.trim();
    const token = extractBearerToken(req) ?? undefined;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, Math.floor(rawLimit))) : 8;
    const includeExpiredRaw = String(req.query.include_expired ?? req.query.includeExpired ?? 'true')
      .trim()
      .toLowerCase();
    const includeExpired = includeExpiredRaw !== 'false' && includeExpiredRaw !== '0';

    try {
      const supabase = getSupabaseClient(token);
      const { data: targetData, error: targetErr } = await supabase
        .from('opportunities')
        .select(OPPORTUNITY_SELECT_FIELDS)
        .eq('id', cleanId)
        .or('verification_status.ilike.verified,verification_status.ilike.pending')
        .maybeSingle();

      if (targetErr) {
        const classified = classifySupabaseError(targetErr);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (!targetData) {
        res.status(404).json({
          ok: false,
          error: 'Opportunity not found.',
        });
        return;
      }

      const formattedTarget = formatOpportunityRecord(targetData as unknown as SupabaseOpportunityRow);

      let candidatesQuery = supabase
        .from('opportunities')
        .select(OPPORTUNITY_SELECT_FIELDS)
        .ilike('category', 'scheme')
        .or('verification_status.ilike.verified,verification_status.ilike.pending');

      if (includeExpired) {
        candidatesQuery = candidatesQuery.or('status.ilike.active,status.ilike.expired,status.ilike.inactive');
      } else {
        candidatesQuery = candidatesQuery.ilike('status', 'active');
      }

      const { data: candidateRows, error: candidateErr } = await candidatesQuery
        .order('verification_status', { ascending: false })
        .order('created_at', { ascending: false })
        .range(0, 199);

      if (candidateErr) {
        const classified = classifySupabaseError(candidateErr);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      const formattedCandidates = ((candidateRows || []) as unknown as SupabaseOpportunityRow[]).map((row) =>
        formatOpportunityRecord(row),
      );

      const matches = findRelatedOpportunities(formattedTarget, formattedCandidates, {
        limit,
        includeExpired,
      });

      res.json({
        ok: true,
        target: formattedTarget,
        related: matches.map((m) => ({
          opportunity: m.opportunity,
          score: m.score,
          matchReasons: m.matchReasons,
          sharedBeneficiaries: m.sharedBeneficiaries,
          sharedKeywords: m.sharedKeywords,
        })),
        count: matches.length,
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  };

  app.get('/api/opportunities/:id/related', async (req, res) => {
    await handleGetRelatedOpportunities(req.params.id, req, res);
  });

  app.get('/api/schemes/related', async (req, res) => {
    const idParam = typeof req.query.id === 'string' ? req.query.id : '';
    await handleGetRelatedOpportunities(idParam, req, res);
  });

  app.get('/api/opportunities/:id', async (req, res) => {
    if (!checkSupabaseConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
      });
      return;
    }

    const opportunityId = req.params.id;
    if (!isUuid(opportunityId)) {
      res.status(400).json({
        ok: false,
        error: 'Invalid opportunity id format. Expected a UUID.',
      });
      return;
    }

    const cleanId = opportunityId.trim();
    const token = extractBearerToken(req) ?? undefined;

    try {
      const supabase = getSupabaseClient(token);
      const { data, error } = await supabase
        .from('opportunities')
        .select(OPPORTUNITY_SELECT_FIELDS)
        .eq('id', cleanId)
        .or('status.ilike.active,status.ilike.expired,status.ilike.inactive,status.ilike.discontinued')
        .or('verification_status.ilike.verified,verification_status.ilike.pending')
        .maybeSingle();

      if (error) {
        if (error.code === '22P02') {
          res.status(404).json({
            ok: false,
            error: 'Opportunity not found.',
          });
          return;
        }
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (data) {
        res.json({
          ok: true,
          opportunity: formatOpportunityRecord(data as SupabaseOpportunityRow),
        });
        return;
      }

      res.status(404).json({
        ok: false,
        error: 'Opportunity not found.',
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.get('/api/profile', authUserMiddleware, async (req: AuthenticatedSupabaseRequest, res) => {
    try {
      const { data, error } = await req.supabaseClient!
        .from('profiles')
        .select('id, full_name, state, district, preferred_language, created_at, updated_at')
        .eq('id', req.supabaseUser!.id)
        .maybeSingle();

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (!data) {
        res.status(404).json({
          ok: false,
          error: 'Profile not found for authenticated user.',
          profile: null,
        });
        return;
      }

      res.json({
        ok: true,
        profile: data as SupabaseProfileRow,
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.put('/api/profile', authUserMiddleware, async (req: AuthenticatedSupabaseRequest, res) => {
    const validation = validateSupabaseProfileUpdate(req.body);
    if (!validation.valid) {
      res.status(400).json({
        ok: false,
        error: validation.error,
      });
      return;
    }

    const userId = req.supabaseUser!.id;
    const nowIso = new Date().toISOString();

    try {
      const { data: existing, error: lookupError } = await req.supabaseClient!
        .from('profiles')
        .select('id')
        .eq('id', userId)
        .maybeSingle();

      if (lookupError) {
        const classified = classifySupabaseError(lookupError);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (existing) {
        const { data, error } = await req.supabaseClient!
          .from('profiles')
          .update({
            ...validation.updates,
            updated_at: nowIso,
          })
          .eq('id', userId)
          .select('id, full_name, state, district, preferred_language, created_at, updated_at')
          .single();

        if (error) {
          const classified = classifySupabaseError(error);
          res.status(classified.status).json({
            ok: false,
            error: classified.message,
            code: classified.code,
            hint: classified.rlsOrSchemaHint,
          });
          return;
        }

        res.json({
          ok: true,
          profile: data as SupabaseProfileRow,
        });
        return;
      }

      const { data, error } = await req.supabaseClient!
        .from('profiles')
        .insert({
          id: userId,
          ...validation.updates,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select('id, full_name, state, district, preferred_language, created_at, updated_at')
        .single();

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      res.status(201).json({
        ok: true,
        profile: data as SupabaseProfileRow,
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.get('/api/saved-opportunities', authUserMiddleware, async (req: AuthenticatedSupabaseRequest, res) => {
    try {
      const { data, error } = await req.supabaseClient!
        .from('saved_opportunities')
        .select(
          `
          id, user_id, opportunity_id, saved_at,
          opportunities (
            ${OPPORTUNITY_SELECT_FIELDS}
          )
        `,
        )
        .eq('user_id', req.supabaseUser!.id)
        .order('saved_at', { ascending: false });

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      const saved = ((data || []) as SupabaseSavedOpportunityRow[]).map((row) => {
        const nestedOpp = Array.isArray(row.opportunities) ? row.opportunities[0] : row.opportunities;
        return {
          id: row.id,
          user_id: row.user_id,
          opportunity_id: row.opportunity_id,
          saved_at: row.saved_at,
          opportunity: nestedOpp ? formatOpportunityRecord(nestedOpp) : null,
        };
      });

      res.json({
        ok: true,
        saved_opportunities: saved,
        count: saved.length,
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.post('/api/saved-opportunities', authUserMiddleware, async (req: AuthenticatedSupabaseRequest, res) => {
    const validation = validateSavedOpportunityPayload(req.body);
    if (!validation.valid || !validation.opportunityId) {
      res.status(400).json({
        ok: false,
        error: validation.error,
      });
      return;
    }

    const userId = req.supabaseUser!.id;
    const opportunityId = validation.opportunityId;

    try {
      const { data: opp, error: oppErr } = await req.supabaseClient!
        .from('opportunities')
        .select('id')
        .eq('id', opportunityId)
        .ilike('status', 'active')
        .or('verification_status.ilike.verified,verification_status.ilike.pending')
        .maybeSingle();

      if (oppErr) {
        const classified = classifySupabaseError(oppErr);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (!opp) {
        res.status(404).json({
          ok: false,
          error: 'Active opportunity not found in database.',
        });
        return;
      }

      const { data: existing, error: existingErr } = await req.supabaseClient!
        .from('saved_opportunities')
        .select('id, user_id, opportunity_id, saved_at')
        .eq('user_id', userId)
        .eq('opportunity_id', opportunityId)
        .maybeSingle();

      if (existingErr) {
        const classified = classifySupabaseError(existingErr);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (existing) {
        res.json({
          ok: true,
          alreadySaved: true,
          saved_opportunity: existing,
        });
        return;
      }

      const { data, error } = await req.supabaseClient!
        .from('saved_opportunities')
        .insert({
          user_id: userId,
          opportunity_id: opportunityId,
          saved_at: new Date().toISOString(),
        })
        .select('id, user_id, opportunity_id, saved_at')
        .single();

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      res.status(201).json({
        ok: true,
        alreadySaved: false,
        saved_opportunity: data,
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.delete('/api/saved-opportunities/:id', authUserMiddleware, async (req: AuthenticatedSupabaseRequest, res) => {
    const targetId = req.params.id;
    if (!isValidIdentifier(targetId)) {
      res.status(400).json({
        ok: false,
        error: 'Invalid saved opportunity identifier.',
      });
      return;
    }

    const userId = req.supabaseUser!.id;
    const cleanId = targetId.trim();

    try {
      let { data, error } = await req.supabaseClient!
        .from('saved_opportunities')
        .delete()
        .eq('user_id', userId)
        .eq('id', cleanId)
        .select('id, user_id, opportunity_id, saved_at');

      if (!error && (!data || data.length === 0)) {
        const byOpportunityResult = await req.supabaseClient!
          .from('saved_opportunities')
          .delete()
          .eq('user_id', userId)
          .eq('opportunity_id', cleanId)
          .select('id, user_id, opportunity_id, saved_at');
        data = byOpportunityResult.data;
        error = byOpportunityResult.error;
      }

      if (error) {
        const classified = classifySupabaseError(error);
        res.status(classified.status).json({
          ok: false,
          error: classified.message,
          code: classified.code,
          hint: classified.rlsOrSchemaHint,
        });
        return;
      }

      if (!data || data.length === 0) {
        res.status(404).json({
          ok: false,
          error: 'Saved opportunity not found.',
        });
        return;
      }

      res.json({
        ok: true,
        deleted: data[0],
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.get('/api/discovery/keywords', (_req, res) => {
    const config = loadDiscoveryKeywordConfig();
    res.json({
      ok: true,
      config,
      defaults: createDefaultKeywordConfig(),
    });
  });

  app.put('/api/discovery/keywords', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const saved = saveDiscoveryKeywordConfig(req.body, auth.actor);
    if (!saved.ok) {
      res.status(400).json({
        ok: false,
        error: 'error' in saved ? saved.error : 'Invalid keyword configuration payload.',
      });
      return;
    }

    res.json({
      ok: true,
      config: saved.config,
    });
  });

  app.post('/api/discovery/keywords/reset', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const config = resetDiscoveryKeywordConfig(auth.actor);
    res.json({
      ok: true,
      config,
    });
  });

  app.post('/api/discovery/keywords/evaluate', (req, res) => {
    const body = (req.body || {}) as {
      title?: unknown;
      description?: unknown;
      sourceContent?: unknown;
      config?: unknown;
    };
    const title = typeof body.title === 'string' ? body.title.slice(0, 300) : '';
    const description = typeof body.description === 'string' ? body.description.slice(0, 2000) : '';
    const sourceContent = typeof body.sourceContent === 'string' ? body.sourceContent.slice(0, 4000) : '';

    if (!title.trim() && !description.trim()) {
      res.status(400).json({
        ok: false,
        error: 'Provide a title or description to evaluate.',
      });
      return;
    }

    let targetConfig = loadDiscoveryKeywordConfig();
    if (body.config !== undefined) {
      const validated = validateKeywordConfigPayload(body.config, targetConfig);
      if (!validated.valid || !validated.config) {
        res.status(400).json({
          ok: false,
          error: validated.error || 'Invalid keyword config supplied.',
        });
        return;
      }
      targetConfig = validated.config;
    }

    const evaluation = evaluateTextAgainstKeywordConfig(
      { title, description, sourceContent },
      targetConfig,
    );
    res.json({
      ok: true,
      evaluation,
      verificationStatusInvariant: 'pending',
    });
  });

  app.get('/api/schemes/feed', async (_req, res) => {
    const readClient = checkSupabaseConfigured() ? getSupabaseClient() : null;
    const feed = await getPersistedSchemeFeedState({ readClient });
    res.json(feed);
  });

  app.post('/api/schemes/sync', async (req, res) => {
    const auth = await authorizeDiscoverySyncRequest(req);
    if (!auth.authorized) {
      res.status(401).json({
        ok: false,
        error: auth.error || 'Unauthorized discovery sync trigger.',
      });
      return;
    }

    const body = (req.body || {}) as {
      existingTitles?: unknown;
      existingIds?: unknown;
      trigger?: unknown;
    };

    const existingTitles = Array.isArray(body.existingTitles)
      ? body.existingTitles.map((t) => String(t)).slice(0, 100)
      : [];
    const existingIds = Array.isArray(body.existingIds)
      ? body.existingIds.map((id) => String(id)).slice(0, 100)
      : [];
    const triggerMode = body.trigger === 'scheduled' && auth.reason === 'cron_secret' ? 'scheduled' : 'manual';

    const result = await runFreeGovDiscoverySync({
      trigger: triggerMode,
      existingTitles,
      existingIds,
      callerSupabaseToken: auth.callerSupabaseToken,
      force: triggerMode === 'manual',
    });

    if (result.status === 'error') {
      res.status(502).json({
        ok: false,
        ...result,
      });
      return;
    }

    res.json({
      ok: true,
      ...result,
    });
  });

  // -------------------------------------------------------------------------
  // Historical Catalog Acquisition Registry, Staging Batches & Controlled Import
  // -------------------------------------------------------------------------
  const SAFE_BATCH_PARAM = /^[a-zA-Z0-9_-]{4,80}$/;

  app.get('/api/catalog/sources', (_req, res) => {
    res.json({
      ok: true,
      sources: getDefaultOfficialSourceRegistry(),
      agricultureSubcategories: AGRICULTURE_SUBCATEGORIES,
      historicalCategories: HISTORICAL_SCHEME_CATEGORIES,
      recordTypes: CATALOG_RECORD_TYPES,
      beneficiaryGroups: BENEFICIARY_GROUPS,
    });
  });

  app.post('/api/catalog/sources/probe', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const body = (req.body || {}) as { sourceIds?: unknown };
    const filterIds = Array.isArray(body.sourceIds)
      ? body.sourceIds.map((id) => String(id)).slice(0, 100)
      : null;

    const registry = getDefaultOfficialSourceRegistry();
    const targets = filterIds?.length ? registry.filter((s) => filterIds.includes(s.id)) : registry;
    const probed = await Promise.all(targets.map((entry) => probeOfficialSourceEntry(entry)));

    res.json({
      ok: true,
      sources: probed,
      probedCount: probed.length,
    });
  });

  app.post('/api/catalog/acquire', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const body = (req.body || {}) as {
      phase?: unknown;
      sourceIds?: unknown;
      maxDocsPerSource?: unknown;
      dataGovResourceIds?: unknown;
    };

    const phase = body.phase === 'multi_sector' ? 'multi_sector' : 'agriculture_first';
    const sourceIds = Array.isArray(body.sourceIds)
      ? body.sourceIds.map((s) => String(s)).slice(0, 100)
      : undefined;
    const dataGovResourceIds = Array.isArray(body.dataGovResourceIds)
      ? body.dataGovResourceIds.map((s) => String(s).trim()).filter(Boolean).slice(0, 5)
      : undefined;
    const rawMax = Number(body.maxDocsPerSource);
    const maxDocsPerSource = Number.isFinite(rawMax) ? Math.min(25, Math.max(1, Math.floor(rawMax))) : 10;

    try {
      const readClient = checkSupabaseConfigured() ? getSupabaseClient() : null;
      const batch = await runFreeCatalogAcquisition({
        phase,
        sourceIds,
        maxDocsPerSource,
        dataGovResourceIds,
        supabaseReadClient: readClient,
      });
      saveStagedBatch(batch);

      res.json({
        ok: true,
        batch: batch.manifest,
        previewCandidates: batch.candidates.slice(0, 50),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Free catalog acquisition failed.',
      });
    }
  });

  app.post('/api/catalog/upload-dataset', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const body = (req.body || {}) as {
      sourceName?: unknown;
      sourceUrl?: unknown;
      licenseOrTerms?: unknown;
      format?: unknown;
      content?: unknown;
      defaultScope?: unknown;
      defaultState?: unknown;
    };

    const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
    const sourceName = typeof body.sourceName === 'string' ? body.sourceName.trim() : '';
    const licenseOrTerms =
      typeof body.licenseOrTerms === 'string' && body.licenseOrTerms.trim()
        ? body.licenseOrTerms.trim()
        : 'Government Open Data License - India (GODL)';
    const format = body.format === 'csv' ? 'csv' : 'json';
    const content = typeof body.content === 'string' ? body.content : '';
    const defaultScope =
      body.defaultScope === 'State' ? 'State' : body.defaultScope === 'UT' ? 'UT' : 'Central';
    const defaultState = typeof body.defaultState === 'string' ? body.defaultState.trim() : 'All India';

    if (!sourceUrl || !content.trim()) {
      res.status(400).json({
        ok: false,
        error: 'Provide an official .gov.in / .nic.in sourceUrl and non-empty CSV or JSON dataset content.',
      });
      return;
    }

    try {
      const readClient = checkSupabaseConfigured() ? getSupabaseClient() : null;
      const batch = await ingestApprovedDatasetToStagedBatch({
        sourceName: sourceName || 'Open Government Data Export',
        sourceUrl,
        licenseOrTerms,
        format,
        content,
        defaultScope,
        defaultState,
        supabaseReadClient: readClient,
      });
      saveStagedBatch(batch);
      res.status(201).json({
        ok: true,
        batch: batch.manifest,
        previewCandidates: batch.candidates.slice(0, 50),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to parse uploaded official dataset.',
      });
    }
  });

  app.get('/api/catalog/batches', (_req, res) => {
    res.json({
      ok: true,
      batches: listStagedBatchManifests(),
    });
  });

  app.get('/api/catalog/batches/:batchId', (req, res) => {
    const batchId = req.params.batchId;
    if (!SAFE_BATCH_PARAM.test(batchId)) {
      res.status(400).json({ ok: false, error: 'Invalid batch ID format.' });
      return;
    }
    const batch = loadStagedBatch(batchId);
    if (!batch) {
      res.status(404).json({ ok: false, error: 'Staged catalog batch not found.' });
      return;
    }
    res.json({
      ok: true,
      batch,
    });
  });

  app.get('/api/catalog/batches/:batchId/export', (req, res) => {
    const batchId = req.params.batchId;
    if (!SAFE_BATCH_PARAM.test(batchId)) {
      res.status(400).json({ ok: false, error: 'Invalid batch ID format.' });
      return;
    }
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const exported = exportStagedBatchContent(batchId, format);
    if (!exported) {
      res.status(404).json({ ok: false, error: 'Staged catalog batch not found.' });
      return;
    }
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  });

  app.post('/api/catalog/batches/:batchId/approve', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const batchId = req.params.batchId;
    if (!SAFE_BATCH_PARAM.test(batchId)) {
      res.status(400).json({ ok: false, error: 'Invalid batch ID format.' });
      return;
    }

    try {
      const updated = approveStagedBatch(batchId, auth.actor || 'admin');
      res.json({
        ok: true,
        manifest: updated,
      });
    } catch (err) {
      res.status(404).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Batch approval failed.',
      });
    }
  });

  app.post('/api/catalog/batches/:batchId/import', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const batchId = req.params.batchId;
    if (!SAFE_BATCH_PARAM.test(batchId)) {
      res.status(400).json({ ok: false, error: 'Invalid batch ID format.' });
      return;
    }

    const body = (req.body || {}) as {
      dryRun?: unknown;
      includeIncomplete?: unknown;
      supabaseCuratorToken?: unknown;
    };
    const dryRun = body.dryRun !== false && body.dryRun !== 'false';
    const includeIncomplete = body.includeIncomplete === true || body.includeIncomplete === 'true';

    const rawSupaToken =
      typeof body.supabaseCuratorToken === 'string' && body.supabaseCuratorToken.trim()
        ? body.supabaseCuratorToken.trim()
        : extractBearerToken(req);

    const curatorSupabaseClient =
      !dryRun && checkSupabaseConfigured() && rawSupaToken ? getSupabaseClient(rawSupaToken) : null;

    try {
      const manifest = await importStagedBatchToSupabase({
        batchId,
        curatorIdentity: auth.actor || 'admin',
        curatorSupabaseClient,
        dryRun,
        includeIncomplete,
      });
      res.json({
        ok: true,
        manifest,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Controlled batch import failed.',
      });
    }
  });

  app.post('/api/catalog/batches/:batchId/rollback', async (req, res) => {
    const auth = await authorizeKeywordAdminRequest(req, {
      createSupabaseClient: deps?.createSupabaseClient,
      isSupabaseConfiguredFn: deps?.isSupabaseConfiguredFn,
      verifyFirebaseTokenFn: deps?.verifyFirebaseTokenFn,
    });
    if (!auth.authorized) {
      res.status(auth.status).json({
        ok: false,
        error: auth.error || 'Administrator authentication required.',
      });
      return;
    }

    const batchId = req.params.batchId;
    if (!SAFE_BATCH_PARAM.test(batchId)) {
      res.status(400).json({ ok: false, error: 'Invalid batch ID format.' });
      return;
    }

    const body = (req.body || {}) as { supabaseCuratorToken?: unknown };
    const rawSupaToken =
      typeof body.supabaseCuratorToken === 'string' && body.supabaseCuratorToken.trim()
        ? body.supabaseCuratorToken.trim()
        : extractBearerToken(req);
    const curatorSupabaseClient =
      checkSupabaseConfigured() && rawSupaToken ? getSupabaseClient(rawSupaToken) : null;

    try {
      const manifest = await rollbackStagedBatchInSupabase({
        batchId,
        curatorIdentity: auth.actor || 'admin',
        curatorSupabaseClient,
      });
      res.json({
        ok: true,
        manifest,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Batch rollback failed.',
      });
    }
  });

  app.get('/JanSathi_AI_Community_Project_Report.docx', (_req, res) => {
    const candidates = [
      path.resolve(__dirname, 'JanSathi_AI_Community_Project_Report.docx'),
      path.resolve(__dirname, 'public', 'JanSathi_AI_Community_Project_Report.docx'),
    ];
    const docxPath = candidates.find((candidate) => fs.existsSync(candidate));
    if (!docxPath) {
      res.status(404).send('Report document not found.');
      return;
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="JanSathi_AI_Community_Project_Report.docx"',
    );
    res.sendFile(docxPath);
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const intervalMs = parseSyncIntervalMs();
    console.log(`JanSathi AI server listening on http://0.0.0.0:${PORT}`);
    logUnavailableOptionalIntegrations(process.env);

    // Schedule initial free non-blocking RSS sync 4s after startup, then every 6-12 hours
    setTimeout(() => {
      void runFreeGovDiscoverySync({ trigger: 'startup' });
    }, 4000);

    setInterval(() => {
      void runFreeGovDiscoverySync({ trigger: 'scheduled' });
    }, intervalMs);
  });
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution && !process.env.VERCEL) {
  void startServer();
}
