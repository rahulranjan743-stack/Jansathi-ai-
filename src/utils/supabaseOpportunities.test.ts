import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySupabaseError,
  decodeHtmlEntities,
  formatOpportunityRecord,
  isOpportunityActive,
  isOpportunityVerified,
  isUuid,
  isValidIdentifier,
  parseOpportunityQueryParams,
  sanitizeHttpUrl,
  sanitizePostgrestSearchTerm,
  validateSavedOpportunityPayload,
  validateSupabaseProfileUpdate,
  type SupabaseOpportunityRow,
} from './supabaseOpportunities.ts';

test('isUuid strictly validates UUID v1-v5 format', () => {
  assert.equal(isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isUuid('  550E8400-E29B-41D4-A716-446655440000  '), true);
  assert.equal(isUuid('auto-pm-solar-scheme'), false);
  assert.equal(isUuid('11111111-1111-1111-1111-11111111111'), false);
  assert.equal(isUuid('not-a-uuid; DROP TABLE opportunities'), false);
});

test('sanitizeHttpUrl allows only http and https URLs', () => {
  assert.equal(sanitizeHttpUrl('https://scholarships.gov.in/'), 'https://scholarships.gov.in/');
  assert.equal(sanitizeHttpUrl('http://pmkisan.gov.in/portal'), 'http://pmkisan.gov.in/portal');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeHttpUrl('not-a-url'), null);
  assert.equal(sanitizeHttpUrl(null), null);
});

test('sanitizePostgrestSearchTerm strips filter metacharacters', () => {
  assert.equal(sanitizePostgrestSearchTerm('PM Kisan, (farmer)*; "test"%'), 'PM Kisan farmer test');
  assert.equal(sanitizePostgrestSearchTerm('   scholarship   2026  '), 'scholarship 2026');
});

test('parseOpportunityQueryParams normalizes filters and clamps pagination', () => {
  const filters = parseOpportunityQueryParams({
    category: '  Scholarships ',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    state_scope: 'All',
    include_national: 'true',
    q: 'post matric (2026)',
    limit: '500',
    offset: '-10',
  });

  assert.equal(filters.category, 'Scholarships');
  assert.equal(filters.state, 'Karnataka');
  assert.equal(filters.district, 'Bengaluru Urban');
  assert.equal(filters.stateScope, undefined);
  assert.equal(filters.includeNational, true);
  assert.equal(filters.includeSources, true);
  assert.equal(filters.verificationStatus, 'all');
  assert.equal(filters.q, 'post matric 2026');
  assert.equal(filters.limit, 100);
  assert.equal(filters.offset, 0);

  assert.equal(
    parseOpportunityQueryParams({ verification_status: 'verified' }).verificationStatus,
    'verified',
  );
  assert.equal(
    parseOpportunityQueryParams({ verification_status: 'pending' }).verificationStatus,
    'pending',
  );
  assert.equal(
    parseOpportunityQueryParams({ verificationStatus: 'auto-discovered' }).verificationStatus,
    'pending',
  );
  assert.equal(parseOpportunityQueryParams({}).status, 'active');
  assert.equal(parseOpportunityQueryParams({}).includeExpired, false);
  assert.equal(parseOpportunityQueryParams({ include_expired: 'true' }).status, 'all');
  assert.equal(parseOpportunityQueryParams({ include_expired: 'true' }).includeExpired, true);
  assert.equal(parseOpportunityQueryParams({ status: 'expired' }).status, 'expired');
  assert.equal(parseOpportunityQueryParams({ status: 'inactive' }).status, 'inactive');
});

test('decodeHtmlEntities decodes numeric decimal, hex, and named RSS entities cleanly', () => {
  assert.equal(
    decodeHtmlEntities('Cabinet Approves J&#038;K Student Aid &amp; India&#8217;s Skill Mission &#x2014; Phase II'),
    'Cabinet Approves J&K Student Aid & India’s Skill Mission — Phase II',
  );
  assert.equal(decodeHtmlEntities(null), '');
});

