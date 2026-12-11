import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Layers, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import type { RelatedSchemeMatch, Scheme } from '../types';
import { SchemeCard } from './SchemeCard';

interface RelatedSchemesSectionProps {
  targetScheme: Scheme;
  matches: RelatedSchemeMatch[];
  loading?: boolean;
  heading?: string;
  subtitle?: string;
  initialVisibleCount?: number;
  viewAllHref?: string;
  showCompare?: boolean;
  onSelectTargetScheme?: (scheme: Scheme) => void;
  availableTargets?: Scheme[];
}

export const RelatedSchemesSection: React.FC<RelatedSchemesSectionProps> = ({
  targetScheme,
  matches,
  loading = false,
  heading = 'Related Government Schemes',
  subtitle,
  initialVisibleCount = 3,
  viewAllHref,
  showCompare = false,
  onSelectTargetScheme,
  availableTargets,
}) => {
  const [expanded, setExpanded] = useState(false);

  const visibleMatches = expanded ? matches : matches.slice(0, initialVisibleCount);
  const hasMoreInline = matches.length > initialVisibleCount;

  const defaultSubtitle =
    subtitle ||
    `Previously stored and active schemes in JanSathi AI matching "${targetScheme.shortTitle || targetScheme.title}" by category, beneficiary group, ministry, and benefits.`;

  return (
    <section
      id="related-government-schemes"
      aria-labelledby="related-schemes-heading"
      className="pt-2"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-4">
        <div>
          <h2
            id="related-schemes-heading"
            className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2"
          >
            <Layers className="w-5 h-5 text-[#168C83] dark:text-[#2CB6A7]" aria-hidden="true" />
            {heading} ({matches.length})
          </h2>
          <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8] max-w-3xl">
            {defaultSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {availableTargets && availableTargets.length > 1 && onSelectTargetScheme && (
            <label className="inline-flex items-center gap-2 text-xs text-[#66758A] dark:text-[#AAB8C8]">
              <span className="font-medium">Match for:</span>
              <select
                aria-label="Select newly discovered scheme to match related government schemes"
                value={targetScheme.id}
                onChange={(e) => {
                  const chosen = availableTargets.find((s) => s.id === e.target.value);
                  if (chosen) {
                    setExpanded(false);
                    onSelectTargetScheme(chosen);
                  }
                }}
                className="max-w-[260px] px-2.5 py-1.5 rounded-[9px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9]"
              >
                {availableTargets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortTitle || s.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {hasMoreInline && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-[#168C83] text-[#168C83] dark:text-[#2CB6A7] dark:border-[#2CB6A7] text-xs font-semibold hover:bg-[#E8F5F2] dark:hover:bg-[#132F35] transition-colors cursor-pointer"
            >
              {expanded ? (
                <>
                  Show Fewer <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  {viewAllHref
                    ? `Show All Inline (${matches.length})`
                    : `View All Related Schemes (${matches.length})`}
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          )}

          {viewAllHref && (
            <Link
              to={viewAllHref}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#15345B] hover:bg-[#204A78] text-white text-xs font-semibold transition-colors"
            >
              View All Related Schemes <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {loading ? (
        <div
          aria-busy="true"
          aria-label="Searching existing government schemes database for related matches"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="js-card p-5 animate-pulse space-y-3">
              <div className="h-3.5 w-36 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
              <div className="h-5 w-4/5 rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
              <div className="h-12 w-full rounded bg-[#E2E8F0] dark:bg-[#26384F]" />
            </div>
          ))}
        </div>
      ) : matches.length === 0 ? (
        <div className="js-card p-6 text-xs text-[#66758A] dark:text-[#AAB8C8]">
          No additional related existing schemes in the Supabase catalog closely matched "{targetScheme.title}" across category, beneficiary group, ministry, or eligibility signals.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleMatches.map((match) => (
            <SchemeCard
              key={match.scheme.id}
              scheme={match.scheme}
              showCompare={showCompare}
              matchReasons={match.matchReasons}
              showLifecycleStatus
            />
          ))}
        </div>
      )}
    </section>
  );
};
