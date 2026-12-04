import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Request, Response, NextFunction } from 'express';

export interface SupabaseEnvConfig {
  url: string;
  publishableKey: string;
}

export interface AuthenticatedSupabaseRequest extends Request {
  supabaseUser?: User;
  supabaseAccessToken?: string;
  supabaseClient?: SupabaseClient;
}

function getValidatedEnvConfig(): SupabaseEnvConfig | null {
  const rawUrl = (process.env.SUPABASE_URL || '').trim();
  const rawKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!rawUrl || !rawKey) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return {
      url: parsed.origin,
      publishableKey: rawKey,
    };
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  return getValidatedEnvConfig() !== null;
}

export function getPublicSupabaseConfig(): {
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
} {
  const cfg = getValidatedEnvConfig();
  return {
    supabaseUrl: cfg?.url ?? null,
    supabasePublishableKey: cfg?.publishableKey ?? null,
  };
}

/**
 * Creates a request-scoped Supabase client using the publishable/anon key only.
 * Never uses a service_role key. When an authenticated user Bearer JWT is passed,
 * it is forwarded in Authorization headers so Supabase Postgres RLS evaluates auth.uid().
 */
export function createSupabaseServerClient(accessToken?: string): SupabaseClient {
  const cfg = getValidatedEnvConfig();
  if (!cfg) {
    throw new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in server environment variables.',
    );
  }

  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  return createClient(cfg.url, cfg.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers,
    },
  });
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  if (!match || !match[1]) return null;
  return match[1];
}

export async function requireSupabaseUser(
  req: AuthenticatedSupabaseRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!isSupabaseConfigured()) {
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

  try {
    const supabase = createSupabaseServerClient(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({
        ok: false,
        error: 'Invalid or expired Supabase authentication token.',
      });
      return;
    }

    req.supabaseUser = data.user;
    req.supabaseAccessToken = token;
    req.supabaseClient = supabase;
    next();
  } catch {
    res.status(401).json({
      ok: false,
      error: 'Failed to verify authentication token.',
    });
  }
}

export interface SupabaseTableProbeResult {
  accessible: boolean;
  status: 'ok' | 'permission_denied' | 'error';
  code?: string;
  detail?: string;
}

export interface SupabaseConnectionReport {
  ok: boolean;
  configured: boolean;
  reachable: boolean;
  authReachable: boolean;
  latencyMs: number;
  tables: {
    opportunities: SupabaseTableProbeResult;
    sources: SupabaseTableProbeResult;
  };
  issues: string[];
  checkedAt: string;
}

export function classifyTableProbeError(
  error: { code?: string; message?: string } | null | undefined,
  httpStatus?: number,
  statusText?: string,
): SupabaseTableProbeResult {
  if (!error) {
    return { accessible: true, status: 'ok' };
  }
  const code = String(error.code || (httpStatus ? `HTTP_${httpStatus}` : 'SUPABASE_ERROR'));
  const message = String(
    error.message || statusText || 'Database query rejected by Supabase.',
  ).slice(0, 200);
  if (
    code === '42501' ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    message.toLowerCase().includes('permission denied')
  ) {
    return {
      accessible: false,
      status: 'permission_denied',
      code,
      detail: message,
    };
  }
  return {
    accessible: false,
    status: 'error',
    code,
    detail: message,
  };
}

/**
 * Verifies Supabase connectivity using server environment variables
 * (SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY). Probes Auth gateway reachability
 * and read access on public tables (opportunities, sources) without modifying data.
 */
export async function verifySupabaseConnection(): Promise<SupabaseConnectionReport> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const cfg = getValidatedEnvConfig();

  if (!cfg) {
    return {
      ok: false,
      configured: false,
      reachable: false,
      authReachable: false,
      latencyMs: Date.now() - startedAt,
      tables: {
        opportunities: { accessible: false, status: 'error', detail: 'Supabase not configured' },
        sources: { accessible: false, status: 'error', detail: 'Supabase not configured' },
      },
      issues: ['SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is missing or invalid in server environment.'],
      checkedAt,
    };
  }

  const issues: string[] = [];
  let authReachable = false;
  let gatewayReachable = false;

  try {
    const authRes = await fetch(`${cfg.url}/auth/v1/health`, {
      headers: { apikey: cfg.publishableKey },
      signal: AbortSignal.timeout(5000),
    });
    gatewayReachable = true;
    authReachable = authRes.ok;
    if (!authRes.ok) {
      issues.push(`Supabase Auth health endpoint returned HTTP ${authRes.status}.`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network request failed';
    issues.push(`Unable to reach Supabase gateway: ${msg.slice(0, 160)}`);
  }

  const supabase = createSupabaseServerClient();

  const [oppRes, srcRes] = await Promise.all([
    supabase.from('opportunities').select('id').limit(1),
    supabase.from('sources').select('id').limit(1),
  ]);

  const opportunitiesProbe = classifyTableProbeError(oppRes.error, oppRes.status, oppRes.statusText);
  const sourcesProbe = classifyTableProbeError(srcRes.error, srcRes.status, srcRes.statusText);

  if (!oppRes.error || oppRes.status > 0) {
    gatewayReachable = true;
  }

  if (!opportunitiesProbe.accessible) {
    issues.push(`opportunities table check failed (${opportunitiesProbe.code}): ${opportunitiesProbe.detail}`);
  }
  if (!sourcesProbe.accessible) {
    issues.push(`sources table check failed (${sourcesProbe.code}): ${sourcesProbe.detail}`);
  }

  const ok =
    gatewayReachable &&
    authReachable &&
    opportunitiesProbe.accessible &&
    sourcesProbe.accessible;

  return {
    ok,
    configured: true,
    reachable: gatewayReachable,
    authReachable,
    latencyMs: Date.now() - startedAt,
    tables: {
      opportunities: opportunitiesProbe,
      sources: sourcesProbe,
    },
    issues,
    checkedAt,
  };
}

/**
 * Express route handler to verify Supabase connection and table readiness.
 */
export async function supabaseHealthCheckHandler(_req: Request, res: Response): Promise<void> {
  const report = await verifySupabaseConnection();
  const httpStatus = !report.configured ? 503 : !report.reachable ? 502 : 200;
  res.status(httpStatus).json(report);
}
