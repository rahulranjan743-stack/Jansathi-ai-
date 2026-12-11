import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGRICULTURE_SUBCATEGORIES,
  BENEFICIARY_GROUPS,
  assessCandidateEvidence,
  buildCanonicalSlug,
  classifyAgricultureSubcategory,
  classifyCatalogTopicalCategory,
  detectCandidateDuplicates,
  deterministicCandidateUuid,
  extractBeneficiaryGroups,
  extractSchemeAliases,
  inferJurisdictionFromText,
  normalizeSchemeTitleForDedup,
  serializeCandidatesToCsv,
  tokenJaccardSimilarity,
  type CatalogCandidateRecord,
} from './agricultureCatalog.ts';

test('AGRICULTURE_SUBCATEGORIES defines all 14 required subcategories and classifies domain examples accurately', () => {
  assert.equal(AGRICULTURE_SUBCATEGORIES.length, 14);
  assert.equal(BENEFICIARY_GROUPS.length, 10);

  const examples: Array<{ text: string; expected: (typeof AGRICULTURE_SUBCATEGORIES)[number] }> = [
    { text: 'PM-KISAN Pradhan Mantri Kisan Samman Nidhi Direct Income Support for Farmers', expected: 'Farmer Income Support' },
    { text: 'Pradhan Mantri Fasal Bima Yojana (PMFBY) Crop Insurance Premium Subsidy', expected: 'Crop Insurance' },
    { text: 'Kisan Credit Card (KCC) Crop Loan with Interest Subvention', expected: 'Agricultural Loans' },
    { text: 'Soil Health Card and Sub-Mission on Seed and Planting Material Urea Assistance', expected: 'Fertilizer & Seed Assistance' },
    { text: 'Pradhan Mantri Krishi Sinchayee Yojana (PMKSY) Per Drop More Crop Micro Irrigation Drip Sprinkler', expected: 'Irrigation & Water Conservation' },
    { text: 'Sub-Mission on Agricultural Mechanization (SMAM) Tractor and Custom Hiring Centre Subsidy', expected: 'Farm Machinery Subsidies' },
    { text: 'Paramparagat Krishi Vikas Yojana (PKVY) Organic Farming Cluster Assistance', expected: 'Organic & Natural Farming' },
    { text: 'National Horticulture Board (NHB) MIDH Protected Cultivation Polyhouse & Greenhouse', expected: 'Horticulture' },
    { text: 'Pradhan Mantri Matsya Sampada Yojana (PMMSY) Marine & Inland Fisheries Aquaculture', expected: 'Fisheries' },
    { text: 'Rashtriya Gokul Mission and National Livestock Mission Dairy & Cattle Breed Improvement', expected: 'Dairy & Livestock' },
    { text: 'Formation and Promotion of 10,000 Farmer Producer Organizations (FPOs) SFAC Equity Grant', expected: 'Farmer Producer Organizations (FPOs)' },
    { text: 'Agriculture Infrastructure Fund (AIF) Cold Storage Warehouse and Post-Harvest e-NAM Mandi', expected: 'Agricultural Infrastructure' },
    { text: 'ATMA Krishi Vigyan Kendra (KVK) Farmer Training & Agricultural Extension', expected: 'Agricultural Training & Extension' },
    { text: 'Agri-Clinics and Agri-Business Centres (ACABC) Venture Capital Assistance (VCA)', expected: 'Agricultural Entrepreneurship' },
  ];

  for (const ex of examples) {
    assert.equal(classifyAgricultureSubcategory(ex.text), ex.expected, `Failed on "${ex.text}"`);
    const topical = classifyCatalogTopicalCategory(ex.text);
    assert.equal(topical.topicalCategory, 'Agriculture');
    assert.equal(topical.agricultureSubcategory, ex.expected);
  }
});

test('extractBeneficiaryGroups and inferJurisdictionFromText classify Central, State, and UT scopes cleanly', () => {
  const groups = extractBeneficiaryGroups(
    'Assistance for small and marginal farmers, women SHG members, SC/ST beneficiaries, and agri-business entrepreneurs.',
  );
  assert.ok(groups.includes('Farmers'));
  assert.ok(groups.includes('Women'));
  assert.ok(groups.includes('SC / ST / OBC'));
  assert.ok(groups.includes('Entrepreneurs / MSMEs'));

  const central = inferJurisdictionFromText('Central Sector Scheme for Crop Insurance across India');
  assert.deepEqual(central, { stateScope: 'Central', state: 'All India' });

  const state = inferJurisdictionFromText('Department of Agriculture Kerala Sub-Mission Assistance');
  assert.deepEqual(state, { stateScope: 'State', state: 'Kerala' });

  const ut = inferJurisdictionFromText('Jammu & Kashmir Horticulture Development Mission');
  assert.deepEqual(ut, { stateScope: 'UT', state: 'Jammu and Kashmir' });

  const forcedCentral = inferJurisdictionFromText('Covering Maharashtra and Kerala', undefined, 'Central');
  assert.deepEqual(forcedCentral, { stateScope: 'Central', state: 'All India' });
});

