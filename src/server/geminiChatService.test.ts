import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_FALLBACK_GEMINI_MODEL,
  CHAT_GEMINI_MODEL,
  classifyCitationDomain,
  extractWebCitationsFromGroundingMetadata,
  generateWithModelResilience,
  handleGeminiChat,
  isDeadlinePassed,
  isOfficialIndianGovHost,
  isSearchGroundingEnabled,
  isTransientGeminiError,
  partitionVerifiedOpportunities,
  redactSensitiveInfo,
  sanitizeHttpsCitationUrl,
  shouldTriggerSearchGrounding,
  validateChatRequestBody,
  validateRecommendedOpportunityIds,
} from './geminiChatService.ts';
import { sanitizeWebCitations } from '../services/aiAssistantService.ts';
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
    is_pending: false,
    is_active: true,
    original_source_url: 'https://scholarships.gov.in/',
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

test('isSearchGroundingEnabled defaults to false and only enables on explicit true', () => {
  assert.equal(isSearchGroundingEnabled(undefined), false);
  assert.equal(isSearchGroundingEnabled(''), false);
  assert.equal(isSearchGroundingEnabled('false'), false);
  assert.equal(isSearchGroundingEnabled('1'), false);
  assert.equal(isSearchGroundingEnabled('true'), true);
  assert.equal(isSearchGroundingEnabled(' TRUE '), true);
});

test('sanitizeHttpsCitationUrl and isOfficialIndianGovHost enforce strict HTTPS and official domain rules', () => {
  // Valid HTTPS URLs
  assert.equal(
    sanitizeHttpsCitationUrl('https://myscheme.gov.in/schemes/pmjay'),
    'https://myscheme.gov.in/schemes/pmjay',
  );
  assert.equal(
    sanitizeHttpsCitationUrl('https://servicedesk.nic.in/portal'),
    'https://servicedesk.nic.in/portal',
  );

  // Reject insecure, malformed, credentialed, or local URLs
  assert.equal(sanitizeHttpsCitationUrl('http://myscheme.gov.in/schemes'), null);
  assert.equal(sanitizeHttpsCitationUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpsCitationUrl('data:text/html,hi'), null);
  assert.equal(sanitizeHttpsCitationUrl('https://user:pass@myscheme.gov.in/'), null);
  assert.equal(sanitizeHttpsCitationUrl('https://localhost:3000/test'), null);
  assert.equal(sanitizeHttpsCitationUrl('not-a-url'), null);

  // Strict .gov.in and .nic.in domain verification (reject lookalikes/spoofs)
  assert.equal(isOfficialIndianGovHost('myscheme.gov.in'), true);
  assert.equal(isOfficialIndianGovHost('scholarships.gov.in'), true);
  assert.equal(isOfficialIndianGovHost('ncs.gov.in'), true);
  assert.equal(isOfficialIndianGovHost('pib.gov.in'), true);
  assert.equal(isOfficialIndianGovHost('gov.in'), true);
  assert.equal(isOfficialIndianGovHost('nic.in'), true);
  assert.equal(isOfficialIndianGovHost('karnataka.gov.in'), true);
  assert.equal(isOfficialIndianGovHost('egazette.nic.in'), true);

  assert.equal(isOfficialIndianGovHost('fakegov.in'), false);
  assert.equal(isOfficialIndianGovHost('gov.in.evil.com'), false);
  assert.equal(isOfficialIndianGovHost('myscheme.gov.in.phishing.org'), false);
  assert.equal(isOfficialIndianGovHost('sarkariresult.com'), false);
  assert.equal(isOfficialIndianGovHost('example.org.in'), false);

  // Direct external URL cannot spoof official status via domainHint
  assert.deepEqual(
    classifyCitationDomain('https://unofficial-news.com/pm-kisan', 'pib.gov.in'),
    { domain: 'unofficial-news.com', isOfficialSource: false },
  );

  // Grounding redirect URL respects valid DNS domainHint only, never free-form text
  assert.deepEqual(
    classifyCitationDomain(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/token123',
      'scholarships.gov.in',
    ),
    { domain: 'scholarships.gov.in', isOfficialSource: true },
  );
  assert.deepEqual(
    classifyCitationDomain(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/token456',
      'unofficial-blog.in',
    ),
    { domain: 'unofficial-blog.in', isOfficialSource: false },
  );
});

