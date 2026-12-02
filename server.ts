import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import type {
  Scheme,
  SchemeFeedHeadline,
  SchemeFeedState,
  SchemeSyncGroundingSource,
} from './src/types/index.ts';
import {
  deduplicateSchemes,
  isOfficialGovUrl,
  normalizeSchemeForFirestore,
  parseGovRssItems,
  rssHeadlineToScheme,
} from './src/utils/schemeSync.ts';
import {
  createSupabaseServerClient,
  extractBearerToken,
  isSupabaseConfigured,
  requireSupabaseUser,
  supabaseHealthCheckHandler,
} from './src/server/supabaseClient.ts';
import type { AuthenticatedSupabaseRequest } from './src/server/supabaseClient.ts';
import { handleGeminiChat } from './src/server/geminiChatService.ts';
import {
  classifySupabaseError,
  formatOpportunityRecord,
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const AUTO_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const GEMINI_MODEL = 'gemini-4-hydrogen';

const OFFICIAL_RSS_FEEDS = [
  {
    name: 'Press Information Bureau (PIB India)',
    url: 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Reg=3',
  },
];

let feedState: SchemeFeedState = {
  status: 'idle',
  lastCheckedAt: null,
  nextAutoCheckAt: new Date(Date.now() + 4000).toISOString(),
  lastTrigger: null,
  sourcesChecked: ['Press Information Bureau (pib.gov.in)', 'MyScheme Portal (myscheme.gov.in)', 'India.gov.in'],
  rssHeadlines: [],
  groundingSources: [],
  discoveredSchemes: [],
  error: null,
};

let inFlightSync: Promise<SchemeFeedState> | null = null;

function createGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function fetchOfficialRssHeadlines(): Promise<{
  headlines: SchemeFeedHeadline[];
  sourcesReached: string[];
}> {
  const headlines: SchemeFeedHeadline[] = [];
  const sourcesReached: string[] = [];

  await Promise.all(
    OFFICIAL_RSS_FEEDS.map(async (feed) => {
      try {
        const res = await fetch(feed.url, {
          headers: {
            'User-Agent': 'JanSathiAI-SchemeSync/1.0',
            Accept: 'application/rss+xml, application/xml, text/xml',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return;
        const xml = await res.text();
        const items = parseGovRssItems(xml, feed.name);
        headlines.push(...items);
        sourcesReached.push(feed.name);
      } catch {
        // Upstream RSS may be rate-limited or unreachable from container; handled gracefully alongside search grounding
      }
    }),
  );

  return { headlines: headlines.slice(0, 12), sourcesReached };
}

function extractJsonArrayFromText(rawText: string): unknown[] {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { schemes?: unknown[] }).schemes)) {
      return (parsed as { schemes: unknown[] }).schemes;
    }
  } catch {
    // Fallback to locating the outermost JSON array
  }

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start !== -1 && end > start) {
    const slice = cleaned.slice(start, end + 1);
    const parsed = JSON.parse(slice);
    if (Array.isArray(parsed)) return parsed;
  }

  throw new Error('Model response did not contain a valid JSON array of government schemes.');
}

async function discoverSchemesViaGrounding(params: {
  rssHeadlines: SchemeFeedHeadline[];
  existingTitles: string[];
  stateFocus?: string;
}): Promise<{
  schemes: Scheme[];
  groundingSources: SchemeSyncGroundingSource[];
}> {
  const ai = createGenAIClient();
  const headlineBlock =
    params.rssHeadlines.length > 0
      ? `Recent official PIB headlines detected:\n${params.rssHeadlines
          .slice(0, 6)
          .map((h) => `- ${h.title} (${h.link})`)
          .join('\n')}`
      : 'No recent RSS headlines cached; search official .gov.in portals directly.';

  const existingList = params.existingTitles.slice(0, 35).join('; ');
  const focusClause = params.stateFocus?.trim()
    ? `Include schemes relevant to ${params.stateFocus.trim()} alongside national Central schemes.`
    : 'Cover newly announced or active Central and major State government schemes.';

  const prompt = `You are a civic data extraction assistant for India. Use Google Search grounding on official Indian government portals (myscheme.gov.in, pib.gov.in, india.gov.in, scholarships.gov.in, and central/state .gov.in ministry portals) to find up to 5 real, currently active or recently launched Indian government welfare schemes, scholarships, or citizen assistance programs that are NOT already in this list: [${existingList}].

${focusClause}

${headlineBlock}

Return ONLY a valid JSON array (no markdown prose outside JSON) where each item has these fields:
{
  "title": "Official Scheme Name",
  "shortTitle": "Short Name",
  "category": "One of: Healthcare | Education | Agriculture | Housing | Women and Child Development | Employment | Business | Pension | Financial Assistance | Skill Development",
  "department": "Official Ministry or Department Name",
  "level": "Central or State",
  "state": "All India or Specific Indian State Name",
  "description": "Concise 2-3 sentence factual summary of the scheme",
  "benefits": ["Key benefit 1", "Key benefit 2"],
  "eligibilitySummary": "Concise summary of who can apply",
  "eligibilityRules": {
    "minAge": 18,
    "maxAge": 65,
    "maxIncome": 300000,
    "allowedGenders": ["All"],
    "educationLevels": ["All"],
    "occupations": ["All"],
    "states": ["All India"]
  },
  "requiredDocuments": ["Document 1", "Document 2"],
  "applicationSteps": ["Step 1", "Step 2"],
  "deadline": "Ongoing or YYYY-MM-DD",
  "applicationStatus": "Open or Closing Soon or Upcoming",
  "officialWebsite": "https://...gov.in"
}

Only include verified real schemes with official .gov.in or .nic.in URLs.`;

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const rawText = response.text || '';
  const rawItems = extractJsonArrayFromText(rawText);

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const groundingSources: SchemeSyncGroundingSource[] = [];
  const seenUris = new Set<string>();
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || uri;
    if (uri && !seenUris.has(uri)) {
      seenUris.add(uri);
      groundingSources.push({ title: String(title).slice(0, 140), uri: String(uri).slice(0, 400) });
    }
  }

  const nowDate = new Date().toISOString().slice(0, 10);
  const normalized: Scheme[] = rawItems
    .filter((item): item is Partial<Scheme> => Boolean(item && typeof item === 'object'))
    .map((item) =>
      normalizeSchemeForFirestore(item, {
        isPublished: true,
        sourceFeed: 'PIB & MyScheme Official Grounded Sync',
        discoveredAt: nowDate,
      }),
    )
    .filter((scheme) => isOfficialGovUrl(scheme.officialWebsite));

  return {
    schemes: normalized,
    groundingSources: groundingSources.slice(0, 10),
  };
}

