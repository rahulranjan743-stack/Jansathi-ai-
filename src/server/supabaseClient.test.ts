import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTableProbeError,
  verifySupabaseConnection,
} from './supabaseClient.ts';

test('classifyTableProbeError classifies ok, permission_denied, and generic errors', () => {
  assert.deepEqual(classifyTableProbeError(null), {
    accessible: true,
    status: 'ok',
  });

  const denied = classifyTableProbeError({
    code: '42501',
    message: 'permission denied for table sources',
  });
  assert.equal(denied.accessible, false);
  assert.equal(denied.status, 'permission_denied');
  assert.equal(denied.code, '42501');

  const other = classifyTableProbeError({
    code: 'PGRST116',
    message: 'relation does not exist',
  });
  assert.equal(other.accessible, false);
  assert.equal(other.status, 'error');

  const http403 = classifyTableProbeError({}, 403, 'Forbidden');
  assert.equal(http403.accessible, false);
  assert.equal(http403.status, 'permission_denied');
  assert.equal(http403.code, 'HTTP_403');
});

test('verifySupabaseConnection reports unconfigured state cleanly when env vars are absent', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const prevAnon = process.env.SUPABASE_ANON_KEY;

  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;

  try {
    const report = await verifySupabaseConnection();
    assert.equal(report.ok, false);
    assert.equal(report.configured, false);
    assert.equal(report.reachable, false);
    assert.ok(report.issues.length > 0);
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_PUBLISHABLE_KEY = prevKey;
    if (prevAnon !== undefined) process.env.SUPABASE_ANON_KEY = prevAnon;
  }
});
