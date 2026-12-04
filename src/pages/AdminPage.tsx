import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  CheckCircle2,
  ShieldAlert,
  Users,
  FileText,
  Briefcase,
  Calendar,
  RefreshCw,
  Database,
  Rss,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { INDIAN_STATES, JOB_CATEGORIES, SCHEME_CATEGORIES } from '../data/constants';
import { CommunityEvent, JobCategory, SchemeCategory } from '../types';

export const AdminPage: React.FC = () => {
  const {
    schemes,
    firestoreSchemesCount,
    isFirestoreCatalogLive,
    isVerifiedFirebaseAdmin,
    serverFeed,
    autoSyncEnabled,
    setAutoSyncEnabled,
    isSyncingFeed,
    latestSyncLog,
    syncGovtSchemesNow,
    seedCatalogToFirestore,
    jobs,
    communityEvents,
    reports,
    recentActivity,
    addScheme,
    updateScheme,
    deleteScheme,
    addJob,
    updateJob,
    deleteJob,
    addCommunityEvent,
    updateReportStatus,
  } = useApp();

  const [section, setSection] = useState<'analytics' | 'schemes' | 'jobs' | 'community' | 'reports'>('analytics');
  const [syncNotice, setSyncNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const [sTitle, setSTitle] = useState('');
  const [sCategory, setSCategory] = useState<SchemeCategory>('Healthcare');
  const [sDept, setSDept] = useState('');
  const [sLevel, setSLevel] = useState<'Central' | 'State'>('Central');
  const [sState, setSState] = useState('All India');
  const [sDesc, setSDesc] = useState('');
  const [sBenefit, setSBenefit] = useState('');
  const [sUrl, setSUrl] = useState('https://india.gov.in');

  const [jTitle, setJTitle] = useState('');
  const [jOrg, setJOrg] = useState('');
  const [jCategory, setJCategory] = useState<JobCategory>('SSC');
  const [jVacancies, setJVacancies] = useState('500');
  const [jClosing, setJClosing] = useState('2026-12-25');
  const [jUrl, setJUrl] = useState('https://ssc.gov.in');

  const [eTitle, setETitle] = useState('');
  const [eType, setEType] = useState<CommunityEvent['type']>('Registration Camp');
  const [eState, setEState] = useState('Karnataka');
  const [eDistrict, setEDistrict] = useState('');
  const [eDate, setEDate] = useState('2026-12-12');
  const [eDesc, setEDesc] = useState('');

  const upcomingDeadlinesCount =
    schemes.filter((s) => s.deadline !== 'Ongoing').length + jobs.length;

  const schemeCategoryCounts = SCHEME_CATEGORIES.slice(0, 6).map((cat) => ({
    label: cat.split(' ')[0],
    count: schemes.filter((s) => s.category === cat).length,
  }));

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Admin & Moderation Console
          </h1>
          <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Manage schemes, government recruitments, official source verification, community camps, and citizen accuracy reports.
          </p>
        </div>
      </div>

      {/* KPI Metrics Strip */}
      <section className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="js-card p-5">
          <div className="flex items-center justify-between text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span>Demo Citizen Profiles</span>
            <Users className="w-4 h-4 text-[#356AC3] dark:text-[#60A5FA]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">1,284</p>
          <p className="mt-1 text-[11px] text-[#66758A] dark:text-[#94A3B8]">Sample platform metric</p>
        </div>

        <div className="js-card p-5">
          <div className="flex items-center justify-between text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span>Total Schemes</span>
            <FileText className="w-4 h-4 text-[#168C83] dark:text-[#2CB6A7]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">{schemes.length}</p>
          <p className="mt-1 text-[11px] text-[#66758A] dark:text-[#94A3B8]">{schemes.filter((s) => s.verifiedSource).length} verified portals</p>
        </div>

        <div className="js-card p-5">
          <div className="flex items-center justify-between text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span>Total Gov Jobs</span>
            <Briefcase className="w-4 h-4 text-[#356AC3] dark:text-[#60A5FA]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">{jobs.length}</p>
          <p className="mt-1 text-[11px] text-[#66758A] dark:text-[#94A3B8]">{jobs.filter((j) => j.verifiedSource).length} verified portals</p>
        </div>

        <div className="js-card p-5">
          <div className="flex items-center justify-between text-xs text-[#66758A] dark:text-[#AAB8C8]">
            <span>Upcoming Deadlines</span>
            <Calendar className="w-4 h-4 text-[#D99527]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">{upcomingDeadlinesCount}</p>
          <p className="mt-1 text-[11px] text-[#66758A] dark:text-[#94A3B8]">
            {(() => {
              const pending = reports.filter((r) => r.status === 'Pending Review').length;
              return `${pending} ${pending === 1 ? 'report' : 'reports'} pending`;
            })()}
          </p>
        </div>
      </section>

      {/* Admin Section Tabs */}
      <div className="mt-6 flex items-center gap-2 overflow-x-auto pb-2" role="tablist">
        {[
          { id: 'analytics', label: 'Analytics & Activity' },
          { id: 'schemes', label: `Manage Schemes (${schemes.length})` },
          { id: 'jobs', label: `Manage Jobs (${jobs.length})` },
          { id: 'community', label: `Community (${communityEvents.length})` },
          { id: 'reports', label: `Reported Info (${reports.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={section === t.id}
            onClick={() => setSection(t.id as typeof section)}
            className={`px-4 py-2 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              section === t.id
                ? 'bg-[#15345B] text-white'
                : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {section === 'analytics' && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 js-card p-6">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Schemes by Category (Catalog Breakdown)
            </h2>
            <div className="mt-6 space-y-3">
              {schemeCategoryCounts.map((item) => (
                <div key={item.label} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <span className="col-span-3 font-medium text-[#243449] dark:text-[#CBD5E1] truncate">{item.label}</span>
                  <div className="col-span-7 h-3 rounded-full bg-[#E7EEF7] dark:bg-[#101B2B] overflow-hidden">
                    <div
                      className="h-full bg-[#168C83] rounded-full"
                      style={{ width: `${Math.max(12, item.count * 25)}%` }}
                    />
                  </div>
                  <span className="col-span-2 text-right font-mono font-semibold text-[#15345B] dark:text-[#F1F5F9] tabular-nums">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-8 pt-6 border-t border-[#E2E8F0] dark:border-[#26384F]">
              <h3 className="text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9] mb-3">
                Sample Weekly Citizen Checks (Mon–Sun)
              </h3>
              <svg viewBox="0 0 420 110" className="w-full h-28" role="img" aria-label="Sample weekly eligibility check trend">
                <polyline
                  fill="none"
                  stroke="#168C83"
                  strokeWidth="2.5"
                  points="20,85 80,68 140,72 200,45 260,38 320,25 390,18"
                />
                {[
                  { x: 20, y: 85, d: 'Mon' },
                  { x: 80, y: 68, d: 'Tue' },
                  { x: 140, y: 72, d: 'Wed' },
                  { x: 200, y: 45, d: 'Thu' },
                  { x: 260, y: 38, d: 'Fri' },
                  { x: 320, y: 25, d: 'Sat' },
                  { x: 390, y: 18, d: 'Sun' },
                ].map((pt) => (
                  <g key={pt.d}>
                    <circle cx={pt.x} cy={pt.y} r="4" fill="#F29D38" />
                    <text x={pt.x} y="105" textAnchor="middle" fontSize="10" fill="#66758A">
                      {pt.d}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </section>

          <section className="lg:col-span-5 js-card p-6">
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Recent User & Moderator Activity</h2>
            <ul className="mt-4 divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-xs">
              {recentActivity.slice(0, 8).map((act) => (
                <li key={act.id} className="py-3 flex items-center justify-between gap-2">
                  <span className="text-[#243449] dark:text-[#CBD5E1]">{act.action}</span>
                  <span className="font-mono text-[#94A3B8] tabular-nums shrink-0">{act.timestamp}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {section === 'schemes' && (
        <div className="mt-6 space-y-6">
          {/* Firestore Database & Automatic Govt Portal Sync Panel */}
          <section
            aria-label="Government Scheme Auto-Sync and Firestore Database"
            className="js-card p-6 border-l-4 border-l-[#168C83] space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-[#168C83] dark:text-[#2CB6A7]">
                    <Database className="w-4 h-4" />
                    {isFirestoreCatalogLive
                      ? `Firestore Live (${firestoreSchemesCount} in DB)`
                      : 'Firestore Connecting…'}
                  </span>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <span className="text-[#66758A] dark:text-[#AAB8C8]">
                    {isVerifiedFirebaseAdmin
                      ? 'Verified Firebase Admin (Direct Firestore Writes Active)'
                      : 'Demo / Citizen View (Sign in as verified admin rahunlsingh743@gmail.com to persist globally)'}
                  </span>
                </div>
                <h2 className="mt-1.5 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  Automatic Government Portal Sync
                </h2>
                <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                  Automatically polls verified free official government feeds (PIB RSS, NewsOnAir, and authorized portal connectors) on a 6–12 hour cadence, checks duplicates/expiries against Supabase, and queues new findings as pending verification.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="flex items-center gap-2 px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B]">
                  <span className="text-xs font-semibold text-[#243449] dark:text-[#E2E8F0]">Auto-Sync</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSyncEnabled}
                    aria-label="Toggle automatic government scheme sync"
                    onClick={() => setAutoSyncEnabled(!autoSyncEnabled)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                      autoSyncEnabled ? 'bg-[#168C83]' : 'bg-[#CBD5E1] dark:bg-[#334155]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 ${
                        autoSyncEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isSyncingFeed}
                  onClick={async () => {
                    setSyncNotice(null);
                    const res = await syncGovtSchemesNow({ publishToFirestore: false });
                    if (!res.ok) {
                      setSyncNotice({
                        type: 'error',
                        message: res.error || 'Could not reach government scheme sync service.',
                      });
                    } else if (res.discoveredCount === 0) {
                      setSyncNotice({
                        type: 'info',
                        message: 'Catalog is already up to date with the latest official government portal releases.',
                      });
                    } else {
                      setSyncNotice({
                        type: 'success',
                        message: `Discovered ${res.discoveredCount} new official announcement(s) queued as pending verification.`,
                      });
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingFeed ? 'animate-spin' : ''}`} />
                  {isSyncingFeed ? 'Checking Official Portals…' : 'Sync New Govt Schemes Now'}
                </button>

                {isVerifiedFirebaseAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      setSyncNotice(null);
                      const res = await seedCatalogToFirestore();
                      if (!res.ok) {
                        setSyncNotice({ type: 'error', message: res.error || 'Seed failed.' });
                      } else if (res.count === 0) {
                        setSyncNotice({ type: 'info', message: 'All curated core schemes are already stored in Firestore.' });
                      } else {
                        setSyncNotice({
                          type: 'success',
                          message: `Seeded ${res.count} core government schemes into Firestore.`,
                        });
                      }
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] hover:border-[#168C83] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 text-[#168C83]" />
                    Seed Core Catalog to Firestore
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-[#66758A] dark:text-[#AAB8C8] pt-2 border-t border-[#E2E8F0] dark:border-[#26384F]">
              <span className="font-mono tabular-nums">
                Last Server Feed Check:{' '}
                <strong className="text-[#15345B] dark:text-[#F1F5F9]">
                  {serverFeed.lastCheckedAt
                    ? new Date(serverFeed.lastCheckedAt).toLocaleString()
                    : latestSyncLog?.checkedAt
                      ? new Date(latestSyncLog.checkedAt).toLocaleString()
                      : 'Pending initial background check'}
                </strong>
              </span>
              <span>
                Sources: {serverFeed.sourcesChecked.join(' · ')}
              </span>
            </div>

            {syncNotice && (
              <div
                role="status"
                className={`p-3 rounded-[10px] text-xs font-medium ${
                  syncNotice.type === 'error'
                    ? 'bg-[#D94B4B]/10 text-[#B42318] dark:text-[#FCA5A5] border border-[#D94B4B]/30'
                    : syncNotice.type === 'success'
                      ? 'bg-[#21865B]/10 text-[#166534] dark:text-[#6EE7B7] border border-[#21865B]/30'
                      : 'bg-[#356AC3]/10 text-[#1D4ED8] dark:text-[#93C5FD] border border-[#356AC3]/30'
                }`}
              >
                {syncNotice.message}
              </div>
            )}

            {(serverFeed.rssHeadlines.length > 0 || serverFeed.discoveryReport) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {serverFeed.rssHeadlines.length > 0 && (
                  <div className="p-3.5 rounded-[10px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F]">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-[#15345B] dark:text-[#F1F5F9] mb-2">
                      <Rss className="w-3.5 h-3.5 text-[#F29D38]" /> Official Government Feed Headlines
                    </p>
                    <ul className="space-y-1.5 text-[11px]">
                      {serverFeed.rssHeadlines.slice(0, 4).map((h) => (
                        <li key={h.link} className="truncate">
                          <a
                            href={h.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#168C83] dark:text-[#2CB6A7] hover:underline"
                          >
                            {h.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {serverFeed.discoveryReport && (
                  <div className="p-3.5 rounded-[10px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-[#15345B] dark:text-[#F1F5F9]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#168C83]" /> Discovery &amp; Verification Pipeline Summary
                    </p>
                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                      <div>
                        <span className="text-[#66758A] dark:text-[#94A3B8]">Discovered: </span>
                        <strong className="text-[#15345B] dark:text-[#F1F5F9]">{serverFeed.discoveryReport.opportunitiesDiscovered}</strong>
                      </div>
                      <div>
                        <span className="text-[#66758A] dark:text-[#94A3B8]">Inserted: </span>
                        <strong className="text-[#15345B] dark:text-[#F1F5F9]">{serverFeed.discoveryReport.insertedCount}</strong>
                      </div>
                      <div>
                        <span className="text-[#66758A] dark:text-[#94A3B8]">Pending: </span>
                        <strong className="text-[#B45309] dark:text-[#FBBF24]">{serverFeed.discoveryReport.pendingVerificationCount}</strong>
                      </div>
                      <div>
                        <span className="text-[#66758A] dark:text-[#94A3B8]">Duplicates: </span>
                        <strong className="text-[#15345B] dark:text-[#F1F5F9]">{serverFeed.discoveryReport.duplicatesSkippedCount}</strong>
                      </div>
                      <div>
                        <span className="text-[#66758A] dark:text-[#94A3B8]">Expired: </span>
                        <strong className="text-[#15345B] dark:text-[#F1F5F9]">{serverFeed.discoveryReport.expiredDetectedCount}</strong>
                      </div>
                      <div>
                        <span className="text-[#66758A] dark:text-[#94A3B8]">Rejected: </span>
                        <strong className="text-[#15345B] dark:text-[#F1F5F9]">{serverFeed.discoveryReport.rejectedCount}</strong>
                      </div>
                    </div>
                    {serverFeed.discoveryReport.writeBlockedReason && (
                      <p className="text-[11px] text-[#66758A] dark:text-[#AAB8C8]">
                        {serverFeed.discoveryReport.writeBlockedReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!sTitle.trim() || !sDept.trim()) return;
              const isGov = sUrl.includes('.gov.in') || sUrl.includes('.nic.in');
              await addScheme({
                title: sTitle.trim(),
                category: sCategory,
                department: sDept.trim(),
                level: sLevel,
                state: sLevel === 'Central' ? 'All India' : sState,
                description: sDesc.trim() || 'Added via JanSathi Admin Console.',
                benefits: [sBenefit.trim() || 'Verify benefit amount on official portal.'],
                eligibilitySummary: 'Refer official guidelines for full household eligibility.',
                eligibilityRules: { states: [sLevel === 'Central' ? 'All India' : sState] },
                requiredDocuments: ['Government Photo ID', 'Residence / Income Proof'],
                applicationSteps: ['Visit official portal and submit application.'],
                faqs: [],
                deadline: 'Ongoing',
                applicationStatus: 'Open',
                officialWebsite: sUrl.trim(),
                isDemoSample: !isGov,
                verificationLabel: isGov ? 'Verified Official Portal' : 'Demonstration Sample',
                verifiedSource: isGov,
                isPublished: true,
                sourceFeed: 'Admin Console Entry',
              });
              setSTitle('');
              setSDept('');
              setSDesc('');
              setSBenefit('');
            }}
            className="js-card p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Add New Government Scheme</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={sTitle}
                onChange={(e) => setSTitle(e.target.value)}
                placeholder="Scheme Title"
                aria-label="New Scheme Title"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <select
                aria-label="New Scheme Category"
                value={sCategory}
                onChange={(e) => setSCategory(e.target.value as SchemeCategory)}
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                {SCHEME_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={sDept}
                onChange={(e) => setSDept(e.target.value)}
                placeholder="Ministry / Department"
                aria-label="Department"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <select
                aria-label="Scheme Level"
                value={sLevel}
                onChange={(e) => setSLevel(e.target.value as 'Central' | 'State')}
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                <option value="Central">Central</option>
                <option value="State">State</option>
              </select>
              {sLevel === 'State' && (
                <select
                  aria-label="Scheme State"
                  value={sState}
                  onChange={(e) => setSState(e.target.value)}
                  className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="url"
                value={sUrl}
                onChange={(e) => setSUrl(e.target.value)}
                placeholder="Official Portal URL"
                aria-label="Official Portal URL"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="text"
                value={sBenefit}
                onChange={(e) => setSBenefit(e.target.value)}
                placeholder="Key Benefit Summary"
                aria-label="Key Benefit Summary"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="text"
                value={sDesc}
                onChange={(e) => setSDesc(e.target.value)}
                placeholder="Short Description"
                aria-label="Scheme Description"
                className="sm:col-span-2 px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
            <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold cursor-pointer">
              <Plus className="w-4 h-4" /> Add Scheme
            </button>
          </form>

          <div className="js-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8]">
                <tr>
                  <th className="py-3 px-4">Scheme</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#26384F]">
                {schemes.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]/40">
                    <td className="py-3 px-4 font-semibold text-[#15345B] dark:text-[#F1F5F9]">{s.title}</td>
                    <td className="py-3 px-4 text-[#66758A] dark:text-[#CBD5E1]">{s.category}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          updateScheme(s.id, {
                            verifiedSource: !s.verifiedSource,
                            verificationLabel: !s.verifiedSource ? 'Verified Official Portal' : 'Demonstration Sample',
                          })
                        }
                        className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                          s.verifiedSource ? 'text-[#21865B] dark:text-[#34D399]' : 'text-[#D99527] dark:text-[#F29D38]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {s.verificationLabel}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => deleteScheme(s.id)}
                        aria-label={`Delete scheme ${s.title}`}
                        className="p-1.5 text-[#94A3B8] hover:text-[#D94B4B] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'jobs' && (
        <div className="mt-6 space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!jTitle.trim() || !jOrg.trim()) return;
              addJob({
                title: jTitle.trim(),
                organization: jOrg.trim(),
                category: jCategory,
                level: 'Central',
                state: 'All India',
                vacancies: jVacancies,
                qualification: 'Graduate / Equivalent (Verify official PDF)',
                minQualificationLevel: 'Graduate',
                ageLimit: '18 – 30 years',
                salaryInfo: 'As per 7th CPC / Official Notification',
                openingDate: new Date().toISOString().slice(0, 10),
                closingDate: jClosing,
                applicationFee: 'Refer official notice',
                officialNotificationUrl: jUrl,
                applyUrl: jUrl,
                selectionProcess: ['Written Exam', 'Document Verification'],
                description: 'Added via JanSathi Admin Console.',
                isDemoSample: true,
                verificationLabel: 'Demonstration Sample',
                verifiedSource: false,
              });
              setJTitle('');
              setJOrg('');
            }}
            className="js-card p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Add Government Job Listing</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={jTitle}
                onChange={(e) => setJTitle(e.target.value)}
                placeholder="Job / Exam Title"
                aria-label="Job Title"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="text"
                required
                value={jOrg}
                onChange={(e) => setJOrg(e.target.value)}
                placeholder="Organization (e.g., SSC, RRB)"
                aria-label="Organization"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <select
                aria-label="Job Category"
                value={jCategory}
                onChange={(e) => setJCategory(e.target.value as JobCategory)}
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                {JOB_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={jVacancies}
                onChange={(e) => setJVacancies(e.target.value)}
                placeholder="Vacancies"
                aria-label="Vacancies"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="date"
                value={jClosing}
                onChange={(e) => setJClosing(e.target.value)}
                aria-label="Closing Date"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="url"
                value={jUrl}
                onChange={(e) => setJUrl(e.target.value)}
                placeholder="Official Notification URL"
                aria-label="Notification URL"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
            <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold cursor-pointer">
              <Plus className="w-4 h-4" /> Add Recruitment
            </button>
          </form>

          <div className="js-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8]">
                <tr>
                  <th className="py-3 px-4">Recruitment</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Closes</th>
                  <th className="py-3 px-4">Source Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#26384F]">
                {jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]/40">
                    <td className="py-3 px-4 font-semibold text-[#15345B] dark:text-[#F1F5F9]">{j.title}</td>
                    <td className="py-3 px-4 text-[#66758A] dark:text-[#CBD5E1]">{j.category}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#243449] dark:text-[#F1F5F9]">{j.closingDate}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          updateJob(j.id, {
                            verifiedSource: !j.verifiedSource,
                            verificationLabel: !j.verifiedSource ? 'Verified Official Portal' : 'Demonstration Sample',
                          })
                        }
                        className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                          j.verifiedSource ? 'text-[#21865B] dark:text-[#34D399]' : 'text-[#D99527] dark:text-[#F29D38]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {j.verificationLabel}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => deleteJob(j.id)}
                        aria-label={`Delete job ${j.title}`}
                        className="p-1.5 text-[#94A3B8] hover:text-[#D94B4B] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'community' && (
        <div className="mt-6 space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!eTitle.trim() || !eDistrict.trim()) return;
              addCommunityEvent({
                title: eTitle.trim(),
                type: eType,
                state: eState,
                district: eDistrict.trim(),
                location: `${eDistrict.trim()} Civic Center`,
                date: eDate,
                time: '10:00 AM – 04:00 PM',
                description: eDesc.trim() || 'Citizen awareness and documentation support camp.',
                registrationInfo: 'Walk-in registration open; free citizen assistance.',
                organizer: 'JanSathi Community Cell',
              });
              setETitle('');
              setEDistrict('');
              setEDesc('');
            }}
            className="js-card p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">Publish Community Announcement / Camp</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={eTitle}
                onChange={(e) => setETitle(e.target.value)}
                placeholder="Camp / Announcement Title"
                aria-label="Event title"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <select
                aria-label="Event type"
                value={eType}
                onChange={(e) => setEType(e.target.value as CommunityEvent['type'])}
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                <option value="Registration Camp">Registration Camp</option>
                <option value="Health Camp">Health Camp</option>
                <option value="Scholarship Awareness">Scholarship Awareness</option>
                <option value="State Announcement">State Announcement</option>
              </select>
              <select
                aria-label="Event State"
                value={eState}
                onChange={(e) => setEState(e.target.value)}
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={eDistrict}
                onChange={(e) => setEDistrict(e.target.value)}
                placeholder="District"
                aria-label="Event district"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="date"
                value={eDate}
                onChange={(e) => setEDate(e.target.value)}
                aria-label="Event date"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
              <input
                type="text"
                value={eDesc}
                onChange={(e) => setEDesc(e.target.value)}
                placeholder="Brief details"
                aria-label="Event description"
                className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
              />
            </div>
            <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-4 h-4" /> Publish Announcement
            </button>
          </form>

          <div className="space-y-3">
            {communityEvents.map((ev) => (
              <div key={ev.id} className="js-card p-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{ev.title}</p>
                  <p className="text-[#66758A] dark:text-[#AAB8C8] mt-0.5">{ev.type} · {ev.district}, {ev.state} · {ev.date}</p>
                </div>
                <span className="font-mono text-[#168C83] dark:text-[#2CB6A7] font-semibold tabular-nums shrink-0">{ev.registeredCount} joined</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'reports' && (
        <div className="mt-6 space-y-4">
          {reports.map((rep) => (
            <article key={rep.id} className="js-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                    <ShieldAlert className="w-4 h-4 text-[#D99527]" />
                    <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{rep.reason}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{rep.createdAt}</span>
                  </div>
                  <h2 className="mt-1.5 font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">{rep.targetTitle}</h2>
                  <p className="mt-1 text-sm text-[#243449] dark:text-[#CBD5E1]">{rep.details}</p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      rep.status === 'Verified & Updated'
                        ? 'text-[#21865B] dark:text-[#34D399]'
                        : rep.status === 'Dismissed'
                          ? 'text-[#66758A]'
                          : 'text-[#D99527] dark:text-[#F29D38]'
                    }`}
                  >
                    {rep.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateReportStatus(rep.id, 'Verified & Updated')}
                    className="px-3 py-1.5 rounded-[10px] bg-[#21865B] text-white text-xs font-semibold cursor-pointer"
                  >
                    Mark Verified
                  </button>
                  <button
                    type="button"
                    onClick={() => updateReportStatus(rep.id, 'Dismissed')}
                    className="px-3 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#243449] dark:text-[#F1F5F9] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
};