test('acronym normalization, Jaccard similarity, canonical slugs, and scoped duplicate detection prevent duplicates without cross-state collisions', () => {
  const normShort = normalizeSchemeTitleForDedup('PM-KISAN');
  const normFull = normalizeSchemeTitleForDedup('Pradhan Mantri Kisan Samman Nidhi Scheme');
  assert.ok(normShort.includes('pradhan mantri kisan samman nidhi'));
  assert.ok(tokenJaccardSimilarity('PM-KISAN Scheme', 'Pradhan Mantri Kisan Samman Nidhi Yojana') >= 0.85);

  const aliases = extractSchemeAliases('Pradhan Mantri Fasal Bima Yojana (PMFBY)');
  assert.ok(aliases.includes('PMFBY'));

  const slug = buildCanonicalSlug('PMFBY Crop Insurance', 'Central', 'All India');
  assert.match(slug, /^central-/);

  assert.equal(
    deterministicCandidateUuid('seed-a'),
    deterministicCandidateUuid('seed-a'),
  );
  assert.notEqual(
    deterministicCandidateUuid('seed-a'),
    deterministicCandidateUuid('seed-b'),
  );

  const makeCand = (overrides: Partial<CatalogCandidateRecord>): CatalogCandidateRecord => ({
    candidateId: deterministicCandidateUuid(overrides.officialSourceUrl || overrides.title || 'x'),
    canonicalSlug: buildCanonicalSlug(overrides.title || 'Sample', overrides.stateScope || 'Central', overrides.state || 'All India'),
    aliases: [],
    title: 'Sample Scheme',
    department: 'Ministry of Agriculture',
    stateScope: 'Central',
    state: 'All India',
    topicalCategory: 'Agriculture',
    subcategory: 'Farmer Income Support',
    beneficiaryGroups: ['Farmers'],
    description: 'Provides financial assistance directly to eligible farmers across India.',
    benefits: ['Rs 6,000 per year in three installments'],
    eligibility: 'Small and marginal landholding farmer families.',
    applicationProcess: ['Apply online via official portal or nearest CSC.'],
    applicationUrl: 'https://pmkisan.gov.in/',
    officialSourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=101',
    sourceName: 'PIB',
    sourceId: 'pib-national-rss',
    sourcePublicationDate: '2026-12-01',
    lastCheckedAt: '2026-12-11T00:00:00Z',
    applicationDeadline: null,
    verificationStatus: 'pending',
    lifecycleStatus: 'active',
    originalDocumentRef: {
      url: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=101',
      mimeType: 'text/html',
      documentTitle: 'Sample Scheme',
      contentSha256: 'abc',
    },
    evidenceStatus: 'complete',
    missingFields: [],
    duplicateStatus: 'unique',
    duplicateMatchId: null,
    duplicateMatchReason: null,
    ...overrides,
  });

  const existingCatalog = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Pradhan Mantri Kisan Samman Nidhi',
      state_scope: 'national',
      state: 'All India',
      application_url: 'https://pmkisan.gov.in/',
      original_source_url: 'https://pmkisan.gov.in/',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      title: 'State Micro Irrigation Subsidy',
      state_scope: 'state',
      state: 'Kerala',
      application_url: 'https://keralaagriculture.gov.in/irrigation',
      original_source_url: 'https://keralaagriculture.gov.in/irrigation',
    },
  ];

  const batch = [
    // Matches existing Central PM-KISAN by acronym & URL
    makeCand({
      title: 'PM-KISAN Income Support',
      applicationUrl: 'https://pmkisan.gov.in',
      officialSourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=102',
    }),
    // Same title as Kerala scheme, but scoped to Maharashtra -> MUST stay unique
    makeCand({
      title: 'State Micro Irrigation Subsidy',
      stateScope: 'State',
      state: 'Maharashtra',
      applicationUrl: 'https://mahadbt.maharashtra.gov.in/irrigation-sub',
      officialSourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=103',
    }),
    // Intra-batch duplicate of the Maharashtra irrigation scheme
    makeCand({
      title: 'State Micro Irrigation Subsidy',
      stateScope: 'State',
      state: 'Maharashtra',
      applicationUrl: 'https://mahadbt.maharashtra.gov.in/irrigation-sub-copy',
      officialSourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=104',
    }),
  ];

  const deduped = detectCandidateDuplicates(batch, existingCatalog);
  assert.equal(deduped[0].duplicateStatus, 'duplicate_in_catalog');
  assert.equal(deduped[0].duplicateMatchId, '11111111-1111-4111-8111-111111111111');
  assert.equal(deduped[1].duplicateStatus, 'unique');
  assert.equal(deduped[2].duplicateStatus, 'duplicate_in_batch');

  const hindiDedup = detectCandidateDuplicates(
    [
      makeCand({
        title: 'मछलीपालन सहकारी योजना',
        officialSourceUrl: 'https://www.ncdc.in/index.jsp?page=fisheries=hi',
        applicationUrl: 'https://www.ncdc.in/index.jsp?page=fisheries=hi',
      }),
      makeCand({
        title: 'डेयरी एवं पशुधन योजना',
        officialSourceUrl: 'https://www.ncdc.in/index.jsp?page=dairy=hi',
        applicationUrl: 'https://www.ncdc.in/index.jsp?page=dairy=hi',
      }),
    ],
    [],
  );
  assert.notEqual(hindiDedup[0].canonicalSlug, hindiDedup[1].canonicalSlug);
  assert.equal(hindiDedup[0].duplicateStatus, 'unique');
  assert.equal(hindiDedup[1].duplicateStatus, 'unique');
});

