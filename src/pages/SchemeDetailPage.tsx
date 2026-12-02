import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  ClipboardPlus,
  Flag,
  ChevronDown,
  ChevronUp,
  AlertCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ScamAwarenessBanner } from '../components/ScamAwarenessBanner';
import { fetchOpportunityById, mapOpportunityToScheme } from '../services/opportunitiesService';
import type { Scheme } from '../types';

export const SchemeDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const {
    schemes,
    supabaseSchemes,
    savedSchemeIds,
    toggleSaveScheme,
    checkedDocs,
    toggleDocCheck,
    addApplication,
    applications,
    submitReport,
    user,
  } = useApp();

  const cachedScheme =
    supabaseSchemes.find((s) => s.id === id) || schemes.find((s) => s.id === id) || null;

  const [fetchedScheme, setFetchedScheme] = useState<Scheme | null>(null);
  const [loading, setLoading] = useState<boolean>(!cachedScheme && Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Outdated deadline or link');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [trackerToast, setTrackerToast] = useState(false);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const opp = await fetchOpportunityById(id, signal);
        setFetchedScheme(mapOpportunityToScheme(opp));
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const message =
          err instanceof Error ? err.message : 'Unable to load scheme details.';
        setError(message);
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (cachedScheme || !id) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [cachedScheme, id, loadDetail, reloadNonce]);

  const scheme = cachedScheme || fetchedScheme;

  if (loading && !scheme) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10" aria-busy="true">
        <div className="js-card p-8 animate-pulse space-y-4">
          <div className="h-4 w-48 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
          <div className="h-8 w-3/4 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
          <div className="h-4 w-1/2 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
          <div className="h-20 w-full rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
        </div>
      </main>
    );
  }

  if (error && !scheme) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-16 text-center">
        <div className="js-card p-8 inline-block text-left max-w-lg">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#D94B4B] shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Could not load scheme details
              </h1>
              <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">{error}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="px-4 py-2 rounded-[11px] bg-[#168C83] text-white text-sm font-semibold cursor-pointer"
            >
              Retry
            </button>
            <Link
              to="/schemes"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9]"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Scheme Finder
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!scheme) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Scheme not found</h1>
        <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8]">The requested scheme entry could not be located.</p>
        <Link to="/schemes" className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#168C83] text-white text-sm font-semibold">
          <ArrowLeft className="w-4 h-4" /> Back to Scheme Finder
        </Link>
      </main>
    );
  }

  const isSaved = savedSchemeIds.includes(scheme.id);
  const alreadyTracked = applications.some((a) => a.opportunityId === scheme.id);

  const handleTrackApplication = () => {
    if (!alreadyTracked) {
      addApplication({
        opportunityId: scheme.id,
        opportunityType: 'scheme',
        title: scheme.title,
        departmentOrOrg: scheme.department,
        status: 'Interested',
        applicationDate: new Date().toISOString().slice(0, 10),
        referenceNumber: '',
        notes: 'Added from scheme detail page.',
        followUpDate: scheme.deadline !== 'Ongoing' ? scheme.deadline : '',
      });
    }
    setTrackerToast(true);
    setTimeout(() => setTrackerToast(false), 3000);
  };

  const handleReportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportDetails.trim()) return;
    submitReport({
      targetId: scheme.id,
      targetTitle: scheme.title,
      targetType: 'scheme',
      reason: reportReason,
      details: reportDetails.trim(),
      reporterEmail: user?.email || 'anonymous-citizen@jansathi.demo',
    });
    setReportSent(true);
    setReportDetails('');
  };

  const apiElig = scheme.apiEligibility;
  const hasSecondaryGuides =
    scheme.requiredDocuments.length > 0 || scheme.faqs.length > 0;

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link
        to="/schemes"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-[#F29D38]"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Scheme Finder
      </Link>

      {/* Header Card */}
      <section className="mt-4 js-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
          <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">{scheme.category}</span>
          <span aria-hidden="true">·</span>
          <span>{scheme.level === 'Central' ? 'Central Government' : `${scheme.state} State Scheme`}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-[#21865B] dark:text-[#34D399] font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" /> {scheme.verificationLabel}
          </span>
          {scheme.lastUpdated && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Verified {scheme.lastUpdated}</span>
            </>
          )}
        </div>

        <h1 className="mt-3 font-display text-2xl sm:text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9] leading-tight">
          {scheme.title}
        </h1>
        <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">{scheme.department}</p>
        {scheme.sourceName && (
          <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
            Official Source:{' '}
            {scheme.sourceUrl ? (
              <a
                href={scheme.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline"
              >
                {scheme.sourceName}
              </a>
            ) : (
              <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{scheme.sourceName}</span>
            )}
          </p>
        )}
        <p className="mt-4 text-base text-[#243449] dark:text-[#CBD5E1] leading-relaxed">{scheme.description}</p>

        <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center gap-3">
          <a
            href={scheme.officialWebsite}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold transition-colors"
          >
            Visit Official Portal <ExternalLink className="w-4 h-4" />
          </a>

          <button
            type="button"
            onClick={handleTrackApplication}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <ClipboardPlus className="w-4 h-4" />
            {alreadyTracked ? 'Tracked in My Applications' : 'Track Application'}
          </button>

          <button
            type="button"
            onClick={() => toggleSaveScheme(scheme.id)}
            aria-pressed={isSaved}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] border text-sm font-semibold transition-colors cursor-pointer ${
              isSaved
                ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7]'
                : 'border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#F1F5F9] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            {isSaved ? 'Saved' : 'Save Scheme'}
          </button>

          <button
            type="button"
            onClick={() => {
              setReportOpen((o) => !o);
              setReportSent(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#66758A] hover:text-[#D99527] dark:text-[#AAB8C8] cursor-pointer ml-auto"
          >
            <Flag className="w-3.5 h-3.5" /> Report outdated info
          </button>
        </div>

        {trackerToast && (
          <div role="status" className="mt-4 p-3 rounded-[11px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#21865B]/30 text-xs text-[#21865B] dark:text-[#34D399] flex items-center justify-between">
            <span className="font-medium">Added to your Application Tracker.</span>
            <button type="button" onClick={() => navigate('/applications')} className="font-bold underline cursor-pointer">
              Open Tracker
            </button>
          </div>
        )}

        {reportOpen && (
          <form onSubmit={handleReportSubmit} className="mt-5 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-3">
            <h2 className="font-display text-sm font-bold text-[#15345B] dark:text-[#F1F5F9]">Flag Outdated Information</h2>
            {reportSent ? (
              <p className="text-xs text-[#21865B] dark:text-[#34D399] font-medium">
                Thank you. Your report has been queued for review in the Admin Moderation Console.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    aria-label="Report reason"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    <option value="Outdated deadline or link">Outdated deadline or link</option>
                    <option value="Changed eligibility criteria">Changed eligibility criteria</option>
                    <option value="Incorrect document requirement">Incorrect document requirement</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Briefly explain what needs updating..."
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-[11px] bg-[#15345B] hover:bg-[#204A78] text-white text-xs font-semibold cursor-pointer">
                  Submit Report
                </button>
              </>
            )}
          </form>
        )}
      </section>

      {/* Main Details Grid */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`${hasSecondaryGuides ? 'lg:col-span-7' : 'lg:col-span-8'} space-y-6`}>
          <section className="js-card p-6">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Benefits & Financial Assistance</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-[#243449] dark:text-[#CBD5E1] list-disc pl-5">
              {scheme.benefits.map((b) => (
                <li key={b} className="leading-relaxed">{b}</li>
              ))}
            </ul>
          </section>

          <section className="js-card p-6">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Eligibility Overview</h2>
            <p className="mt-2.5 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">{scheme.eligibilitySummary}</p>

            {apiElig?.educationRequirement && (
              <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F]">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                  Education Requirement
                </h3>
                <p className="mt-1 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">
                  {apiElig.educationRequirement}
                </p>
              </div>
            )}

            {apiElig?.criteria && apiElig.criteria.length > 0 && (
              <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F]">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                  Key Eligibility Criteria
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-[#243449] dark:text-[#CBD5E1] list-disc pl-5">
                  {apiElig.criteria.map((c) => (
                    <li key={c} className="leading-relaxed">{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {apiElig?.exclusions && apiElig.exclusions.length > 0 && (
              <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F]">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                  Exclusions
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-[#243449] dark:text-[#CBD5E1] list-disc pl-5">
                  {apiElig.exclusions.map((ex) => (
                    <li key={ex} className="leading-relaxed">{ex}</li>
                  ))}
                </ul>
              </div>
            )}

            {apiElig?.reservation && (
              <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F]">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                  Reservation Policy
                </h3>
                <p className="mt-1 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">
                  {apiElig.reservation}
                </p>
              </div>
            )}

            {apiElig?.renewalCriteria && (
              <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F]">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                  Renewal Criteria
                </h3>
                <p className="mt-1 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">
                  {apiElig.renewalCriteria}
                </p>
              </div>
            )}

            <dl className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] grid grid-cols-2 gap-4 text-xs">
              {(scheme.eligibilityRules.minAge !== undefined || scheme.eligibilityRules.maxAge !== undefined) && (
                <div>
                  <dt className="text-[#66758A] dark:text-[#AAB8C8]">Indicative Age Range</dt>
                  <dd className="font-semibold text-[#15345B] dark:text-[#F1F5F9] mt-0.5 tabular-nums">
                    {scheme.eligibilityRules.minAge ?? 0} – {scheme.eligibilityRules.maxAge ?? 'No cap'} years
                  </dd>
                </div>
              )}
              {scheme.eligibilityRules.maxIncome !== undefined && (
                <div>
                  <dt className="text-[#66758A] dark:text-[#AAB8C8]">Income Ceiling</dt>
                  <dd className="font-semibold text-[#15345B] dark:text-[#F1F5F9] mt-0.5 tabular-nums">
                    Up to ₹{scheme.eligibilityRules.maxIncome.toLocaleString('en-IN')}/yr
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Deadline</dt>
                <dd className="font-semibold text-[#D99527] dark:text-[#F29D38] mt-0.5 tabular-nums">{scheme.deadline}</dd>
              </div>
              <div>
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Status</dt>
                <dd className="font-semibold text-[#21865B] dark:text-[#34D399] mt-0.5">{scheme.applicationStatus}</dd>
              </div>
            </dl>
          </section>

          {scheme.applicationSteps.length > 0 && (
            <section className="js-card p-6">
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Step-by-Step Application Guide</h2>
              <ol className="mt-4 space-y-3">
                {scheme.applicationSteps.map((step, idx) => (
                  <li key={step} className="flex items-start gap-3 text-sm text-[#243449] dark:text-[#CBD5E1]">
                    <span className="font-mono text-xs font-bold text-[#168C83] dark:text-[#2CB6A7] mt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className={`${hasSecondaryGuides ? 'lg:col-span-5' : 'lg:col-span-4'} space-y-6`}>
          {scheme.requiredDocuments.length > 0 && (
            <section className="js-card p-6 bg-[#E8F5F2]/40 dark:bg-[#19283B]">
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Required Documents Checklist</h2>
              <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                Tick off items as you gather them. Progress is saved in your browser.
              </p>
              <div className="mt-4 space-y-2.5">
                {scheme.requiredDocuments.map((doc) => {
                  const isChecked = Boolean(checkedDocs[`${scheme.id}::${doc}`]);
                  return (
                    <label
                      key={doc}
                      className="flex items-start gap-3 p-3 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#101B2B] hover:border-[#168C83] cursor-pointer text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleDocCheck(scheme.id, doc)}
                        className="mt-0.5 rounded border-[#E2E8F0] accent-[#168C83]"
                      />
                      <span className={isChecked ? 'line-through text-[#94A3B8]' : 'text-[#243449] dark:text-[#F1F5F9]'}>
                        {doc}
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {scheme.faqs.length > 0 && (
            <section className="js-card p-6">
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Frequently Asked Questions</h2>
              <div className="mt-3 divide-y divide-[#E2E8F0] dark:divide-[#26384F]">
                {scheme.faqs.map((faq, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={faq.question} className="py-3">
                      <button
                        type="button"
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        aria-expanded={isOpen}
                        className="w-full flex items-center justify-between gap-3 text-left text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9] cursor-pointer"
                      >
                        <span>{faq.question}</span>
                        {isOpen ? <ChevronUp className="w-4 h-4 shrink-0 text-[#168C83]" /> : <ChevronDown className="w-4 h-4 shrink-0 text-[#66758A]" />}
                      </button>
                      {isOpen && (
                        <p className="mt-2 text-xs text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">{faq.answer}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <ScamAwarenessBanner compact />
        </div>
      </div>
    </main>
  );
};
