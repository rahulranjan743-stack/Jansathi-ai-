import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_FALLBACK_GEMINI_MODEL,
  CHAT_GEMINI_MODEL,
  generateWithModelResilience,
  handleGeminiChat,
  isDeadlinePassed,
  isTransientGeminiError,
  partitionVerifiedOpportunities,
  redactSensitiveInfo,
  validateChatRequestBody,
  validateRecommendedOpportunityIds,
} from './geminiChatService.ts';
import type { FormattedOpportunity } from '../utils/supabaseOpportunities.ts';

function makeOpp(overrides: Partial<FormattedOpportunity> = {}): FormattedOpportunity {
  return {
    id: '22222222-2222-4222-8222-000000000001',
    category: 'scheme',
    title: 'PM-USP Central Sector Scheme of Scholarship',
    description: 'Central scholarship for college and university students.',
    department: 'Department of Higher Education, Ministry of Education',
    state_scope: 'national',
    state: 'All India',
    district: null,
    eligibility: {
      topical_category: 'Education',
      income_limit_inr: 450000,
    },
    benefits: {
      summary: 'Financial support for graduation and post-graduation studies.',
    },
    application_url: 'https://scholarships.gov.in/',
    application_deadline: '2026-11-30',
    source_id: '11111111-1111-4111-8111-000000000001',
    verification_status: 'verified',
    status: 'active',
    is_verified: true,
    is_active: true,
    last_verified_at: '2026-11-23T00:00:00Z',
    created_at: '2026-11-23T00:00:00Z',
    updated_at: '2026-11-23T00:00:00Z',
    source: {
      id: '11111111-1111-4111-8111-000000000001',
      name: 'National Scholarship Portal (NSP)',
      website_url: 'https://scholarships.gov.in/',
      source_type: 'official_portal',
      is_active: true,
      last_checked_at: '2026-11-23T00:00:00Z',
    },
    ...overrides,
  };
}

