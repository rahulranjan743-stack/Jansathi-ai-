import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  Scale,
  X,
  RotateCcw,
  FileCheck2,
  RefreshCw,
  Database,
  AlertCircle,
  CheckCircle2,
  Clock,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EDUCATION_LEVELS, INDIAN_STATES, SCHEME_CATEGORIES } from '../data/constants';
import { AGRICULTURE_SUBCATEGORIES, BENEFICIARY_GROUPS } from '../utils/agricultureCatalog';
import { filterSchemes } from '../utils/filterUtils';
import {
  createDefaultKeywordConfig,
  evaluateTextAgainstKeywordConfig,
  type KeywordDiscoveryConfig,
} from '../utils/discoveryKeywords';
import { findRelatedSchemes, selectNewlyDiscoveredSchemes } from '../utils/relatedSchemes';
import { SchemeCard } from '../components/SchemeCard';
import { RelatedSchemesSection } from '../components/RelatedSchemesSection';
import { ScamAwarenessBanner } from '../components/ScamAwarenessBanner';
import {
  fetchDiscoveryKeywordConfig,
  fetchOpportunities,
  fetchOpportunitiesStats,
  fetchOpportunityById,
  fetchRelatedOpportunities,
  mapOpportunityToScheme,
  searchOpportunitiesByKeywords,
  type CatalogStatsSummary,
} from '../services/opportunitiesService';
import { subscribeToOpportunitiesRealtime } from '../services/supabaseRealtime';
import type { RelatedSchemeMatch, Scheme } from '../types';

const CATALOG_PAGE_SIZE = 24;