test('formatOpportunityRecord never coerces unverified records to verified and preserves original_source_url', () => {
  const unverifiedRow: SupabaseOpportunityRow = {
    id: 'opp-1',
    category: 'Agriculture',
    title: 'Draft Farmer Scheme',
    description: 'Pending review',
    department: 'Ministry of Agriculture',
    state_scope: 'national',
    state: 'All India',
    district: null,
    eligibility: {
      role: 'Farmer',
      _sourceMeta: {
        sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=12345',
      },
    },
    benefits: ['Subsidy'],
    application_url: 'javascript:alert(1)',
    application_deadline: null,
    source_id: 'src-1',
    verification_status: 'pending',
    status: 'active',
    last_verified_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    sources: {
      id: 'src-1',
      name: 'MyScheme',
      website_url: 'https://myscheme.gov.in',
      source_type: 'portal',
      is_active: true,
      last_checked_at: '2026-01-01T00:00:00Z',
      created_at: '2026-01-01T00:00:00Z',
    },
  };

  assert.equal(isOpportunityVerified(unverifiedRow), false);
  assert.equal(isOpportunityActive(unverifiedRow), true);

  const formatted = formatOpportunityRecord(unverifiedRow);
  assert.equal(formatted.is_verified, false);
  assert.equal(formatted.is_pending, true);
  assert.equal(formatted.verification_status, 'pending');
  assert.equal(formatted.application_url, null);
  assert.equal(
    formatted.original_source_url,
    'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=12345',
  );
  assert.equal(formatted.source?.website_url, 'https://myscheme.gov.in/');

  const verifiedFormatted = formatOpportunityRecord({
    ...unverifiedRow,
    title: 'J&#038;K Youth &amp; India&#8217;s Future Scheme',
    verification_status: 'Verified',
    application_url: 'https://pmkisan.gov.in',
  });
  assert.equal(verifiedFormatted.is_verified, true);
  assert.equal(verifiedFormatted.is_pending, false);
  assert.equal(verifiedFormatted.application_url, 'https://pmkisan.gov.in/');
  assert.equal(verifiedFormatted.title, 'J&K Youth & India’s Future Scheme');
});

test('validateSupabaseProfileUpdate validates against existing profiles columns only', () => {
  const valid = validateSupabaseProfileUpdate({
    full_name: 'Aarav Sharma',
    state: 'Karnataka',
    district: 'Mysuru',
    preferred_language: 'kn',
    id: 'attacker-id-ignored',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.updates, {
    full_name: 'Aarav Sharma',
    state: 'Karnataka',
    district: 'Mysuru',
    preferred_language: 'kn',
  });

  const invalidLang = validateSupabaseProfileUpdate({ preferred_language: 'fr' });
  assert.equal(invalidLang.valid, false);

  const emptyBody = validateSupabaseProfileUpdate({});
  assert.equal(emptyBody.valid, false);
});

test('validateSavedOpportunityPayload and isValidIdentifier reject malformed IDs', () => {
  assert.equal(isValidIdentifier('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidIdentifier('invalid id with spaces'), false);

  assert.deepEqual(validateSavedOpportunityPayload({ opportunity_id: '550e8400-e29b-41d4-a716-446655440000' }), {
    valid: true,
    opportunityId: '550e8400-e29b-41d4-a716-446655440000',
  });
  assert.equal(validateSavedOpportunityPayload({}).valid, false);
});

test('classifySupabaseError classifies RLS, privilege denial, and FK failures clearly', () => {
  const rls = classifySupabaseError({ code: '42501', message: 'new row violates row-level security policy' });
  assert.equal(rls.status, 403);
  assert.ok(rls.rlsOrSchemaHint);

  const priv = classifySupabaseError({ code: '42501', message: 'permission denied for table opportunities' });
  assert.equal(priv.status, 403);
  assert.equal(priv.message, 'permission denied for table opportunities');
  assert.ok(priv.rlsOrSchemaHint?.includes('GRANT'));

  const fk = classifySupabaseError({ code: '23503', message: 'insert or update violates foreign key constraint' });
  assert.equal(fk.status, 400);
});
