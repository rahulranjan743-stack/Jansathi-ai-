import crypto from 'crypto';
import type { Request } from 'express';
import { createSupabaseServerClient, extractBearerToken, isSupabaseConfigured } from '../supabaseClient.ts';

export interface SyncAuthDecision {
  authorized: boolean;
  reason: 'cron_secret' | 'supabase_user_jwt' | 'preview_same_origin' | 'unauthorized';
  callerSupabaseToken?: string;
  error?: string;
}

function constantTimeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function isSameOriginBrowserOrLoopback(req: Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'same-origin') {
    return true;
  }

  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim().toLowerCase();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === host) return true;
      return false;
    } catch {
      return false;
    }
  }

  // Allow direct loopback calls on local container only when no external Origin is spoofed
  if (!origin) {
    const remote = String(req.ip || req.socket?.remoteAddress || '').toLowerCase();
    if (
      remote === '127.0.0.1' ||
      remote === '::1' ||
      remote === '::ffff:127.0.0.1'
    ) {
      return true;
    }
  }

  return false;
}

export async function authorizeDiscoverySyncRequest(
  req: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<SyncAuthDecision> {
  const cronSecret = (env.SYNC_CRON_SECRET || '').trim();
  const bearer = extractBearerToken(req);
  const headerSecret =
    typeof req.headers['x-sync-secret'] === 'string'
      ? req.headers['x-sync-secret'].trim()
      : '';

  if (cronSecret) {
    if (
      (bearer && constantTimeMatch(bearer, cronSecret)) ||
      (headerSecret && constantTimeMatch(headerSecret, cronSecret))
    ) {
      return { authorized: true, reason: 'cron_secret' };
    }
  }

  // Allow valid authenticated Supabase user JWT (can pass through to RLS-protected writes)
  if (bearer && (!cronSecret || !constantTimeMatch(bearer, cronSecret)) && isSupabaseConfigured()) {
    try {
      const supabase = createSupabaseServerClient(bearer);
      const { data, error } = await supabase.auth.getUser(bearer);
      if (!error && data.user) {
        return {
          authorized: true,
          reason: 'supabase_user_jwt',
          callerSupabaseToken: bearer,
        };
      }
    } catch {
      // Fall through cleanly
    }
  }

  // If SYNC_CRON_SECRET is explicitly configured, reject unauthenticated callers
  if (cronSecret) {
    return {
      authorized: false,
      reason: 'unauthorized',
      error: 'Unauthorized sync request. Provide a valid SYNC_CRON_SECRET or authenticated Supabase Bearer token.',
    };
  }

  // When SYNC_CRON_SECRET is not set yet (e.g., local/preview Admin Console before secret config),
  // restrict to same-origin browser requests or loopback only.
  if (isSameOriginBrowserOrLoopback(req)) {
    return {
      authorized: true,
      reason: 'preview_same_origin',
    };
  }

  return {
    authorized: false,
    reason: 'unauthorized',
    error: 'Cross-origin unauthenticated sync calls are blocked. Set SYNC_CRON_SECRET for external triggers.',
  };
}
