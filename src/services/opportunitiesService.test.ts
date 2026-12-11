import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpportunitiesQueryString,
  isEmploymentPortalOpportunity,
  mapOpportunityToJob,
  mapOpportunityToPortal,
  mapOpportunityToScheme,
  type ApiOpportunity,
} from './opportunitiesService.ts';

const SAMPLE_CSSS: ApiOpportunity = {
  id: '22222222-2222-4222-8222-000000000001',
  category: 'scheme',
  title: 'PM-USP Central Sector Scheme of Scholarship for College and University Students (CSSS)',
  description:
    'Central Sector merit-cum-means scholarship under PM-USP offering up to 82,000 fresh scholarships per annum.',
  department: 'Department of Higher Education, Ministry of Education',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: {
    summary:
      'Meritorious Indian students above the 80th percentile in Class XII pursuing regular degree courses with gross parental/family income up to Rs. 4.5 lakh per annum.',
    exclusions: ['Students pursuing correspondence, distance mode, or diploma courses'],
    reservation: 'Central reservation policy applies; 50% slots earmarked for girls.',
    income_limit_inr: 450000,
    renewal_criteria: 'At least 50% marks in annual examination and at least 75% attendance.',
    topical_category: 'Education',
    education_requirement: 'Above 80th percentile in Class XII pursuing regular degree courses.',
  },
  benefits: {
    summary:
      'Rs. 12,000 per annum at Graduation level (first 3 years) and Rs. 20,000 per annum at Post-Graduation level.',
    amounts_inr: {
      graduation_years_1_to_3_per_annum: 12000,
      post_graduation_per_annum: 20000,
    },
    disbursement_mode: 'Direct Benefit Transfer (DBT) into beneficiary savings bank account',
    annual_fresh_slots: 82000,
  },
  application_url: 'https://scholarships.gov.in/',
  application_deadline: '2026-11-30',
  source_id: '11111111-1111-4111-8111-000000000001',
  verification_status: 'verified',
  status: 'active',
  is_verified: true,
  is_active: true,
  last_verified_at: '2026-11-23T14:07:00+00:00',
  created_at: '2026-11-23T18:33:59+00:00',
  updated_at: '2026-11-23T18:33:59+00:00',
  source: {
    id: '11111111-1111-4111-8111-000000000001',
    name: 'National Scholarship Portal (NSP)',
    website_url: 'https://scholarships.gov.in/',
    source_type: 'official_portal',
    is_active: true,
    last_checked_at: '2026-11-23T14:07:00+00:00',
  },
};

const SAMPLE_PMJDY: ApiOpportunity = {
  id: '22222222-2222-4222-8222-000000000004',
  category: 'scheme',
  title: 'Pradhan Mantri Jan-Dhan Yojana (PMJDY)',
  description: 'National Mission for Financial Inclusion.',
  department: 'Department of Financial Services, Ministry of Finance',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: {
    summary: 'Unbanked individuals without another savings bank account can open a BSBD account.',
    criteria: ['Any unbanked person not having any other savings bank account'],
    topical_category: 'Financial Assistance',
  },
  benefits: {
    summary: 'Zero-minimum-balance BSBD savings account with RuPay debit card.',
    items: ['Zero minimum balance requirement in PMJDY BSBD savings account'],
    helpline: ['1800 11 0001', '1800 180 1111'],
  },
  application_url: 'https://pmjdy.gov.in/scheme',
  application_deadline: null,
  source_id: '11111111-1111-4111-8111-000000000003',
  verification_status: 'verified',
  status: 'active',
  is_verified: true,
  is_active: true,
  last_verified_at: '2026-11-23T14:02:00+00:00',
  created_at: '2026-11-23T18:33:59+00:00',
  updated_at: '2026-11-23T18:33:59+00:00',
  source: {
    id: '11111111-1111-4111-8111-000000000003',
    name: 'Pradhan Mantri Jan-Dhan Yojana (PMJDY) - Department of Financial Services',
    website_url: 'https://pmjdy.gov.in/',
    source_type: 'official_portal',
    is_active: true,
    last_checked_at: '2026-11-23T14:02:00+00:00',
  },
};