test('extractWebCitationsFromGroundingMetadata prioritizes official portals, strips non-HTTPS, deduplicates, and redacts PII', () => {
  const extracted = extractWebCitationsFromGroundingMetadata({
    webSearchQueries: ['Ayushman Bharat eligibility site:myscheme.gov.in', 'contact 9876543210'],
    groundingChunks: [
      {
        web: {
          uri: 'http://insecure.gov.in/scheme',
          title: 'Insecure HTTP link (must drop)',
        },
      },
      {
        web: {
          uri: 'https://sarkari-guide.com/ayushman-bharat',
          title: 'Unofficial Guide for PM-JAY',
        },
      },
      {
        web: {
          uri: 'https://pib.gov.in/PressReleasePage.aspx?PRID=12345',
          title: 'PIB Press Release on Healthcare',
        },
      },
      {
        web: {
          uri: 'https://myscheme.gov.in/schemes/ab-pmjay',
          title: 'Ayushman Bharat PM-JAY | myScheme Helpline 9876543210',
        },
      },
      {
        web: {
          uri: 'https://myscheme.gov.in/schemes/ab-pmjay',
          title: 'Duplicate URI must be skipped',
        },
      },
      {
        web: {
          uri: 'https://fakegov.in/scheme',
          title: 'Lookalike fakegov domain',
        },
      },
    ],
  });

  assert.equal(extracted.citations.length, 4);
  // Official portals sorted first (myscheme.gov.in -> pib.gov.in -> external)
  assert.equal(extracted.citations[0].domain, 'myscheme.gov.in');
  assert.equal(extracted.citations[0].isOfficialSource, true);
  assert.ok(!extracted.citations[0].title.includes('9876543210'));

  assert.equal(extracted.citations[1].domain, 'pib.gov.in');
  assert.equal(extracted.citations[1].isOfficialSource, true);

  assert.equal(extracted.citations[2].domain, 'sarkari-guide.com');
  assert.equal(extracted.citations[2].isOfficialSource, false);

  assert.equal(extracted.citations[3].domain, 'fakegov.in');
  assert.equal(extracted.citations[3].isOfficialSource, false);

  assert.equal(extracted.searchQueries.length, 2);
  assert.ok(!extracted.searchQueries[1].includes('9876543210'));

  // Client-side citation sanitizer rejects http:// and unverified official flags
  const clientSafe = sanitizeWebCitations([
    { uri: 'http://evil.com', title: 'Bad', domain: 'evil.com', isOfficialSource: true },
    { uri: 'https://fakegov.in/x', title: 'Spoofed flag', domain: 'fakegov.in', isOfficialSource: true },
    extracted.citations[0],
  ]);
  assert.equal(clientSafe.length, 2);
  assert.equal(clientSafe[0].isOfficialSource, false);
  assert.equal(clientSafe[1].isOfficialSource, true);
});

