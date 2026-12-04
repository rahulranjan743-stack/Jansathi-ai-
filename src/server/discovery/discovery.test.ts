import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import {
  canonicalizeUrl,
  classifyDiscoveryItem,
  extractDeadlineIso,
  isDeadlineExpired,
  isStrictOfficialGovUrl,
  parseFlexibleDate,
  parseOfficialFeedXml,
  processDiscoveredItems,
} from './processor.ts';
import { fetchAllDiscoverySources, getConfiguredDiscoverySources } from './connectors.ts';
import { authorizeDiscoverySyncRequest } from './syncAuth.ts';
import { parseSyncIntervalMs } from './syncEngine.ts';
import type { ExistingOpportunityFingerprint, RawDiscoveredItem } from './types.ts';

test('strict official URL validation allows .gov.in/.nic.in and blocks .org.in, SSRF loopback, and unsafe schemes', () => {
  assert.equal(isStrictOfficialGovUrl('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=123'), true);
  assert.equal(isStrictOfficialGovUrl('https://www.ncs.gov.in/'), true);
  assert.equal(isStrictOfficialGovUrl('https://karnataka.nic.in/portal'), true);
  assert.equal(isStrictOfficialGovUrl('https://unofficial-welfare.org.in/apply'), false);
  assert.equal(isStrictOfficialGovUrl('https://gov.in.attacker.com/login'), false);
  assert.equal(isStrictOfficialGovUrl('http://127.0.0.1:3000/admin'), false);
  assert.equal(isStrictOfficialGovUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isStrictOfficialGovUrl('javascript:alert(1)'), false);
  assert.equal(isStrictOfficialGovUrl('not-a-valid-url'), false);
});

test('date & deadline parsing handles RFC2822, NewsOnAir DD-MM-YYYY, ISO, and rejects invalid dates', () => {
  assert.equal(parseFlexibleDate('04-12-2026 | 12:22 pm'), '2026-12-04');
  assert.equal(parseFlexibleDate('Thu, 20 Nov 2026 10:00:00 GMT'), '2026-11-20');
  assert.equal(parseFlexibleDate('31 December 2026'), '2026-12-31');
  assert.equal(parseFlexibleDate('2026-02-31'), null);
  assert.equal(parseFlexibleDate('99-99-2026'), null);

  assert.equal(
    extractDeadlineIso('Applications are invited online. Last date to apply is 15-01-2027 via ssc.gov.in.'),
    '2027-01-15',
  );
  assert.equal(isDeadlineExpired('2026-11-30', '2026-12-04'), true);
  assert.equal(isDeadlineExpired('2026-12-20', '2026-12-04'), false);
  assert.equal(isDeadlineExpired(null, '2026-12-04'), false);
});

test('RSS & Atom parser extracts items cleanly and ignores malformed blocks', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item>
      <title><![CDATA[Ministry of Education launches PM Vidyalaxmi Scholarship Scheme]]></title>
      <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=9001</link>
      <description><![CDATA[Financial assistance for students. Last date to apply: 2027-03-31.]]></description>
      <pubDate>04-12-2026 | 10:00 am</pubDate>
    </item>
  </channel></rss>`;

  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title>SSC Recruitment Notification for 2500 Vacancies</title>
      <link rel="alternate" href="https://ssc.gov.in/notice-2026"/>
      <summary>Closing date is 2027-02-15.</summary>
      <updated>2026-12-04T09:00:00Z</updated>
    </entry>
  </feed>`;

  const rssItems = parseOfficialFeedXml(rss, {
    id: 'pib',
    name: 'PIB India',
    websiteUrl: 'https://pib.gov.in',
    sourceType: 'rss_feed',
  });
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0].publicationDateRaw, '04-12-2026 | 10:00 am');

  const atomItems = parseOfficialFeedXml(atom, {
    id: 'ssc',
    name: 'SSC Portal',
    websiteUrl: 'https://ssc.gov.in',
    sourceType: 'atom_feed',
  });
  assert.equal(atomItems.length, 1);
  assert.equal(atomItems[0].link, 'https://ssc.gov.in/notice-2026');
});