test('assessCandidateEvidence flags missing fields honestly and serializeCandidatesToCsv escapes formula injection', () => {
  const incomplete = assessCandidateEvidence({
    title: 'Short Press Note',
    department: 'Ministry of Agriculture',
    description: 'Too short',
    benefits: [],
    eligibility: null,
    applicationProcess: [],
    officialSourceUrl: 'https://pib.gov.in/PRID=1',
    applicationUrl: null,
  });
  assert.equal(incomplete.evidenceStatus, 'incomplete');
  assert.ok(incomplete.missingFields.includes('description'));
  assert.ok(incomplete.missingFields.includes('benefits'));
  assert.ok(incomplete.missingFields.includes('eligibility'));

  const complete = assessCandidateEvidence({
    title: 'Venture Capital Assistance Scheme for Agripreneurs',
    department: 'SFAC',
    description: 'Interest-free venture capital loan assistance for setting up agri-business projects across India.',
    benefits: ['Interest-free VCA up to 26% of project cost'],
    eligibility: 'Farmers, graduates, and agripreneurs setting up qualifying agribusiness units.',
    applicationProcess: ['Submit online DPR through SFAC VCA portal'],
    officialSourceUrl: 'https://sfacindia.com/vca.aspx',
    applicationUrl: 'https://sfacindia.com/vca.aspx',
  });
  assert.equal(complete.evidenceStatus, 'complete');
  assert.deepEqual(complete.missingFields, []);

  const csv = serializeCandidatesToCsv([
    {
      candidateId: '33333333-3333-4333-8333-333333333333',
      canonicalSlug: 'central-test-scheme',
      aliases: [],
      title: '=CMD("calc") Formula Injection Attempt',
      department: 'Ministry of Agriculture',
      stateScope: 'Central',
      state: 'All India',
      topicalCategory: 'Agriculture',
      subcategory: 'Agricultural Entrepreneurship',
      beneficiaryGroups: ['Farmers'],
      description: 'Valid description exceeding thirty characters cleanly.',
      benefits: ['Subsidy up to 25%'],
      eligibility: 'Eligible farmers.',
      applicationProcess: ['Apply online'],
      applicationUrl: 'https://sfacindia.com/vca.aspx',
      officialSourceUrl: 'https://sfacindia.com/vca.aspx',
      sourceName: 'SFAC',
      sourceId: 'sfac-agri-fpo',
      sourcePublicationDate: null,
      lastCheckedAt: '2026-12-11T00:00:00Z',
      applicationDeadline: null,
      verificationStatus: 'pending',
      lifecycleStatus: 'active',
      originalDocumentRef: {
        url: 'https://sfacindia.com/vca.aspx',
        mimeType: 'text/html',
        documentTitle: 'Test',
        contentSha256: 'deadbeef',
      },
      evidenceStatus: 'complete',
      missingFields: [],
      duplicateStatus: 'unique',
      duplicateMatchId: null,
      duplicateMatchReason: null,
    },
  ]);

  assert.match(csv, /"'=CMD\(""calc""\) Formula Injection Attempt"/);
});