const SAMPLE_NCS: ApiOpportunity = {
  id: '22222222-2222-4222-8222-000000000003',
  category: 'job',
  title: 'National Career Service (NCS) Portal - Jobseeker Registration & Employment Services',
  description: 'Official one-stop digital employment and career platform by the Ministry of Labour & Employment.',
  department: 'Directorate General of Employment (DGE), Ministry of Labour & Employment',
  state_scope: 'national',
  state: 'All India',
  district: null,
  eligibility: {
    summary: 'Open free of cost to Indian jobseekers.',
    criteria: ['Citizens of India seeking domestic or international employment, internships, or career guidance'],
    topical_category: 'Employment',
    registration_fee_inr: 0,
  },
  benefits: {
    summary:
      'Free digital employment exchange connecting jobseekers with current public-sector and private-sector vacancies, internships, AI resume building, career counselling, and job fairs.',
    items: [
      'Search and apply to current public-sector, private-sector, and internship listings through the NCS portal.',
      'Free jobseeker registration, profile creation, and AI-assisted resume builder',
    ],
    disbursement_mode: 'Digital platform and Model Career Center services (non-cash)',
  },
  application_url: 'https://ncs.gov.in/',
  application_deadline: null,
  source_id: '11111111-1111-4111-8111-000000000002',
  verification_status: 'verified',
  status: 'active',
  is_verified: true,
  is_active: true,
  last_verified_at: '2026-11-23T14:10:00+00:00',
  created_at: '2026-11-23T18:33:59+00:00',
  updated_at: '2026-11-23T18:33:59+00:00',
  source: {
    id: '11111111-1111-4111-8111-000000000002',
    name: 'National Career Service (NCS) - Ministry of Labour & Employment',
    website_url: 'https://ncs.gov.in/',
    source_type: 'official_portal',
    is_active: true,
    last_checked_at: '2026-11-23T14:10:00+00:00',
  },
};

test('buildOpportunitiesQueryString includes include_sources=true and all API filters', () => {
  const qs = buildOpportunitiesQueryString({
    category: 'scheme',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    state_scope: 'national',
    include_national: true,
    q: 'scholarship',
  });
  const parsed = new URLSearchParams(qs);
  assert.equal(parsed.get('include_sources'), 'true');
  assert.equal(parsed.get('category'), 'scheme');
  assert.equal(parsed.get('state'), 'Karnataka');
  assert.equal(parsed.get('district'), 'Bengaluru Urban');
  assert.equal(parsed.get('state_scope'), 'national');
  assert.equal(parsed.get('include_national'), 'true');
  assert.equal(parsed.get('q'), 'scholarship');
});

test('mapOpportunityToScheme preserves verified API fields without inventing documents or steps', () => {
  const csss = mapOpportunityToScheme(SAMPLE_CSSS);
  assert.equal(csss.category, 'Education');
  assert.equal(csss.level, 'Central');
  assert.equal(csss.state, 'All India');
  assert.equal(csss.deadline, '2026-11-30');
  assert.equal(csss.eligibilityRules.maxIncome, 450000);
  assert.equal(csss.sourceName, 'National Scholarship Portal (NSP)');
  assert.equal(csss.officialWebsite, 'https://scholarships.gov.in/');
  assert.equal(csss.requiredDocuments.length, 0);
  assert.equal(csss.applicationSteps.length, 0);
  assert.equal(csss.faqs.length, 0);

  const pmjdy = mapOpportunityToScheme(SAMPLE_PMJDY);
  assert.equal(pmjdy.category, 'Financial Assistance');
  assert.equal(pmjdy.deadline, 'Ongoing');
  assert.equal(pmjdy.applicationStatus, 'Open');
});

test('isEmploymentPortalOpportunity classifies NCS as an Official Employment Portal and not a single vacancy', () => {
  assert.equal(isEmploymentPortalOpportunity(SAMPLE_NCS), true);
  assert.equal(isEmploymentPortalOpportunity(SAMPLE_CSSS), false);

  const portal = mapOpportunityToPortal(SAMPLE_NCS);
  assert.equal(portal.title, SAMPLE_NCS.title);
  assert.equal(portal.applicationUrl, 'https://ncs.gov.in/');
  assert.equal(portal.registrationFeeInr, 0);
  assert.equal(portal.sourceName, 'National Career Service (NCS) - Ministry of Labour & Employment');
  assert.ok(
    portal.services.includes(
      'Search and apply to current public-sector, private-sector, and internship listings through the NCS portal.',
    ),
  );
  assert.equal(JSON.stringify(portal).includes('10,24,157'), false);
});

test('individual job vacancy records with closing dates map to GovJob rather than portals', () => {
  const sampleVacancy: ApiOpportunity = {
    ...SAMPLE_NCS,
    id: '33333333-3333-4333-8333-000000000001',
    title: 'SSC Combined Graduate Level Examination 2027',
    description: 'Recruitment for Group B and C posts across ministries.',
    application_deadline: '2027-04-30',
    eligibility: {
      summary: 'Bachelor degree from a recognized university.',
      vacancies: 12000,
      age_limit: '18 - 32 years',
    },
    benefits: {
      summary: 'Pay Level 4 to Level 8 (Rs. 25,500 - 1,51,100)',
    },
  };

  assert.equal(isEmploymentPortalOpportunity(sampleVacancy), false);
  const mappedJob = mapOpportunityToJob(sampleVacancy);
  assert.equal(mappedJob.category, 'SSC');
  assert.equal(mappedJob.vacancies, 12000);
  assert.equal(mappedJob.ageLimit, '18 - 32 years');
  assert.equal(mappedJob.closingDate, '2027-04-30');
});

