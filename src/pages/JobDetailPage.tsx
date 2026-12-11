import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ClipboardPlus,
  ExternalLink,
  Flag,
  AlertCircle,
  Clock,
  Globe2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ScamAwarenessBanner } from '../components/ScamAwarenessBanner';
import {
  fetchOpportunityById,
  isEmploymentPortalOpportunity,
  mapOpportunityToJob,
  mapOpportunityToPortal,
} from '../services/opportunitiesService';
import type { EmploymentPortal, GovJob } from '../types';

export const JobDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const {
    jobs,
    supabaseJobs,
    supabasePortals,
    savedJobIds,
    toggleSaveJob,
    addApplication,
    applications,
    submitReport,
    user,
  } = useApp();

  const cachedPortal = supabasePortals.find((p) => p.id === id) || null;
  const cachedJob = supabaseJobs.find((j) => j.id === id) || jobs.find((j) => j.id === id) || null;

  const [fetchedPortal, setFetchedPortal] = useState<EmploymentPortal | null>(null);
  const [fetchedJob, setFetchedJob] = useState<GovJob | null>(null);
  const [loading, setLoading] = useState<boolean>(!cachedPortal && !cachedJob && Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [trackedNotice, setTrackedNotice] = useState(false);
  const [reportDetails, setReportDetails] = useState('');
  const [showReport, setShowReport] = useState(false);
  const [reportSent, setReportSent] = useState(false);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const opp = await fetchOpportunityById(id, signal);
        if (isEmploymentPortalOpportunity(opp)) {
          setFetchedPortal(mapOpportunityToPortal(opp));
          setFetchedJob(null);
        } else {
          setFetchedJob(mapOpportunityToJob(opp));
          setFetchedPortal(null);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const message =
          err instanceof Error ? err.message : 'Unable to load opportunity details.';
        setError(message);
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (cachedPortal || cachedJob || !id) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [cachedPortal, cachedJob, id, loadDetail, reloadNonce]);

  const portal = cachedPortal || fetchedPortal;
  const job = portal ? null : cachedJob || fetchedJob;

  if (loading && !portal && !job) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10" aria-busy="true">
        <div className="js-card p-8 animate-pulse space-y-4">
          <div className="h-4 w-48 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
          <div className="h-8 w-3/4 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
          <div className="h-16 w-full rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
        </div>
      </main>
    );
  }

  if (error && !portal && !job) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-16 text-center">
        <div className="js-card p-8 inline-block text-left max-w-lg">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#D94B4B] shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Could not load employment details
              </h1>
              <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">{error}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="px-4 py-2 rounded-[11px] bg-[#15345B] text-white text-sm font-semibold cursor-pointer"
            >
              Retry
            </button>
            <Link
              to="/jobs"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9]"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Government Jobs
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (portal) {
    const isSaved = savedJobIds.includes(portal.id);
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <Link to="/jobs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-[#F29D38]">
          <ArrowLeft className="w-4 h-4" /> Back to Government Jobs
        </Link>

        <section className="mt-4 js-card p-6 sm:p-8 border-l-4 border-l-[#168C83]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span className="inline-flex items-center gap-1 font-semibold text-[#168C83] dark:text-[#2CB6A7]">
              <Globe2 className="w-3.5 h-3.5" aria-hidden="true" />
              Official Employment Portal
            </span>
            <span aria-hidden="true">·</span>
            <span>{portal.level === 'Central' ? 'Central Government' : portal.state}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                portal.verifiedSource
                  ? 'text-[#21865B] dark:text-[#34D399]'
                  : 'text-[#B45309] dark:text-[#FBBF24] bg-[#FEF3C7]/70 dark:bg-[#451A03]/50 border border-[#F59E0B]/40 px-2 py-0.5 rounded-[7px]'
              }`}
            >
              {portal.verifiedSource ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {portal.verificationLabel === 'Pending Verification'
                ? 'Auto-discovered — Verification Pending'
                : portal.verificationLabel}
            </span>
          </div>

          <h1 className="mt-3 font-display text-2xl sm:text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9] leading-tight">
            {portal.title}
          </h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">{portal.department}</p>
          {(portal.sourceUrl || portal.sourceName || portal.applicationUrl !== '#') && (
            <p className="mt-1.5 text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Official Source:{' '}
              {portal.sourceUrl || portal.applicationUrl !== '#' ? (
                <a
                  href={portal.sourceUrl || portal.applicationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline break-all"
                >
                  {portal.sourceName || portal.sourceUrl || portal.applicationUrl}
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{portal.sourceName}</span>
              )}
            </p>
          )}
          {!portal.verifiedSource && (
            <div className="mt-4 p-3.5 rounded-[10px] border border-[#F59E0B]/40 bg-[#FEF3C7]/40 dark:bg-[#451A03]/30 text-xs text-[#92400E] dark:text-[#FDE68A] leading-relaxed">
              <strong>Auto-discovered — Verification Pending:</strong> Published automatically from an official government feed. Verify current services on the original official portal link above.
            </div>
          )}
          <p className="mt-4 text-base text-[#243449] dark:text-[#CBD5E1] leading-relaxed">{portal.description}</p>

          <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center gap-3">
            <a
              href={portal.applicationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold transition-colors"
            >
              Visit Official Portal <ExternalLink className="w-4 h-4" />
            </a>

            <button
              type="button"
              onClick={() => toggleSaveJob(portal.id)}
              aria-pressed={isSaved}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] border text-sm font-semibold cursor-pointer ${
                isSaved
                  ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7]'
                  : 'border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#F1F5F9]'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
              {isSaved ? 'Saved' : 'Save Portal'}
            </button>

            <button
              type="button"
              onClick={() => setShowReport((r) => !r)}
              className="inline-flex items-center gap-1.5 text-xs text-[#66758A] hover:text-[#D99527] ml-auto cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" /> Report outdated info
            </button>
          </div>

          {showReport && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!reportDetails.trim()) return;
                submitReport({
                  targetId: portal.id,
                  targetTitle: portal.title,
                  targetType: 'job',
                  reason: 'Portal link or service info update',
                  details: reportDetails.trim(),
                  reporterEmail: user?.email || 'citizen@jansathi.demo',
                });
                setReportSent(true);
                setReportDetails('');
              }}
              className="mt-5 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-3"
            >
              {reportSent ? (
                <p className="text-xs text-[#21865B] dark:text-[#34D399] font-medium">Reported to Admin Moderation queue. Thank you.</p>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Describe what needs correction..."
                    className="flex-1 px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                  <button type="submit" className="px-4 py-2 rounded-[11px] bg-[#15345B] text-white text-xs font-semibold cursor-pointer">
                    Submit Report
                  </button>
                </div>
              )}
            </form>
          )}
        </section>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 js-card p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Available Portal Services
            </h2>
            {portal.benefitsSummary && (
              <p className="text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">
                {portal.benefitsSummary}
              </p>
            )}
            {portal.services.length > 0 && (
              <ul className="space-y-2.5 text-sm text-[#243449] dark:text-[#CBD5E1] list-disc pl-5">
                {portal.services.map((service) => (
                  <li key={service} className="leading-relaxed">{service}</li>
                ))}
              </ul>
            )}
            {portal.disbursementMode && (
              <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] text-xs text-[#66758A] dark:text-[#AAB8C8]">
                <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Delivery Mode: </span>
                {portal.disbursementMode}
              </div>
            )}
          </section>

          <div className="lg:col-span-5 space-y-6">
            <section className="js-card p-6 space-y-3">
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Eligibility & Registration
              </h2>
              <p className="text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">
                {portal.eligibilitySummary}
              </p>
              {portal.eligibilityCriteria.length > 0 && (
                <ul className="space-y-1.5 text-xs text-[#66758A] dark:text-[#AAB8C8] list-disc pl-4">
                  {portal.eligibilityCriteria.map((criterion) => (
                    <li key={criterion} className="leading-relaxed">{criterion}</li>
                  ))}
                </ul>
              )}
              {typeof portal.registrationFeeInr === 'number' && (
                <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex justify-between text-xs">
                  <span className="text-[#66758A] dark:text-[#AAB8C8]">Registration Fee</span>
                  <span className="font-semibold text-[#21865B] dark:text-[#34D399]">
                    {portal.registrationFeeInr === 0
                      ? 'Free (₹0)'
                      : `₹${portal.registrationFeeInr.toLocaleString('en-IN')}`}
                  </span>
                </div>
              )}
            </section>

            <ScamAwarenessBanner compact />
          </div>
        </div>
      </main>
    );
  }

  if (!job) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Recruitment not found</h1>
        <Link to="/jobs" className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#15345B] text-white text-sm font-semibold">
          <ArrowLeft className="w-4 h-4" /> Back to Government Jobs
        </Link>
      </main>
    );
  }

  const isSaved = savedJobIds.includes(job.id);
  const alreadyTracked = applications.some((a) => a.opportunityId === job.id);

  const handleTrack = () => {
    if (!alreadyTracked) {
      addApplication({
        opportunityId: job.id,
        opportunityType: 'job',
        title: job.title,
        departmentOrOrg: job.organization,
        status: 'Interested',
        applicationDate: new Date().toISOString().slice(0, 10),
        referenceNumber: '',
        notes: `Closing date: ${job.closingDate}`,
        followUpDate: job.closingDate !== 'Ongoing' ? job.closingDate : '',
      });
    }
    setTrackedNotice(true);
    setTimeout(() => setTrackedNotice(false), 3000);
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link to="/jobs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-[#F29D38]">
        <ArrowLeft className="w-4 h-4" /> Back to Government Jobs
      </Link>

      <section className="mt-4 js-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#66758A] dark:text-[#AAB8C8]">
          <span className="font-semibold text-[#356AC3] dark:text-[#60A5FA]">{job.category}</span>
          <span aria-hidden="true">·</span>
          <span>{job.level === 'Central' ? 'Central Recruitment' : `${job.state} Recruitment`}</span>
          <span aria-hidden="true">·</span>
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              job.verifiedSource
                ? 'text-[#21865B] dark:text-[#34D399]'
                : 'text-[#B45309] dark:text-[#FBBF24] bg-[#FEF3C7]/70 dark:bg-[#451A03]/50 border border-[#F59E0B]/40 px-2 py-0.5 rounded-[7px]'
            }`}
          >
            {job.verifiedSource ? (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {job.verificationLabel === 'Pending Verification'
              ? 'Auto-discovered — Verification Pending'
              : job.verificationLabel}
          </span>
          {job.lastUpdated && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {job.verifiedSource ? 'Verified' : 'Discovered'} {job.lastUpdated}
              </span>
            </>
          )}
        </div>

        <h1 className="mt-3 font-display text-2xl sm:text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9] leading-tight">
          {job.title}
        </h1>
        <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">{job.organization}</p>
        {(job.sourceUrl || job.sourceName || job.officialNotificationUrl !== '#') && (
          <p className="mt-1.5 text-xs text-[#66758A] dark:text-[#AAB8C8]">
            Official Source:{' '}
            <a
              href={job.sourceUrl || job.officialNotificationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline break-all"
            >
              {job.sourceName || job.sourceUrl || job.officialNotificationUrl}
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          </p>
        )}
        {!job.verifiedSource && (
          <div className="mt-4 p-3.5 rounded-[10px] border border-[#F59E0B]/40 bg-[#FEF3C7]/40 dark:bg-[#451A03]/30 text-xs text-[#92400E] dark:text-[#FDE68A] leading-relaxed">
            <strong>Auto-discovered — Verification Pending:</strong> This recruitment update was automatically published from an official government source feed. Confirm closing dates and vacancy details on the original official notice before applying.
          </div>
        )}
        <p className="mt-4 text-base text-[#243449] dark:text-[#CBD5E1] leading-relaxed">{job.description}</p>

        <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center gap-3">
          <a
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold transition-colors"
          >
            Apply on Official Portal <ExternalLink className="w-4 h-4" />
          </a>

          <a
            href={job.officialNotificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]"
          >
            Official Notification <ExternalLink className="w-4 h-4" />
          </a>

          <button
            type="button"
            onClick={handleTrack}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold cursor-pointer"
          >
            <ClipboardPlus className="w-4 h-4" />
            {alreadyTracked ? 'Tracked in My Applications' : 'Track Application'}
          </button>

          <button
            type="button"
            onClick={() => toggleSaveJob(job.id)}
            aria-pressed={isSaved}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] border text-sm font-semibold cursor-pointer ${
              isSaved
                ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7]'
                : 'border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#F1F5F9]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            {isSaved ? 'Saved' : 'Save Job'}
          </button>

          <button
            type="button"
            onClick={() => setShowReport((r) => !r)}
            className="inline-flex items-center gap-1.5 text-xs text-[#66758A] hover:text-[#D99527] ml-auto cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" /> Report outdated info
          </button>
        </div>

        {trackedNotice && (
          <div role="status" className="mt-4 p-3 rounded-[11px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#21865B]/30 text-xs text-[#21865B] dark:text-[#34D399] flex items-center justify-between">
            <span>Recruitment added to your Application Tracker.</span>
            <button type="button" onClick={() => navigate('/applications')} className="font-bold underline cursor-pointer">
              View Tracker
            </button>
          </div>
        )}

        {showReport && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reportDetails.trim()) return;
              submitReport({
                targetId: job.id,
                targetTitle: job.title,
                targetType: 'job',
                reason: 'Recruitment date or vacancy update',
                details: reportDetails.trim(),
                reporterEmail: user?.email || 'citizen@jansathi.demo',
              });
              setReportSent(true);
              setReportDetails('');
            }}
            className="mt-5 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-3"
          >
            {reportSent ? (
              <p className="text-xs text-[#21865B] dark:text-[#34D399] font-medium">Reported to Admin Moderation queue. Thank you.</p>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Describe what needs correction (e.g., closing date extended)..."
                  className="flex-1 px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                />
                <button type="submit" className="px-4 py-2 rounded-[11px] bg-[#15345B] text-white text-xs font-semibold cursor-pointer">
                  Submit Report
                </button>
              </div>
            )}
          </form>
        )}
      </section>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 js-card p-6">
          <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Complete Recruitment Summary</h2>
          <dl className="mt-4 divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-sm">
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Total Vacancies</dt>
              <dd className="font-semibold text-[#15345B] dark:text-[#F1F5F9] tabular-nums text-right">{job.vacancies}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Qualification</dt>
              <dd className="font-medium text-[#243449] dark:text-[#F1F5F9] text-right max-w-md">{job.qualification}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Age Limit</dt>
              <dd className="font-medium text-[#243449] dark:text-[#F1F5F9] text-right tabular-nums">{job.ageLimit}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Salary / Pay Level</dt>
              <dd className="font-medium text-[#243449] dark:text-[#F1F5F9] text-right">{job.salaryInfo}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Opening Date</dt>
              <dd className="font-mono text-[#243449] dark:text-[#F1F5F9] tabular-nums">{job.openingDate}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Closing Date</dt>
              <dd className="font-mono font-semibold text-[#D99527] dark:text-[#F29D38] tabular-nums">{job.closingDate}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Application Fee</dt>
              <dd className="font-medium text-[#243449] dark:text-[#F1F5F9] text-right">{job.applicationFee}</dd>
            </div>
          </dl>
        </section>

        <div className="lg:col-span-5 space-y-6">
          {job.selectionProcess.length > 0 && (
            <section className="js-card p-6">
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Selection Process</h2>
              <ol className="mt-4 space-y-3">
                {job.selectionProcess.map((stage, i) => (
                  <li key={stage} className="flex items-start gap-3 text-sm text-[#243449] dark:text-[#CBD5E1]">
                    <span className="font-mono text-xs font-bold text-[#168C83] dark:text-[#2CB6A7] mt-0.5">0{i + 1}.</span>
                    <span>{stage}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <ScamAwarenessBanner compact />
        </div>
      </div>
    </main>
  );
};
