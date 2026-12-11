import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createApiApp } from '../../../server.ts';
import type { SupabaseOpportunityRow } from '../../utils/supabaseOpportunities.ts';
import {
  getDefaultOfficialSourceRegistry,
  isOfficialCatalogUrl,
  isScrapingProhibitedHost,
  parseRobotsTxtBlocksRootOrPath,
  probeOfficialSourceEntry,
} from './sourceRegistry.ts';
import {
  CATALOG_RECORD_TYPES,
  HISTORICAL_SCHEME_CATEGORIES,
  classifyCatalogRecordType,
  classifyHistoricalSchemeCategory,
} from '../../utils/agricultureCatalog.ts';
import {
  extractSchemeFromHtmlDocument,
  extractSchemeFromPdfBuffer,
  parseCsvRecords,
  parseRssOrAtomFeedItems,
  parseSitemapXmlUrls,
} from './documentExtractor.ts';
import {
  ingestApprovedDatasetToStagedBatch,
  runFreeCatalogAcquisition,
} from './acquisitionEngine.ts';
import {
  approveStagedBatch,
  exportStagedBatchContent,
  importStagedBatchToSupabase,
  listStagedBatchManifests,
  loadStagedBatch,
  rollbackStagedBatchInSupabase,
  saveStagedBatch,
  setCatalogBatchRootForTests,
} from './batchStore.ts';

async function withHttpServer(app: ReturnType<typeof createApiApp>, fn: (baseUrl: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function buildMinimalFlatePdf(text: string): Buffer {
  const streamContent = `BT /F1 12 Tf 72 720 Td (${text.replace(/[()\\]/g, '')}) Tj ET`;
  const compressed = zlib.deflateSync(Buffer.from(streamContent, 'latin1'));
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj << /Length ' + compressed.length + ' /Filter /FlateDecode >>\nstream\n', 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
  ]);
}

class InMemoryCatalogSupabase {
  rows: SupabaseOpportunityRow[] = [];
  rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];

  seed(row: Partial<SupabaseOpportunityRow> & { id: string; title: string }) {
    const now = '2026-11-01T00:00:00.000Z';
    this.rows.push({
      id: row.id,
      category: row.category || 'scheme',
      title: row.title,
      description: row.description ?? 'Official government scheme.',
      department: row.department ?? 'Ministry of Agriculture',
      state_scope: row.state_scope ?? 'national',
      state: row.state ?? 'All India',
      district: row.district ?? null,
      eligibility: row.eligibility ?? { summary: 'Eligible Indian citizens' },
      benefits: row.benefits ?? { summary: 'Official financial benefit' },
      application_url: row.application_url ?? 'https://pmkisan.gov.in/',
      application_deadline: row.application_deadline ?? null,
      source_id: row.source_id ?? null,
      verification_status: row.verification_status ?? 'verified',
      status: row.status ?? 'active',
      last_verified_at: row.verification_status === 'pending' ? null : (row.last_verified_at ?? now),
      created_at: row.created_at ?? now,
      updated_at: row.updated_at ?? now,
    });
  }

  client(role: 'anon' | 'curator'): SupabaseClient {
    const store = this;

    const buildQuery = () => {
      const filters: Array<(row: Record<string, any>) => boolean> = [];
      let orderRules: Array<{ col: string; ascending: boolean }> = [];
      let rangeStart = 0;
      let rangeEnd = 9999;
      let wantSingle = false;

      const parseOr = (row: Record<string, any>, expr: string) =>
        expr
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
          .some((clause) => {
            const parts = clause.split('.');
            if (parts.length < 3) return false;
            const col = parts[0];
            const oper = parts[1];
            const rawVal = parts.slice(2).join('.');
            const val = String(row[col] ?? '').toLowerCase();
            if (oper === 'ilike') {
              const p = rawVal.toLowerCase();
              if (p.startsWith('%') && p.endsWith('%')) return val.includes(p.slice(1, -1));
              return val === p;
            }
            if (oper === 'eq') return String(row[col] ?? '') === rawVal;
            return false;
          });

      const execute = async () => {
        let rows = store.rows.filter((r) => {
          const v = String(r.verification_status || '').toLowerCase();
          const st = String(r.status || '').toLowerCase();
          if (v !== 'verified' && v !== 'pending') return false;
          if (!['active', 'expired', 'inactive', 'discontinued'].includes(st)) return false;
          return filters.every((f) => f(r));
        });

        for (const rule of [...orderRules].reverse()) {
          rows.sort((a: any, b: any) => {
            const av = String(a[rule.col] ?? '');
            const bv = String(b[rule.col] ?? '');
            return rule.ascending ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }

        const total = rows.length;
        rows = rows.slice(rangeStart, rangeEnd + 1);
        return { data: wantSingle ? rows[0] || null : rows, error: null, count: total };
      };

      const builder: any = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
          return builder;
        },
        ilike: (col: string, pat: string) => {
          const p = pat.toLowerCase();
          filters.push((r) => {
            const v = String(r[col] ?? '').toLowerCase();
            if (p.startsWith('%') && p.endsWith('%')) return v.includes(p.slice(1, -1));
            return v === p;
          });
          return builder;
        },
        or: (expr: string) => {
          filters.push((r) => parseOr(r, expr));
          return builder;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          orderRules.push({ col, ascending: opts?.ascending ?? true });
          return builder;
        },
        range: (start: number, end: number) => {
          rangeStart = start;
          rangeEnd = end;
          return builder;
        },
        maybeSingle: () => {
          wantSingle = true;
          return execute();
        },
        then: (resolve: any, reject: any) => execute().then(resolve, reject),
      };
      return builder;
    };

    return {
      from: () => buildQuery(),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        store.rpcCalls.push({ fn, args });
        if (role !== 'curator') {
          return { data: null, error: { code: '42501', message: 'Unauthorized: catalog_admin required' } };
        }
        if (fn === 'admin_upsert_catalog_scheme') {
          const existing = store.rows.find((r) => r.id === args.p_id);
          if (existing) {
            if (existing.verification_status === 'verified') {
              return { data: [{ opportunity_id: existing.id, action: 'skipped_verified' }], error: null };
            }
            existing.description = String(args.p_description || existing.description);
            existing.verification_status = 'pending';
            existing.last_verified_at = null;
            return { data: [{ opportunity_id: existing.id, action: 'updated_pending' }], error: null };
          }
          store.rows.push({
            id: String(args.p_id),
            category: String(args.p_category || 'scheme'),
            title: String(args.p_title),
            description: String(args.p_description),
            department: String(args.p_department),
            state_scope: String(args.p_state_scope || 'national'),
            state: String(args.p_state || 'All India'),
            district: null,
            eligibility: args.p_eligibility as Record<string, unknown>,
            benefits: args.p_benefits as Record<string, unknown>,
            application_url: String(args.p_application_url),
            application_deadline: (args.p_application_deadline as string | null) ?? null,
            source_id: null,
            verification_status: 'pending',
            status: String(args.p_status || 'active'),
            last_verified_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          return { data: [{ opportunity_id: args.p_id, action: 'inserted_pending' }], error: null };
        }
        if (fn === 'admin_rollback_import_batch') {
          const ids = (args.p_ids as string[]) || [];
          let inactivated = 0;
          let skippedVerified = 0;
          for (const row of store.rows) {
            if (!ids.includes(row.id)) continue;
            if (row.verification_status === 'verified') {
              skippedVerified++;
            } else if (row.verification_status === 'pending') {
              row.status = 'inactive';
              inactivated++;
            }
          }
          return { data: [{ inactivated_count: inactivated, skipped_verified_count: skippedVerified }], error: null };
        }
        return { data: null, error: { code: 'PGRST202', message: `Unknown RPC ${fn}` } };
      },
    } as unknown as SupabaseClient;
  }
}