test('validateChatRequestBody rejects empty, invalid, and oversized messages', () => {
  assert.equal(validateChatRequestBody(null).valid, false);
  assert.equal(validateChatRequestBody({ message: '   ' }).valid, false);
  assert.equal(validateChatRequestBody({ message: 123 }).valid, false);
  assert.equal(validateChatRequestBody({ message: 'a'.repeat(1001) }).valid, false);
  assert.equal(validateChatRequestBody({ message: 'Hello', language: 'fr' }).valid, false);
  assert.equal(validateChatRequestBody({ message: 'Hello', history: 'bad' }).valid, false);

  const ok = validateChatRequestBody({
    message: '  Scholarships for engineering?  ',
    language: 'hi',
    history: [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Namaste!' },
    ],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.data?.message, 'Scholarships for engineering?');
  assert.equal(ok.data?.language, 'hi');
  assert.equal(ok.data?.history.length, 2);
});

test('redactSensitiveInfo masks Aadhaar, PAN, IFSC, phone, bank account, email, and secrets while keeping valid scheme numbers', () => {
  const input =
    'Aadhaar 1234 5678 9012, PAN ABCDE1234F, IFSC SBIN0001234, bank 98765432101234, mobile +91 9876543210, email test.user@example.in, password: mySecret99. Family income 800000 and deadline 2026-11-30 for 12th class.';
  const res = redactSensitiveInfo(input);

  assert.equal(res.hadRedactions, true);
  assert.ok(!res.redactedText.includes('1234 5678 9012'));
  assert.ok(!res.redactedText.includes('ABCDE1234F'));
  assert.ok(!res.redactedText.includes('SBIN0001234'));
  assert.ok(!res.redactedText.includes('98765432101234'));
  assert.ok(!res.redactedText.includes('9876543210'));
  assert.ok(!res.redactedText.includes('test.user@example.in'));
  assert.ok(!res.redactedText.includes('mySecret99'));

  assert.ok(res.redactedText.includes('[REDACTED_AADHAAR]'));
  assert.ok(res.redactedText.includes('[REDACTED_PAN]'));
  assert.ok(res.redactedText.includes('[REDACTED_IFSC]'));
  assert.ok(res.redactedText.includes('[REDACTED_EMAIL]'));
  assert.ok(res.redactedText.includes('[REDACTED_SECRET]'));

  // Legitimate civic context remains intact
  assert.ok(res.redactedText.includes('800000'));
  assert.ok(res.redactedText.includes('2026-11-30'));
  assert.ok(res.redactedText.includes('12th'));
});

test('isDeadlinePassed and partitionVerifiedOpportunities exclude active records whose deadline passed', () => {
  const today = '2026-11-23';
  assert.equal(isDeadlinePassed('2026-11-22', today), true);
  assert.equal(isDeadlinePassed('2026-11-23', today), false);
  assert.equal(isDeadlinePassed('2026-11-30', today), false);
  assert.equal(isDeadlinePassed(null, today), false);
  assert.equal(isDeadlinePassed('Ongoing', today), false);

  const openScholarship = makeOpp({ id: 'open-1', application_deadline: '2026-11-30' });
  const ongoingPortal = makeOpp({ id: 'open-2', category: 'job', application_deadline: null });
  const expiredButActive = makeOpp({
    id: 'expired-active-1',
    title: 'Expired Scholarship Still Active in DB',
    application_deadline: '2026-10-15',
    status: 'active',
    verification_status: 'verified',
    is_active: true,
    is_verified: true,
  });
  const unverified = makeOpp({
    id: 'unverified-1',
    verification_status: 'pending',
    is_verified: false,
  });

  const partitioned = partitionVerifiedOpportunities(
    [openScholarship, ongoingPortal, expiredButActive, unverified],
    today,
  );

  assert.deepEqual(
    partitioned.recommendable.map((o) => o.id),
    ['open-1', 'open-2'],
  );
  assert.deepEqual(
    partitioned.expiredFlagged.map((o) => o.id),
    ['expired-active-1'],
  );
});

test('validateRecommendedOpportunityIds strips hallucinated or expired IDs and routes scheme vs job links', () => {
  const schemeOpp = makeOpp({
    id: '22222222-2222-4222-8222-000000000001',
    category: 'scheme',
  });
  const portalOpp = makeOpp({
    id: '22222222-2222-4222-8222-000000000003',
    category: 'job',
    title: 'National Career Service (NCS) Portal',
    application_deadline: null,
    eligibility: { topical_category: 'Employment', opportunity_type: 'portal' },
  });

  const allowlist = new Map<string, FormattedOpportunity>([
    [schemeOpp.id, schemeOpp],
    [portalOpp.id, portalOpp],
  ]);

  const validated = validateRecommendedOpportunityIds(
    [
      'invented-fake-id',
      schemeOpp.id,
      schemeOpp.id, // duplicate
      portalOpp.id,
      'expired-id-not-in-allowlist',
    ],
    allowlist,
  );

  assert.equal(validated.length, 2);
  assert.equal(validated[0].detailPath, `/schemes/${schemeOpp.id}`);
  assert.equal(validated[1].detailPath, `/jobs/${portalOpp.id}`);
  assert.equal(validated[1].isPortal, true);
});

test('handleGeminiChat redacts PII across history + message, strips expired/invented IDs, and flags passed-deadline records in prompt', async () => {
  let capturedPrompt = '';
  const openOpp = makeOpp({ id: 'open-csss', application_deadline: '2026-11-30' });
  const expiredOpp = makeOpp({
    id: 'expired-opp',
    title: 'Old State Stipend',
    application_deadline: '2026-11-01',
  });

  const res = await handleGeminiChat(
    {
      geminiApiKey: 'test-key-only',
      body: {
        message: 'Check scholarship for Aadhaar 1111 2222 3333',
        language: 'en',
        history: [
          { role: 'user', content: 'My PAN is ABCDE1234F and email citizen@test.in' },
          { role: 'assistant', content: 'How can I help with scholarships?' },
        ],
      },
    },
    {
      now: new Date('2026-11-23T10:00:00Z'),
      fetchVerifiedOpportunities: async () => [openOpp, expiredOpp],
      generateStructuredReply: async ({ contents }) => {
        capturedPrompt = contents;
        return {
          response: 'Verified details for PM-USP CSSS.',
          detectedLanguage: 'en',
          // Model tries to include expired-opp and a fake ID; server allowlist must reject both
          recommendedOpportunityIds: ['open-csss', 'expired-opp', 'fake-scheme-999'],
          followUpQuestions: ['What is the family income limit?'],
        };
      },
    },
  );

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.privacyRedacted, true);
  assert.ok(!capturedPrompt.includes('1111 2222 3333'));
  assert.ok(!capturedPrompt.includes('ABCDE1234F'));
  assert.ok(!capturedPrompt.includes('citizen@test.in'));
  assert.ok(capturedPrompt.includes('[REDACTED_AADHAAR]'));
  assert.ok(capturedPrompt.includes('[REDACTED_PAN]'));
  assert.ok(capturedPrompt.includes('[REDACTED_EMAIL]'));

  assert.ok(capturedPrompt.includes('DEADLINE_PASSED_NEEDS_VERIFICATION'));
  assert.ok(capturedPrompt.includes('expired-opp'));

  assert.deepEqual(
    res.recommendedOpportunities.map((r) => r.id),
    ['open-csss'],
  );
});