test('distinguishes individual job vacancies from general employment portals', () => {
  const portalItem: RawDiscoveredItem = {
    title: 'National Career Service (NCS) Portal — Free Jobseeker Registration & Career Guidance',
    description: 'Official employment exchange portal by Ministry of Labour & Employment.',
    link: 'https://www.ncs.gov.in/',
    sourceUrl: 'https://www.ncs.gov.in/',
    publicationDateRaw: '2026-12-01',
    categories: [],
    feedId: 'ncs',
    feedName: 'NCS',
    feedWebsiteUrl: 'https://www.ncs.gov.in/',
    sourceType: 'rss_feed',
  };

  const vacancyItem: RawDiscoveredItem = {
    title: 'UPSC Invites Direct Recruitment Applications for 450 Engineering Posts',
    description: 'Submit online recruitment form before closing date.',
    link: 'https://upsc.gov.in/recruitment-2027',
    sourceUrl: 'https://upsc.gov.in/recruitment-2027',
    publicationDateRaw: '2026-12-01',
    categories: [],
    feedId: 'pib',
    feedName: 'PIB',
    feedWebsiteUrl: 'https://pib.gov.in/',
    sourceType: 'rss_feed',
  };

  const portalClass = classifyDiscoveryItem(portalItem);
  assert.equal(portalClass.relevant, true);
  assert.equal(portalClass.category, 'job');
  assert.equal(portalClass.isEmploymentPortal, true);

  const vacancyClass = classifyDiscoveryItem(vacancyItem);
  assert.equal(vacancyClass.relevant, true);
  assert.equal(vacancyClass.category, 'job');
  assert.equal(vacancyClass.isEmploymentPortal, false);
});

