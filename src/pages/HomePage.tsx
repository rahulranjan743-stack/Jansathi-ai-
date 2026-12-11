import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Search,
  HeartPulse,
  GraduationCap,
  Briefcase,
  Sprout,
  Users,
  Store,
  ShieldCheck,
  Wrench,
  ArrowRight,
  Bot,
  Calendar,
  MapPin,
  CheckCircle2,
  ClipboardCheck,
  Building2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SchemeCard } from '../components/SchemeCard';
import { JobCard } from '../components/JobCard';
import { ScamAwarenessBanner } from '../components/ScamAwarenessBanner';
import { JOB_CATEGORIES } from '../data/constants';
import { getDaysRemaining } from '../utils/filterUtils';

const QUICK_CATEGORIES = [
  { name: 'Healthcare', icon: HeartPulse, to: '/schemes?category=Healthcare', desc: 'Ayushman Bharat & medical cover', tone: 'teal' },
  { name: 'Education & Scholarships', icon: GraduationCap, to: '/schemes?category=Education', desc: 'NSP, state & merit aid', tone: 'navy' },
  { name: 'Government Jobs', icon: Briefcase, to: '/jobs', desc: 'UPSC, SSC, Banking & Railways', tone: 'navy' },
  { name: 'Agriculture', icon: Sprout, to: '/schemes?category=Agriculture', desc: 'PM-KISAN & farmer subsidies', tone: 'teal' },
  { name: 'Women Empowerment', icon: Users, to: '/schemes?category=Women%20and%20Child%20Development', desc: 'Financial & family support', tone: 'teal' },
  { name: 'Business & Entrepreneurship', icon: Store, to: '/schemes?category=Business', desc: 'Mudra loans & MSME credit', tone: 'navy' },
  { name: 'Pension & Social Welfare', icon: ShieldCheck, to: '/schemes?category=Pension', desc: 'Atal Pension & senior benefits', tone: 'navy' },
  { name: 'Skill Development', icon: Wrench, to: '/schemes?category=Skill%20Development', desc: 'PMKVY & Vishwakarma toolkits', tone: 'teal' },
];

const HERO_SUGGESTIONS = [
  { label: 'Healthcare', to: '/schemes?category=Healthcare' },
  { label: 'Scholarships', to: '/schemes?category=Education' },
  { label: 'Farmer Aid', to: '/schemes?category=Agriculture' },
  { label: '12th-Pass Jobs', to: '/jobs?q=12th' },
];