test('buildOpportunitiesQueryString includes verification_status filter and pending mapper sets Auto-discovered — Verification Pending', () => {
  const qsPending = buildOpportunitiesQueryString({
    category: 'scheme',
    verification_status: 'pending',
  });
  assert.equal(new URLSearchParams(qsPending).get('verification_status'), 'pending');

  const qsVerified = buildOpportunitiesQueryString({
    verification_status: 'verified',
  });
  assert.equal(new URLSearchParams(qsVerified).get('verification_status'), 'verified');

  const pendingSchemeApi: ApiOpportunity = {
    ...SAMPLE_CSSS,
    id: 'auto-pm-vidyalaxmi-2027',
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    last_verified_at: null,
    original_source_url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=2071001',
    application_url: 'https://pmvidyalaxmi.gov.in/',
    eligibility: {
      topical_category: 'Education',
      summary: 'Meritorious students applying via PM Vidyalaxmi.',
      _sourceMeta: {
        sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=2071001',
      },
    },
  };

  const mappedPendingScheme = mapOpportunityToScheme(pendingSchemeApi);
  assert.equal(mappedPendingScheme.verifiedSource, false);
  assert.equal(mappedPendingScheme.verificationLabel, 'Auto-discovered — Verification Pending');
  assert.equal(
    mappedPendingScheme.sourceUrl,
    'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=2071001',
  );
  assert.equal(mappedPendingScheme.officialWebsite, 'https://pmvidyalaxmi.gov.in/');

  const pendingJobApi: ApiOpportunity = {
    ...SAMPLE_NCS,
    id: 'auto-upsc-engg-2027',
    title: 'UPSC Engineering Recruitment 2027',
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    last_verified_at: null,
    application_deadline: '2027-05-01',
    application_url: 'https://upsc.gov.in/apply',
    original_source_url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=88881',
    eligibility: {
      summary: 'Engineering graduates',
      vacancies: 450,
    },
  };

  const mappedPendingJob = mapOpportunityToJob(pendingJobApi);
  assert.equal(mappedPendingJob.verifiedSource, false);
  assert.equal(mappedPendingJob.verificationLabel, 'Auto-discovered — Verification Pending');
  assert.equal(
    mappedPendingJob.sourceUrl,
    'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=88881',
  );
  assert.equal(
    mappedPendingJob.officialNotificationUrl,
    'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=88881',
  );
  assert.equal(mappedPendingJob.applyUrl, 'https://upsc.gov.in/apply');

  const pendingPortalApi: ApiOpportunity = {
    ...SAMPLE_NCS,
    id: 'auto-ncs-portal-notice',
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    last_verified_at: null,
    original_source_url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=77712',
  };
  const mappedPendingPortal = mapOpportunityToPortal(pendingPortalApi);
  assert.equal(mappedPendingPortal.verifiedSource, false);
  assert.equal(mappedPendingPortal.verificationLabel, 'Auto-discovered — Verification Pending');
  assert.equal(
    mappedPendingPortal.sourceUrl,
    'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=77712',
  );
});

test('buildOpportunitiesQueryString and mapOpportunityToScheme support expired/inactive historical records and entity decoding', () => {
  const qsExpired = buildOpportunitiesQueryString({
    category: 'scheme',
    include_expired: true,
    status: 'expired',
  });
  const parsed = new URLSearchParams(qsExpired);
  assert.equal(parsed.get('include_expired'), 'true');
  assert.equal(parsed.get('status'), 'expired');

  const expiredHistorical: ApiOpportunity = {
    ...SAMPLE_CSSS,
    id: '22222222-2222-4222-8222-000000000099',
    title: 'J&#038;K Student Scholarship &#8217;24',
    description: 'Historical scholarship for economically weaker students &amp; girls.',
    status: 'expired',
    is_active: false,
    application_deadline: '2025-03-31',
    created_at: '2025-01-15T09:00:00Z',
  };

  const mappedExpired = mapOpportunityToScheme(expiredHistorical);
  assert.equal(mappedExpired.title, 'J&K Student Scholarship ’24');
  assert.equal(mappedExpired.applicationStatus, 'Expired');
  assert.equal(mappedExpired.lifecycleStatus, 'expired');
  assert.equal(mappedExpired.discoveredAt, '2025-01-15');
  assert.equal(mappedExpired.verifiedSource, true);

  const inactiveHistorical: ApiOpportunity = {
    ...SAMPLE_PMJDY,
    id: '22222222-2222-4222-8222-000000000098',
    status: 'inactive',
    is_active: false,
    verification_status: 'pending',
    is_verified: false,
    is_pending: true,
    created_at: '2025-06-10T10:00:00Z',
  };
  const mappedInactive = mapOpportunityToScheme(inactiveHistorical);
  assert.equal(mappedInactive.applicationStatus, 'Inactive');
  assert.equal(mappedInactive.lifecycleStatus, 'inactive');
  assert.equal(mappedInactive.discoveredAt, '2025-06-10');
  assert.equal(mappedInactive.verifiedSource, false);
});

