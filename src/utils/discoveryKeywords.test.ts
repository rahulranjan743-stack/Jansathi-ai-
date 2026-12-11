import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultKeywordConfig,
  evaluateTextAgainstKeywordConfig,
  searchOpportunitiesByKeywordConfig,
  validateKeywordConfigPayload,
} from './discoveryKeywords.ts';
import type { FormattedOpportunity } from './supabaseOpportunities.ts';

function makeOpp(overrides: Partial<FormattedOpportunity>): FormattedOpportunity {
  return {
    id: '00000000-0000-4000-8000-000000000101',
    category: 'scheme',
    title: 'Sample Scheme',
    description: 'Sample description',
    department: 'Ministry of Education',
    state_scope: 'national',
    state: 'All India',
    district: null,
    eligibility: { topical_category: 'Education', summary: 'Eligible applicants.' },
    benefits: { summary: 'Financial assistance.' },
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

test('default configurable keyword groups cover Education, Training, Employment, Financial Assistance, and Social Welfare', () => {
  const cfg = createDefaultKeywordConfig();
  assert.deepEqual(
    cfg.groups.map((g) => g.id),
    ['education', 'training', 'employment', 'financial_assistance', 'social_welfare'],
  );

  const edu = evaluateTextAgainstKeywordConfig(
    {
      title: 'National Doctoral Fellowship and Tuition Reimbursement Scholarship Program',
      description: 'Monthly stipend and student financial assistance.',
    },
    cfg,
  );
  assert.equal(edu.matched, true);
  assert.equal(edu.primaryGroupId, 'education');
  assert.equal(edu.recommendedCategory, 'scheme');
  assert.equal(edu.recommendedTopicalCategory, 'Education');
  assert.equal(edu.priorityTier, 'high');

  const training = evaluateTextAgainstKeywordConfig(
    {
      title: 'Free Vocational Training and Skill Development Apprenticeship Scheme',
      description: 'Includes technical training, internship, certification, and entrepreneurship training.',
    },
    cfg,
  );
  assert.equal(training.matched, true);
  assert.equal(training.primaryGroupId, 'training');
  assert.equal(training.recommendedCategory, 'scheme');
  assert.equal(training.recommendedTopicalCategory, 'Skill Development');

  const employment = evaluateTextAgainstKeywordConfig(
    {
      title: 'SSC Announces Direct Government Recruitment for Public Sector Jobs',
      description: 'Apply online for job vacancy and placement support.',
    },
    cfg,
  );
  assert.equal(employment.matched, true);
  assert.equal(employment.primaryGroupId, 'employment');
  assert.equal(employment.recommendedCategory, 'job');

  const finance = evaluateTextAgainstKeywordConfig(
    {
      title: 'PM Startup Grant and Government Loan Scheme for Entrepreneurs',
      description: 'Collateral-free self-employment assistance and interest subsidy.',
    },
    cfg,
  );
  assert.equal(finance.matched, true);
  assert.equal(finance.primaryGroupId, 'financial_assistance');
  assert.equal(finance.recommendedCategory, 'scheme');
  assert.equal(finance.recommendedTopicalCategory, 'Financial Assistance');

  const welfare = evaluateTextAgainstKeywordConfig(
    {
      title: 'Integrated Farmer Assistance, Health Insurance and Disability Assistance Pension',
      description: 'Includes women empowerment and affordable housing assistance.',
    },
    cfg,
  );
  assert.equal(welfare.matched, true);
  assert.ok(welfare.matchedGroupIds.includes('social_welfare'));
});

test('generic single words alone are blocked while synonyms and official sourceContent boost score accurately', () => {
  const cfg = createDefaultKeywordConfig();

  // Standalone generic word configured by mistake is blocked from single-word noise
  const validated = validateKeywordConfigPayload(
    {
      ...cfg,
      groups: cfg.groups.map((g) =>
        g.id === 'training' ? { ...g, keywords: [...g.keywords, 'training', 'scheme', 'assistance'] } : g,
      ),
    },
    cfg,
  );
  assert.equal(validated.valid, true);

  const genericOnly = evaluateTextAgainstKeywordConfig(
    {
      title: 'Ministry reviews annual training scheme and assistance mission',
      description: 'Routine review meeting on welfare program and grant portal.',
    },
    validated.config,
  );
  assert.equal(genericOnly.matched, false);

  // Title exact phrase ranks higher than body-only synonym hit
  const titleExact = evaluateTextAgainstKeywordConfig(
    {
      title: 'Central Sector Scholarship Program for Meritorious Students',
      description: 'Education grant notified by Department of Higher Education.',
    },
    cfg,
  );
  const bodySynonym = evaluateTextAgainstKeywordConfig(
    {
      title: 'Higher Education Update',
      description: 'Routine notice.',
      sourceContent: 'Students may apply for merit-cum-means student aid via portal.',
    },
    cfg,
  );

  assert.equal(titleExact.matched, true);
  assert.equal(bodySynonym.matched, true);
  assert.ok(titleExact.relevanceScore > bodySynonym.relevanceScore);
  assert.ok(titleExact.priorityScore > bodySynonym.priorityScore);
});

test('prioritizes scholarships, fellowships, training, and financial assistance over standard welfare items', () => {
  const cfg = createDefaultKeywordConfig();

  const scholarship = evaluateTextAgainstKeywordConfig(
    {
      title: 'Merit Scholarship and Student Stipend Scheme',
      description: 'Education grant for students.',
    },
    cfg,
  );
  const welfare = evaluateTextAgainstKeywordConfig(
    {
      title: 'Senior Citizen Old Age Pension Scheme',
      description: 'Monthly pension support.',
    },
    cfg,
  );

  assert.ok(scholarship.priorityScore > welfare.priorityScore);
});

test('searchOpportunitiesByKeywordConfig searches historical active, expired, verified, and pending items sorted by priority', () => {
  const cfg = createDefaultKeywordConfig();
  const opportunities: FormattedOpportunity[] = [
    makeOpp({
      id: '00000000-0000-4000-8000-000000000201',
      title: 'State Old Age Pension Scheme',
      description: 'Monthly pension for senior citizens.',
      eligibility: { topical_category: 'Pension', summary: 'Senior citizens.' },
      verification_status: 'verified',
      status: 'active',
      is_verified: true,
    }),
    makeOpp({
      id: '00000000-0000-4000-8000-000000000202',
      title: 'National Post-Matric Scholarship and Fellowship 2025',
      description: 'Tuition reimbursement and student financial assistance.',
      eligibility: { topical_category: 'Education', summary: 'College students.' },
      verification_status: 'verified',
      status: 'expired',
      application_deadline: '2025-11-30',
      is_verified: true,
      is_active: false,
    }),
    makeOpp({
      id: '00000000-0000-4000-8000-000000000203',
      title: 'PM Free Skill Development & Vocational Training Certification',
      description: 'Apprenticeship and entrepreneurship training for youth.',
      eligibility: { topical_category: 'Skill Development', summary: 'Youth.' },
      verification_status: 'pending',
      status: 'active',
      is_verified: false,
      is_pending: true,
      last_verified_at: null,
    }),
  ];

  const allMatches = searchOpportunitiesByKeywordConfig(opportunities, cfg, {
    includeExpired: true,
    limit: 10,
  });
  assert.equal(allMatches.length, 3);
  // Highest priority (Scholarship + Tuition Reimbursement + Student Financial Assistance) comes first even if historical/expired
  assert.equal(allMatches[0].opportunity.id, '00000000-0000-4000-8000-000000000202');

  const educationOnly = searchOpportunitiesByKeywordConfig(opportunities, cfg, {
    groupId: 'education',
    includeExpired: true,
  });
  assert.equal(educationOnly.length, 1);
  assert.equal(educationOnly[0].opportunity.id, '00000000-0000-4000-8000-000000000202');

  const activeOnly = searchOpportunitiesByKeywordConfig(opportunities, cfg, {
    groupId: 'education',
    includeExpired: false,
  });
  assert.equal(activeOnly.length, 0);
});

test('validateKeywordConfigPayload enforces bounds, uniqueness, and rejects invalid inputs', () => {
  const defaults = createDefaultKeywordConfig();

  const badWeight = validateKeywordConfigPayload(
    {
      groups: [
        {
          id: 'education',
          label: 'Education',
          priorityWeight: 9,
          keywords: ['scholarship'],
          synonyms: [],
        },
      ],
    },
    defaults,
  );
  assert.equal(badWeight.valid, false);
  assert.match(badWeight.error || '', /0\.5 and 3\.0/);

  const emptyKeywords = validateKeywordConfigPayload(
    {
      groups: [
        {
          id: 'education',
          label: 'Education',
          priorityWeight: 1.5,
          keywords: [],
          synonyms: [],
        },
      ],
    },
    defaults,
  );
  assert.equal(emptyKeywords.valid, false);

  const validUpdate = validateKeywordConfigPayload(
    {
      ...defaults,
      minRelevanceScore: 15,
      groups: [
        ...defaults.groups,
        {
          id: 'rural_grants',
          label: 'Rural Grants',
          description: 'Rural village support',
          enabled: true,
          priorityWeight: 1.35,
          opportunityCategory: 'scheme',
          topicalCategory: 'Agriculture',
          keywords: ['rural grant', 'gramin subsidy'],
          synonyms: ['panchayat grant'],
        },
      ],
    },
    defaults,
  );
  assert.equal(validUpdate.valid, true);
  assert.equal(validUpdate.config?.version, defaults.version + 1);
  assert.equal(validUpdate.config?.groups.length, 6);
});
