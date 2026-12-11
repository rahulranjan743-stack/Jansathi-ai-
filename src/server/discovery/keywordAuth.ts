import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createSupabaseServerClient,
  extractBearerToken,
  isSupabaseConfigured,
} from '../supabaseClient.ts';

export const AUTHORIZED_FIREBASE_ADMIN_EMAIL = 'rahunlsingh743@gmail.com';
const ALLOWED_SUPABASE_ADMIN_ROLES = new Set(['admin', 'curator', 'catalog_admin']);

export interface AdminKeywordAuthDecision {
  authorized: boolean;
  status: number;
  actor?: string;
  method?: 'cron_secret' | 'supabase_admin_jwt' | 'firebase_admin_token';
  error?: string;
}

export interface FirebaseIdTokenVerificationResult {
  valid: boolean;
  email?: string;
  emailVerified?: boolean;
  uid?: string;
}

function constantTimeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

let cachedFirebaseApiKey: string | null | undefined;

function readFirebaseApiKeyFromConfig(env: Record<string, string | undefined>): string | null {
  const fromEnv = (env.FIREBASE_WEB_API_KEY || env.VITE_FIREBASE_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  if (cachedFirebaseApiKey !== undefined) return cachedFirebaseApiKey;

  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { apiKey?: unknown };
      if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
        cachedFirebaseApiKey = parsed.apiKey.trim();
        return cachedFirebaseApiKey;
      }
    }
  } catch {
    // Ignore missing config file
  }

  cachedFirebaseApiKey = null;
  return null;
}

export async function verifyFirebaseAdminIdToken(
  idToken: string,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<FirebaseIdTokenVerificationResult> {
  const apiKey = readFirebaseApiKeyFromConfig(env);
  if (!apiKey || !idToken) {
    return { valid: false };
  }

  try {
    const endpoint = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return { valid: false };
    }
    const data = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };
    const user = Array.isArray(data.users) ? data.users[0] : undefined;
    if (!user?.email) {
      return { valid: false };
    }
    return {
      valid: true,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      uid: user.localId,
    };
  } catch {
    return { valid: false };
  }
}

export async function authorizeKeywordAdminRequest(
  req: Request,
  options?: {
    env?: Record<string, string | undefined>;
    createSupabaseClient?: (token?: string) => SupabaseClient;
    isSupabaseConfiguredFn?: () => boolean;
    verifyFirebaseTokenFn?: (idToken: string) => Promise<FirebaseIdTokenVerificationResult>;
  },
): Promise<AdminKeywordAuthDecision> {
  const env = options?.env ?? process.env;
  const cronSecret = (env.SYNC_CRON_SECRET || '').trim();
  const bearer = extractBearerToken(req);
  const headerSecret =
    typeof req.headers['x-sync-secret'] === 'string'
      ? req.headers['x-sync-secret'].trim()
      : '';
  const firebaseHeaderToken =
    typeof req.headers['x-firebase-token'] === 'string'
      ? req.headers['x-firebase-token'].trim()
      : '';

  if (
    cronSecret &&
    ((bearer && constantTimeMatch(bearer, cronSecret)) ||
      (headerSecret && constantTimeMatch(headerSecret, cronSecret)))
  ) {
    return {
      authorized: true,
      status: 200,
      actor: 'admin-cron-secret',
      method: 'cron_secret',
    };
  }

  // Verify Firebase Admin ID Token if provided in X-Firebase-Token or Bearer
  const candidateFirebaseToken = firebaseHeaderToken || bearer || '';
  if (candidateFirebaseToken) {
    const verifier =
      options?.verifyFirebaseTokenFn ||
      ((tok: string) => verifyFirebaseAdminIdToken(tok, env));
    const fbResult = await verifier(candidateFirebaseToken);
    if (fbResult.valid && fbResult.email) {
      if (
        fbResult.email.trim().toLowerCase() === AUTHORIZED_FIREBASE_ADMIN_EMAIL &&
        fbResult.emailVerified
      ) {
        return {
          authorized: true,
          status: 200,
          actor: fbResult.email.toLowerCase(),
          method: 'firebase_admin_token',
        };
      }
      return {
        authorized: false,
        status: 403,
        error: 'Verified Firebase Administrator privileges are required to modify discovery keywords.',
      };
    }
  }

  // Verify Supabase Admin / Catalog Curator JWT (server-controlled app_metadata.role only)
  const checkSupabase = options?.isSupabaseConfiguredFn ?? isSupabaseConfigured;
  const getSupabase = options?.createSupabaseClient ?? createSupabaseServerClient;
  if (bearer && checkSupabase()) {
    try {
      const supabase = getSupabase(bearer);
      const { data, error } = await supabase.auth.getUser(bearer);
      if (!error && data.user) {
        const appMeta = (data.user.app_metadata || {}) as Record<string, unknown>;
        const role = String(appMeta.role || '').trim().toLowerCase();
        if (ALLOWED_SUPABASE_ADMIN_ROLES.has(role)) {
          return {
            authorized: true,
            status: 200,
            actor: data.user.email || data.user.id,
            method: 'supabase_admin_jwt',
          };
        }
        return {
          authorized: false,
          status: 403,
          error: 'Supabase curator/admin role is required to modify discovery keywords.',
        };
      }
    } catch {
      // Fall through to 401
    }
  }

  return {
    authorized: false,
    status: 401,
    error: `Administrator authentication required. Sign in as verified admin (${AUTHORIZED_FIREBASE_ADMIN_EMAIL}) or provide a valid catalog admin token.`,
  };
}
