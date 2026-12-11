import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEME_LIMITS,
  deduplicateSchemes,
  isOfficialGovUrl,
  normalizeSchemeForFirestore,
  parseGovRssItems,
  rssHeadlineToScheme,
  toSafeSchemeId,
} from './schemeSync';

test('toSafeSchemeId produces Firestore-safe IDs within length limits', () => {
  const id = toSafeSchemeId('PM Surya Ghar: Muft Bijli Yojana (2026) — Rooftop Solar!');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.equal(id, 'pm-surya-ghar-muft-bijli-yojana-2026-rooftop-solar');
  assert.ok(id.length <= SCHEME_LIMITS.idMax);
});

test('isOfficialGovUrl allows .gov.in and .nic.in and rejects spoof and .org.in domains', () => {
  assert.equal(isOfficialGovUrl('https://pmkisan.gov.in/'), true);
  assert.equal(isOfficialGovUrl('https://scholarships.gov.in'), true);
  assert.equal(isOfficialGovUrl('https://karnataka.nic.in/scheme'), true);
  assert.equal(isOfficialGovUrl('https://fake-scheme.org.in'), false);
  assert.equal(isOfficialGovUrl('https://pm-scheme-free-money.com'), false);
  assert.equal(isOfficialGovUrl('javascript:alert(1)'), false);
});

test('normalizeSchemeForFirestore enforces volumetric limits and official source labels', () => {
  const longTitle = 'A'.repeat(300);
  const longDesc = 'B'.repeat(2500);
  const normalized = normalizeSchemeForFirestore(
    {
      title: longTitle,
      description: longDesc,
      category: 'Solar Renewable Subsidies' as never,
      officialWebsite: 'https://pmsuryaghar.gov.in',
      benefits: Array.from({ length: 20 }, (_, i) => `Benefit ${i + 1}`),
      eligibilityRules: { maxAge: 999, minAge: -5, maxIncome: 300000 },
    },
    { isPublished: true, sourceFeed: 'PIB / MyScheme Sync' },
  );

  assert.ok(normalized.title.length <= SCHEME_LIMITS.titleMax);
  assert.equal(normalized.description.length, SCHEME_LIMITS.descriptionMax);
  const longHeadline =
    'Partnerships With Universities Rural Development Institutes Could Help Advance Training Capacity Building Rehabilitation Livelihood Opportunities And Social Inclusion For Individuals Vulnerable To Poverty';
  const cleanTitle = normalizeSchemeForFirestore({ title: longHeadline }).title;
  assert.ok(cleanTitle.length <= SCHEME_LIMITS.titleMax);
  assert.ok(!cleanTitle.endsWith(' F…'));
  assert.equal(normalized.benefits.length, SCHEME_LIMITS.maxArrayItems);
  assert.equal(normalized.verifiedSource, true);
  assert.equal(normalized.verificationLabel, 'Verified Official Portal');
  assert.equal(normalized.isDemoSample, false);
  assert.equal(normalized.isPublished, true);
  assert.equal(normalized.eligibilityRules.minAge, 0);
  assert.equal(normalized.eligibilityRules.maxAge, 120);
  assert.equal(normalized.sourceFeed, 'PIB / MyScheme Sync');
});

test('deduplicateSchemes filters duplicate IDs and normalized titles', () => {
  const existing = [
    normalizeSchemeForFirestore({
      id: 'pm-kisan-samman-nidhi',
      title: 'Pradhan Mantri Kisan Samman Nidhi (PM-KISAN)',
      officialWebsite: 'https://pmkisan.gov.in',
    }),
  ];

  const candidates = [
    normalizeSchemeForFirestore({
      id: 'pm-kisan-new',
      title: 'Pradhan Mantri Kisan Samman Nidhi',
      officialWebsite: 'https://pmkisan.gov.in',
    }),
    normalizeSchemeForFirestore({
      id: 'pm-vishwakarma-yojana',
      title: 'PM Vishwakarma Yojana',
      officialWebsite: 'https://pmvishwakarma.gov.in',
    }),
    normalizeSchemeForFirestore({
      id: 'pm-vishwakarma-yojana',
      title: 'PM Vishwakarma Yojana Duplicate',
      officialWebsite: 'https://pmvishwakarma.gov.in',
    }),
  ];

  const result = deduplicateSchemes(candidates, existing);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'pm-vishwakarma-yojana');
});

test('parseGovRssItems extracts scheme-relevant headlines and auto-publishes with Auto-discovered — Verification Pending label', () => {
  const rss = `<?xml version="1.0" encoding="UTF-8" ?>
  <rss version="2.0"><channel>
    <item>
      <title><![CDATA[Cabinet approves PM Vidyalaxmi Scheme for meritorious students]]></title>
      <link>https://pib.gov.in/PressReleasePage.aspx?PRID=2071001</link>
      <description><![CDATA[<p>Collateral-free education loans under new central scheme.</p>]]></description>
      <pubDate>Thu, 20 Nov 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Routine Weather Bulletin</title>
      <link>https://pib.gov.in/weather</link>
      <description>Normal rainfall expected.</description>
      <pubDate>Thu, 20 Nov 2026 09:00:00 GMT</pubDate>
    </item>
  </channel></rss>`;

  const items = parseGovRssItems(rss, 'PIB English Releases');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Cabinet approves PM Vidyalaxmi Scheme for meritorious students');
  assert.equal(items[0].link, 'https://pib.gov.in/PressReleasePage.aspx?PRID=2071001');
  assert.equal(items[0].feedName, 'PIB English Releases');

  const scheme = rssHeadlineToScheme(items[0]);
  assert.equal(scheme.verifiedSource, false);
  assert.equal(scheme.verificationLabel, 'Auto-discovered — Verification Pending');
  assert.equal(scheme.isPublished, true);
  assert.equal(scheme.sourceName, 'PIB English Releases');
  assert.equal(scheme.sourceUrl, 'https://pib.gov.in/PressReleasePage.aspx?PRID=2071001');
  assert.equal(scheme.category, 'Education');
});
