import React from 'react';
import { ShieldAlert, ExternalLink } from 'lucide-react';

interface ScamAwarenessBannerProps {
  compact?: boolean;
}

export const ScamAwarenessBanner: React.FC<ScamAwarenessBannerProps> = ({ compact = false }) => {
  return (
    <div
      role="note"
      className={`rounded-[15px] border border-[#D99527]/40 bg-[#FEF9EF] dark:bg-[#241D12] ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#D99527] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm leading-relaxed text-[#243449] dark:text-[#E2E8F0]">
          <p className="font-semibold text-[#15345B] dark:text-white">
            Scam Awareness & Official Verification Notice
          </p>
          <p className="mt-1">
            Official Indian government portals end in <span className="font-mono text-xs font-semibold">.gov.in</span> or{' '}
            <span className="font-mono text-xs font-semibold">.nic.in</span>. Never share bank PINs, UPI OTPs, or pay unauthorized agents for scheme registration.
          </p>
          {!compact && (
            <p className="mt-2 text-xs text-[#66758A] dark:text-[#AAB8C8] flex items-center gap-1.5">
              <span>Report cyber fraud on the national helpline 1930 or</span>
              <a
                href="https://cybercrime.gov.in"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#356AC3] dark:text-[#60A5FA] underline hover:opacity-80"
              >
                cybercrime.gov.in <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
