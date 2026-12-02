import React from 'react';
import { Moon, Sun } from 'lucide-react';

interface ThemeSwitchTrackProps {
  darkMode: boolean;
  surface?: 'navbar' | 'card';
  size?: 'sm' | 'md';
}

/**
 * Animated pill track & sliding Sun/Moon thumb matching the JanSathi AI palette.
 * Presentational so it can sit inside either a role="switch" button or an
 * existing aria-pressed popover row without nesting interactive controls.
 */
export const ThemeSwitchTrack: React.FC<ThemeSwitchTrackProps> = ({
  darkMode,
  surface = 'navbar',
  size = 'sm',
}) => {
  const isMd = size === 'md';

  const trackDimensions = isMd ? 'w-14 h-8 p-1' : 'w-12 h-7 p-1';
  const thumbDimensions = isMd ? 'w-6 h-6' : 'w-5 h-5';
  const thumbTranslate = darkMode
    ? isMd
      ? 'translate-x-6'
      : 'translate-x-5'
    : 'translate-x-0';
  const guideIconSize = isMd ? 'w-3.5 h-3.5' : 'w-3 h-3';
  const thumbIconSize = isMd ? 'w-3.5 h-3.5' : 'w-3 h-3';

  const trackSurface =
    surface === 'navbar'
      ? darkMode
        ? 'bg-[#101B2B] border-[#2CB6A7]/60 shadow-[inset_0_1px_3px_rgba(0,0,0,0.45)]'
        : 'bg-[#204A78] border-[#2d5b8f] shadow-[inset_0_1px_2px_rgba(16,27,43,0.25)]'
      : darkMode
        ? 'bg-[#132F35] border-[#2CB6A7]/60 shadow-[inset_0_1px_3px_rgba(0,0,0,0.35)]'
        : 'bg-[#E7EEF7] border-[#CBD5E1] shadow-[inset_0_1px_2px_rgba(21,52,91,0.08)]';

  const thumbAppearance = darkMode
    ? 'bg-[#2CB6A7] text-[#101B2B] shadow-[0_2px_6px_rgba(44,182,167,0.35)]'
    : 'bg-[#F29D38] text-[#15345B] shadow-[0_2px_6px_rgba(242,157,56,0.35)]';

  const inactiveMoonColor = surface === 'navbar' ? 'text-white/55' : 'text-[#66758A]';

  return (
    <span
      aria-hidden="true"
      className={`theme-toggle-track relative inline-flex items-center rounded-full border shrink-0 ${trackDimensions} ${trackSurface}`}
    >
      {/* Subtle background Sun & Moon track guides */}
      <span className="pointer-events-none absolute inset-0 flex items-center justify-between px-1.5">
        <Sun
          className={`${guideIconSize} theme-toggle-icon ${
            darkMode ? 'opacity-65 text-[#F29D38] scale-95' : 'opacity-0 scale-75'
          }`}
        />
        <Moon
          className={`${guideIconSize} theme-toggle-icon ${
            darkMode ? 'opacity-0 scale-75' : `opacity-65 ${inactiveMoonColor} scale-95`
          }`}
        />
      </span>

      {/* Spring-animated sliding thumb with cross-fading Sun/Moon */}
      <span
        className={`theme-toggle-thumb relative z-10 inline-flex items-center justify-center rounded-full group-active:scale-95 ${thumbDimensions} ${thumbTranslate} ${thumbAppearance}`}
      >
        <Sun
          className={`theme-toggle-icon absolute ${thumbIconSize} ${
            darkMode ? 'opacity-0 -rotate-90 scale-50' : 'opacity-100 rotate-0 scale-100'
          }`}
        />
        <Moon
          className={`theme-toggle-icon absolute ${thumbIconSize} ${
            darkMode ? 'opacity-100 rotate-0 scale-100' : 'opacity-0 rotate-90 scale-50'
          }`}
        />
      </span>
    </span>
  );
};

interface ThemeToggleSwitchProps {
  darkMode: boolean;
  onToggle: () => void;
  surface?: 'navbar' | 'card';
  size?: 'sm' | 'md';
  className?: string;
}

export const ThemeToggleSwitch: React.FC<ThemeToggleSwitchProps> = ({
  darkMode,
  onToggle,
  surface = 'navbar',
  size = 'sm',
  className = '',
}) => {
  const label = darkMode ? 'Switch to light mode' : 'Switch to dark mode';
  const hasDisplayOverride = /\b(hidden|flex|inline-flex|block|inline-block)\b/.test(className);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={darkMode}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={`group relative ${hasDisplayOverride ? '' : 'inline-flex'} items-center justify-center rounded-full p-1 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F29D38] transition-transform ${className}`}
    >
      <ThemeSwitchTrack darkMode={darkMode} surface={surface} size={size} />
    </button>
  );
};