test('shouldTriggerSearchGrounding gates Search Grounding by flag, catalog coverage, and freshness', () => {
  const openCsss = makeOpp({
    id: 'open-csss',
    title: 'PM-USP Central Sector Scheme of Scholarship',
    description: 'Central scholarship for engineering and college students.',
    eligibility: { topical_category: 'Education' },
  });
  const expiredOpp = makeOpp({
    id: 'expired-opp',
    title: 'Old State Stipend 2025',
    application_deadline: '2026-10-01',
  });

  // Disabled by default -> never triggers
  assert.deepEqual(
    shouldTriggerSearchGrounding({
      enabled: false,
      message: 'Tell me about latest Ayushman Bharat 2026 deadline',
      historyText: '',
      recommendable: [openCsss],
      expiredFlagged: [],
    }),
    { trigger: false, reason: 'disabled' },
  );

  // Greeting -> never triggers
  assert.deepEqual(
    shouldTriggerSearchGrounding({
      enabled: true,
      message: 'Namaste!',
      historyText: '',
      recommendable: [openCsss],
      expiredFlagged: [],
    }),
    { trigger: false, reason: 'greeting_or_meta' },
  );

  // Covered by verified Supabase catalog -> skips Search Grounding
  assert.deepEqual(
    shouldTriggerSearchGrounding({
      enabled: true,
      message: 'Scholarships for engineering college students?',
      historyText: '',
      recommendable: [openCsss],
      expiredFlagged: [],
    }),
    { trigger: false, reason: 'covered_by_verified_catalog' },
  );

  // Freshness / deadline / new announcement -> triggers Search Grounding
  assert.deepEqual(
    shouldTriggerSearchGrounding({
      enabled: true,
      message: 'What is the latest 2026 deadline for PM-USP scholarship?',
      historyText: '',
      recommendable: [openCsss],
      expiredFlagged: [],
    }),
    { trigger: true, reason: 'freshness_or_deadline' },
  );

  // Missing scheme from catalog -> triggers Search Grounding
  assert.deepEqual(
    shouldTriggerSearchGrounding({
      enabled: true,
      message: 'Tell me about Ayushman Bharat PM-JAY health cover',
      historyText: '',
      recommendable: [openCsss],
      expiredFlagged: [],
    }),
    { trigger: true, reason: 'missing_from_catalog' },
  );

  // Query about expired DB record -> triggers Search Grounding for live status
  assert.deepEqual(
    shouldTriggerSearchGrounding({
      enabled: true,
      message: 'Tell me about Old State Stipend',
      historyText: '',
      recommendable: [openCsss],
      expiredFlagged: [expiredOpp],
    }),
    { trigger: true, reason: 'freshness_or_deadline' },
  );
});

test('handleGeminiChat two-step flow retrieves Supabase first, keeps recommendedOpportunities restricted, and separates Live Web Citations', async () => {
  const callOrder: string[] = [];
  const openOpp = makeOpp({ id: 'open-csss', application_deadline: '2026-11-30' });
  let capturedSearchPrompt = '';
  let capturedStructuredPrompt = '';

  const res = await handleGeminiChat(
    {
      geminiApiKey: 'server-only-key',
      body: {
        message: 'Tell me about Ayushman Bharat PM-JAY latest update and my Aadhaar 1111 2222 3333',
        language: 'en',
      },
    },
    {
      now: new Date('2026-11-23T10:00:00Z'),
      searchGroundingEnabled: true,
      fetchVerifiedOpportunities: async () => {
        callOrder.push('supabase');
        return [openOpp];
      },
      generateSearchGrounding: async ({ contents }) => {
        callOrder.push('searchGrounding');
        capturedSearchPrompt = contents;
        return {
          text: 'Ayushman Bharat PM-JAY provides Rs 5 lakh health cover per family on pmjay.gov.in.',
          groundingMetadata: {
            webSearchQueries: ['Ayushman Bharat PM-JAY site:myscheme.gov.in'],
            groundingChunks: [
              {
                web: {
                  uri: 'https://pmjay.gov.in/',
                  title: 'National Health Authority - PM-JAY',
                },
              },
              {
                web: {
                  uri: 'https://news-portal.example.com/pmjay',
                  title: 'News coverage of PM-JAY',
                },
              },
            ],
          },
        };
      },
      generateStructuredReply: async ({ contents }) => {
        callOrder.push('structuredReply');
        capturedStructuredPrompt = contents;
        return {
          response:
            'PM-JAY is not in our verified Supabase catalog yet, but live official web sources confirm Rs 5 lakh annual health cover.',
          detectedLanguage: 'en',
          // Model tries to recommend an invented/web ID alongside open-csss
          recommendedOpportunityIds: ['https://pmjay.gov.in/', 'web-pmjay-id', 'open-csss'],
          followUpQuestions: ['How do I check eligibility on pmjay.gov.in?'],
        };
      },
    },
  );

  assert.deepEqual(callOrder, ['supabase', 'searchGrounding', 'structuredReply']);
  assert.ok(!capturedSearchPrompt.includes('1111 2222 3333'));
  assert.ok(capturedSearchPrompt.includes('myscheme.gov.in'));
  assert.ok(capturedStructuredPrompt.includes('LIVE_WEB_SEARCH_CONTEXT'));

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.groundingUsed, true);
  // Verified Catalog Matches remain strictly restricted to Supabase allowlist
  assert.deepEqual(
    res.recommendedOpportunities.map((o) => o.id),
    ['open-csss'],
  );
  // Live Web Citations are clearly separated with official domain validation
  assert.equal(res.webCitations.length, 2);
  assert.equal(res.webCitations[0].domain, 'pmjay.gov.in');
  assert.equal(res.webCitations[0].isOfficialSource, true);
  assert.equal(res.webCitations[1].domain, 'news-portal.example.com');
  assert.equal(res.webCitations[1].isOfficialSource, false);
});