export const SchemesPage: React.FC = () => {
  const {
    compareIds,
    toggleCompareScheme,
    clearCompare,
    checkedDocs,
    toggleDocCheck,
  } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const relatedToParam = searchParams.get('relatedTo') || '';

  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get('q') || '');
  const [category, setCategory] = useState(searchParams.get('category') || 'All');
  const [subcategory, setSubcategory] = useState('All');
  const [beneficiaryGroup, setBeneficiaryGroup] = useState('All');
  const [state, setState] = useState('All');
  const [level, setLevel] = useState<'All' | 'Central' | 'State'>('All');
  const [ageGroup, setAgeGroup] = useState('All');
  const [education, setEducation] = useState('All');
  const [incomeRange, setIncomeRange] = useState('All');
  const [gender, setGender] = useState('All');
  const [applicationStatus, setApplicationStatus] = useState('All');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'pending'>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [serverTotalCount, setServerTotalCount] = useState<number>(0);
  const [serverTotalPages, setServerTotalPages] = useState<number>(1);
  const [catalogStats, setCatalogStats] = useState<CatalogStatsSummary | null>(null);
  const [keywordConfig, setKeywordConfig] = useState<KeywordDiscoveryConfig>(() =>
    createDefaultKeywordConfig(),
  );
  const [keywordGroup, setKeywordGroup] = useState<string>(
    searchParams.get('keywordGroup') || 'all',
  );
  const [historicalSearchActive, setHistoricalSearchActive] = useState<boolean>(false);

  const [apiSchemes, setApiSchemes] = useState<Scheme[]>([]);
  const [fullCatalogSchemes, setFullCatalogSchemes] = useState<Scheme[]>([]);
  const [explicitTargetScheme, setExplicitTargetScheme] = useState<Scheme | null>(null);
  const [selectedDiscoveredId, setSelectedDiscoveredId] = useState<string>('');
  const [apiRelatedMatches, setApiRelatedMatches] = useState<RelatedSchemeMatch[] | null>(null);
  const [relatedLoading, setRelatedLoading] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showDocChecklist, setShowDocChecklist] = useState(false);
  const relatedSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchOpportunitiesStats(controller.signal)
      .then((stats) => setCatalogStats(stats))
      .catch(() => {
        // Non-blocking stats fallback
      });
    return () => controller.abort();
  }, [reloadNonce]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchDiscoveryKeywordConfig(controller.signal)
      .then((res) => {
        if (res.config) setKeywordConfig(res.config);
      })
      .catch(() => {
        // Keep default keyword config on offline/unauthenticated fallback
      });
    return () => controller.abort();
  }, [reloadNonce]);

  useEffect(() => {
    const urlCat = searchParams.get('category');
    const urlQ = searchParams.get('q');
    const urlGroup = searchParams.get('keywordGroup');
    if (urlCat) setCategory(urlCat);
    if (urlQ !== null) {
      setQuery(urlQ);
      setDebouncedQuery(urlQ);
    }
    if (urlGroup) setKeywordGroup(urlGroup);
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadSchemes = useCallback(
    async (signal?: AbortSignal, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const stateScope =
          level === 'Central' ? 'national' : level === 'State' ? 'state' : undefined;

        const useKeywordSearchEndpoint = keywordGroup !== 'all' || historicalSearchActive;
        const isDefaultCatalogQuery =
          !useKeywordSearchEndpoint &&
          verificationFilter === 'all' &&
          category === 'All' &&
          subcategory === 'All' &&
          beneficiaryGroup === 'All' &&
          state === 'All' &&
          level === 'All' &&
          applicationStatus === 'All' &&
          currentPage === 1 &&
          !debouncedQuery.trim();

        const catalogPromise = isDefaultCatalogQuery
          ? null
          : fetchOpportunities(
              {
                category: 'scheme',
                include_sources: true,
                include_expired: true,
                verification_status: 'all',
                prioritize: true,
                limit: 100,
              },
              signal,
            ).catch(() => null);

        if (useKeywordSearchEndpoint) {
          const [kwPayload, catalogPayload] = await Promise.all([
            searchOpportunitiesByKeywords(
              {
                group_id: keywordGroup !== 'all' ? keywordGroup : undefined,
                q: debouncedQuery.trim() || undefined,
                category: 'scheme',
                verification_status: verificationFilter,
                include_expired: true,
                limit: 100,
              },
              signal,
            ),
            catalogPromise,
          ]);

          const mapped = kwPayload.results.map((item) => {
            const base = mapOpportunityToScheme(item.opportunity);
            return {
              ...base,
              matchedKeywordGroups: item.evaluation.matchedGroupIds,
              matchedKeywords: item.evaluation.matchedKeywords,
              relevanceScore: item.evaluation.relevanceScore,
              priorityScore: item.evaluation.priorityScore,
              priorityTier: item.evaluation.priorityTier,
            };
          });
          setApiSchemes(mapped);
          setServerTotalCount(mapped.length);
          setServerTotalPages(1);

          if (catalogPayload?.opportunities) {
            const fullMapped = catalogPayload.opportunities
              .filter((opp) => (opp.category || '').trim().toLowerCase() === 'scheme')
              .map(mapOpportunityToScheme);
            setFullCatalogSchemes(fullMapped);
          }
          return;
        }

        const serverStatusParam =
          applicationStatus === 'Expired'
            ? 'expired'
            : applicationStatus === 'Inactive'
              ? 'inactive'
              : applicationStatus === 'Discontinued'
                ? 'discontinued'
                : applicationStatus === 'Open' || applicationStatus === 'Closing Soon'
                  ? 'active'
                  : 'all';

        const filteredPromise = fetchOpportunities(
          {
            category: 'scheme',
            topical_category: category !== 'All' ? category : undefined,
            subcategory: category === 'Agriculture' && subcategory !== 'All' ? subcategory : undefined,
            beneficiary_group: beneficiaryGroup !== 'All' ? beneficiaryGroup : undefined,
            include_sources: true,
            include_expired: true,
            status: serverStatusParam,
            verification_status: verificationFilter,
            state: state !== 'All' ? state : undefined,
            state_scope: stateScope,
            include_national: state !== 'All' ? level !== 'State' : undefined,
            q: debouncedQuery.trim() || undefined,
            prioritize: true,
            limit: CATALOG_PAGE_SIZE,
            offset: (currentPage - 1) * CATALOG_PAGE_SIZE,
          },
          signal,
        );

        const [payload, catalogPayload] = await Promise.all([filteredPromise, catalogPromise]);

        const mapped = payload.opportunities
          .filter((opp) => (opp.category || '').trim().toLowerCase() === 'scheme')
          .map(mapOpportunityToScheme);
        setApiSchemes(mapped);
        setServerTotalCount(payload.totalCount ?? payload.count ?? mapped.length);
        setServerTotalPages(payload.totalPages ?? 1);

        if (isDefaultCatalogQuery) {
          setFullCatalogSchemes(mapped);
        } else if (catalogPayload?.opportunities) {
          const fullMapped = catalogPayload.opportunities
            .filter((opp) => (opp.category || '').trim().toLowerCase() === 'scheme')
            .map(mapOpportunityToScheme);
          setFullCatalogSchemes(fullMapped);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!options?.silent) {
          const message =
            err instanceof Error
              ? err.message
              : 'Unable to fetch government schemes right now.';
          setError(message);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [
      applicationStatus,
      beneficiaryGroup,
      category,
      currentPage,
      debouncedQuery,
      historicalSearchActive,
      keywordGroup,
      level,
      state,
      subcategory,
      verificationFilter,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadSchemes(controller.signal);
    const unsubscribeRealtime = subscribeToOpportunitiesRealtime(() => {
      void loadSchemes(undefined, { silent: true });
    });
    return () => {
      controller.abort();
      unsubscribeRealtime();
    };
  }, [loadSchemes, reloadNonce]);

  // If ?relatedTo=<id> is specified, resolve target from fullCatalogSchemes or direct API
  useEffect(() => {
    if (!relatedToParam) {
      setExplicitTargetScheme(null);
      return;
    }
    const existing = fullCatalogSchemes.find((s) => s.id === relatedToParam);
    if (existing) {
      setExplicitTargetScheme(existing);
      return;
    }
    const controller = new AbortController();
    void fetchOpportunityById(relatedToParam, controller.signal)
      .then((opp) => setExplicitTargetScheme(mapOpportunityToScheme(opp)))
      .catch(() => {
        setExplicitTargetScheme(null);
      });
    return () => controller.abort();
  }, [relatedToParam, fullCatalogSchemes]);

  const enrichedApiSchemes = useMemo(
    () =>
      apiSchemes.map((s) => {
        if (typeof s.priorityScore === 'number') return s;
        const evalRes = evaluateTextAgainstKeywordConfig(
          {
            title: s.title,
            description: `${s.description} ${s.department} ${s.eligibilitySummary}`,
            sourceContent: s.benefits.join(' '),
          },
          keywordConfig,
        );
        return {
          ...s,
          matchedKeywordGroups:
            s.matchedKeywordGroups?.length ? s.matchedKeywordGroups : evalRes.matchedGroupIds,
          matchedKeywords:
            s.matchedKeywords?.length ? s.matchedKeywords : evalRes.matchedKeywords,
          relevanceScore: evalRes.relevanceScore,
          priorityScore: evalRes.priorityScore,
          priorityTier: evalRes.priorityTier,
        };
      }),
    [apiSchemes, keywordConfig],
  );

  const filtered = useMemo(
    () =>
      filterSchemes(enrichedApiSchemes, {
        query,
        category,
        subcategory: category === 'Agriculture' ? subcategory : 'All',
        beneficiaryGroup,
        state,
        level,
        ageGroup,
        education,
        incomeRange,
        gender,
        applicationStatus,
      }),
    [
      enrichedApiSchemes,
      query,
      category,
      subcategory,
      beneficiaryGroup,
      state,
      level,
      ageGroup,
      education,
      incomeRange,
      gender,
      applicationStatus,
    ],
  );

  const verifiedFiltered = useMemo(() => {
    const verified = filtered.filter((s) => s.verifiedSource);
    return [...verified].sort((a, b) => {
      const pDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
      if (pDiff !== 0) return pDiff;
      return (b.lastUpdated || '').localeCompare(a.lastUpdated || '');
    });
  }, [filtered]);

  const pendingFiltered = useMemo(() => {
    const base = selectNewlyDiscoveredSchemes(filtered.filter((s) => !s.verifiedSource), 60);
    return [...base].sort((a, b) => {
      const pDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
      if (pDiff !== 0) return pDiff;
      const dateA = a.discoveredAt || a.lastUpdated || '';
      const dateB = b.discoveredAt || b.lastUpdated || '';
      return dateB.localeCompare(dateA);
    });
  }, [filtered]);

  const newlyDiscoveredTargets = useMemo(() => {
    if (pendingFiltered.length > 0) return pendingFiltered;
    return selectNewlyDiscoveredSchemes(fullCatalogSchemes, 20);
  }, [pendingFiltered, fullCatalogSchemes]);

  const activeRelatedTarget = useMemo(() => {
    if (explicitTargetScheme) return explicitTargetScheme;
    if (selectedDiscoveredId) {
      const selected = newlyDiscoveredTargets.find((s) => s.id === selectedDiscoveredId);
      if (selected) return selected;
    }
    return newlyDiscoveredTargets[0] || null;
  }, [explicitTargetScheme, selectedDiscoveredId, newlyDiscoveredTargets]);

  // Query backend /api/opportunities/:id/related whenever activeRelatedTarget changes
  useEffect(() => {
    if (!activeRelatedTarget) {
      setApiRelatedMatches(null);
      return;
    }
    const controller = new AbortController();
    setRelatedLoading(true);
    void fetchRelatedOpportunities(
      activeRelatedTarget.id,
      { limit: 20, include_expired: true },
      controller.signal,
    )
      .then((res) => {
        const mapped: RelatedSchemeMatch[] = res.related.map((item) => ({
          scheme: mapOpportunityToScheme(item.opportunity),
          score: item.score,
          matchReasons: item.matchReasons,
          sharedBeneficiaries: item.sharedBeneficiaries,
          sharedKeywords: item.sharedKeywords,
        }));
        setApiRelatedMatches(mapped);
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setApiRelatedMatches(null);
      })
      .finally(() => {
        setRelatedLoading(false);
      });
    return () => controller.abort();
  }, [activeRelatedTarget]);

  const relatedMatches = useMemo(() => {
    if (!activeRelatedTarget) return [];
    const catalogFallback = findRelatedSchemes(
      activeRelatedTarget,
      fullCatalogSchemes.length > 0 ? fullCatalogSchemes : apiSchemes,
      {
        limit: 20,
        includeExpired: true,
      },
    );

    if (!apiRelatedMatches || apiRelatedMatches.length === 0) {
      return catalogFallback;
    }

    const merged = [...apiRelatedMatches];
    const seenIds = new Set(merged.map((m) => m.scheme.id.toLowerCase()));
    seenIds.add(activeRelatedTarget.id.toLowerCase());

    for (const item of catalogFallback) {
      if (!seenIds.has(item.scheme.id.toLowerCase())) {
        seenIds.add(item.scheme.id.toLowerCase());
        merged.push(item);
      }
    }
    return merged.slice(0, 20);
  }, [activeRelatedTarget, apiRelatedMatches, fullCatalogSchemes, apiSchemes]);

  const comparedSchemes = useMemo(() => {
    const pool = fullCatalogSchemes.length > 0 ? fullCatalogSchemes : apiSchemes;
    return pool.filter((s) => compareIds.includes(s.id));
  }, [fullCatalogSchemes, apiSchemes, compareIds]);

  const handleSelectDiscoveredForRelated = (scheme: Scheme) => {
    if (relatedToParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('relatedTo');
      setSearchParams(next, { replace: true });
    }
    setSelectedDiscoveredId(scheme.id);
    window.setTimeout(() => {
      relatedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const resetFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setCategory('All');
    setSubcategory('All');
    setBeneficiaryGroup('All');
    setState('All');
    setLevel('All');
    setAgeGroup('All');
    setEducation('All');
    setIncomeRange('All');
    setGender('All');
    setApplicationStatus('All');
    setVerificationFilter('all');
    setKeywordGroup('all');
    setHistoricalSearchActive(false);
    setCurrentPage(1);
    if (relatedToParam || searchParams.get('keywordGroup')) {
      const next = new URLSearchParams(searchParams);
      next.delete('relatedTo');
      next.delete('keywordGroup');
      setSearchParams(next, { replace: true });
    }
  };

  const commonDocs = [
    'Government Photo ID (for official portal / CSC verification)',
    'State Residence / Domicile Certificate',
    'Valid Annual Family Income Certificate',
    'Ration Card / Family Registry Copy',
    'Recent Passport-Size Photographs',
    'Academic Marksheet & Bonafide Certificate (for students)',
    'Active Bank Account Passbook (for DBT transfers)',
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            AI Scheme Finder
          </h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Explore newly auto-discovered announcements alongside related existing Central and State schemes stored in Supabase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Loading Schemes…' : 'Refresh Catalog'}
          </button>
          <button
            type="button"
            onClick={() => setShowDocChecklist(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:border-[#168C83] cursor-pointer"
          >
            <FileCheck2 className="w-4 h-4 text-[#168C83] dark:text-[#2CB6A7]" />
            Document Checklist
          </button>
          {compareIds.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCompareModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold cursor-pointer tabular-nums"
            >
              <Scale className="w-4 h-4" />
              Compare Selected ({compareIds.length}/3)
            </button>
          )}
        </div>
      </div>

      {/* Verification Status Strip & Source Filter */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[#66758A] dark:text-[#AAB8C8]">
          <Database className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" />
          <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">
            {loading && apiSchemes.length === 0
              ? 'Loading official government schemes…'
              : catalogStats
                ? `${catalogStats.totalSchemes.toLocaleString('en-IN')} Unique Schemes (${catalogStats.verifiedSchemesCount} Verified · ${catalogStats.pendingSchemesCount} Pending · ${catalogStats.centralSchemesCount ?? catalogStats.centralCount} Central · ${catalogStats.stateUtSchemesCount ?? catalogStats.stateUtCount} State/UT)`
                : `${verifiedFiltered.length} Verified · ${pendingFiltered.length} Newly Discovered (Verification Pending)`}
          </span>
          {loading && apiSchemes.length > 0 && (
            <span role="status" className="font-medium text-[#168C83] dark:text-[#2CB6A7]">
              · Updating…
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by verification status">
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

      {/* Configurable Keyword Focus & Priority Filter Strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-xs">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by priority keyword group">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#15345B] dark:text-[#F1F5F9] mr-1">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" aria-hidden="true" />
            Priority Focus:
          </span>
          <button
            type="button"
            aria-pressed={keywordGroup === 'all'}
            onClick={() => setKeywordGroup('all')}
            className={`px-2.5 py-1.5 rounded-[8px] font-semibold transition-colors cursor-pointer ${
              keywordGroup === 'all'
                ? 'bg-[#168C83] text-white'
                : 'bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
            }`}
          >
            All Topics
          </button>
          {keywordConfig.groups
            .filter((g) => g.enabled)
            .map((grp) => (
              <button
                key={grp.id}
                type="button"
                aria-pressed={keywordGroup === grp.id}
                onClick={() => setKeywordGroup(grp.id)}
                className={`px-2.5 py-1.5 rounded-[8px] font-semibold transition-colors cursor-pointer ${
                  keywordGroup === grp.id
                    ? 'bg-[#168C83] text-white'
                    : 'bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
                }`}
              >
                {grp.label}
              </button>
            ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#243449] dark:text-[#CBD5E1] cursor-pointer">
          <input
            type="checkbox"
            checked={historicalSearchActive || keywordGroup !== 'all'}
            onChange={(e) => {
              const checked = e.target.checked;
              setHistoricalSearchActive(checked);
              if (!checked && keywordGroup !== 'all') {
                setKeywordGroup('all');
              }
            }}
            className="rounded border-[#E2E8F0] accent-[#168C83]"
          />
          Search historical Supabase archive by keywords &amp; synonyms
        </label>
      </div>

      {/* Category segmented bar with real server-aggregated unique scheme counts */}
      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-2" role="group" aria-label="Scheme categories">
        <button
          type="button"
          onClick={() => {
            setCategory('All');
            setSubcategory('All');
            setCurrentPage(1);
          }}
          className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
            category === 'All'
              ? 'bg-[#168C83] text-white'
              : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
          }`}
        >
          {catalogStats ? `All Categories (${catalogStats.totalSchemes})` : 'All Categories'}
        </button>
        {SCHEME_CATEGORIES.map((cat) => {
          const catCount = catalogStats?.categoryCounts?.[cat];
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                if (cat !== 'Agriculture') setSubcategory('All');
                setCurrentPage(1);
              }}
              className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                category === cat
                  ? 'bg-[#168C83] text-white'
                  : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
              }`}
            >
              {typeof catCount === 'number' ? `${cat} (${catCount})` : cat}
            </button>
          );
        })}
      </div>

      {/* Agriculture 14-subcategory bar when Agriculture is selected */}
      {category === 'Agriculture' && (
        <div
          className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-2"
          role="group"
          aria-label="Agriculture subcategories"
        >
          <button
            type="button"
            onClick={() => {
              setSubcategory('All');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              subcategory === 'All'
                ? 'bg-[#15345B] text-white'
                : 'bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
            }`}
          >
            All Agriculture Subcategories
          </button>
          {AGRICULTURE_SUBCATEGORIES.map((sub) => {
            const subCount = catalogStats?.agricultureSubcategoryCounts?.[sub] ?? 0;
            return (
              <button
                key={sub}
                type="button"
                onClick={() => {
                  setSubcategory(sub);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                  subcategory === sub
                    ? 'bg-[#15345B] text-white'
                    : 'bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
                }`}
              >
                {subCount > 0 ? `${sub} (${subCount})` : sub}
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Filter Panel */}
      <section aria-label="Filter controls" className="mt-4 js-card p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label htmlFor="scheme-search" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Search Schemes
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="scheme-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Title, ministry, or benefit..."
                className="w-full pl-9 pr-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#168C83]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-beneficiary" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Beneficiary Group
            </label>
            <select
              id="filter-beneficiary"
              value={beneficiaryGroup}
              onChange={(e) => {
                setBeneficiaryGroup(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">All Beneficiary Groups</option>
              {BENEFICIARY_GROUPS.map((grp) => (
                <option key={grp} value={grp}>
                  {grp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-level" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Government Level
            </label>
            <select
              id="filter-level"
              value={level}
              onChange={(e) => setLevel(e.target.value as 'All' | 'Central' | 'State')}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">All (Central & State)</option>
              <option value="Central">Central Government</option>
              <option value="State">State Government</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-state" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              State
            </label>
            <select
              id="filter-state"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">All States</option>
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-age" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Age Group
            </label>
            <select
              id="filter-age"
              value={ageGroup}
              onChange={(e) => setAgeGroup(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">All Age Groups</option>
              <option value="Under 18">Under 18</option>
              <option value="18 - 35">18 – 35 years</option>
              <option value="36 - 59">36 – 59 years</option>
              <option value="60+ Senior">60+ Senior Citizens</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-edu" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Education
            </label>
            <select
              id="filter-edu"
              value={education}
              onChange={(e) => setEducation(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">Any Education</option>
              {EDUCATION_LEVELS.map((ed) => (
                <option key={ed} value={ed}>
                  {ed}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-income" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
              Family Income Range
            </label>
            <select
              id="filter-income"
              value={incomeRange}
              onChange={(e) => setIncomeRange(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
            >
              <option value="All">All Income Brackets</option>
              <option value="Up to 2.5 Lakh">Up to ₹2.5 Lakh</option>
              <option value="2.5 - 6 Lakh">₹2.5 – ₹6 Lakh</option>
              <option value="Above 6 Lakh">Above ₹6 Lakh</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="filter-gender" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Gender
              </label>
              <select
                id="filter-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full px-2.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                <option value="All">All</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
            </div>
            <div>
              <label htmlFor="filter-status" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                Status
              </label>
              <select
                id="filter-status"
                value={applicationStatus}
                onChange={(e) => {
                  setApplicationStatus(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full px-2.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                <option value="All">All</option>
                <option value="Open">Open</option>
                <option value="Closing Soon">Closing Soon</option>
                <option value="Upcoming">Upcoming</option>
                <option value="Expired">Expired</option>
                <option value="Inactive">Inactive</option>
                <option value="Discontinued">Discontinued</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-[#66758A] dark:text-[#AAB8C8] tabular-nums">
            Showing <span className="font-bold text-[#15345B] dark:text-[#F1F5F9]">{filtered.length}</span> scheme{filtered.length === 1 ? '' : 's'} on page {currentPage} of {serverTotalPages}{' '}
            ({serverTotalCount.toLocaleString('en-IN')} total matching in catalog · {verifiedFiltered.length} verified · {pendingFiltered.length} auto-discovered pending)
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 text-[#168C83] dark:text-[#2CB6A7] font-semibold hover:underline cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset all filters
          </button>
        </div>
      </section>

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
                Could not load schemes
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

      {/* Focused Related Schemes Banner when ?relatedTo=<id> is active */}
      {explicitTargetScheme && (
        <div ref={relatedSectionRef} className="mt-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[10px] border border-[#168C83]/30 bg-[#E8F5F2]/60 dark:bg-[#132F35]/70 text-xs">
            <span className="text-[#15345B] dark:text-[#F1F5F9] font-medium">
              Showing related existing schemes matched against <strong>{explicitTargetScheme.title}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('relatedTo');
                setSearchParams(next, { replace: true });
              }}
              className="text-[#168C83] dark:text-[#2CB6A7] font-semibold hover:underline cursor-pointer"
            >
              Clear focus
            </button>
          </div>
          <RelatedSchemesSection
            targetScheme={explicitTargetScheme}
            matches={relatedMatches}
            loading={relatedLoading}
            heading="Related Government Schemes"
            initialVisibleCount={12}
            showCompare
          />
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && apiSchemes.length === 0 ? (
        <div
          aria-busy="true"
          aria-label="Loading official government schemes"
          className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="js-card p-5 animate-pulse space-y-3">
              <div className="h-3.5 w-40 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
              <div className="h-5 w-4/5 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
              <div className="h-3 w-3/5 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
              <div className="h-12 w-full rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
              <div className="h-8 w-full rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
            </div>
          ))}
        </div>
      ) : !error && filtered.length === 0 ? (
        <div className="mt-8 js-card p-10 text-center">
          <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">No matching schemes found</h2>
          <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Try clearing one or more filters or switching Verification Source to All Sources.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={resetFilters}
              className="px-5 py-2.5 rounded-[11px] bg-[#F29D38] text-[#15345B] text-sm font-bold hover:bg-[#e38d27] cursor-pointer"
            >
              Clear Filters
            </button>
            {keywordGroup === 'employment' && (
              <Link
                to="/jobs"
                className="px-5 py-2.5 rounded-[11px] border border-[#168C83] text-[#168C83] dark:text-[#2CB6A7] text-sm font-semibold hover:bg-[#E8F5F2] dark:hover:bg-[#132F35]"
              >
                Browse Government Jobs &amp; Portals
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {pendingFiltered.length > 0 && (
            <section aria-labelledby="autodiscovered-schemes-heading">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-4">
                <div>
                  <h2
                    id="autodiscovered-schemes-heading"
                    className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2"
                  >
                    <Clock className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
                    Newly Discovered Schemes — Verification Pending ({pendingFiltered.length})
                  </h2>
                  <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                    Automatically published from official Indian government RSS feeds (.gov.in / .nic.in). Select any discovered scheme to view related existing schemes from the Supabase database.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {pendingFiltered.map((scheme) => (
                  <SchemeCard
                    key={scheme.id}
                    scheme={scheme}
                    showCompare
                    onShowRelated={() => handleSelectDiscoveredForRelated(scheme)}
                    isSelectedForRelated={activeRelatedTarget?.id === scheme.id}
                  />
                ))}
              </div>
            </section>
          )}

          {!explicitTargetScheme && activeRelatedTarget && (
            <div ref={relatedSectionRef}>
              <RelatedSchemesSection
                targetScheme={activeRelatedTarget}
                matches={relatedMatches}
                loading={relatedLoading}
                heading="Related Government Schemes"
                subtitle={`Previously stored schemes in Supabase matching "${activeRelatedTarget.shortTitle || activeRelatedTarget.title}" by category, beneficiary group, department, state scope, and eligibility.`}
                initialVisibleCount={3}
                showCompare
                availableTargets={newlyDiscoveredTargets}
                onSelectTargetScheme={(chosen) => setSelectedDiscoveredId(chosen.id)}
              />
            </div>
          )}

          {verifiedFiltered.length > 0 && (
            <section aria-labelledby="verified-schemes-heading">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-4">
                <div>
                  <h2
                    id="verified-schemes-heading"
                    className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-5 h-5 text-[#21865B] dark:text-[#34D399]" aria-hidden="true" />
                    Verified Government Schemes ({verifiedFiltered.length})
                  </h2>
                  <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                    Independently reviewed catalog entries matched to official ministry guidelines and portals.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {verifiedFiltered.map((scheme) => (
                  <SchemeCard key={scheme.id} scheme={scheme} showCompare showLifecycleStatus />
                ))}
              </div>
            </section>
          )}

          {/* Server-Side Catalog Pagination Controls */}
          <nav
            aria-label="Catalog pagination"
            className="js-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <span className="text-[#66758A] dark:text-[#AAB8C8] tabular-nums">
              Page <strong className="text-[#15345B] dark:text-[#F1F5F9]">{currentPage}</strong> of{' '}
              <strong className="text-[#15345B] dark:text-[#F1F5F9]">{serverTotalPages}</strong> ·{' '}
              {serverTotalCount.toLocaleString('en-IN')} matching record{serverTotalCount === 1 ? '' : 's'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loading || currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-[#15345B] dark:text-[#F1F5F9] font-semibold disabled:opacity-45 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Previous
              </button>
              <button
                type="button"
                disabled={loading || currentPage >= serverTotalPages}
                onClick={() => setCurrentPage((p) => Math.min(serverTotalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-[#15345B] dark:text-[#F1F5F9] font-semibold disabled:opacity-45 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </nav>
        </div>
      )}

      <div className="mt-10">
        <ScamAwarenessBanner />
      </div>

      {/* Scheme Comparison Modal */}
      {showCompareModal && (
        <div className="fixed inset-0 z-50 bg-[#101B2B]/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Scheme Comparison">
          <div className="js-card max-w-4xl w-full max-h-[85vh] overflow-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-[#26384F]">
              <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Scheme Side-by-Side Comparison
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    clearCompare();
                    setShowCompareModal(false);
                  }}
                  className="text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#D94B4B] cursor-pointer"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setShowCompareModal(false)}
                  aria-label="Close comparison"
                  className="p-1.5 rounded-lg hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {comparedSchemes.length === 0 ? (
              <p className="py-8 text-sm text-[#66758A] dark:text-[#AAB8C8] text-center">
                Select up to 3 schemes using the Compare button on scheme cards.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#26384F]">
                      <th className="py-3 pr-4 font-semibold text-[#66758A] dark:text-[#AAB8C8] w-36">Criteria</th>
                      {comparedSchemes.map((s) => (
                        <th key={s.id} className="py-3 px-3 font-bold text-[#15345B] dark:text-[#F1F5F9] min-w-[200px]">
                          <div className="flex items-start justify-between gap-2">
                            <span>{s.shortTitle || s.title}</span>
                            <button
                              type="button"
                              onClick={() => toggleCompareScheme(s.id)}
                              aria-label={`Remove ${s.title} from comparison`}
                              className="text-[#94A3B8] hover:text-[#D94B4B] cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-xs">
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[#66758A] dark:text-[#AAB8C8]">Category / Level</td>
                      {comparedSchemes.map((s) => (
                        <td key={s.id} className="py-3 px-3 text-[#243449] dark:text-[#E2E8F0]">
                          {s.category} · {s.level} ({s.state})
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[#66758A] dark:text-[#AAB8C8]">Primary Benefit</td>
                      {comparedSchemes.map((s) => (
                        <td key={s.id} className="py-3 px-3 text-[#243449] dark:text-[#E2E8F0]">{s.benefits[0] || s.description}</td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[#66758A] dark:text-[#AAB8C8]">Income Limit</td>
                      {comparedSchemes.map((s) => (
                        <td key={s.id} className="py-3 px-3 font-mono tabular-nums text-[#243449] dark:text-[#E2E8F0]">
                          {s.eligibilityRules.maxIncome ? `Up to ₹${s.eligibilityRules.maxIncome.toLocaleString('en-IN')}` : 'Check official portal'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[#66758A] dark:text-[#AAB8C8]">Official Source</td>
                      {comparedSchemes.map((s) => (
                        <td key={s.id} className="py-3 px-3 text-[#66758A] dark:text-[#AAB8C8]">
                          {s.sourceName || s.department}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[#66758A] dark:text-[#AAB8C8]">Deadline</td>
                      {comparedSchemes.map((s) => (
                        <td key={s.id} className="py-3 px-3 font-mono tabular-nums text-[#15345B] dark:text-[#F1F5F9] font-semibold">{s.deadline}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* General Document Readiness Checklist Modal */}
      {showDocChecklist && (
        <div className="fixed inset-0 z-50 bg-[#101B2B]/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Document Readiness Checklist">
          <div className="js-card max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0] dark:border-[#26384F]">
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Citizen Document Readiness Checklist
              </h2>
              <button
                type="button"
                onClick={() => setShowDocChecklist(false)}
                aria-label="Close document checklist"
                className="p-1.5 rounded-lg hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-3 text-xs text-[#66758A] dark:text-[#AAB8C8]">
              Track certificates you already have ready before visiting official portals or a Common Service Centre. Saved locally on this device.
            </p>
            <div className="mt-4 space-y-2.5">
              {commonDocs.map((doc) => {
                const checked = Boolean(checkedDocs[`global::${doc}`]);
                return (
                  <label
                    key={doc}
                    className="flex items-start gap-3 p-3 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] hover:bg-[#E8F5F2]/50 dark:hover:bg-[#132F35] cursor-pointer text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDocCheck('global', doc)}
                      className="mt-0.5 rounded border-[#E2E8F0] accent-[#168C83]"
                    />
                    <span className={checked ? 'line-through text-[#94A3B8]' : 'text-[#243449] dark:text-[#F1F5F9]'}>
                      {doc}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
