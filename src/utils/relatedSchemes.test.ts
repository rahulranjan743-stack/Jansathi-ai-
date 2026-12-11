import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findRelatedOpportunities,
  findRelatedSchemes,
  selectNewlyDiscoveredSchemes,
} from './relatedSchemes.ts';
import type { FormattedOpportunity } from './supabaseOpportunities.ts';
import type { Scheme } from '../types/index.ts';

function makeOpp(overrides: Partial<FormattedOpportunity>): FormattedOpportunity {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    category: 'scheme',
    title: 'Sample Scheme',
    description: 'Sample description',
    department: 'Ministry of Education',
    state_scope: 'national',
    state: 'All India',
    district: null,
    eligibility: { topical_category: 'Education', summary: 'Open to eligible students.' },
    benefits: { summary: 'Financial assistance for students.' },
    application_url: 'https://scholarships.gov.in/',
    application_deadline: null,
    source_id: null,
    verification_status: 'verified',
    status: 'active',
    is_verified: true,
    is_pending: false,
    is_active: true,
    original_source_url: 'https://scholarships.gov.in/',
    last_verified_at: '2026-11-23T00:00:00Z',
    created_at: '2026-11-23T00:00:00Z',
    updated_at: '2026-11-23T00:00:00Z',
    source: null,
    ...overrides,
  };
}

function makeScheme(overrides: Partial<Scheme>): Scheme {
  return {
    id: 'scheme-1',
    title: 'Sample Scheme',
    category: 'Education',
    department: 'Ministry of Education',
    level: 'Central',
    state: 'All India',
    description: 'Support for college students.',
    benefits: ['Scholarship grant'],
    eligibilitySummary: 'Students from economically weaker sections.',
    eligibilityRules: { states: ['All India'] },
    requiredDocuments: [],
    applicationSteps: [],
    faqs: [],
    deadline: 'Ongoing',
    applicationStatus: 'Open',
    officialWebsite: 'https://scholarships.gov.in/',
    isDemoSample: false,
    verificationLabel: 'Verified Official Portal',
    verifiedSource: true,
    lastUpdated: '2026-11-23',
    ...overrides,
  };
}

test('findRelatedOpportunities matches newly discovered scholarship against existing EWS/student scholarships and excludes duplicates/self', () => {
  const newlyDiscoveredScholarship = makeOpp({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
    title: 'PM Vidyalaxmi Higher Education Student Loan & Scholarship Support',
    description:
      'Merit-cum-means interest subvention and scholarship support for meritorious college students from economically weaker sections.',
    department: 'Department of Higher Education, Ministry of Education',
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    last_verified_at: null,
    created_at: '2026-12-10T09:00:00Z',
    updated_at: '2026-12-10T09:00:00Z',
    application_url: 'https://pmvidyalaxmi.gov.in/',
    original_source_url: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2071001',
  });

  const existingVerifiedCsss = makeOpp({
    id: '22222222-2222-4222-8222-000000000001',
    title: 'PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS)',
    description: 'Central Sector scholarship for college students from families with income up to Rs 4.5 lakh.',
    eligibility: {
      topical_category: 'Education',
      summary: 'College students from low-income and economically weaker families.',
      income_limit_inr: 450000,
    },
    benefits: { summary: 'Rs 12,000 to Rs 20,000 per annum scholarship via DBT.' },
    application_deadline: '2026-11-30',
    status: 'expired',
    is_active: false,
    verification_status: 'verified',
    is_verified: true,
  });

  const duplicatePendingCopy = makeOpp({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000002',
    title: 'PM Vidyalaxmi Higher Education Student Loan & Scholarship Support',
    application_url: 'https://pmvidyalaxmi.gov.in/?utm_source=pib',
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
  });

  const unrelatedCopraMsp = makeOpp({
    id: 'cccccccc-cccc-4ccc-8ccc-000000000003',
    title: 'Cabinet approves MSP for copra for 2027 Season',
    description: 'Minimum Support Price for coconut farmers in coastal districts.',
    department: 'Ministry of Agriculture & Farmers Welfare',
    eligibility: { topical_category: 'Agriculture', summary: 'Copra farmers.' },
    benefits: { summary: 'Assured procurement price for farmers.' },
    application_url: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2090001',
    original_source_url: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2090001',
  });

  const jobEntry = makeOpp({
    id: '22222222-2222-4222-8222-000000000003',
    category: 'job',
    title: 'National Career Service (NCS) Portal',
  });

  const matches = findRelatedOpportunities(
    newlyDiscoveredScholarship,
    [
      newlyDiscoveredScholarship,
      duplicatePendingCopy,
      existingVerifiedCsss,
      unrelatedCopraMsp,
      jobEntry,
    ],
    { includeExpired: true, limit: 10 },
  );

  assert.equal(matches.length, 1);
  assert.equal(matches[0].opportunity.id, existingVerifiedCsss.id);
  assert.equal(matches[0].opportunity.is_verified, true);
  assert.equal(matches[0].opportunity.status, 'expired');
  assert.ok(matches[0].sharedBeneficiaries.includes('Students'));
  assert.ok(matches[0].matchReasons.some((r) => r.includes('Education')));
});

