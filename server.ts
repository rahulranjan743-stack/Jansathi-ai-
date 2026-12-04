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
import { handleGeminiChat, isSearchGroundingEnabled } from './src/server/geminiChatService.ts';
import { authorizeDiscoverySyncRequest } from './src/server/discovery/syncAuth.ts';
import {
  getSchemeFeedState,
  parseSyncIntervalMs,
  runFreeGovDiscoverySync,
} from './src/server/discovery/syncEngine.ts';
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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Sync-Secret');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const currentFeed = getSchemeFeedState();
    res.json({
      ok: true,
      service: 'jansathi-ai',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      searchGroundingEnabled: isSearchGroundingEnabled(),
      supabaseConfigured: isSupabaseConfigured(),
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
    res.json(getSchemeFeedState());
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
