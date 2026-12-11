import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  getOptionalIntegrationsStatus,
  isValidNcsFeedUrl,
  isValidOptionalCredential,
  logUnavailableOptionalIntegrations,
} from './integrationsStatus.ts';
import { getConfiguredDiscoverySources, fetchDiscoverySource } from './discovery/connectors.ts';
import { runFreeGovDiscoverySync, resetSyncStateForTests } from './discovery/syncEngine.ts';
import { getDefaultOfficialSourceRegistry, probeOfficialSourceEntry } from './catalog/sourceRegistry.ts';
import { runFreeCatalogAcquisition } from './catalog/acquisitionEngine.ts';
import { createApiApp } from '../../server.ts';

test('optional integrations reject missing and placeholder credentials safely without crashing', () => {
  assert.equal(isValidOptionalCredential(undefined), false);
  assert.equal(isValidOptionalCredential(''), false);
  assert.equal(isValidOptionalCredential('   '), false);
  assert.equal(isValidOptionalCredential('MY_API_KEY'), false);
  assert.equal(isValidOptionalCredential('dummy-key'), false);
  assert.equal(isValidOptionalCredential('placeholder_token'), false);
  assert.equal(isValidOptionalCredential('real_ogd_key_9f82a1'), true);

  // NCS URL must be a strict .gov.in / .nic.in feed URL, never a bare homepage or third-party domain
  assert.equal(isValidNcsFeedUrl(undefined), false);
  assert.equal(isValidNcsFeedUrl(''), false);
  assert.equal(isValidNcsFeedUrl('https://www.ncs.gov.in/'), false);
  assert.equal(isValidNcsFeedUrl('https://evil.example.com/rss.xml'), false);
  assert.equal(isValidNcsFeedUrl('https://www.myscheme.gov.in/api/feed'), false);
  assert.equal(isValidNcsFeedUrl('https://www.ncs.gov.in/rss/announcements.xml'), true);

  const missingStatus = getOptionalIntegrationsStatus({});
  assert.equal(missingStatus.ncs.available, false);
  assert.equal(missingStatus.apiSetu.available, false);
  assert.equal(missingStatus.dataGovIn.available, false);

  const placeholderStatus = getOptionalIntegrationsStatus({
    NCS_ANNOUNCEMENTS_FEED_URL: 'https://www.ncs.gov.in/',
    API_SETU_ENABLED: 'true',
    API_SETU_ENDPOINT_URL: 'https://apisetu.gov.in/myscheme/v1/schemes',
    API_SETU_API_KEY: 'dummy',
    DATA_GOV_IN_API_KEY: 'placeholder',
  });
  assert.equal(placeholderStatus.ncs.available, false);
  assert.equal(placeholderStatus.apiSetu.available, false);
  assert.equal(placeholderStatus.dataGovIn.available, false);
});

test('logUnavailableOptionalIntegrations emits clear log warnings for missing NCS, API Setu, and data.gov.in', () => {
  const warnings: string[] = [];
  const emitted = logUnavailableOptionalIntegrations({}, (msg) => warnings.push(msg));

  assert.equal(emitted.length, 3);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.some((w) => w.includes('National Career Service (NCS)') && w.includes('disabled')));
  assert.ok(warnings.some((w) => w.includes('API Setu / myScheme') && w.includes('disabled')));
  assert.ok(warnings.some((w) => w.includes('data.gov.in') && w.includes('disabled')));
});

test('NCS runs only when a valid official feed URL is configured; invalid URLs are skipped with zero fetch calls', async () => {
  const invalidSources = getConfiguredDiscoverySources({
    NCS_ANNOUNCEMENTS_FEED_URL: 'https://not-official.com/ncs.xml',
  });
  const ncsInvalid = invalidSources.find((s) => s.id === 'ncs-official-portal');
  assert.equal(ncsInvalid?.enabled, false);
  assert.equal(ncsInvalid?.sourceType, 'authorized_portal');
  assert.equal(ncsInvalid?.feedUrl, undefined);

  const validSources = getConfiguredDiscoverySources({
    NCS_ANNOUNCEMENTS_FEED_URL: 'https://www.ncs.gov.in/rss/announcements.xml',
  });
  const ncsValid = validSources.find((s) => s.id === 'ncs-official-portal');
  assert.equal(ncsValid?.enabled, true);
  assert.equal(ncsValid?.sourceType, 'rss_feed');
  assert.equal(ncsValid?.feedUrl, 'https://www.ncs.gov.in/rss/announcements.xml');

  let called = 0;
  const skipped = await fetchDiscoverySource(ncsInvalid!, async () => {
    called++;
    return new Response('', { status: 200 });
  });
  assert.equal(called, 0);
  assert.equal(skipped.ok, false);
  assert.ok(skipped.skippedReason);
});

