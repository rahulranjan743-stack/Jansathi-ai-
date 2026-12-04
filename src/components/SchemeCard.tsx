import React from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, CheckCircle2, Clock, ExternalLink, Scale, ArrowRight } from 'lucide-react';
import { Scheme } from '../types';
import { useApp } from '../context/AppContext';
import { getDaysRemaining } from '../utils/filterUtils';

interface SchemeCardProps {
  scheme: Scheme;
  showCompare?: boolean;
}

export const SchemeCard: React.FC<SchemeCardProps> = ({ scheme, showCompare = false }) => {
  const { savedSchemeIds, toggleSaveScheme, compareIds, toggleCompareScheme, t } = useApp();
  const isSaved = savedSchemeIds.includes(scheme.id);
  const isCompared = compareIds.includes(scheme.id);
  const daysLeft = getDaysRemaining(scheme.deadline);

  const isExpired = daysLeft !== null && daysLeft < 0;
  const isClosingSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 25;

  return (
    <article className="js-card flex flex-col justify-between p-5 transition-colors hover:border-[#168C83] dark:hover:border-[#2CB6A7]">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">{scheme.category}</span>
            <span aria-hidden="true">·</span>
            <span>{scheme.level === 'Central' ? 'Central Govt' : scheme.state}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                scheme.verificationLabel === 'Pending Verification'
                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                  : 'text-[#21865B] dark:text-[#34D399]'
              }`}
            >
              {scheme.verificationLabel === 'Pending Verification' ? (
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              {scheme.verificationLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => toggleSaveScheme(scheme.id)}
            aria-label={isSaved ? `Remove bookmark for ${scheme.title}` : `Bookmark ${scheme.title}`}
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

        <h3 className="mt-2.5 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9] leading-snug">
          <Link to={`/schemes/${scheme.id}`} className="hover:text-[#168C83] dark:hover:text-[#2CB6A7] transition-colors">
            {scheme.title}
          </Link>
        </h3>

        <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">{scheme.department}</p>

        <p className="mt-3 text-sm text-[#243449] dark:text-[#CBD5E1] leading-relaxed line-clamp-2">
          {scheme.description}
        </p>

        <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-2 text-xs">
          <div>
            <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Key Benefit: </span>
            <span className="text-[#66758A] dark:text-[#AAB8C8]">{scheme.benefits[0] || scheme.description}</span>
          </div>
          <div>
            <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Eligibility: </span>
            <span className="text-[#66758A] dark:text-[#AAB8C8]">{scheme.eligibilitySummary}</span>
          </div>
          {scheme.sourceName && (
            <div>
              <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Source: </span>
              <span className="text-[#66758A] dark:text-[#AAB8C8]">{scheme.sourceName}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs tabular-nums">
          <span className="text-[#66758A] dark:text-[#AAB8C8]">{t.common.deadline}: </span>
          <span
            className={`font-semibold ${
              isExpired
                ? 'text-[#D94B4B] dark:text-[#F87171]'
                : isClosingSoon
                  ? 'text-[#D99527] dark:text-[#F29D38]'
                  : 'text-[#15345B] dark:text-[#F1F5F9]'
            }`}
          >
            {scheme.deadline === 'Ongoing' ? t.common.ongoing : scheme.deadline}
            {daysLeft !== null && daysLeft >= 0 ? ` (${daysLeft}d left)` : isExpired ? ' (Closed)' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {showCompare && (
            <button
              type="button"
              onClick={() => toggleCompareScheme(scheme.id)}
              aria-pressed={isCompared}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isCompared
                  ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7] dark:border-[#2CB6A7]'
                  : 'border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]'
              }`}
            >
              <Scale className="w-3.5 h-3.5" aria-hidden="true" />
              {isCompared ? 'Selected' : t.common.compare}
            </button>
          )}

          <a
            href={scheme.officialWebsite}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Official website for ${scheme.shortTitle || scheme.title}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-[#F29D38] transition-colors whitespace-nowrap shrink-0"
          >
            Portal <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>

          <Link
            to={`/schemes/${scheme.id}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {t.common.viewDetails} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
};
