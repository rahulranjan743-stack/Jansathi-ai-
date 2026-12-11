import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  RotateCcw,
  RefreshCw,
  Database,
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Bookmark,
  Globe2,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { JOB_CATEGORIES } from '../data/constants';
import { filterAndSortJobs } from '../utils/filterUtils';
import { JobCard } from '../components/JobCard';
import { ScamAwarenessBanner } from '../components/ScamAwarenessBanner';
import {
  fetchOpportunities,
  isEmploymentPortalOpportunity,
  mapOpportunityToJob,
  mapOpportunityToPortal,
} from '../services/opportunitiesService';
import { subscribeToOpportunitiesRealtime } from '../services/supabaseRealtime';
import type { EmploymentPortal, GovJob } from '../types';

export const JobsPage: React.FC = () => {
  const { savedJobIds, toggleSaveJob } = useApp();
  const [searchParams] = useSearchParams();

  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get('q') || '');
  const [category, setCategory] = useState(searchParams.get('category') || 'All');
  const [level, setLevel] = useState<'All' | 'Central' | 'State'>('All');
  const [qualification, setQualification] = useState('All');
  const [sortBy, setSortBy] = useState<'closingSoon' | 'vacancies' | 'latest'>('closingSoon');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'pending'>('all');

  const [portals, setPortals] = useState<EmploymentPortal[]>([]);
  const [vacancies, setVacancies] = useState<GovJob[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  useEffect(() => {
    const urlCat = searchParams.get('category');
    const urlQ = searchParams.get('q');
    if (urlCat) setCategory(urlCat);
    if (urlQ !== null) {
      setQuery(urlQ);
      setDebouncedQuery(urlQ);
    }
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadJobsAndPortals = useCallback(
    async (signal?: AbortSignal, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const stateScope =
          level === 'Central' ? 'national' : level === 'State' ? 'state' : undefined;

        const payload = await fetchOpportunities(
          {
            category: 'job',
            include_sources: true,
            verification_status: verificationFilter,
            state_scope: stateScope,
            q: debouncedQuery.trim() || undefined,
          },
          signal,
        );

        const nextPortals: EmploymentPortal[] = [];
        const nextVacancies: GovJob[] = [];

        for (const opp of payload.opportunities) {
          if ((opp.category || '').trim().toLowerCase() !== 'job') continue;
          if (isEmploymentPortalOpportunity(opp)) {
            nextPortals.push(mapOpportunityToPortal(opp));
          } else {
            nextVacancies.push(mapOpportunityToJob(opp));
          }
        }

        setPortals(nextPortals);
        setVacancies(nextVacancies);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!options?.silent) {
          const message =
            err instanceof Error
              ? err.message
              : 'Unable to fetch government employment resources right now.';
          setError(message);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [debouncedQuery, level, verificationFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadJobsAndPortals(controller.signal);
    const unsubscribeRealtime = subscribeToOpportunitiesRealtime(() => {
      void loadJobsAndPortals(undefined, { silent: true });
    });
    return () => {
      controller.abort();
      unsubscribeRealtime();
    };
  }, [loadJobsAndPortals, reloadNonce]);

  const filteredPortals = useMemo(() => {
    const q = query.trim().toLowerCase();
    return portals.filter((portal) => {
      if (level !== 'All' && portal.level !== level) return false;
      if (!q) return true;
      const haystack = `${portal.title} ${portal.description} ${portal.department} ${portal.benefitsSummary} ${portal.services.join(' ')} ${portal.sourceName || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [portals, level, query]);

  const filteredJobs = useMemo(
    () => filterAndSortJobs(vacancies, { query, category, level, qualification, sortBy }),
    [vacancies, query, category, level, qualification, sortBy],
  );

  const verifiedFilteredJobs = useMemo(
    () => filteredJobs.filter((j) => j.verifiedSource),
    [filteredJobs],
  );
  const pendingFilteredJobs = useMemo(
    () => filteredJobs.filter((j) => !j.verifiedSource),
    [filteredJobs],
  );

  const verifiedCountTotal =
    portals.filter((p) => p.verifiedSource).length + vacancies.filter((j) => j.verifiedSource).length;
  const pendingCountTotal =
    portals.filter((p) => !p.verifiedSource).length + vacancies.filter((j) => !j.verifiedSource).length;

  const resetFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setCategory('All');
    setLevel('All');
    setQualification('All');
    setSortBy('closingSoon');
    setVerificationFilter('all');
  };

  const hasActiveFilters =
    Boolean(query.trim()) ||
    category !== 'All' ||
    level !== 'All' ||
    qualification !== 'All' ||
    verificationFilter !== 'all';

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Government Job Finder
          </h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Access official government employment exchanges and verified public-sector recruitment announcements.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => setReloadNonce((n) => n + 1)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#15345B] hover:bg-[#204A78] disabled:opacity-60 text-white text-xs font-semibold shrink-0 self-start md:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Loading Feed…' : 'Refresh Listings'}
        </button>
      </div>

      {/* Employment Verification Status Strip & Source Filter */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[#66758A] dark:text-[#AAB8C8]">
          <Database className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" />
          <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">
            {loading && portals.length === 0 && vacancies.length === 0
              ? 'Loading official employment resources…'
              : `${verifiedCountTotal} Verified · ${pendingCountTotal} Auto-discovered (Verification Pending)`}
          </span>
          {loading && (portals.length > 0 || vacancies.length > 0) && (
            <span role="status" className="font-medium text-[#168C83] dark:text-[#2CB6A7]">
              · Updating…
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter jobs by verification status">
          {[
            { id: 'all' as const, label: 'All Sources' },
            { id: 'verified' as const, label: 'Verified Only' },
            { id: 'pending' as const, label: 'Auto-discovered (Pending)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={verificationFilter === tab.id}
              onClick={() => setVerificationFilter(tab.id)}
              className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                verificationFilter === tab.id
                  ? 'bg-[#15345B] text-white'
                  : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="mt-6 js-card p-6 border-[#D94B4B]/40 bg-[#FEF2F2] dark:bg-[#2A161B] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#D94B4B] dark:text-[#F87171] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Could not load employment opportunities
              </h2>
              <p className="mt-1 text-xs text-[#66758A] dark:text-[#CBD5E1]">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="px-4 py-2 rounded-[11px] bg-[#15345B] hover:bg-[#204A78] text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search & Recruitment Filters */}
      <section aria-label="Employment search and filters" className="mt-5 js-card p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="lg:col-span-2">
            <label htmlFor="job-search" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Search Portals & Recruitments
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="job-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search NCS, internships, career counselling, ministries..."
                className="w-full pl-9 pr-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="job-qual" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Qualification
            </label>
            <select
              id="job-qual"
              value={qualification}
              onChange={(e) => setQualification(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">All Qualifications</option>
              <option value="10th">10th Pass</option>
              <option value="12th">12th Pass</option>
              <option value="Diploma">Diploma / ITI</option>
              <option value="Graduate">Graduate</option>
              <option value="Postgraduate">Postgraduate</option>
            </select>
          </div>

          <div>
            <label htmlFor="job-level" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Government Level
            </label>
            <select
              id="job-level"
              value={level}
              onChange={(e) => setLevel(e.target.value as 'All' | 'Central' | 'State')}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">Central & State</option>
              <option value="Central">Central Govt</option>
              <option value="State">State Govt</option>
            </select>
          </div>

          <div>
            <label htmlFor="job-sort" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Sort By
            </label>
            <select
              id="job-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'closingSoon' | 'vacancies' | 'latest')}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="closingSoon">Closing Soonest</option>
              <option value="vacancies">Highest Vacancies</option>
              <option value="latest">Recently Opened</option>
            </select>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-[#66758A] dark:text-[#AAB8C8] tabular-nums">
            Showing <span className="font-bold text-[#15345B] dark:text-[#F1F5F9]">{filteredPortals.length}</span> official portal{filteredPortals.length === 1 ? '' : 's'} and{' '}
            <span className="font-bold text-[#15345B] dark:text-[#F1F5F9]">{filteredJobs.length}</span> individual recruitment listing{filteredJobs.length === 1 ? '' : 's'}
          </p>
          <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1.5 text-[#168C83] dark:text-[#2CB6A7] font-semibold hover:underline cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" /> Reset filters
          </button>
        </div>
      </section>

      {/* Loading Skeleton */}
      {loading && portals.length === 0 && vacancies.length === 0 ? (
        <div
          aria-busy="true"
          aria-label="Loading official employment portals and jobs"
          className="mt-6 space-y-5"
        >
          <div className="js-card p-6 animate-pulse space-y-3">
            <div className="h-4 w-48 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
            <div className="h-6 w-2/3 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
            <div className="h-14 w-full rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
          </div>
        </div>
      ) : (
        <>
          {/* Dedicated Official Employment Portals Section */}
          {filteredPortals.length > 0 && (
            <section aria-labelledby="official-portals-heading" className="mt-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-4">
                <div>
                  <h2
                    id="official-portals-heading"
                    className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2"
                  >
                    <Globe2 className="w-5 h-5 text-[#168C83] dark:text-[#2CB6A7]" aria-hidden="true" />
                    Official Employment Portals
                  </h2>
                  <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                    Authoritative government career platforms where you can register free of charge and browse current public and private openings directly.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5">
                {filteredPortals.map((portal) => {
                  const isSaved = savedJobIds.includes(portal.id);
                  return (
                    <article
                      key={portal.id}
                      className="js-card p-6 border-l-4 border-l-[#168C83] transition-colors hover:border-[#168C83] dark:hover:border-[#2CB6A7]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                          <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">
                            Official Employment Portal
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{portal.level === 'Central' ? 'Central Govt' : portal.state}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              portal.verifiedSource
                                ? 'text-[#21865B] dark:text-[#34D399]'
                                : 'text-[#B45309] dark:text-[#FBBF24] bg-[#FEF3C7]/70 dark:bg-[#451A03]/50 border border-[#F59E0B]/40 px-2 py-0.5 rounded-[7px]'
                            }`}
                          >
                            {portal.verifiedSource ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {portal.verificationLabel === 'Pending Verification'
                              ? 'Auto-discovered — Verification Pending'
                              : portal.verificationLabel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSaveJob(portal.id)}
                          aria-label={isSaved ? `Remove bookmark for ${portal.title}` : `Bookmark ${portal.title}`}
                          aria-pressed={isSaved}
                          className={`p-2 rounded-[10px] border transition-colors shrink-0 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer ${
                            isSaved
                              ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7] dark:border-[#2CB6A7]'
                              : 'border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-white hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]'
                          }`}
                        >
                          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
                        </button>
                      </div>

                      <h3 className="mt-2.5 font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] leading-snug">
                        <Link to={`/jobs/${portal.id}`} className="hover:text-[#168C83] dark:hover:text-[#2CB6A7] transition-colors">
                          {portal.title}
                        </Link>
                      </h3>
                      <p className="mt-1 text-xs font-medium text-[#66758A] dark:text-[#AAB8C8]">
                        {portal.department}
                      </p>

                      <p className="mt-3 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed">
                        {portal.description}
                      </p>

                      <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <h4 className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Available Services</h4>
                          {portal.benefitsSummary && (
                            <p className="mt-1 text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                              {portal.benefitsSummary}
                            </p>
                          )}
                          {portal.services.length > 0 && (
                            <ul className="mt-2 space-y-1.5 text-[#243449] dark:text-[#CBD5E1] list-disc pl-4">
                              {portal.services.map((service) => (
                                <li key={service} className="leading-relaxed">{service}</li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="space-y-2.5">
                          <div>
                            <h4 className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Eligibility & Access</h4>
                            <p className="mt-1 text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                              {portal.eligibilitySummary}
                            </p>
                          </div>
                          {typeof portal.registrationFeeInr === 'number' && (
                            <div>
                              <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Registration Fee: </span>
                              <span className="font-semibold text-[#21865B] dark:text-[#34D399]">
                                {portal.registrationFeeInr === 0
                                  ? 'Free (₹0)'
                                  : `₹${portal.registrationFeeInr.toLocaleString('en-IN')}`}
                              </span>
                            </div>
                          )}
                          {(portal.sourceUrl || portal.sourceName || portal.applicationUrl !== '#') && (
                            <div>
                              <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Official Source: </span>
                              {portal.sourceUrl || portal.applicationUrl !== '#' ? (
                                <a
                                  href={portal.sourceUrl || portal.applicationUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[#168C83] dark:text-[#2CB6A7] font-medium hover:underline break-all"
                                >
                                  {portal.sourceName || portal.sourceUrl || portal.applicationUrl}
                                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </a>
                              ) : (
                                <span className="text-[#66758A] dark:text-[#AAB8C8]">{portal.sourceName}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
                          Portal services · Ongoing registration
                        </span>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Link
                            to={`/jobs/${portal.id}`}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:border-[#168C83]"
                          >
                            Portal Details <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </Link>
                          <a
                            href={portal.applicationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold transition-colors"
                          >
                            Visit Official Portal <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Individual Recruitment Listings Section (ready for verified vacancy notifications) */}
          <section aria-labelledby="recruitment-listings-heading" className="mt-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-3">
              <div>
                <h2 id="recruitment-listings-heading" className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  Individual Recruitment Notifications
                </h2>
                <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                  Direct exam and post notifications across Central and State recruiting bodies when verified openings are published.
                </p>
              </div>
            </div>

            {/* Category tabs for individual recruitments */}
            <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-2" role="group" aria-label="Job categories">
              <button
                type="button"
                onClick={() => setCategory('All')}
                className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  category === 'All'
                    ? 'bg-[#15345B] text-white'
                    : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
                }`}
              >
                All Sectors
              </button>
              {JOB_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    category === cat
                      ? 'bg-[#15345B] text-white'
                      : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {!error && filteredJobs.length === 0 ? (
              <div className="mt-5 js-card p-8 text-center">
                <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  {vacancies.length === 0
                    ? 'No matching recruitment notifications found'
                    : 'No matching individual recruitments'}
                </h3>
                <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8] max-w-xl mx-auto">
                  {vacancies.length === 0
                    ? 'Switch Verification Source to All Sources or browse verified openings through the Official Employment Portals listed above.'
                    : 'Adjust your search keywords, sector, qualification, or verification filter.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-4 px-5 py-2.5 rounded-[11px] bg-[#F29D38] text-[#15345B] text-sm font-bold cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-6 space-y-8">
                {verifiedFilteredJobs.length > 0 && (
                  <div>
                    <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2 mb-4">
                      <CheckCircle2 className="w-4 h-4 text-[#21865B] dark:text-[#34D399]" aria-hidden="true" />
                      Verified Recruitment Listings ({verifiedFilteredJobs.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {verifiedFilteredJobs.map((job) => (
                        <JobCard key={job.id} job={job} />
                      ))}
                    </div>
                  </div>
                )}

                {pendingFilteredJobs.length > 0 && (
                  <div>
                    <div className="mb-4">
                      <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
                        Auto-discovered — Verification Pending ({pendingFilteredJobs.length})
                      </h3>
                      <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                        Automatically published from official Indian government feeds (.gov.in / .nic.in). Original notice links are attached while independent verification is pending.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {pendingFilteredJobs.map((job) => (
                        <JobCard key={job.id} job={job} />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}

      <div className="mt-10">
        <ScamAwarenessBanner />
      </div>
    </main>
  );
};
