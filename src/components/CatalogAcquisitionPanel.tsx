import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderGit2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sprout,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  approveCatalogBatchApi,
  fetchCatalogBatchDetail,
  fetchCatalogBatches,
  fetchCatalogSources,
  importCatalogBatchApi,
  probeCatalogSourcesApi,
  rollbackCatalogBatchApi,
  runCatalogAcquisitionApi,
  uploadOfficialDatasetApi,
} from '../services/opportunitiesService';
import type {
  CatalogBatchManifest,
  OfficialSourceRegistryEntry,
  StagedCatalogBatch,
} from '../server/catalog/types';
import { AGRICULTURE_SUBCATEGORIES } from '../utils/agricultureCatalog';

const POLICY_LABELS: Record<OfficialSourceRegistryEntry['accessPolicy'], string> = {
  permitted_rss: 'Permitted Official RSS',
  permitted_sitemap: 'Permitted Sitemap',
  permitted_public_docs: 'Permitted Public Docs/HTML/PDF',
  requires_free_api_key: 'Optional OGD API Key · Manual CSV/JSON Upload',
  requires_written_permission: 'Written Permission / WAF Restricted',
  blocked_scraping_prohibited: 'Blocked (Terms Prohibit Scraping)',
};

export const CatalogAcquisitionPanel: React.FC = () => {
  const { firebaseUser, isVerifiedFirebaseAdmin } = useApp();

  const [sources, setSources] = useState<OfficialSourceRegistryEntry[]>([]);
  const [batches, setBatches] = useState<CatalogBatchManifest[]>([]);
  const [selectedBatchDetail, setSelectedBatchDetail] = useState<StagedCatalogBatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const [uploadSourceName, setUploadSourceName] = useState('Open Government Data (data.gov.in) Export');
  const [uploadSourceUrl, setUploadSourceUrl] = useState('https://data.gov.in/');
  const [uploadLicense, setUploadLicense] = useState('Government Open Data License - India (GODL)');
  const [uploadFormat, setUploadFormat] = useState<'csv' | 'json'>('csv');
  const [uploadScope, setUploadScope] = useState<'Central' | 'State' | 'UT'>('Central');
  const [uploadState, setUploadState] = useState('All India');
  const [uploadContent, setUploadContent] = useState('');
  const [curatorSupaToken, setCuratorSupaToken] = useState('');

  const loadData = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const [srcRes, batchRes] = await Promise.all([
        fetchCatalogSources(signal),
        fetchCatalogBatches(signal),
      ]);
      setSources(srcRes.sources);
      setBatches(batchRes);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to load catalog acquisition data.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, []);

  const getAuthHeaders = async () => {
    const firebaseIdToken = firebaseUser ? await firebaseUser.getIdToken() : undefined;
    return { firebaseIdToken };
  };

  const handleProbeSources = async () => {
    setNotice(null);
    setRunningAction('probe');
    try {
      const auth = await getAuthHeaders();
      const probed = await probeCatalogSourcesApi(auth);
      setSources(probed);
      const accessibleCount = probed.filter((s) => s.lastProbeStatus === 'accessible').length;
      setNotice({
        type: 'info',
        message: `Compliance probe complete across ${probed.length} official sources (${accessibleCount} accessible; prohibited/WAF portals skipped safely).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Source compliance probe failed.',
      });
    } finally {
      setRunningAction(null);
    }
  };

  const handleRunAcquisition = async (phase: 'agriculture_first' | 'multi_sector') => {
    setNotice(null);
    setRunningAction(`acquire-${phase}`);
    try {
      const auth = await getAuthHeaders();
      const manifest = await runCatalogAcquisitionApi(
        { phase, maxDocsPerSource: 10 },
        auth,
      );
      setBatches((prev) => [manifest, ...prev.filter((b) => b.batchId !== manifest.batchId)]);
      const detail = await fetchCatalogBatchDetail(manifest.batchId);
      setSelectedBatchDetail(detail);
      setNotice({
        type: 'success',
        message: `Staged batch ${manifest.batchId}: ${manifest.summary.totalCandidates} extracted (${manifest.summary.completeEvidenceCount} complete evidence, ${manifest.summary.incompleteEvidenceCount} incomplete, ${manifest.summary.duplicateInCatalogCount + manifest.summary.duplicateInBatchCount} duplicates). Export CSV/JSON and review before approving.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Free catalog acquisition failed.',
      });
    } finally {
      setRunningAction(null);
    }
  };

  const handleUploadDataset = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setRunningAction('upload');
    try {
      const auth = await getAuthHeaders();
      const manifest = await uploadOfficialDatasetApi(
        {
          sourceName: uploadSourceName,
          sourceUrl: uploadSourceUrl,
          licenseOrTerms: uploadLicense,
          format: uploadFormat,
          content: uploadContent,
          defaultScope: uploadScope,
          defaultState: uploadScope === 'Central' ? 'All India' : uploadState,
        },
        auth,
      );
      setBatches((prev) => [manifest, ...prev.filter((b) => b.batchId !== manifest.batchId)]);
      const detail = await fetchCatalogBatchDetail(manifest.batchId);
      setSelectedBatchDetail(detail);
      setUploadContent('');
      setNotice({
        type: 'success',
        message: `Staged uploaded GODL dataset into ${manifest.batchId} (${manifest.summary.totalCandidates} rows parsed, ${manifest.summary.uniqueNewCount} unique).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Official dataset upload failed.',
      });
    } finally {
      setRunningAction(null);
    }
  };

  const handleInspectBatch = async (batchId: string) => {
    try {
      const detail = await fetchCatalogBatchDetail(batchId);
      setSelectedBatchDetail(detail);
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to load batch candidates.',
      });
    }
  };

  const handleApproveBatch = async (batchId: string) => {
    setNotice(null);
    setRunningAction(`approve-${batchId}`);
    try {
      const auth = await getAuthHeaders();
      const updated = await approveCatalogBatchApi(batchId, auth);
      setBatches((prev) => prev.map((b) => (b.batchId === batchId ? updated : b)));
      if (selectedBatchDetail?.manifest.batchId === batchId) {
        setSelectedBatchDetail((prev) => (prev ? { ...prev, manifest: updated } : null));
      }
      setNotice({
        type: 'success',
        message: `Batch ${batchId} approved for controlled pending-only Supabase import.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Batch approval failed.',
      });
    } finally {
      setRunningAction(null);
    }
  };

  const handleImportBatch = async (batchId: string, dryRun: boolean) => {
    setNotice(null);
    setRunningAction(`${dryRun ? 'dry' : 'import'}-${batchId}`);
    try {
      const auth = await getAuthHeaders();
      const updated = await importCatalogBatchApi(
        batchId,
        {
          dryRun,
          includeIncomplete: false,
          supabaseCuratorToken: !dryRun && curatorSupaToken.trim() ? curatorSupaToken.trim() : undefined,
        },
        auth,
      );
      if (!dryRun) {
        setBatches((prev) => prev.map((b) => (b.batchId === batchId ? updated : b)));
        if (selectedBatchDetail?.manifest.batchId === batchId) {
          setSelectedBatchDetail((prev) => (prev ? { ...prev, manifest: updated } : null));
        }
      }
      const log = updated.importLog;
      setNotice({
        type: log?.writeBlockedReason ? 'info' : 'success',
        message: dryRun
          ? `Dry-Run ${batchId}: ${log?.insertedCount ?? 0} complete unique scheme(s) eligible for pending import, ${log?.skippedDuplicateCount ?? 0} duplicate(s) skipped, ${log?.rejectedCount ?? 0} incomplete/ineligible held in staging.`
          : log?.writeBlockedReason
            ? `Import paused: ${log.writeBlockedReason}`
            : `Controlled Import ${batchId}: ${log?.insertedCount ?? 0} inserted (verification pending), ${log?.updatedCount ?? 0} updated, ${log?.skippedVerifiedCount ?? 0} verified record(s) untouched.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Controlled import failed.',
      });
    } finally {
      setRunningAction(null);
    }
  };

  const handleRollbackBatch = async (batchId: string) => {
    setNotice(null);
    setRunningAction(`rollback-${batchId}`);
    try {
      const auth = await getAuthHeaders();
      const updated = await rollbackCatalogBatchApi(
        batchId,
        {
          supabaseCuratorToken: curatorSupaToken.trim() ? curatorSupaToken.trim() : undefined,
        },
        auth,
      );
      setBatches((prev) => prev.map((b) => (b.batchId === batchId ? updated : b)));
      if (selectedBatchDetail?.manifest.batchId === batchId) {
        setSelectedBatchDetail((prev) => (prev ? { ...prev, manifest: updated } : null));
      }
      setNotice({
        type: 'info',
        message: `Rolled back batch ${batchId} (${updated.rollbackLog?.inactivatedCount ?? 0} pending record(s) marked inactive; ${updated.rollbackLog?.skippedVerifiedCount ?? 0} verified record(s) protected).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Batch rollback failed.',
      });
    } finally {
      setRunningAction(null);
    }
  };

  return (
    <div className="mt-6 space-y-6">
      {/* Header & Staging Controls */}
      <section className="js-card p-6 border-l-4 border-l-[#168C83] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#168C83] dark:text-[#2CB6A7]">
                <Database className="w-4 h-4" />
                Free Official Catalog Acquisition Pipeline
              </span>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span className="text-[#B45309] dark:text-[#FBBF24]">
                Staging First · Never Scrapes myScheme · Never Auto-Verifies
              </span>
            </div>
            <h2 className="mt-1.5 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Historical Indian Government Schemes Catalog Builder
            </h2>
            <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Collects real schemes strictly from permitted .gov.in/.nic.in RSS feeds, official sitemaps, ministry guidelines (PDF/HTML), and uploaded GODL datasets (data.gov.in). Stages batches for CSV/JSON inspection before curator-approved pending-only import.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={Boolean(runningAction)}
              onClick={() => void handleProbeSources()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:border-[#168C83] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningAction === 'probe' ? 'animate-spin' : ''}`} />
              Probe Compliance ({sources.length})
            </button>
            <button
              type="button"
              disabled={Boolean(runningAction)}
              onClick={() => void handleRunAcquisition('agriculture_first')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#168C83] hover:bg-[#12776f] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <Sprout className="w-3.5 h-3.5" />
              {runningAction === 'acquire-agriculture_first' ? 'Collecting Agriculture…' : 'Stage Agriculture Collection'}
            </button>
            <button
              type="button"
              disabled={Boolean(runningAction)}
              onClick={() => void handleRunAcquisition('multi_sector')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#15345B] hover:bg-[#204A78] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningAction === 'acquire-multi_sector' ? 'Collecting All…' : 'Stage Multi-Sector Collection'}
            </button>
          </div>
        </div>

        {!isVerifiedFirebaseAdmin && (
          <div className="p-3 rounded-[10px] bg-[#F29D38]/10 border border-[#F29D38]/30 text-xs text-[#92400E] dark:text-[#FCD34D]">
            You can inspect official sources, staged batches, and CSV/JSON exports below. Running collection probes, staging datasets, approving batches, and importing require signing in as verified admin (<span className="font-mono">rahunlsingh743@gmail.com</span>).
          </div>
        )}

        {notice && (
          <div
            role="status"
            className={`p-3 rounded-[10px] text-xs font-medium ${
              notice.type === 'error'
                ? 'bg-[#D94B4B]/10 text-[#B42318] dark:text-[#FCA5A5] border border-[#D94B4B]/30'
                : notice.type === 'success'
                  ? 'bg-[#21865B]/10 text-[#166534] dark:text-[#6EE7B7] border border-[#21865B]/30'
                  : 'bg-[#356AC3]/10 text-[#1D4ED8] dark:text-[#93C5FD] border border-[#356AC3]/30'
            }`}
          >
            {notice.message}
          </div>
        )}

        {/* Phase 3: 14 Agriculture Subcategories Target Coverage */}
        <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#26384F]">
          <p className="text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] mb-2">
            Phase 3 Priority Coverage — 14 Agriculture Subcategories
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-[11px]">
            {AGRICULTURE_SUBCATEGORIES.map((sub) => (
              <div
                key={sub}
                className="px-2.5 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#CBD5E1]"
              >
                {sub}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Official Source Registry Table */}
      <section className="js-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Phase 1 — Official Source Compliance Registry ({sources.length})
            </h3>
            <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Covers data.gov.in, IGOD, India.gov.in, PIB RSS, Central Ministries, State/UT Portals, and Department PDFs. Restricted portals are skipped automatically.
            </p>
          </div>
        </div>

        {loading && sources.length === 0 ? (
          <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">Loading official source registry…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8]">
                <tr>
                  <th className="py-2.5 px-3">Official Source</th>
                  <th className="py-2.5 px-3">Scope</th>
                  <th className="py-2.5 px-3">Access Policy &amp; Terms</th>
                  <th className="py-2.5 px-3">Runtime Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#26384F]">
                {sources.map((src) => (
                  <tr key={src.id} className="hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]/40">
                    <td className="py-2.5 px-3">
                      <a
                        href={src.baseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:text-[#168C83] inline-flex items-center gap-1"
                      >
                        {src.name}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <p className="text-[11px] text-[#66758A] dark:text-[#AAB8C8] mt-0.5">{src.licenseOrTerms}</p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[#243449] dark:text-[#CBD5E1]">
                      {src.stateScope} ({src.state})
                    </td>
                    <td className="py-2.5 px-3 text-[#243449] dark:text-[#CBD5E1]">
                      {POLICY_LABELS[src.accessPolicy]}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          src.lastProbeStatus === 'accessible'
                            ? 'text-[#21865B] dark:text-[#34D399]'
                            : src.lastProbeStatus === 'prohibited'
                              ? 'text-[#D94B4B] dark:text-[#F87171]'
                              : 'text-[#B45309] dark:text-[#FBBF24]'
                        }`}
                      >
                        {src.lastProbeStatus === 'accessible' ? (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        {src.lastProbeStatus}
                        {src.lastProbeHttpStatus ? ` (${src.lastProbeHttpStatus})` : ''}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Curator Authorized OGD CSV/JSON Upload Form */}
      <form onSubmit={(e) => void handleUploadDataset(e)} className="js-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[#168C83]" />
          <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Stage Authorized Open Government Dataset (data.gov.in GODL CSV / JSON)
          </h3>
        </div>
        <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
          Upload an official CSV or JSON export downloaded manually from <span className="font-mono">data.gov.in</span> or an official ministry portal. Records are classified, deduplicated against all stored schemes, and staged for review.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <input
            type="text"
            required
            value={uploadSourceName}
            onChange={(e) => setUploadSourceName(e.target.value)}
            placeholder="Official Dataset Source Name"
            aria-label="Dataset Source Name"
            className="px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9]"
          />
          <input
            type="url"
            required
            value={uploadSourceUrl}
            onChange={(e) => setUploadSourceUrl(e.target.value)}
            placeholder="https://data.gov.in/resource/..."
            aria-label="Official Source URL"
            className="px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9]"
          />
          <input
            type="text"
            required
            value={uploadLicense}
            onChange={(e) => setUploadLicense(e.target.value)}
            placeholder="License (e.g., GODL India)"
            aria-label="Dataset License"
            className="px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9]"
          />
          <select
            aria-label="Dataset Format"
            value={uploadFormat}
            onChange={(e) => setUploadFormat(e.target.value === 'json' ? 'json' : 'csv')}
            className="px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9]"
          >
            <option value="csv">CSV Format</option>
            <option value="json">JSON Format</option>
          </select>
          <select
            aria-label="Default Jurisdiction Scope"
            value={uploadScope}
            onChange={(e) => setUploadScope(e.target.value as 'Central' | 'State' | 'UT')}
            className="px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9]"
          >
            <option value="Central">Central Government</option>
            <option value="State">State Government</option>
            <option value="UT">Union Territory</option>
          </select>
          {uploadScope !== 'Central' && (
            <input
              type="text"
              value={uploadState}
              onChange={(e) => setUploadState(e.target.value)}
              placeholder="State / UT Name"
              aria-label="Default State Name"
              className="px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9]"
            />
          )}
        </div>

        <textarea
          rows={4}
          value={uploadContent}
          onChange={(e) => setUploadContent(e.target.value)}
          placeholder="Paste CSV (with title,description,benefits,eligibility,official_source_url,application_url columns) or JSON array here…"
          aria-label="Official Dataset Content"
          className="w-full px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] font-mono text-xs text-[#243449] dark:text-[#F1F5F9]"
        />

        <button
          type="submit"
          disabled={Boolean(runningAction) || !uploadContent.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#F29D38] hover:bg-[#e38d27] disabled:opacity-50 text-[#15345B] text-xs font-bold cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          {runningAction === 'upload' ? 'Staging Dataset…' : 'Stage Dataset for Review'}
        </button>
      </form>

      {/* Staged Batches Queue & Controlled Import */}
      <section className="js-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-[#168C83]" />
              Phase 5 — Staged Acquisition Batches &amp; Controlled Import ({batches.length})
            </h3>
            <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Export CSV/JSON spreadsheets, verify evidence completeness, run Dry-Run deduplication, approve, and import only as verification pending. Existing verified schemes are never overwritten.
            </p>
          </div>
          <div className="sm:w-72">
            <input
              type="password"
              value={curatorSupaToken}
              onChange={(e) => setCuratorSupaToken(e.target.value)}
              placeholder="Optional Curator Supabase JWT (for live DB import)"
              aria-label="Optional Curator Supabase JWT"
              className="w-full px-3 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-xs text-[#243449] dark:text-[#F1F5F9]"
            />
          </div>
        </div>

        {batches.length === 0 ? (
          <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
            No staged catalog batches yet. Click &ldquo;Stage Agriculture Collection&rdquo; above to run a compliant collection pass.
          </p>
        ) : (
          <div className="space-y-3">
            {batches.map((b) => (
              <article
                key={b.batchId}
                className="p-4 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#15345B] dark:text-[#F1F5F9]">{b.batchId}</span>
                      <span className="text-[#66758A] dark:text-[#AAB8C8]">· {b.phase}</span>
                      <span
                        className={`font-semibold ${
                          b.status === 'imported'
                            ? 'text-[#21865B] dark:text-[#34D399]'
                            : b.status === 'approved_ready_to_import'
                              ? 'text-[#356AC3] dark:text-[#60A5FA]'
                              : b.status === 'rolled_back'
                                ? 'text-[#D94B4B] dark:text-[#F87171]'
                                : 'text-[#B45309] dark:text-[#FBBF24]'
                        }`}
                      >
                        · {b.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#66758A] dark:text-[#AAB8C8] font-mono tabular-nums">
                      Total: {b.summary.totalCandidates} · Complete Evidence: {b.summary.completeEvidenceCount} · Incomplete: {b.summary.incompleteEvidenceCount} · Unique: {b.summary.uniqueNewCount} · Duplicates: {b.summary.duplicateInCatalogCount + b.summary.duplicateInBatchCount}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleInspectBatch(b.batchId)}
                      className="px-2.5 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-[#15345B] dark:text-[#F1F5F9] font-semibold hover:border-[#168C83] cursor-pointer"
                    >
                      Inspect
                    </button>
                    <a
                      href={`/api/catalog/batches/${encodeURIComponent(b.batchId)}/export?format=csv`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-[#15345B] dark:text-[#F1F5F9] font-semibold hover:border-[#168C83]"
                    >
                      <Download className="w-3 h-3" /> CSV
                    </a>
                    <a
                      href={`/api/catalog/batches/${encodeURIComponent(b.batchId)}/export?format=json`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-[#15345B] dark:text-[#F1F5F9] font-semibold hover:border-[#168C83]"
                    >
                      <Download className="w-3 h-3" /> JSON
                    </a>
                    <button
                      type="button"
                      disabled={Boolean(runningAction)}
                      onClick={() => void handleImportBatch(b.batchId, true)}
                      className="px-2.5 py-1.5 rounded-[8px] border border-[#356AC3]/40 text-[#356AC3] dark:text-[#60A5FA] font-semibold hover:bg-[#356AC3]/10 cursor-pointer"
                    >
                      Dry-Run
                    </button>
                    {b.status === 'staged_pending_review' && (
                      <button
                        type="button"
                        disabled={Boolean(runningAction)}
                        onClick={() => void handleApproveBatch(b.batchId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#168C83] text-white font-semibold hover:bg-[#12776f] cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Approve
                      </button>
                    )}
                    {b.status === 'approved_ready_to_import' && (
                      <button
                        type="button"
                        disabled={Boolean(runningAction)}
                        onClick={() => void handleImportBatch(b.batchId, false)}
                        className="px-2.5 py-1.5 rounded-[8px] bg-[#15345B] text-white font-semibold hover:bg-[#204A78] cursor-pointer"
                      >
                        Controlled Import
                      </button>
                    )}
                    {b.status === 'imported' && (
                      <button
                        type="button"
                        disabled={Boolean(runningAction)}
                        onClick={() => void handleRollbackBatch(b.batchId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#D94B4B]/40 text-[#D94B4B] dark:text-[#F87171] font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Rollback
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Selected Batch Candidate Inspector */}
        {selectedBatchDetail && (
          <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <h4 className="font-display font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Staged Candidate Preview — {selectedBatchDetail.manifest.batchId} ({selectedBatchDetail.candidates.length} records)
              </h4>
              <button
                type="button"
                onClick={() => setSelectedBatchDetail(null)}
                className="text-[#168C83] dark:text-[#2CB6A7] font-semibold hover:underline cursor-pointer"
              >
                Hide Preview
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8]">
                  <tr>
                    <th className="py-2 px-2">Title &amp; Source</th>
                    <th className="py-2 px-2">Category / Subcategory</th>
                    <th className="py-2 px-2">Scope</th>
                    <th className="py-2 px-2">Evidence</th>
                    <th className="py-2 px-2">Dedup</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#26384F]">
                  {selectedBatchDetail.candidates.slice(0, 30).map((c) => (
                    <tr key={c.candidateId}>
                      <td className="py-2 px-2">
                        <a
                          href={c.officialSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:text-[#168C83]"
                        >
                          {c.title}
                        </a>
                        <p className="text-[#66758A] dark:text-[#AAB8C8]">{c.sourceName}</p>
                      </td>
                      <td className="py-2 px-2 text-[#243449] dark:text-[#CBD5E1]">
                        {c.topicalCategory}
                        {c.subcategory ? ` · ${c.subcategory}` : ''}
                      </td>
                      <td className="py-2 px-2 text-[#243449] dark:text-[#CBD5E1]">
                        {c.stateScope} ({c.state})
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={
                            c.evidenceStatus === 'complete'
                              ? 'font-semibold text-[#21865B] dark:text-[#34D399]'
                              : 'font-semibold text-[#B45309] dark:text-[#FBBF24]'
                          }
                        >
                          {c.evidenceStatus}
                        </span>
                        {c.missingFields.length > 0 && (
                          <span className="block text-[10px] text-[#66758A] dark:text-[#94A3B8]">
                            Missing: {c.missingFields.join(', ')}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={
                            c.duplicateStatus === 'unique'
                              ? 'text-[#168C83] dark:text-[#2CB6A7] font-semibold'
                              : 'text-[#64748B] dark:text-[#94A3B8]'
                          }
                        >
                          {c.duplicateStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