test('handleGeminiChat propagates failures with no fabricated or keyword-based fallback', async () => {
  const missingKey = await handleGeminiChat({
    geminiApiKey: '',
    body: { message: 'Tell me about Ayushman Bharat' },
  });
  assert.equal(missingKey.ok, false);
  if (!missingKey.ok) {
    assert.equal(missingKey.status, 503);
  }

  const supabaseFailure = await handleGeminiChat(
    {
      geminiApiKey: 'test-key',
      body: { message: 'Tell me about scholarships' },
    },
    {
      fetchVerifiedOpportunities: async () => {
        throw { code: '42501', message: 'permission denied for table opportunities' };
      },
    },
  );
  assert.equal(supabaseFailure.ok, false);
  if (!supabaseFailure.ok) {
    assert.equal(supabaseFailure.status, 403);
  }

  const loggedErrors: string[] = [];
  const geminiFailure = await handleGeminiChat(
    {
      geminiApiKey: 'test-key',
      body: { message: 'Tell me about PMJDY' },
    },
    {
      fetchVerifiedOpportunities: async () => [makeOpp()],
      onError: (msg) => loggedErrors.push(msg),
      generateStructuredReply: async () => {
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
    },
  );
  assert.equal(geminiFailure.ok, false);
  if (!geminiFailure.ok) {
    assert.equal(geminiFailure.status, 429);
  }
  assert.equal(loggedErrors.length, 1);
  assert.ok(loggedErrors[0].includes('429 RESOURCE_EXHAUSTED'));
});

test('generateWithModelResilience retries transient 503/429 and fails over to gemini-3.1-flash-lite without hiding auth errors', async () => {
  assert.equal(isTransientGeminiError({ status: 503, message: 'UNAVAILABLE' }), true);
  assert.equal(isTransientGeminiError({ status: 429, message: 'RESOURCE_EXHAUSTED' }), true);
  assert.equal(isTransientGeminiError({ status: 403, message: 'PERMISSION_DENIED' }), false);

  // Fails over to secondary live Gemini model after primary exhausts retry
  const modelsCalled: string[] = [];
  const failoverResult = await generateWithModelResilience(
    async (model) => {
      modelsCalled.push(model);
      if (model === CHAT_GEMINI_MODEL) {
        throw { status: 503, message: 'This model is currently experiencing high demand.' };
      }
      return { okModel: model };
    },
    { retryDelayMs: 0 },
  );

  assert.deepEqual(modelsCalled, [CHAT_GEMINI_MODEL, CHAT_GEMINI_MODEL, CHAT_FALLBACK_GEMINI_MODEL]);
  assert.deepEqual(failoverResult, { okModel: CHAT_FALLBACK_GEMINI_MODEL });

  // Auth errors (403) must fail fast without retrying or failing over
  const authModelsCalled: string[] = [];
  await assert.rejects(
    () =>
      generateWithModelResilience(
        async (model) => {
          authModelsCalled.push(model);
          throw { status: 403, message: 'PERMISSION_DENIED' };
        },
        { retryDelayMs: 0 },
      ),
    (err: { status?: number }) => err.status === 403,
  );
  assert.deepEqual(authModelsCalled, [CHAT_GEMINI_MODEL]);
});