test('discovery sync and catalog acquisition warn cleanly when optional credentials are missing while authorized public sources succeed', async () => {
  resetSyncStateForTests();
  const syncWarnings: string[] = [];

  const syncMockFetch: typeof fetch = async () =>
    new Response(
      `<rss version="2.0"><channel>
        <item>
          <title>Ministry Announces Farmers Scholarship and Training Drive</title>
          <link>https://pib.gov.in/PressReleaseIframePage.aspx?PRID=50001</link>
          <description>Official press release for agricultural skill training.</description>
          <pubDate>11-12-2026 | 10:00 am</pubDate>
        </item>
      </channel></rss>`,
      { status: 200, headers: { 'content-type': 'text/xml' } },
    );

  const feedState = await runFreeGovDiscoverySync({
    trigger: 'manual',
    force: true,
    _testOverrides: {
      fetchImpl: syncMockFetch,
      checkedSources: getConfiguredDiscoverySources({}),
      warnFn: (msg) => syncWarnings.push(msg),
    },
  });

  assert.equal(feedState.status, 'ready');
  assert.equal(feedState.error, null);
  assert.ok(syncWarnings.some((w) => w.includes('National Career Service')));
  assert.ok(syncWarnings.some((w) => w.includes('API Setu')));

  // data.gov.in stays disabled without key, probe does zero HTTP calls, and acquisition skips cleanly with warning
  const registry = getDefaultOfficialSourceRegistry({});
  const ogdEntry = registry.find((s) => s.id === 'ogd-data-gov-in');
  assert.ok(ogdEntry);
  assert.equal(ogdEntry.enabledForFreeCollection, false);

  let probeCalls = 0;
  const probedOgd = await probeOfficialSourceEntry(ogdEntry, async () => {
    probeCalls++;
    return new Response('', { status: 200 });
  });
  assert.equal(probeCalls, 0);
  assert.equal(probedOgd.lastProbeStatus, 'permission_required');

  const acqWarnings: string[] = [];
  const batch = await runFreeCatalogAcquisition({
    phase: 'agriculture_first',
    sourceIds: ['ogd-data-gov-in', 'sfac-agri-fpo'],
    env: {},
    warnFn: (msg) => acqWarnings.push(msg),
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes('sfacindia.com') && url.endsWith('.xml')) {
        return new Response(
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://sfacindia.com/equity-grant-scheme</loc></url></urlset>`,
          { status: 200, headers: { 'content-type': 'application/xml' } },
        );
      }
      if (url.includes('sfacindia.com')) {
        return new Response(
          `<html><head><title>SFAC Equity Grant Scheme for FPOs</title></head><body><h1>Equity Grant Scheme for FPOs</h1><p>Financial assistance and credit guarantee support for Farmer Producer Organizations.</p><p>Eligibility: Registered Farmer Producer Companies with minimum farmer shareholders.</p><p>Benefits: Matching equity grant up to Rs 15 lakh per FPO.</p></body></html>`,
          { status: 200, headers: { 'content-type': 'text/html' } },
        );
      }
      throw new Error(`Unexpected fetch to ${url}`);
    },
  });

  assert.ok(acqWarnings.some((w) => w.includes('data.gov.in')));
  const ogdOutcome = batch.manifest.sourcesAccessed.find((s) => s.sourceId === 'ogd-data-gov-in');
  const sfacOutcome = batch.manifest.sourcesAccessed.find((s) => s.sourceId === 'sfac-agri-fpo');
  assert.equal(ogdOutcome?.status, 'skipped_policy');
  assert.equal(sfacOutcome?.status, 'collected');
  assert.ok(batch.candidates.length >= 1);
});

test('Express app starts and /api/health succeeds when NCS, API Setu, and data.gov.in are unconfigured', async () => {
  const prevNcs = process.env.NCS_ANNOUNCEMENTS_FEED_URL;
  const prevSetu = process.env.API_SETU_ENABLED;
  const prevSetuKey = process.env.API_SETU_API_KEY;
  const prevDataGov = process.env.DATA_GOV_IN_API_KEY;

  delete process.env.NCS_ANNOUNCEMENTS_FEED_URL;
  delete process.env.API_SETU_ENABLED;
  delete process.env.API_SETU_API_KEY;
  delete process.env.DATA_GOV_IN_API_KEY;

  const app = createApiApp({
    isSupabaseConfiguredFn: () => false,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      optionalIntegrations: { ncs: boolean; apiSetu: boolean; dataGovIn: boolean };
    };
    assert.equal(body.ok, true);
    assert.deepEqual(body.optionalIntegrations, {
      ncs: false,
      apiSetu: false,
      dataGovIn: false,
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    if (prevNcs !== undefined) process.env.NCS_ANNOUNCEMENTS_FEED_URL = prevNcs;
    if (prevSetu !== undefined) process.env.API_SETU_ENABLED = prevSetu;
    if (prevSetuKey !== undefined) process.env.API_SETU_API_KEY = prevSetuKey;
    if (prevDataGov !== undefined) process.env.DATA_GOV_IN_API_KEY = prevDataGov;
  }
});