test('processDiscoveredItems deduplicates by source URL, application URL, and title, detects expired records, rejects invalid URLs, and forces pending verification', () => {
  const existingDb: ExistingOpportunityFingerprint[] = [
    {
      id: 'opp-existing-active',
      title: 'Pradhan Mantri Jan-Dhan Yojana (PMJDY)',
      category: 'scheme',
      status: 'active',
      verification_status: 'verified',
      application_url: 'https://pmjdy.gov.in/scheme/',
      application_deadline: null,
    },
    {
      id: 'opp-expired-scholarship',
      title: 'Expired Scholarship 2026',
      category: 'scheme',
      status: 'active',
      verification_status: 'verified',
      application_url: 'https://scholarships.gov.in/old',
      application_deadline: '2026-11-30',
      eligibility: {
        _sourceMeta: {
          sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=777',
        },
      },
    },
  ];

  const rawItems: RawDiscoveredItem[] = [
    // Duplicate via canonical application_url (with tracking query + trailing slash diff)
    {
      title: 'PMJDY Financial Inclusion Update',
      description: 'Update regarding Jan-Dhan Yojana zero balance account.',
      link: 'https://pmjdy.gov.in/scheme?utm_source=rss',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=800',
      publicationDateRaw: '2026-12-03',
      categories: [],
      feedId: 'pib',
      feedName: 'PIB India',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
    },
    // Duplicate via stored _sourceMeta.sourceUrl
    {
      title: 'Completely Different Headline Same Source URL',
      description: 'Scholarship announcement under PM-USP scheme.',
      link: 'https://scholarships.gov.in/new-alias',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=777',
      publicationDateRaw: '2026-12-03',
      categories: [],
      feedId: 'pib',
      feedName: 'PIB India',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
    },
    // Rejected unofficial .org.in link
    {
      title: 'PM Free Laptop Yojana',
      description: 'Apply for laptop subsidy scheme.',
      link: 'https://pm-laptop-yojana.org.in/apply',
      sourceUrl: 'https://pm-laptop-yojana.org.in/apply',
      publicationDateRaw: '2026-12-03',
      categories: [],
      feedId: 'unofficial',
      feedName: 'External',
      feedWebsiteUrl: 'https://pm-laptop-yojana.org.in/',
      sourceType: 'rss_feed',
    },
    // Valid brand new announcement -> must become pending verification!
    {
      title: 'Ministry of Skill Development launches National Apprenticeship Stipend Scheme 2027',
      description:
        'Ministry of Skill Development announces stipend support for youth. Last date to apply: 2027-02-28.',
      link: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99991',
      sourceUrl: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99991',
      publicationDateRaw: '04-12-2026 | 12:22 pm',
      categories: [],
      feedId: 'pib-national-releases',
      feedName: 'Press Information Bureau (PIB India)',
      feedWebsiteUrl: 'https://pib.gov.in/',
      sourceType: 'rss_feed',
    },
  ];

  const output = processDiscoveredItems(rawItems, existingDb, new Date('2026-12-04T00:00:00Z'));

  assert.equal(output.duplicatesSkipped, 2);
  assert.equal(output.rejected.length, 1);
  assert.equal(output.expiredUpdates.length, 1);
  assert.equal(output.expiredUpdates[0].id, 'opp-expired-scholarship');

  assert.equal(output.candidates.length, 1);
  const candidate = output.candidates[0];
  assert.equal(candidate.verificationStatus, 'pending');
  assert.equal(candidate.status, 'active');
  assert.equal(candidate.applicationDeadline, '2027-02-28');
  assert.equal(candidate.publicationDate, '2026-12-04');
  assert.equal(candidate.department, 'Ministry of Skill Development');
  assert.equal(canonicalizeUrl(candidate.applicationUrl), 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=99991');
});

test('source connector isolates individual failed feeds and timeout errors cleanly', async () => {
  const sources = getConfiguredDiscoverySources({});
  let callIndex = 0;

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    callIndex++;
    if (url.includes('Reg=3')) {
      return new Response(
        `<rss version="2.0"><channel><item><title>PM Kisan Scheme Release</title><link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=555</link></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml' } },
      );
    }
    if (url.includes('Reg=1')) {
      return new Response('Upstream error', { status: 503 });
    }
    throw new Error('Simulated network timeout');
  };

  const results = await fetchAllDiscoverySources(sources, mockFetch, {});
  assert.ok(callIndex >= 3);

  const succeeded = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok && r.error);
  const skipped = results.filter((r) => !r.ok && r.skippedReason);

  assert.equal(succeeded.length, 1);
  assert.equal(succeeded[0].items.length, 1);
  assert.equal(failed.length, 2);
  assert.ok(skipped.length >= 2); // NCS without feed URL + disabled API Setu
});

test('audit check confirms zero googleSearch tool calls in server.ts or discovery module', () => {
  const toolCallRegex = /tools\s*:\s*\[\s*\{\s*googleSearch/;
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.equal(toolCallRegex.test(serverSrc), false);
  assert.equal(serverSrc.includes('discoverSchemesViaGrounding'), false);

  const discoveryDir = path.resolve('src/server/discovery');
  for (const file of fs.readdirSync(discoveryDir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const content = fs.readFileSync(path.join(discoveryDir, file), 'utf8');
    assert.equal(toolCallRegex.test(content), false, `Unexpected googleSearch tool call in ${file}`);
  }
});

test('scheduler interval clamps between 6 and 12 hours and sync auth enforces SYNC_CRON_SECRET', async () => {
  assert.equal(parseSyncIntervalMs('6'), 6 * 3600 * 1000);
  assert.equal(parseSyncIntervalMs('1'), 6 * 3600 * 1000);
  assert.equal(parseSyncIntervalMs('24'), 12 * 3600 * 1000);
  assert.equal(parseSyncIntervalMs(undefined), 6 * 3600 * 1000);

  const validCronReq = {
    headers: { authorization: 'Bearer top-secret-cron-value' },
    socket: {},
  } as unknown as Request;
  const invalidCronReq = {
    headers: { authorization: 'Bearer wrong-secret' },
    socket: {},
  } as unknown as Request;

  const allowed = await authorizeDiscoverySyncRequest(validCronReq, {
    SYNC_CRON_SECRET: 'top-secret-cron-value',
  });
  assert.equal(allowed.authorized, true);
  assert.equal(allowed.reason, 'cron_secret');

  const denied = await authorizeDiscoverySyncRequest(invalidCronReq, {
    SYNC_CRON_SECRET: 'top-secret-cron-value',
  });
  assert.equal(denied.authorized, false);
  assert.equal(denied.reason, 'unauthorized');
});
