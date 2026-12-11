import React from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, ArrowRight, CheckCircle2, Clock, ExternalLink } from 'lucide-react';
import { GovJob } from '../types';
import { useApp } from '../context/AppContext';
import { getDaysRemaining } from '../utils/filterUtils';

interface JobCardProps {
  job: GovJob;
}

export const JobCard: React.FC<JobCardProps> = ({ job }) => {
  const { savedJobIds, toggleSaveJob, t } = useApp();
  const isSaved = savedJobIds.includes(job.id);
  const daysLeft = getDaysRemaining(job.closingDate);

  const isExpired = daysLeft !== null && daysLeft < 0;
  const isClosingSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 20;

  return (
    <article className="js-card flex flex-col justify-between p-5 transition-colors hover:border-[#356AC3] dark:hover:border-[#2CB6A7]">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span className="font-semibold text-[#356AC3] dark:text-[#60A5FA]">{job.category}</span>
            <span aria-hidden="true">·</span>
            <span>{job.level === 'Central' ? 'Central Govt' : job.state}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                job.verifiedSource
                  ? 'text-[#21865B] dark:text-[#34D399]'
                  : 'text-[#B45309] dark:text-[#FBBF24] bg-[#FEF3C7]/70 dark:bg-[#451A03]/50 border border-[#F59E0B]/40 px-2 py-0.5 rounded-[7px]'
              }`}
            >
              {job.verifiedSource ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              {job.verificationLabel === 'Pending Verification'
                ? 'Auto-discovered — Verification Pending'
                : job.verificationLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => toggleSaveJob(job.id)}
            aria-label={isSaved ? `Remove bookmark for ${job.title}` : `Bookmark ${job.title}`}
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
          <Link to={`/jobs/${job.id}`} className="hover:text-[#168C83] dark:hover:text-[#2CB6A7] transition-colors">
            {job.title}
          </Link>
        </h3>
        <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">{job.organization}</p>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] text-xs">
          <div>
            <dt className="text-[#66758A] dark:text-[#AAB8C8]">Vacancies</dt>
            <dd className="font-semibold text-[#15345B] dark:text-[#F1F5F9] tabular-nums mt-0.5">{job.vacancies}</dd>
          </div>
          <div>
            <dt className="text-[#66758A] dark:text-[#AAB8C8]">Age Limit</dt>
            <dd className="font-medium text-[#243449] dark:text-[#F1F5F9] tabular-nums mt-0.5">{job.ageLimit}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-[#66758A] dark:text-[#AAB8C8]">Qualification</dt>
            <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] mt-0.5">{job.qualification}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-[#66758A] dark:text-[#AAB8C8]">Pay / Salary</dt>
            <dd className="text-[#66758A] dark:text-[#AAB8C8] mt-0.5">{job.salaryInfo}</dd>
          </div>
          {(job.sourceUrl || job.officialNotificationUrl !== '#') && (
            <div className="col-span-2">
              <dt className="text-[#66758A] dark:text-[#AAB8C8]">Official Source</dt>
              <dd className="mt-0.5">
                <a
                  href={job.sourceUrl || job.officialNotificationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#168C83] dark:text-[#2CB6A7] font-medium hover:underline break-all"
                >
                  {job.sourceName || 'Official Recruitment Notice'}
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              </dd>
            </div>
          )}
        </dl>
      </div>

      <div className="mt-5 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs tabular-nums">
          <span className="text-[#66758A] dark:text-[#AAB8C8]">Closes: </span>
          <span
            className={`font-semibold ${
              isExpired
                ? 'text-[#D94B4B] dark:text-[#F87171]'
                : isClosingSoon
                  ? 'text-[#D99527] dark:text-[#F29D38]'
                  : 'text-[#15345B] dark:text-[#F1F5F9]'
            }`}
          >
            {job.closingDate}
            {daysLeft !== null && daysLeft >= 0 ? ` (${daysLeft}d left)` : isExpired ? ' (Closed)' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={job.officialNotificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] hover:text-[#15345B] dark:hover:text-[#F29D38] whitespace-nowrap shrink-0"
          >
            Notice <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>

          <Link
            to={`/jobs/${job.id}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] bg-[#15345B] hover:bg-[#204A78] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {t.common.applyNow} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
};