export const HomePage: React.FC = () => {
  const { schemes, jobs, communityEvents, user, t, setChatbotOpen } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [imgError, setImgError] = useState(false);
  const navigate = useNavigate();

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      navigate('/schemes');
      return;
    }
    const lower = q.toLowerCase();
    const matchesJob =
      lower.includes('upsc') ||
      lower.includes('ssc') ||
      lower.includes('rrb') ||
      lower.includes('job') ||
      lower.includes('police') ||
      lower.includes('bank');
    navigate(matchesJob ? `/jobs?q=${encodeURIComponent(q)}` : `/schemes?q=${encodeURIComponent(q)}`);
  };

  const closingSoonSchemes = schemes
    .filter((s) => {
      if (s.applicationStatus === 'Expired' || s.applicationStatus === 'Inactive') return false;
      const days = getDaysRemaining(s.deadline);
      return s.applicationStatus === 'Closing Soon' || (days !== null && days >= 0 && days <= 40);
    })
    .slice(0, 3);

  const recommendedSchemes = user
    ? schemes.filter((s) => s.state === 'All India' || s.state === user.state).slice(0, 3)
    : schemes.slice(0, 3);

  const latestJobs = jobs.slice(0, 3);

  return (
    <main>
      {/* Hero Section: Deep Navy with clean architectural motif */}
      <section className="relative bg-[#15345B] text-white overflow-hidden border-b border-[#204A78]">
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 420"
          fill="none"
          className="pointer-events-none absolute inset-0 w-full h-full opacity-20"
          preserveAspectRatio="xMidYMid slice"
        >
          <path d="M-40 360C220 140 520 140 780 360" stroke="#2CB6A7" strokeWidth="1.5" />
          <path d="M440 380C700 170 980 170 1240 380" stroke="#F29D38" strokeWidth="1.2" />
          <circle cx="370" cy="250" r="4" fill="#F29D38" />
          <circle cx="840" cy="274" r="4" fill="#2CB6A7" />
        </svg>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-xs font-semibold tracking-wide text-[#F29D38] uppercase">
                {t.tagline}
              </p>
              <h1 className="mt-3 font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.12] text-balance">
                {t.hero.heading}
              </h1>
              <p className="mt-4 text-base sm:text-lg text-[#E7EEF7] leading-relaxed max-w-2xl">
                {t.hero.subtitle}
              </p>

              {/* High-contrast white search bar */}
              <form onSubmit={handleHeroSearch} className="mt-7 flex flex-col sm:flex-row gap-2.5 max-w-2xl">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#66758A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.hero.searchPlaceholder}
                    aria-label="Search government schemes, jobs and benefits"
                    className="w-full pl-10 pr-4 py-3 rounded-[11px] border border-white/20 bg-white text-sm text-[#243449] placeholder:text-[#66758A] focus:outline-none focus:ring-2 focus:ring-[#F29D38]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-6 py-3 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t.hero.searchButton}
                </button>
              </form>

              {/* Category quick-suggestion shortcuts */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#AAB8C8]">Quick search:</span>
                {HERO_SUGGESTIONS.map((item) => (
                  <Link
                    key={item.label}
                    to={item.to}
                    className="px-2.5 py-1 rounded-[8px] bg-[#204A78] hover:bg-[#2a5c94] text-[#E7EEF7] font-medium transition-colors"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>

              {/* Action Buttons */}
              <div className="mt-6 grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-3">
                <Link
                  to="/eligibility"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold transition-colors whitespace-nowrap shrink-0"
                >
                  <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                  {t.hero.eligibilityCta}
                </Link>
                <Link
                  to="/schemes"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {t.hero.exploreCta} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => setChatbotOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[11px] border border-white/30 bg-[#204A78]/60 hover:bg-[#204A78] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Bot className="w-4 h-4 text-[#2CB6A7]" aria-hidden="true" />
                  {t.hero.assistantCta}
                </button>
              </div>

              <p className="mt-4 text-xs text-[#E7EEF7]/85 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#2CB6A7] shrink-0" aria-hidden="true" />
                <span>{t.hero.trustNote}</span>
              </p>
            </div>

            {/* Hero Image */}
            <div className="lg:col-span-5 flex">
              <div className="w-full rounded-[16px] overflow-hidden border border-[#2d5b8f] bg-[#204A78] relative min-h-[260px] shadow-xl">
                {!imgError ? (
                  <img
                    src="/src/assets/images/hero_civic_india_1795206020531.jpg"
                    alt="Indian citizens exploring government schemes and opportunities together at a digital citizen center"
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="w-full h-full object-cover lg:h-full"
                  />
                ) : (
                  <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center p-6 text-center bg-[#204A78]">
                    <ShieldCheck className="w-12 h-12 text-[#2CB6A7] mb-3" />
                    <p className="font-display font-semibold text-white">JanSathi Citizen Opportunity Hub</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Grounded Metric Strip */}
          <div className="mt-10 pt-8 border-t border-[#204A78] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="font-mono text-2xl font-bold text-white tabular-nums">{schemes.length} Schemes</p>
              <p className="text-xs text-[#AAB8C8] mt-1">Central & State demonstration guides</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-white tabular-nums">{jobs.length} Drives</p>
              <p className="text-xs text-[#AAB8C8] mt-1">UPSC, SSC, Railway, Banking & State posts</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-[#F29D38] tabular-nums">3 Languages</p>
              <p className="text-xs text-[#AAB8C8] mt-1">English, Hindi & Kannada interface</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-[#2CB6A7] tabular-nums">100% Free</p>
              <p className="text-xs text-[#AAB8C8] mt-1">No middlemen · Direct official portal links</p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Access Scheme Categories */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
              {t.sections.quickAccess}
            </h2>
            <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8] max-w-2xl">
              {t.sections.quickAccessSub}
            </p>
          </div>
          <Link to="/schemes" className="text-sm font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline whitespace-nowrap shrink-0">
            Browse all categories
          </Link>
        </div>

        <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {QUICK_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const iconSurface =
              cat.tone === 'teal'
                ? 'bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7]'
                : 'bg-[#E7EEF7] text-[#15345B] dark:bg-[#1E324B] dark:text-[#60A5FA]';
            return (
              <Link
                key={cat.name}
                to={cat.to}
                className="js-card group p-5 hover:border-[#168C83] dark:hover:border-[#2CB6A7] transition-colors flex items-start gap-3.5"
              >
                <div className={`w-10 h-10 rounded-[11px] flex items-center justify-center shrink-0 ${iconSurface}`}>
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-[#15345B] dark:text-[#F1F5F9] group-hover:text-[#168C83] dark:group-hover:text-[#2CB6A7] transition-colors">
                    {cat.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">{cat.desc}</p>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Government Job Categories Strip */}
        <div className="mt-10 js-card p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E2E8F0] dark:border-[#26384F]">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-5 h-5 text-[#356AC3] dark:text-[#60A5FA]" aria-hidden="true" />
              <h3 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Explore Government Recruitment Sectors
              </h3>
            </div>
            <Link to="/jobs" className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
              Open Job Finder
            </Link>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {JOB_CATEGORIES.map((jobCat) => (
              <Link
                key={jobCat}
                to={`/jobs?category=${encodeURIComponent(jobCat)}`}
                className="px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] hover:border-[#15345B] hover:bg-[#E7EEF7] dark:hover:bg-[#1E324B] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] transition-colors"
              >
                {jobCat}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Recommended Schemes */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-[#E2E8F0] dark:border-[#26384F]">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
              {user ? `Recommended Schemes for ${user.state}` : t.sections.recommendedSchemes}
            </h2>
            <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
              High-impact central and state benefits with clear document checklists.
            </p>
          </div>
          <Link to="/schemes" className="text-sm font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline whitespace-nowrap shrink-0">
            All schemes
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          {recommendedSchemes.map((scheme) => (
            <SchemeCard key={scheme.id} scheme={scheme} />
          ))}
        </div>
      </section>

      {/* Closing Soon Opportunities */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-[#E2E8F0] dark:border-[#26384F]">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
              {t.sections.closingSoon}
            </h2>
            <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
              Review submission windows and required certificates early.
            </p>
          </div>
          <Link to="/notifications" className="text-sm font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline whitespace-nowrap shrink-0">
            Deadline calendar
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          {closingSoonSchemes.map((scheme) => (
            <SchemeCard key={scheme.id} scheme={scheme} />
          ))}
        </div>
      </section>

      {/* Latest Government Recruitment */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-[#E2E8F0] dark:border-[#26384F]">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
              {t.sections.latestJobs}
            </h2>
            <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
              Verified recruitment portals across UPSC, SSC, Railway, Banking, Defence & State PSCs.
            </p>
          </div>
          <Link to="/jobs" className="text-sm font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline whitespace-nowrap shrink-0">
            All recruitments
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          {latestJobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      </section>

      {/* How JanSathi Works & AI Eligibility Intro */}
      <section className="bg-[#E7EEF7]/70 dark:bg-[#19283B] border-y border-[#E2E8F0] dark:border-[#26384F] py-14 mt-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                {t.sections.howItWorks}
              </h2>
              <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                Check scheme eligibility transparently in under two minutes without sharing Aadhaar or bank details.
              </p>
            </div>
            <Link
              to="/eligibility"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <ClipboardCheck className="w-4 h-4" /> Start Eligibility Check
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="js-card p-6">
              <p className="font-mono text-sm font-bold text-[#168C83] dark:text-[#2CB6A7]">01. Share Basic Profile</p>
              <h3 className="mt-2 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">No sensitive IDs needed</h3>
              <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                Enter your age, state, education, occupation, and income bracket. We never ask for Aadhaar or bank account numbers to check eligibility.
              </p>
            </div>
            <div className="js-card p-6">
              <p className="font-mono text-sm font-bold text-[#168C83] dark:text-[#2CB6A7]">02. Match & Prepare Documents</p>
              <h3 className="mt-2 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Clear rule-by-rule transparency</h3>
              <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                See why a scheme may match your profile, what needs verification, and tick off required certificates with interactive checklists.
              </p>
            </div>
            <div className="js-card p-6">
              <p className="font-mono text-sm font-bold text-[#168C83] dark:text-[#2CB6A7]">03. Apply on Official Portals</p>
              <h3 className="mt-2 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Direct .gov.in & .nic.in links</h3>
              <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                Submit directly on authoritative government websites and track your reference number, status, and follow-up dates in one place.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Community Awareness + AI Assistant Intro */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 js-card overflow-hidden flex flex-col">
            <div className="h-56 sm:h-64 bg-[#E7EEF7] dark:bg-[#1E324B] overflow-hidden">
              <img
                src="/src/assets/images/community_awareness_camp_1795206022832.jpg"
                alt="Citizens receiving guidance at a local government registration camp"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex-1 flex flex-col justify-between">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  {t.sections.communityHeading}
                </h2>
                <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                  Discover district registration drives, Ayushman health camps, and scholarship help desks near you.
                </p>
                <div className="mt-4 space-y-2.5">
                  {communityEvents.slice(0, 2).map((ev) => (
                    <div key={ev.id} className="pt-2.5 border-t border-[#E2E8F0] dark:border-[#26384F] flex items-start justify-between gap-3 text-sm">
                      <div>
                        <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{ev.title}</p>
                        <p className="text-xs text-[#66758A] dark:text-[#AAB8C8] flex items-center gap-2 mt-0.5">
                          <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3 text-[#168C83] dark:text-[#2CB6A7]" /> {ev.district}, {ev.state}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums"><Calendar className="w-3 h-3 text-[#D99527]" /> {ev.date}</span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-5">
                <Link
                  to="/community"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] bg-[#15345B] hover:bg-[#204A78] text-white text-sm font-semibold transition-colors"
                >
                  Explore Community Camps <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 js-card p-6 flex flex-col justify-between bg-[#E8F5F2]/50 dark:bg-[#19283B]">
            <div>
              <div className="w-11 h-11 rounded-[11px] bg-[#E8F5F2] dark:bg-[#132F35] text-[#168C83] dark:text-[#2CB6A7] flex items-center justify-center border border-[#168C83]/20">
                <Bot className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                {t.sections.aiIntroHeading}
              </h2>
              <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                Ask questions in plain English, Hindi, or Kannada. Get instant answers on required documents, scholarship deadlines, 12th-pass recruitments, and state schemes.
              </p>

              <div className="mt-5 space-y-2">
                <p className="text-xs font-semibold text-[#15345B] dark:text-[#AAB8C8]">Popular Citizen Questions</p>
                {[
                  'How can I get an Ayushman card?',
                  'Government jobs for 12th-pass students?',
                  'What schemes are available in Karnataka?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setChatbotOpen(true)}
                    className="w-full text-left px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#101B2B] hover:border-[#168C83] text-xs font-medium text-[#243449] dark:text-[#F1F5F9] transition-colors cursor-pointer"
                  >
                    “{q}”
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 space-y-4">
              <button
                type="button"
                onClick={() => setChatbotOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Bot className="w-4 h-4" /> Open AI Assistant
              </button>
              <ScamAwarenessBanner compact />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};