test('handleGeminiChat gracefully falls back to Supabase-grounded chatbot on Search Grounding 429/503/billing error, and fails when Step 2 also fails', async () => {
  const openOpp = makeOpp({ id: 'open-csss', application_deadline: '2026-11-30' });
  const warnings: string[] = [];

  // Scenario A: Step 1 Search Grounding throws 429/billing error, Step 2 succeeds
  const fallbackSuccess = await handleGeminiChat(
    {
      geminiApiKey: 'server-only-key',
      body: { message: 'Tell me about latest 2026 Ayushman Bharat announcement' },
    },
    {
      now: new Date('2026-11-23T10:00:00Z'),
      searchGroundingEnabled: true,
      fetchVerifiedOpportunities: async () => [openOpp],
      onError: (msg) => warnings.push(msg),
      generateSearchGrounding: async () => {
        throw { status: 429, message: '429 RESOURCE_EXHAUSTED: Search Grounding billing quota exceeded' };
      },
      generateStructuredReply: async ({ contents }) => {
        assert.ok(!contents.includes('LIVE_WEB_SEARCH_CONTEXT'));
        return {
          response: 'Ayushman Bharat is not currently in JanSathi AI verified catalog. Please check pmjay.gov.in.',
          detectedLanguage: 'en',
          recommendedOpportunityIds: [],
          followUpQuestions: ['Check verified education scholarships instead?'],
        };
      },
    },
  );

  assert.equal(fallbackSuccess.ok, true);
  if (!fallbackSuccess.ok) return;
  assert.equal(fallbackSuccess.groundingUsed, false);
  assert.deepEqual(fallbackSuccess.webCitations, []);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('continuing with verified Supabase catalog'));

  // Scenario B: Step 1 Search Grounding throws 503 AND Step 2 normal Gemini also throws 503 -> returns error for Retry UI
  const bothFail = await handleGeminiChat(
    {
      geminiApiKey: 'server-only-key',
      body: { message: 'Tell me about latest 2026 Ayushman Bharat announcement' },
    },
    {
      now: new Date('2026-11-23T10:00:00Z'),
      searchGroundingEnabled: true,
      fetchVerifiedOpportunities: async () => [openOpp],
      onError: (msg) => warnings.push(msg),
      generateSearchGrounding: async () => {
        throw { status: 503, message: '503 Search Grounding UNAVAILABLE' };
      },
      generateStructuredReply: async () => {
        throw { status: 503, message: '503 UNAVAILABLE' };
      },
    },
  );

  assert.equal(bothFail.ok, false);
  if (!bothFail.ok) {
    assert.equal(bothFail.status, 503);
    assert.equal(bothFail.code, 'GEMINI_TEMPORARY_UNAVAILABLE');
  }
});