function formatSyncError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Sync failed.');
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.toLowerCase().includes('quota')) {
    return 'Gemini search quota is temporarily rate-limited; synced live official PIB RSS headlines instead.';
  }
  if (raw.includes('GEMINI_API_KEY')) {
    return 'Server GEMINI_API_KEY is not configured; synced official government RSS feed only.';
  }
  return raw.slice(0, 220);
}

async function runSchemeSync(options: {
  trigger: 'startup' | 'scheduled' | 'manual';
  existingTitles?: string[];
  existingIds?: string[];
  stateFocus?: string;
}): Promise<SchemeFeedState> {
  if (inFlightSync) {
    return inFlightSync;
  }

  inFlightSync = (async () => {
    const prevDiscovered = feedState.discoveredSchemes;
    feedState = {
      ...feedState,
      status: 'syncing',
      error: null,
    };

    let headlines: SchemeFeedHeadline[] = [];
    let sourcesReached: string[] = [];

    try {
      const rssResult = await fetchOfficialRssHeadlines();
      headlines = rssResult.headlines;
      sourcesReached = rssResult.sourcesReached;

      let aiSchemes: Scheme[] = [];
      let groundingSources: SchemeSyncGroundingSource[] = feedState.groundingSources;
      let syncWarning: string | null = null;

      // On startup, use zero-cost live official RSS feeds; run Gemini Google Search grounding on manual/scheduled sync
      if (options.trigger !== 'startup') {
        try {
          const grounded = await discoverSchemesViaGrounding({
            rssHeadlines: headlines,
            existingTitles: options.existingTitles || [],
            stateFocus: options.stateFocus,
          });
          aiSchemes = grounded.schemes;
          groundingSources = grounded.groundingSources;
        } catch (aiErr) {
          syncWarning = formatSyncError(aiErr);
        }
      }

      const rssSchemes = headlines.slice(0, 4).map((h) => rssHeadlineToScheme(h));

      const existingStubs: Scheme[] = [
        ...(options.existingIds || []).map((id) => normalizeSchemeForFirestore({ id, title: id })),
        ...(options.existingTitles || []).map((title) => normalizeSchemeForFirestore({ title })),
      ];

      const mergedCandidates = deduplicateSchemes([...aiSchemes, ...rssSchemes, ...prevDiscovered], existingStubs);
      const nowIso = new Date().toISOString();

      if (options.trigger === 'manual' && syncWarning && aiSchemes.length === 0 && rssSchemes.length === 0) {
        feedState = {
          status: 'error',
          lastCheckedAt: nowIso,
          nextAutoCheckAt: new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString(),
          lastTrigger: options.trigger,
          sourcesChecked: Array.from(new Set([...sourcesReached, 'Press Information Bureau (pib.gov.in)'])),
          rssHeadlines: headlines,
          groundingSources,
          discoveredSchemes: mergedCandidates.slice(0, 20),
          error: syncWarning,
        };
        return feedState;
      }

      feedState = {
        status: 'ready',
        lastCheckedAt: nowIso,
        nextAutoCheckAt: new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString(),
        lastTrigger: options.trigger,
        sourcesChecked: Array.from(
          new Set([
            ...sourcesReached,
            'MyScheme Portal (myscheme.gov.in)',
            'Press Information Bureau (pib.gov.in)',
            'India.gov.in',
          ]),
        ),
        rssHeadlines: headlines,
        groundingSources,
        discoveredSchemes: mergedCandidates.slice(0, 20),
        error: syncWarning,
      };
      return feedState;
    } catch (err) {
      feedState = {
        ...feedState,
        status: 'error',
        lastCheckedAt: new Date().toISOString(),
        nextAutoCheckAt: new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString(),
        lastTrigger: options.trigger,
        rssHeadlines: headlines.length > 0 ? headlines : feedState.rssHeadlines,
        error: formatSyncError(err),
      };
      return feedState;
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'jansathi-ai',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      supabaseConfigured: isSupabaseConfigured(),
      lastSyncStatus: feedState.status,
      lastCheckedAt: feedState.lastCheckedAt,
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
    if (!isSupabaseConfigured()) {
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
      const supabase = createSupabaseServerClient(token);
      let query = supabase
        .from('opportunities')
        .select(selectFields, { count: 'exact' })
        .ilike('status', 'active')
        .ilike('verification_status', 'verified');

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

      const { data, error, count } = await query
        .order('last_verified_at', { ascending: false, nullsFirst: false })
        .order('updated_at', { ascending: false })
        .range(filters.offset, filters.offset + filters.limit - 1);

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

      const opportunities = ((data || []) as unknown as SupabaseOpportunityRow[]).map((row) =>
        formatOpportunityRecord(row),
      );

      res.json({
        ok: true,
        opportunities,
        count: typeof count === 'number' ? count : opportunities.length,
        limit: filters.limit,
        offset: filters.offset,
        filters: {
          category: filters.category ?? null,
          state: filters.state ?? null,
          district: filters.district ?? null,
          state_scope: filters.stateScope ?? null,
          include_national: filters.includeNational,
          q: filters.q ?? null,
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

  app.get('/api/opportunities/:id', async (req, res) => {
    if (!isSupabaseConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
      });
      return;
    }

    const opportunityId = req.params.id;
    if (!isValidIdentifier(opportunityId)) {
      res.status(400).json({
        ok: false,
        error: 'Invalid opportunity id format.',
      });
      return;
    }

    const token = extractBearerToken(req) ?? undefined;

    try {
      const supabase = createSupabaseServerClient(token);
      const { data, error } = await supabase
        .from('opportunities')
        .select(OPPORTUNITY_SELECT_FIELDS)
        .eq('id', opportunityId.trim())
        .ilike('status', 'active')
        .ilike('verification_status', 'verified')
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
          error: 'Active and verified opportunity not found.',
        });
        return;
      }

      res.json({
        ok: true,
        opportunity: formatOpportunityRecord(data as SupabaseOpportunityRow),
      });
    } catch (err) {
      const classified = classifySupabaseError(err);
      res.status(classified.status).json({
        ok: false,
        error: classified.message,
      });
    }
  });

  app.get('/api/profile', requireSupabaseUser, async (req: AuthenticatedSupabaseRequest, res) => {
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

  app.put('/api/profile', requireSupabaseUser, async (req: AuthenticatedSupabaseRequest, res) => {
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

  app.get('/api/saved-opportunities', requireSupabaseUser, async (req: AuthenticatedSupabaseRequest, res) => {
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

  app.post('/api/saved-opportunities', requireSupabaseUser, async (req: AuthenticatedSupabaseRequest, res) => {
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
        .ilike('verification_status', 'verified')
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
          error: 'Active and verified opportunity not found.',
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

  app.delete('/api/saved-opportunities/:id', requireSupabaseUser, async (req: AuthenticatedSupabaseRequest, res) => {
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

  app.get('/api/schemes/feed', (_req, res) => {
    res.json(feedState);
  });

  app.post('/api/schemes/sync', async (req, res) => {
    const body = (req.body || {}) as {
      existingTitles?: unknown;
      existingIds?: unknown;
      stateFocus?: unknown;
    };

    const existingTitles = Array.isArray(body.existingTitles)
      ? body.existingTitles.map((t) => String(t)).slice(0, 100)
      : [];
    const existingIds = Array.isArray(body.existingIds)
      ? body.existingIds.map((id) => String(id)).slice(0, 100)
      : [];
    const stateFocus = typeof body.stateFocus === 'string' ? body.stateFocus.slice(0, 80) : undefined;

    const result = await runSchemeSync({
      trigger: 'manual',
      existingTitles,
      existingIds,
      stateFocus,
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
    console.log(`JanSathi AI server listening on http://0.0.0.0:${PORT}`);

    // Schedule initial non-blocking sync 4s after startup, then every 6 hours
    setTimeout(() => {
      void runSchemeSync({ trigger: 'startup' });
    }, 4000);

    setInterval(() => {
      void runSchemeSync({ trigger: 'scheduled' });
    }, AUTO_SYNC_INTERVAL_MS);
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