test('findRelatedSchemes ranks same-state and same-beneficiary existing schemes higher and preserves expired & verified flags', () => {
  const newJkScheme = makeScheme({
    id: 'new-jk-pension',
    title: 'J&K Govt approves dual family pension for eligible minor children',
    category: 'Women and Child Development',
    department: 'Jammu and Kashmir Social Welfare Department',
    level: 'State',
    state: 'Jammu and Kashmir',
    description: 'Dual family pension support for minor children of deceased government employees in Jammu and Kashmir.',
    benefits: ['Dual family pension financial support for minor children'],
    eligibilitySummary: 'Eligible minor children of deceased employees in Jammu and Kashmir.',
    verifiedSource: false,
    verificationLabel: 'Auto-discovered — Verification Pending',
    discoveredAt: '2026-12-10',
  });

  const existingJkScheme = makeScheme({
    id: 'old-jk-welfare',
    title: 'J&K Elderly and Widow Pension Support',
    category: 'Pension',
    department: 'Jammu and Kashmir Social Welfare Department',
    level: 'State',
    state: 'Jammu and Kashmir',
    description: 'Monthly pension assistance for widows, elderly, and dependent children in J&K.',
    benefits: ['Monthly DBT pension assistance'],
    eligibilitySummary: 'Domicile residents of Jammu and Kashmir from vulnerable families.',
    verifiedSource: true,
    verificationLabel: 'Verified Official Portal',
    applicationStatus: 'Expired',
    lifecycleStatus: 'expired',
    officialWebsite: 'https://jk.gov.in/welfare-pension',
    lastUpdated: '2026-08-01',
  });

  const centralPension = makeScheme({
    id: 'central-samavesh',
    title: 'Senior Citizens Welfare Portal with SAMAVESH',
    category: 'Pension',
    department: 'Ministry of Social Justice & Empowerment',
    level: 'Central',
    state: 'All India',
    description: 'National pension and social security integration for elderly and dependent families.',
    benefits: ['Social security portal integration'],
    eligibilitySummary: 'Senior citizens and pension beneficiaries.',
    verifiedSource: false,
    verificationLabel: 'Auto-discovered — Verification Pending',
    discoveredAt: '2026-12-05',
    officialWebsite: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2055001',
  });

  const matches = findRelatedSchemes(newJkScheme, [newJkScheme, existingJkScheme, centralPension]);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].scheme.id, 'old-jk-welfare');
  assert.equal(matches[0].scheme.verifiedSource, true);
  assert.equal(matches[0].scheme.applicationStatus, 'Expired');
  assert.equal(matches[1].scheme.id, 'central-samavesh');
});

test('selectNewlyDiscoveredSchemes returns pending schemes sorted newest first without duplicates', () => {
  const verified = makeScheme({ id: 'v1', verifiedSource: true, discoveredAt: '2026-11-23' });
  const olderPending = makeScheme({
    id: 'p-old',
    verifiedSource: false,
    verificationLabel: 'Auto-discovered — Verification Pending',
    discoveredAt: '2026-12-05',
  });
  const newerPending = makeScheme({
    id: 'p-new',
    verifiedSource: false,
    verificationLabel: 'Auto-discovered — Verification Pending',
    discoveredAt: '2026-12-10',
  });

  const result = selectNewlyDiscoveredSchemes([verified, olderPending, newerPending, newerPending]);
  assert.deepEqual(
    result.map((s) => s.id),
    ['p-new', 'p-old'],
  );
});

test('auto-discovered NewsOnAir/PIB boilerplate text does not cause unrelated notices (Copra MSP vs Heritage PPP/Sagarmala) to cross-match', () => {
  const copraMsp = makeOpp({
    id: 'f90e23d1-bdb5-4c7f-a464-1a84d49542bc',
    title: 'Cabinet approves MSP for copra for 2027 Season',
    description:
      'Official announcement from Prasar Bharati / Akashvani News (newsonair.gov.in): Cabinet approves MSP for copra for 2027 Season. Auto-discovered from an official government source; independent verification pending.',
    department: 'Prasar Bharati / Akashvani News (newsonair.gov.in)',
    eligibility: {
      topical_category: 'Financial Assistance',
      summary: 'Refer to the official government announcement and portal guidelines for beneficiary eligibility.',
    },
    benefits: {
      summary: 'Auto-discovered from an official government announcement feed — verification pending.',
    },
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    application_url: 'https://newsonair.gov.in/cabinet-approves-msp-for-copra-for-2027-season/',
    original_source_url: 'https://newsonair.gov.in/cabinet-approves-msp-for-copra-for-2027-season/',
  });

  const heritagePpp = makeOpp({
    id: '36db678d-0000-4000-8000-000000000002',
    title: 'Cabinet approves National Policy for Heritage Public-Private Partnerships to transform India’s heritage landscape',
    description:
      'Official announcement from Prasar Bharati / Akashvani News (newsonair.gov.in): Cabinet approves National Policy for Heritage Public-Private Partnerships to transform India’s heritage landscape. Auto-discovered from an official government source; independent verification pending.',
    department: 'Prasar Bharati / Akashvani News (newsonair.gov.in)',
    eligibility: {
      topical_category: 'Financial Assistance',
      summary: 'Refer to the official government announcement and portal guidelines for beneficiary eligibility.',
    },
    benefits: {
      summary: 'Auto-discovered from an official government announcement feed — verification pending.',
    },
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    application_url: 'https://newsonair.gov.in/heritage-ppp/',
    original_source_url: 'https://newsonair.gov.in/heritage-ppp/',
  });

  const farmerKisan = makeOpp({
    id: '11111111-1111-4111-8111-000000000099',
    title: 'PM-KISAN Direct Income & Crop Support Scheme',
    description: 'Minimum support and direct financial assistance for small farmers and crop producers.',
    department: 'Ministry of Agriculture & Farmers Welfare',
    eligibility: { topical_category: 'Agriculture', summary: 'Small and marginal farmers.' },
    benefits: { summary: 'Annual DBT support for farmers.' },
    verification_status: 'verified',
    is_verified: true,
    application_url: 'https://pmkisan.gov.in/',
    original_source_url: 'https://pmkisan.gov.in/',
  });

  const matches = findRelatedOpportunities(copraMsp, [copraMsp, heritagePpp, farmerKisan]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].opportunity.id, farmerKisan.id);
});