test('compliance registry strictly blocks myscheme.gov.in, skips written-permission portals, and never issues HTTP requests to prohibited domains', async () => {
  assert.equal(isScrapingProhibitedHost('https://www.myscheme.gov.in/schemes/pmkisan'), true);
  assert.equal(isScrapingProhibitedHost('https://api.myscheme.in/search'), true);
  assert.equal(isOfficialCatalogUrl('https://sfacindia.com/vca.aspx'), true);
  assert.equal(isOfficialCatalogUrl('https://ncdc.in/index.jsp'), true);
  assert.equal(isOfficialCatalogUrl('https://127.0.0.1/admin'), false);
  assert.equal(isOfficialCatalogUrl('https://random-blog.com/scheme'), false);

  const registry = getDefaultOfficialSourceRegistry({});
  assert.ok(registry.length >= 20);
  const myschemeEntry = registry.find((s) => s.id === 'myscheme-prohibited')!;
  const agriWelfareEntry = registry.find((s) => s.id === 'agriwelfare-portal')!;
  assert.equal(myschemeEntry.enabledForFreeCollection, false);
  assert.equal(agriWelfareEntry.enabledForFreeCollection, false);

  let fetchedUrls: string[] = [];
  const spyFetch: typeof fetch = async (input) => {
    const u = String(input);
    fetchedUrls.push(u);
    if (u.includes('sfacindia.com/robots.txt')) {
      return new Response('User-agent: *\nDisallow: /cgi-bin/\n', { status: 200 });
    }
    if (u.includes('sfacindia.com/sitemap.xml')) {
      return new Response(
        `<urlset><url><loc><![CDATA[https://sfacindia.com/fpo-scheme.aspx]]></loc><lastmod>2026-12-01</lastmod></url></urlset>`,
        { status: 200, headers: { 'content-type': 'application/xml' } },
      );
    }
    if (u.includes('fpo-scheme.aspx')) {
      return new Response(
        `<html><head><title>Equity Grant for FPOs | SFAC</title></head><body><h1>Equity Grant and Credit Guarantee Fund for Farmer Producer Organizations (FPOs)</h1><p>Financial assistance up to Rs 15 lakh equity grant for registered Farmer Producer Organizations across India.</p><p>Eligible: Farmer Producer Organizations registered under Companies Act or Cooperative Societies Act.</p><p>Apply online through the SFAC official portal.</p></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html' } },
      );
    }
    return new Response('', { status: 404 });
  };

  const myschemeProbe = await probeOfficialSourceEntry(myschemeEntry, spyFetch);
  assert.equal(myschemeProbe.lastProbeStatus, 'prohibited');
  const agriProbe = await probeOfficialSourceEntry(agriWelfareEntry, spyFetch);
  assert.equal(agriProbe.lastProbeStatus, 'permission_required');
  // Neither prohibited nor permission_required triggered any network call!
  assert.equal(fetchedUrls.length, 0);

  const batch = await runFreeCatalogAcquisition({
    phase: 'agriculture_first',
    sourceIds: ['myscheme-prohibited', 'dbt-bharat-directory', 'sfac-agri-fpo'],
    maxDocsPerSource: 5,
    fetchImpl: spyFetch,
  });

  assert.equal(
    fetchedUrls.some((u) => u.includes('myscheme') || u.includes('dbtbharat')),
    false,
  );
  assert.equal(batch.manifest.sourcesAccessed.find((s) => s.sourceId === 'myscheme-prohibited')?.status, 'prohibited');
  assert.equal(batch.manifest.sourcesAccessed.find((s) => s.sourceId === 'dbt-bharat-directory')?.status, 'skipped_policy');
  assert.equal(batch.candidates.length, 1);
  assert.equal(batch.candidates[0].subcategory, 'Farmer Producer Organizations (FPOs)');
  assert.equal(batch.candidates[0].verificationStatus, 'pending');
  assert.equal(batch.candidates[0].evidenceStatus, 'complete');
  assert.ok(batch.candidates[0].originalDocumentRef.contentSha256);
});

test('documentExtractor parses CDATA sitemaps, RSS feeds, CSVs, and FlateDecode PDFs cleanly without fabricating missing fields', () => {
  const urls = parseSitemapXmlUrls(
    `<urlset><url><loc><![CDATA[https://sfacindia.com/VentureCapital.aspx]]></loc><lastmod>2026-10-05</lastmod></url></urlset>`,
  );
  assert.deepEqual(urls, [{ url: 'https://sfacindia.com/VentureCapital.aspx', lastmod: '2026-10-05' }]);

  const rssItems = parseRssOrAtomFeedItems(
    `<rss><channel><item><title><![CDATA[PMFBY Kharif Window]]></title><link>https://pib.gov.in/PRID=888</link><description>Crop insurance enrollment notification for farmers.</description><pubDate>2026-11-15</pubDate></item></channel></rss>`,
  );
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0].publicationDate, '2026-11-15');

  const csvRows = parseCsvRecords('title,benefits\n"Sub-Mission on Seeds","50% seed subsidy, certified"');
  assert.equal(csvRows.length, 1);
  assert.equal(csvRows[0].benefits, '50% seed subsidy, certified');

  const pdfBuf = buildMinimalFlatePdf(
    'Sub-Mission on Agricultural Mechanization (SMAM) provides subsidy of 40% to 50% for small and marginal farmers holding valid land records. Apply online through the state department portal.',
  );
  const pdfExtracted = extractSchemeFromPdfBuffer(
    pdfBuf,
    'https://agrimachinery.nic.in/Files/SMAM_2026.pdf',
    'SMAM Operational Guidelines PDF',
  );
  assert.equal(pdfExtracted.title, 'SMAM Operational Guidelines PDF');
  assert.equal(pdfExtracted.mimeType, 'application/pdf');
  assert.match(pdfExtracted.rawText, /Agricultural Mechanization/);
  assert.ok(pdfExtracted.benefits.length >= 1);
  assert.ok(pdfExtracted.eligibility);
  assert.ok(pdfExtracted.applicationProcess.length >= 1);

  // Sparse HTML page leaves missing fields null/empty rather than fabricating
  const thinHtml = extractSchemeFromHtmlDocument(
    '<html><head><title>Notice Board</title></head><body><h1>Ministry Notice</h1><p>Brief bulletin.</p></body></html>',
    'https://www.ncdc.in/notice.html',
  );
  assert.equal(thinHtml.benefits.length, 0);
  assert.equal(thinHtml.eligibility, null);
});

test('HTTP endpoints: /api/opportunities/stats, category/subcategory/beneficiary/discontinued filters, pagination, and controlled batch workflow enforce admin auth & verified-row safety', async () => {
  const tempRoot = path.resolve('data', `.tmp-catalog-batches-${Date.now()}`);
  setCatalogBatchRootForTests(tempRoot);

  const dbStore = new InMemoryCatalogSupabase();
  dbStore.seed({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    title: 'Pradhan Mantri Kisan Samman Nidhi (PM-KISAN)',
    description: 'Annual direct income support of Rs 6,000 for landholding farmer families.',
    department: 'Ministry of Agriculture & Farmers Welfare',
    state_scope: 'national',
    state: 'All India',
    verification_status: 'verified',
    status: 'active',
    eligibility: {
      topical_category: 'Agriculture',
      subcategory: 'Farmer Income Support',
      beneficiary_groups: ['Farmers'],
      summary: 'Small and marginal landholding farmers.',
    },
    application_url: 'https://pmkisan.gov.in/',
  });
  dbStore.seed({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    title: 'Discontinued Old Crop Loan Waiver Scheme',
    description: 'Historical state crop loan waiver programme now discontinued.',
    department: 'Government of Maharashtra',
    state_scope: 'state',
    state: 'Maharashtra',
    verification_status: 'verified',
    status: 'discontinued',
    eligibility: {
      topical_category: 'Agriculture',
      subcategory: 'Agricultural Loans',
      beneficiary_groups: ['Farmers'],
      summary: 'Eligible farmers in Maharashtra.',
    },
    application_url: 'https://mahadbt.maharashtra.gov.in/old-waiver',
  });
  dbStore.seed({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    title: 'National Scholarship Portal Post-Matric Scholarship',
    description: 'Tuition and maintenance allowance for college students.',
    department: 'Ministry of Education',
    state_scope: 'national',
    state: 'All India',
    verification_status: 'pending',
    status: 'active',
    eligibility: {
      topical_category: 'Education',
      beneficiary_groups: ['Students'],
      summary: 'Students from economically weaker sections.',
    },
    application_url: 'https://scholarships.gov.in/',
  });

  const curatorToken = 'curator-supa-jwt-token';
  const app = createApiApp({
    isSupabaseConfiguredFn: () => true,
    createSupabaseClient: (token?: string) =>
      dbStore.client(token === curatorToken ? 'curator' : 'anon'),
    verifyFirebaseTokenFn: async (token: string) => {
      if (token === 'admin-fb-jwt') {
        return { valid: true, uid: 'admin-uid', email: 'rahunlsingh743@gmail.com', emailVerified: true };
      }
      if (token === 'citizen-fb-jwt') {
        return { valid: true, uid: 'cit-uid', email: 'user@example.com', emailVerified: true };
      }
      return { valid: false };
    },
  });

  try {
    await withHttpServer(app, async (baseUrl) => {
      // 1. Aggregated unique stats endpoint
      const statsRes = await fetch(`${baseUrl}/api/opportunities/stats`);
      assert.equal(statsRes.status, 200);
      const statsJson = (await statsRes.json()) as any;
      assert.equal(statsJson.ok, true);
      assert.equal(statsJson.stats.totalSchemes, 3);
      assert.equal(statsJson.stats.verifiedSchemesCount, 2);
      assert.equal(statsJson.stats.pendingSchemesCount, 1);
      assert.equal(statsJson.stats.centralSchemesCount, 2);
      assert.equal(statsJson.stats.stateUtSchemesCount, 1);
      assert.equal(statsJson.stats.centralCount, 2);
      assert.equal(statsJson.stats.stateUtCount, 1);
      assert.equal(statsJson.stats.discontinuedCount, 1);
      assert.equal(statsJson.stats.categoryCounts.Agriculture, 2);
      assert.equal(statsJson.stats.categoryCounts.Education, 1);
      assert.equal(statsJson.stats.agricultureSubcategoryCounts['Farmer Income Support'], 1);
      assert.equal(statsJson.stats.agricultureSubcategoryCounts['Agricultural Loans'], 1);

      // 2. Topical category, Agriculture subcategory, beneficiary group & discontinued filter
      const agriRes = await fetch(
        `${baseUrl}/api/opportunities?category=scheme&topical_category=Agriculture&subcategory=Agricultural+Loans&status=discontinued&beneficiary_group=Farmers`,
      );
      assert.equal(agriRes.status, 200);
      const agriJson = (await agriRes.json()) as any;
      assert.equal(agriJson.totalCount, 1);
      assert.equal(agriJson.opportunities[0].id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
      assert.equal(agriJson.opportunities[0].status, 'discontinued');

      // 3. Pagination metadata
      const pageRes = await fetch(`${baseUrl}/api/opportunities?category=scheme&status=all&limit=2&offset=2`);
      const pageJson = (await pageRes.json()) as any;
      assert.equal(pageJson.totalCount, 3);
      assert.equal(pageJson.page, 2);
      assert.equal(pageJson.totalPages, 2);
      assert.equal(pageJson.opportunities.length, 1);

      // 4. Sources endpoint & auth enforcement on mutations
      const srcRes = await fetch(`${baseUrl}/api/catalog/sources`);
      assert.equal(srcRes.status, 200);
      const srcJson = (await srcRes.json()) as any;
      assert.equal(srcJson.agricultureSubcategories.length, 14);
      assert.equal(srcJson.beneficiaryGroups.length, 10);

      const unauthUpload = await fetch(`${baseUrl}/api/catalog/upload-dataset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceUrl: 'https://data.gov.in/',
          format: 'csv',
          content: 'title,description\nTest,Desc',
        }),
      });
      assert.equal(unauthUpload.status, 401);

      const citizenUpload = await fetch(`${baseUrl}/api/catalog/upload-dataset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'citizen-fb-jwt',
        },
        body: JSON.stringify({
          sourceUrl: 'https://data.gov.in/',
          format: 'csv',
          content: 'title,description\nTest,Desc',
        }),
      });
      assert.equal(citizenUpload.status, 403);

      // 5. Authorized admin uploads a GODL dataset with 1 new scheme + 1 duplicate of PM-KISAN
      const csvDataset = [
        'title,description,benefits,eligibility,application_process,official_source_url,application_url',
        '"PM-KISAN","Duplicate PM-KISAN income support row for farmers","Rs 6000 annual transfer","Landholding farmers","Apply on PM-KISAN portal","https://pmkisan.gov.in/","https://pmkisan.gov.in/"',
        '"Agriculture Infrastructure Fund (AIF)","Provides medium-long term debt financing facility for post-harvest management infrastructure and cold storage chains across India.","3% interest subvention and CGTMSE credit guarantee up to Rs 2 crore","Farmers, FPOs, PACS, Agri-entrepreneurs, and State Agencies.","Apply online via the official Agriculture Infrastructure Fund portal.","https://agriinfra.dac.gov.in/","https://agriinfra.dac.gov.in/"',
      ].join('\n');

      const adminUpload = await fetch(`${baseUrl}/api/catalog/upload-dataset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'admin-fb-jwt',
        },
        body: JSON.stringify({
          sourceName: 'data.gov.in GODL Agriculture Export',
          sourceUrl: 'https://data.gov.in/catalog/central-agriculture-schemes',
          licenseOrTerms: 'GODL India',
          format: 'csv',
          content: csvDataset,
        }),
      });
      assert.equal(adminUpload.status, 201);
      const uploadJson = (await adminUpload.json()) as any;
      const batchId = uploadJson.batch.batchId as string;
      assert.equal(uploadJson.batch.summary.totalCandidates, 2);
      assert.equal(uploadJson.batch.summary.duplicateInCatalogCount, 1);
      assert.equal(uploadJson.batch.summary.uniqueNewCount, 1);
      assert.equal(uploadJson.batch.summary.completeEvidenceCount, 2);

      // Export CSV & JSON check
      const csvExp = await fetch(`${baseUrl}/api/catalog/batches/${batchId}/export?format=csv`);
      assert.equal(csvExp.status, 200);
      assert.match(await csvExp.text(), /Agriculture Infrastructure Fund \(AIF\)/);

      // Import before approval MUST fail
      const prematureImport = await fetch(`${baseUrl}/api/catalog/batches/${batchId}/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'admin-fb-jwt',
        },
        body: JSON.stringify({ dryRun: false, supabaseCuratorToken: curatorToken }),
      });
      assert.equal(prematureImport.status, 400);

      // Dry-run works before approval
      const dryRunRes = await fetch(`${baseUrl}/api/catalog/batches/${batchId}/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'admin-fb-jwt',
        },
        body: JSON.stringify({ dryRun: true }),
      });
      assert.equal(dryRunRes.status, 200);
      const dryRunJson = (await dryRunRes.json()) as any;
      assert.equal(dryRunJson.manifest.importLog.dryRun, true);
      assert.equal(dryRunJson.manifest.importLog.insertedCount, 1);
      assert.equal(dryRunJson.manifest.importLog.skippedDuplicateCount, 1);

      // Approve batch
      const approveRes = await fetch(`${baseUrl}/api/catalog/batches/${batchId}/approve`, {
        method: 'POST',
        headers: { 'X-Firebase-Token': 'admin-fb-jwt' },
      });
      assert.equal(approveRes.status, 200);
      const approveJson = (await approveRes.json()) as any;
      assert.equal(approveJson.manifest.status, 'approved_ready_to_import');

      // Execute controlled import with curator JWT
      const importRes = await fetch(`${baseUrl}/api/catalog/batches/${batchId}/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'admin-fb-jwt',
        },
        body: JSON.stringify({ dryRun: false, supabaseCuratorToken: curatorToken }),
      });
      assert.equal(importRes.status, 200);
      const importJson = (await importRes.json()) as any;
      assert.equal(importJson.manifest.status, 'imported');
      assert.equal(importJson.manifest.importLog.insertedCount, 1);
      assert.equal(importJson.manifest.importLog.insertedOpportunityIds.length, 1);

      const newAifRow = dbStore.rows.find((r) => r.title.includes('Agriculture Infrastructure Fund'));
      assert.ok(newAifRow);
      assert.equal(newAifRow.verification_status, 'pending');
      assert.equal(newAifRow.last_verified_at, null);
      // Verified PM-KISAN untouched
      assert.equal(dbStore.rows.find((r) => r.id === 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')?.verification_status, 'verified');

      // Rollback batch safely marks only newly inserted pending row inactive
      const rollbackRes = await fetch(`${baseUrl}/api/catalog/batches/${batchId}/rollback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Token': 'admin-fb-jwt',
        },
        body: JSON.stringify({ supabaseCuratorToken: curatorToken }),
      });
      assert.equal(rollbackRes.status, 200);
      const rollbackJson = (await rollbackRes.json()) as any;
      assert.equal(rollbackJson.manifest.status, 'rolled_back');
      assert.equal(rollbackJson.manifest.rollbackLog.inactivatedCount, 1);
      assert.equal(newAifRow.status, 'inactive');
    });
  } finally {
    setCatalogBatchRootForTests(undefined);
    if (fs.existsSync(tempRoot)) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
});

test('POSTGRESQL RUNTIME: 20261211_historical_catalog_scalability.sql compiles cleanly in PGlite, rejects discovery_sync on admin RPCs, preserves verified records, supports discontinued read RLS, and aggregates get_catalog_stats()', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN CREATE ROLE postgres SUPERUSER; END IF;
      END
      $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
      LANGUAGE sql STABLE AS $$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim', true), ''),
          NULLIF(current_setting('request.jwt.claims', true), ''),
          '{}'
        )::jsonb;
      $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text
      LANGUAGE sql STABLE AS $$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim.role', true), ''),
          (auth.jwt() ->> 'role'),
          current_user::text
        );
      $$;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$
        SELECT NULLIF(
          COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (auth.jwt() ->> 'sub')),
          ''
        )::uuid;
      $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      GRANT EXECUTE ON FUNCTION auth.jwt(), auth.role(), auth.uid() TO anon, authenticated;

      CREATE TABLE public.sources (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        website_url text,
        source_type text NOT NULL DEFAULT 'rss_feed',
        is_active boolean NOT NULL DEFAULT true,
        last_checked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE public.opportunities (
        id uuid PRIMARY KEY,
        category text NOT NULL,
        title text NOT NULL,
        description text,
        department text,
        state_scope text,
        state text,
        district text,
        eligibility jsonb,
        benefits jsonb,
        application_url text,
        application_deadline date,
        source_id uuid REFERENCES public.sources(id),
        verification_status text NOT NULL DEFAULT 'pending',
        status text NOT NULL DEFAULT 'active',
        last_verified_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const mig1 = fs.readFileSync(path.resolve('supabase/migrations/20261204_discovery_sync_persistence.sql'), 'utf8');
    const mig2 = fs.readFileSync(path.resolve('supabase/migrations/20261210_historical_related_opportunities_read.sql'), 'utf8');
    const mig3 = fs.readFileSync(path.resolve('supabase/migrations/20261211_historical_catalog_scalability.sql'), 'utf8');

    await db.exec(mig1);
    await db.exec(mig2);
    await db.exec(mig3);

    // Check function metadata (owner=postgres, search_path=pg_catalog)
    const procRes = await db.query<{
      proname: string;
      owner: string;
      prosecdef: boolean;
      proconfig: string[];
    }>(`
      SELECT proname, pg_catalog.pg_get_userbyid(proowner) AS owner, prosecdef, proconfig
      FROM pg_catalog.pg_proc
      WHERE pronamespace = 'public'::regnamespace
        AND proname IN ('admin_upsert_catalog_scheme', 'admin_rollback_import_batch', 'get_catalog_stats')
      ORDER BY proname
    `);
    assert.equal(procRes.rows.length, 3);
    for (const fn of procRes.rows) {
      assert.equal(fn.owner, 'postgres');
      assert.deepEqual(fn.proconfig, ['search_path=pg_catalog']);
    }

    const setSession = async (role: 'anon' | 'authenticated', claims?: Record<string, unknown>) => {
      await db.exec(`SET LOCAL ROLE ${role}`);
      if (claims) {
        await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
        await db.query(`SELECT set_config('request.jwt.claim.role', $1, true)`, [String(claims.role ?? role)]);
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [String(claims.sub ?? '')]);
      } else {
        await db.query(`SELECT set_config('request.jwt.claims', '', true)`);
        await db.query(`SELECT set_config('request.jwt.claim.role', '', true)`);
        await db.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
      }
    };

    const verifiedId = '11111111-1111-4111-8111-111111111111';
    await db.exec(`
      INSERT INTO public.opportunities (
        id, category, title, description, department, state_scope, state,
        eligibility, benefits, application_url, verification_status, status, last_verified_at,
        topical_category, subcategory, canonical_slug, official_source_url
      ) VALUES (
        '${verifiedId}', 'scheme', 'PM-KISAN Verified Scheme', 'Verified record.',
        'Ministry of Agriculture', 'national', 'All India',
        '{"summary":"Farmers"}'::jsonb, '{"summary":"Rs 6000"}'::jsonb,
        'https://pmkisan.gov.in/', 'verified', 'active', '2026-12-01T00:00:00Z',
        'Agriculture', 'Farmer Income Support', 'central-pm-kisan', 'https://pmkisan.gov.in/'
      );
    `);

    // 1. discovery_sync & regular citizens MUST be rejected by admin_upsert_catalog_scheme & admin_rollback_import_batch
    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      app_metadata: { role: 'discovery_sync' },
    });
    await assert.rejects(
      () =>
        db.query(
          `SELECT * FROM public.admin_upsert_catalog_scheme(
            '22222222-2222-4222-8222-222222222222'::uuid, 'scheme', 'Unauthorized Insert', 'Desc',
            'Dept', 'national', 'All India', '{}'::jsonb, '{}'::jsonb, 'https://pib.gov.in/1'
          )`,
        ),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    await db.exec('BEGIN');
    await setSession('authenticated', {
      role: 'authenticated',
      sub: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      app_metadata: { role: 'discovery_sync' },
    });
    await assert.rejects(
      () =>
        db.query(`SELECT * FROM public.admin_rollback_import_batch('batch-1', ARRAY['${verifiedId}'::uuid])`),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    // 2. catalog_admin can insert new pending records, cannot mark verified via import RPC, cannot overwrite verified rows, and rollback leaves verified rows active
    const curatorClaims = {
      role: 'authenticated',
      sub: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      app_metadata: { role: 'catalog_admin' },
    };

    const newSchemeId = '33333333-3333-4333-8333-333333333333';
    const discontinuedId = '44444444-4444-4444-8444-444444444444';

    await db.exec('BEGIN');
    await setSession('authenticated', curatorClaims);

    // Reject attempt to inject verification_status='verified'
    await assert.rejects(
      () =>
        db.query(
          `SELECT * FROM public.admin_upsert_catalog_scheme(
            $1::uuid, 'scheme', 'Attempt Auto Verify', 'Desc', 'Ministry', 'national', 'All India',
            '{}'::jsonb, '{}'::jsonb, 'https://sfacindia.com/test', NULL, 'active', 'verified'
          )`,
          [newSchemeId],
        ),
      (err: { code?: string }) => err?.code === '42501',
    );
    await db.exec('ROLLBACK');

    await db.exec('BEGIN');
    await setSession('authenticated', curatorClaims);

    // Valid pending insert succeeds
    const ins = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.admin_upsert_catalog_scheme(
        $1::uuid, 'scheme', 'SFAC Equity Grant Scheme', 'Equity grant for registered FPOs.',
        'SFAC', 'national', 'All India', '{"summary":"FPOs"}'::jsonb, '{"summary":"Rs 15 Lakh"}'::jsonb,
        'https://sfacindia.com/equity-grant', NULL, 'active', 'pending',
        'Agriculture', 'Farmer Producer Organizations (FPOs)', ARRAY['Farmers','Entrepreneurs / MSMEs'],
        'https://sfacindia.com/equity-grant', 'central-sfac-equity-grant', ARRAY['SFAC Equity'], 'batch-agri-1'
      )`,
      [newSchemeId],
    );
    assert.deepEqual(ins.rows[0], { opportunity_id: newSchemeId, action: 'inserted_pending' });

    // Valid discontinued scheme insert succeeds
    const discIns = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.admin_upsert_catalog_scheme(
        $1::uuid, 'scheme', 'Discontinued Crop Subsidy 2018', 'Historical scheme now closed.',
        'Department of Agriculture Kerala', 'state', 'Kerala', '{"summary":"Farmers"}'::jsonb, '{"summary":"Aid"}'::jsonb,
        'https://keralaagriculture.gov.in/old-2018', NULL, 'discontinued', 'pending',
        'Agriculture', 'Agricultural Loans', ARRAY['Farmers'],
        'https://keralaagriculture.gov.in/old-2018', 'kerala-discontinued-crop-2018', ARRAY[]::text[], 'batch-agri-1'
      )`,
      [discontinuedId],
    );
    assert.deepEqual(discIns.rows[0], { opportunity_id: discontinuedId, action: 'inserted_pending' });

    // Verified PM-KISAN row cannot be overwritten by import RPC
    const verSkip = await db.query<{ opportunity_id: string; action: string }>(
      `SELECT * FROM public.admin_upsert_catalog_scheme(
        $1::uuid, 'scheme', 'PM-KISAN Tamper Attempt', 'Overwrite attempt',
        'Ministry of Agriculture', 'national', 'All India', '{}'::jsonb, '{}'::jsonb,
        'https://pmkisan.gov.in/', NULL, 'active', 'pending',
        'Agriculture', 'Farmer Income Support', ARRAY['Farmers'],
        'https://pmkisan.gov.in/', 'central-pm-kisan', ARRAY['PM-KISAN'], 'batch-agri-1'
      )`,
      [verifiedId],
    );
    assert.deepEqual(verSkip.rows[0], { opportunity_id: verifiedId, action: 'skipped_verified' });
    await db.exec('COMMIT');

    // Public anon role sees verified, pending, and discontinued rows + get_catalog_stats()
    await db.exec('BEGIN');
    await setSession('anon');
    const pubSelect = await db.query<{ id: string; status: string }>(
      `SELECT id, status FROM public.opportunities ORDER BY id`,
    );
    assert.equal(pubSelect.rows.length, 3);
    assert.ok(pubSelect.rows.some((r) => r.status === 'discontinued'));

    const stats = await db.query<{
      total_opportunities: string;
      total_schemes: string;
      verified_count: string;
      pending_count: string;
      central_count: string;
      state_ut_count: string;
    }>(`SELECT * FROM public.get_catalog_stats()`);
    assert.equal(Number(stats.rows[0].total_opportunities), 3);
    assert.equal(Number(stats.rows[0].total_schemes), 3);
    assert.equal(Number(stats.rows[0].verified_count), 1);
    assert.equal(Number(stats.rows[0].pending_count), 2);
    assert.equal(Number(stats.rows[0].central_count), 2);
    assert.equal(Number(stats.rows[0].state_ut_count), 1);
    await db.exec('COMMIT');

    // Rollback only marks pending rows from batch inactive, preserving verified rows
    await db.exec('BEGIN');
    await setSession('authenticated', curatorClaims);
    const rb = await db.query<{ inactivated_count: number; skipped_verified_count: number }>(
      `SELECT * FROM public.admin_rollback_import_batch('batch-agri-1', $1::uuid[])`,
      [[verifiedId, newSchemeId, discontinuedId]],
    );
    assert.equal(rb.rows[0].inactivated_count, 2);
    assert.equal(rb.rows[0].skipped_verified_count, 1);
    await db.exec('COMMIT');

    const postRows = await db.query<{ id: string; status: string; verification_status: string }>(
      `SELECT id, status, verification_status FROM public.opportunities ORDER BY id`,
    );
    assert.equal(postRows.rows.find((r) => r.id === verifiedId)?.status, 'active');
    assert.equal(postRows.rows.find((r) => r.id === newSchemeId)?.status, 'inactive');
  } finally {
    await db.close();
  }
});

test('Phase 2 & 3: source registry includes NDAP & complete metadata, respects robots.txt Disallow: /, and classifies all 14 categories & 8 record types while filtering non-scheme announcements', async () => {
  const registry = getDefaultOfficialSourceRegistry({});
  assert.ok(registry.some((s) => s.id === 'ndap-niti-aayog' && s.baseUrl.includes('ndap.niti.gov.in')));
  assert.ok(registry.some((s) => s.id === 'wcd-ministry'));
  assert.ok(registry.some((s) => s.id === 'depwd-disability-dept'));
  assert.ok(registry.some((s) => s.id === 'minority-affairs-ministry'));

  for (const src of registry) {
    assert.ok(src.departmentOrMinistry.length >= 3, `${src.id} missing departmentOrMinistry`);
    assert.ok(['directory', 'dataset', 'pdf', 'api', 'rss', 'portal'].includes(src.sourceType));
    assert.ok(src.accessMethod.length >= 3, `${src.id} missing accessMethod`);
    assert.ok(src.importPermissionStatus.length >= 3, `${src.id} missing importPermissionStatus`);
  }

  // robots.txt Disallow: / check blocks crawling politely
  assert.equal(parseRobotsTxtBlocksRootOrPath('User-agent: *\nDisallow: /\n', '/schemes'), true);
  assert.equal(parseRobotsTxtBlocksRootOrPath('User-agent: *\nDisallow: /cgi-bin/\nAllow: /\n', '/schemes'), false);

  const wcdEntry = registry.find((s) => s.id === 'wcd-ministry')!;
  const robotsProbe = await probeOfficialSourceEntry(wcdEntry, async () => {
    return new Response('User-agent: *\nDisallow: /\n', { status: 200 });
  });
  assert.equal(robotsProbe.lastProbeStatus, 'permission_required');
  assert.equal(robotsProbe.enabledForFreeCollection, false);

  // Record type & 14 historical category classification checks
  assert.equal(HISTORICAL_SCHEME_CATEGORIES.length, 14);
  assert.equal(CATALOG_RECORD_TYPES.length, 8);

  const schemeCls = classifyCatalogRecordType({
    title: 'Post-Matric Scholarship Scheme for SC Students',
    description: 'Provides annual tuition allowance and maintenance grant for students.',
  });
  assert.equal(schemeCls.recordType, 'Scheme');
  assert.equal(schemeCls.isCitizenBenefitOpportunity, true);
  assert.equal(
    classifyHistoricalSchemeCategory('Post-Matric Scholarship Scheme for SC Students', 'Education'),
    'SC/ST/OBC Welfare',
  );

  const missionCls = classifyCatalogRecordType({
    title: 'National Livestock Mission (NLM) Assistance',
    description: 'Subsidy assistance for rural poultry and livestock farmers.',
  });
  assert.equal(missionCls.recordType, 'Mission');
  assert.equal(missionCls.isCitizenBenefitOpportunity, true);

  const pressNoticeCls = classifyCatalogRecordType({
    title: 'MoU signed between Ministry of Agriculture and foreign delegation at bilateral talks',
    description: 'Delegates discussed bilateral agricultural cooperation and future summits.',
  });
  assert.equal(pressNoticeCls.recordType, 'Announcement');
  assert.equal(pressNoticeCls.isCitizenBenefitOpportunity, false);

  // RSS collection filters non-scheme announcements into nonSchemeAnnouncementCount while retaining genuine schemes
  const batch = await runFreeCatalogAcquisition({
    phase: 'multi_sector',
    sourceIds: ['pib-national-rss'],
    maxDocsPerSource: 5,
    fetchImpl: async (input) => {
      const u = String(input);
      if (u.includes('ModId=6&Lang=1&Reg=3')) {
        return new Response(
          `<rss><channel>
            <item>
              <title><![CDATA[MoU signed during bilateral summit on agricultural research]]></title>
              <link>https://pib.gov.in/PressReleasePage.aspx?PRID=101</link>
              <description>Bilateral talks held with foreign delegation regarding agricultural scheme exchange and policy dialogue.</description>
              <pubDate>2026-12-01</pubDate>
            </item>
            <item>
              <title><![CDATA[Pradhan Mantri Matsya Sampada Yojana (PMMSY) Fisheries Subsidy]]></title>
              <link>https://pib.gov.in/PressReleasePage.aspx?PRID=102</link>
              <description>Provides financial subsidy up to 40-60% for inland and marine fisheries infrastructure, cold chain, and fisher welfare across India.</description>
              <pubDate>2026-12-02</pubDate>
            </item>
          </channel></rss>`,
          { status: 200, headers: { 'content-type': 'application/xml' } },
        );
      }
      if (u.includes('pib.gov.in/RssMain')) {
        return new Response('<rss><channel></channel></rss>', {
          status: 200,
          headers: { 'content-type': 'application/xml' },
        });
      }
      return new Response('', { status: 404 });
    },
  });

  assert.equal(batch.candidates.length, 1);
  assert.equal(batch.candidates[0].recordType, 'Scheme');
  assert.equal(batch.candidates[0].historicalCategory, 'Agriculture and Farmers');
  assert.ok((batch.manifest.summary.nonSchemeAnnouncementCount || 0) >= 1);
});

