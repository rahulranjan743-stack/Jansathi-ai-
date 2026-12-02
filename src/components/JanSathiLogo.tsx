import React from 'react';

interface JanSathiLogoProps {
  variant?: 'full' | 'icon' | 'monochrome';
  theme?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const JanSathiLogo: React.FC<JanSathiLogoProps> = ({
  variant = 'full',
  theme = 'light',
  size = 'md',
  className = '',
}) => {
  const iconDim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  const isMonochrome = variant === 'monochrome';
  const isDarkBg = theme === 'dark';

  const bgFill = isMonochrome ? (isDarkBg ? '#FFFFFF' : '#15345B') : isDarkBg ? '#204A78' : '#15345B';
  const archStroke = isMonochrome ? (isDarkBg ? '#15345B' : '#FFFFFF') : '#FFFFFF';
  const baseStroke = isMonochrome ? (isDarkBg ? '#15345B' : '#FFFFFF') : '#2CB6A7';
  const saffronNode = isMonochrome ? (isDarkBg ? '#15345B' : '#FFFFFF') : '#F29D38';
  const tealNode = isMonochrome ? (isDarkBg ? '#15345B' : '#FFFFFF') : '#2CB6A7';
  const linkStroke = isMonochrome ? (isDarkBg ? '#15345B' : '#FFFFFF') : '#E7EEF7';

  const textMainClass = isDarkBg ? 'text-white' : 'text-[#15345B] dark:text-white';
  const textAiClass = isMonochrome
    ? isDarkBg
      ? 'text-slate-200'
      : 'text-[#15345B] dark:text-slate-200'
    : isDarkBg
      ? 'text-[#F29D38]'
      : 'text-[#168C83] dark:text-[#2CB6A7]';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDim} shrink-0`}
        aria-hidden="true"
      >
        <rect width="40" height="40" rx="10" fill={bgFill} />
        {/* Architectural bridge connecting citizens with public opportunities */}
        <path d="M8 26C11.5 17 28.5 17 32 26" stroke={archStroke} strokeWidth="2.5" strokeLinecap="round" />
        <path d="M6.5 27.5H33.5" stroke={baseStroke} strokeWidth="2.3" strokeLinecap="round" />
        {/* Citizen & opportunity network nodes */}
        <circle cx="11" cy="14.5" r="2.5" fill={saffronNode} />
        <circle cx="29" cy="14.5" r="2.5" fill={tealNode} />
        <circle cx="20" cy="11.2" r="2.9" fill={saffronNode} />
        <path d="M13.4 16.4L17.6 13.1M26.6 16.4L22.4 13.1" stroke={linkStroke} strokeWidth="1.5" strokeLinecap="round" />
      </svg>

      {variant !== 'icon' && (
        <span className={`font-display font-bold tracking-tight whitespace-nowrap ${textSize} ${textMainClass}`}>
          JanSathi <span className={textAiClass}>AI</span>
        </span>
      )}
    </span>
  );
};
