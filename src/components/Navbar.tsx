import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Menu,
  X,
  Sun,
  Moon,
  Eye,
  Type,
  Globe,
  Bot,
  User,
  LogOut,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Language } from '../types';
import { JanSathiLogo } from './JanSathiLogo';
import { ThemeSwitchTrack, ThemeToggleSwitch } from './ThemeToggleSwitch';

export const Navbar: React.FC = () => {
  const {
    user,
    t,
    language,
    setLanguage,
    darkMode,
    toggleDarkMode,
    highContrast,
    toggleHighContrast,
    largeText,
    toggleLargeText,
    notifications,
    setChatbotOpen,
    logout,
  } = useApp();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [a11yOpen, setA11yOpen] = useState(false);
  const a11yRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!a11yOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (a11yRef.current && !a11yRef.current.contains(e.target as Node)) {
        setA11yOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setA11yOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [a11yOpen]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium whitespace-nowrap shrink-0 transition-colors py-1.5 border-b-2 ${
      isActive
        ? 'text-[#F29D38] border-[#F29D38]'
        : 'text-white/90 border-transparent hover:text-[#F29D38]'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-[#15345B] text-white border-b border-[#204A78] shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:gap-8">
        {/* Zone 1: JanSathi AI Logo */}
        <Link to="/" className="whitespace-nowrap shrink-0 flex items-center focus:outline-none">
          <JanSathiLogo variant="full" theme="dark" size="md" />
        </Link>

        {/* Zone 2: Clean single-line navigation */}
        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-6">
          <NavLink to="/" end className={navLinkClass}>
            {t.nav.home}
          </NavLink>
          <NavLink to="/schemes" className={navLinkClass}>
            {t.nav.schemes}
          </NavLink>
          <NavLink to="/jobs" className={navLinkClass}>
            {t.nav.jobs}
          </NavLink>
          <NavLink to="/eligibility" className={navLinkClass}>
            {t.nav.eligibility}
          </NavLink>
          <button
            type="button"
            onClick={() => setChatbotOpen(true)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-white/90 hover:text-[#2CB6A7] whitespace-nowrap shrink-0 py-1.5 border-b-2 border-transparent cursor-pointer transition-colors"
          >
            <Bot className="w-4 h-4 text-[#2CB6A7]" aria-hidden="true" />
            {t.nav.aiAssistant}
          </button>
          <NavLink to="/community" className={navLinkClass}>
            {t.nav.community}
          </NavLink>
        </nav>

        {/* Zone 3: Compact utility & primary account action */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link
            to="/notifications"
            aria-label={`Notifications (${unreadCount} unread)`}
            className="relative p-2 rounded-[10px] text-white/85 hover:text-white hover:bg-[#204A78] transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <Bell className="w-4 h-4" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F29D38] text-[#15345B] text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadCount}
              </span>
            )}
          </Link>

          {/* Language Selector */}
          <div className="hidden sm:flex items-center">
            <label htmlFor="lang-select" className="sr-only">
              Select language
            </label>
            <div className="relative flex items-center">
              <Globe className="w-3.5 h-3.5 text-[#2CB6A7] absolute left-2.5 pointer-events-none" aria-hidden="true" />
              <select
                id="lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value as Language)}
                className="pl-7 pr-2.5 py-1.5 text-xs font-semibold rounded-[10px] border border-[#2d5b8f] bg-[#204A78] text-white focus:outline-none focus:ring-2 focus:ring-[#F29D38] cursor-pointer"
              >
                <option value="en" className="bg-[#15345B] text-white">EN</option>
                <option value="hi" className="bg-[#15345B] text-white">हिन्दी</option>
                <option value="kn" className="bg-[#15345B] text-white">ಕನ್ನಡ</option>
              </select>
            </div>
          </div>

          {/* Direct Theme Toggle Switch */}
          <ThemeToggleSwitch
            darkMode={darkMode}
            onToggle={toggleDarkMode}
            surface="navbar"
            size="sm"
            className="hidden sm:inline-flex"
          />

          {/* Accessibility & Theme Popover */}
          <div className="relative" ref={a11yRef}>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setA11yOpen((o) => !o);
              }}
              aria-expanded={a11yOpen}
              aria-label="Display and accessibility settings"
              className="p-2 rounded-[10px] border border-[#2d5b8f] bg-[#204A78]/60 text-white/90 hover:bg-[#204A78] transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>

            {a11yOpen && (
              <div
                role="dialog"
                aria-label="Display preferences"
                className="absolute right-0 mt-2 w-64 rounded-[15px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] shadow-xl p-3 space-y-1.5 z-50 text-[#243449] dark:text-[#F1F5F9]"
              >
                <p className="text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] px-2 py-1">
                  Display & Accessibility
                </p>
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  aria-pressed={darkMode}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-sm hover:bg-[#E7EEF7] dark:hover:bg-[#204A78]/40 cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2">
                    {darkMode ? <Moon className="w-4 h-4 text-[#2CB6A7]" /> : <Sun className="w-4 h-4 text-[#F29D38]" />}
                    Dark Mode
                  </span>
                  <ThemeSwitchTrack darkMode={darkMode} surface="card" size="sm" />
                </button>
                <button
                  type="button"
                  onClick={toggleLargeText}
                  aria-pressed={largeText}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-sm hover:bg-[#E7EEF7] dark:hover:bg-[#204A78]/40 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Type className="w-4 h-4 text-[#15345B] dark:text-[#AAB8C8]" />
                    Large Text
                  </span>
                  <span className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7]">{largeText ? 'On' : 'Off'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleHighContrast}
                  aria-pressed={highContrast}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-sm hover:bg-[#E7EEF7] dark:hover:bg-[#204A78]/40 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#15345B] dark:text-[#AAB8C8]" />
                    High Contrast
                  </span>
                  <span className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7]">{highContrast ? 'On' : 'Off'}</span>
                </button>
                <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#26384F]">
                  <Link
                    to="/admin"
                    onClick={() => setA11yOpen(false)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[10px] text-sm hover:bg-[#E7EEF7] dark:hover:bg-[#204A78]/40"
                  >
                    <Shield className="w-4 h-4 text-[#168C83] dark:text-[#2CB6A7]" />
                    {t.nav.admin} Console
                  </Link>
                </div>
              </div>
            )}
          </div>

          {user ? (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[11px] border border-[#2d5b8f] bg-[#204A78] hover:bg-[#295c94] text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
              >
                <span className="w-6 h-6 rounded-full bg-[#F29D38] text-[#15345B] flex items-center justify-center text-[11px] font-bold">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
                <span>{t.nav.dashboard}</span>
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
                aria-label="Sign out"
                className="p-2 rounded-[10px] text-white/80 hover:text-[#F29D38] hover:bg-[#204A78] transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                to="/login"
                className="px-3 py-2 text-xs font-semibold text-white/90 hover:text-[#F29D38] whitespace-nowrap shrink-0 transition-colors"
              >
                {t.nav.login}
              </Link>
              <Link
                to="/register"
                className="px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                {t.nav.signup}
              </Link>
            </div>
          )}

          {/* Mobile Drawer Trigger */}
          <button
            type="button"
            onClick={() => {
              setA11yOpen(false);
              setMobileOpen((o) => !o);
            }}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden p-2 rounded-[10px] border border-[#2d5b8f] text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-[#204A78] bg-[#15345B] px-4 py-4 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Link to="/" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.home}
            </Link>
            <Link to="/schemes" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.schemes}
            </Link>
            <Link to="/jobs" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.jobs}
            </Link>
            <Link to="/eligibility" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.eligibility}
            </Link>
            <Link to="/community" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.community}
            </Link>
            <Link to="/notifications" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.notifications} ({unreadCount})
            </Link>
            <Link to="/applications" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.applications}
            </Link>
            <Link to="/admin" onClick={() => setMobileOpen(false)} className="px-3 py-2.5 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78]">
              {t.nav.admin}
            </Link>
          </div>

          <div className="pt-2 border-t border-[#204A78]">
            <button
              type="button"
              role="switch"
              aria-checked={darkMode}
              onClick={toggleDarkMode}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-sm font-medium text-white hover:bg-[#204A78] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {darkMode ? (
                  <Moon className="w-4 h-4 text-[#2CB6A7]" aria-hidden="true" />
                ) : (
                  <Sun className="w-4 h-4 text-[#F29D38]" aria-hidden="true" />
                )}
                <span>{darkMode ? 'Dark Mode' : 'Light Mode'}</span>
              </span>
              <ThemeSwitchTrack darkMode={darkMode} surface="navbar" size="sm" />
            </button>
          </div>

          <div className="pt-3 border-t border-[#204A78] flex items-center justify-between gap-3">
            <select
              aria-label="Mobile language selector"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="px-3 py-2 text-xs font-semibold rounded-[10px] border border-[#2d5b8f] bg-[#204A78] text-white"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="kn">ಕನ್ನಡ</option>
            </select>

            {user ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] bg-[#168C83] text-white text-xs font-semibold"
                >
                  <User className="w-3.5 h-3.5" /> {t.nav.dashboard}
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    setMobileOpen(false);
                    navigate('/');
                  }}
                  className="px-3 py-2 rounded-[11px] border border-[#2d5b8f] text-xs font-medium text-white/90"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2 rounded-[11px] border border-[#2d5b8f] text-xs font-semibold text-white"
                >
                  {t.nav.login}
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMobileOpen(false)}
                  className="px-3.5 py-2 rounded-[11px] bg-[#F29D38] text-[#15345B] text-xs font-bold"
                >
                  {t.nav.signup}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
