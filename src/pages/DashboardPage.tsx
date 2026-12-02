import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  LayoutDashboard,
  Bookmark,
  ClipboardList,
  Bell,
  Users,
  MapPin,
  Bot,
  Star,
  Plus,
  Trash2,
  ArrowRight,
  Phone,
  Clock,
  User as UserIcon,
  Edit3,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateProfileCompletion, evaluateFamilyMemberMatches } from '../utils/eligibilityEngine';
import { SchemeCard } from '../components/SchemeCard';
import { JobCard } from '../components/JobCard';
import { JanSathiLogo } from '../components/JanSathiLogo';
import { UserProfile } from '../components/UserProfile';
import { SAMPLE_CSCS } from '../data/community';
import { EDUCATION_LEVELS, INDIAN_STATES, OCCUPATIONS } from '../data/constants';
import { FamilyMember } from '../types';

type DashboardTab = 'overview' | 'profile' | 'saved' | 'family' | 'csc' | 'feedback';

export const DashboardPage: React.FC = () => {
  const {
    user,
    firebaseUser,
    isFirebaseVerified,
    resendEmailVerification,
    refreshEmailVerification,
    loginWithDemo,
    schemes,
    jobs,
    supabaseSchemes,
    supabaseJobs,
    savedSchemeIds,
    savedJobIds,
    applications,
    notifications,
    recentActivity,
    setChatbotOpen,
    addFamilyMember,
    removeFamilyMember,
    feedbackList,
    submitFeedback,
  } = useApp();

  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const validTabs: DashboardTab[] = ['overview', 'profile', 'saved', 'family', 'csc', 'feedback'];
  const [tab, setTabState] = useState<DashboardTab>(
    initialTab && validTabs.includes(initialTab as DashboardTab) ? (initialTab as DashboardTab) : 'overview',
  );
  const [verifyMsg, setVerifyMsg] = useState('');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab && validTabs.includes(paramTab as DashboardTab)) {
      setTabState(paramTab as DashboardTab);
    }
  }, [searchParams]);

  const setTab = (next: DashboardTab) => {
    setTabState(next);
    if (next === 'overview') {
      setSearchParams({});
    } else {
      setSearchParams({ tab: next });
    }
  };

  const [fmName, setFmName] = useState('');
  const [fmRelation, setFmRelation] = useState<FamilyMember['relation']>('Parent');
  const [fmAge, setFmAge] = useState('55');
  const [fmGender, setFmGender] = useState<FamilyMember['gender']>('Male');
  const [fmEducation, setFmEducation] = useState<string>(EDUCATION_LEVELS[1]);
  const [fmOccupation, setFmOccupation] = useState<string>(OCCUPATIONS[1]);
  const [fmIncome, setFmIncome] = useState('180000');

  const [cscState, setCscState] = useState(user?.state || 'All');

  const [fbRating, setFbRating] = useState(5);
  const [fbCategory, setFbCategory] = useState('Overall Platform');
  const [fbComment, setFbComment] = useState('');
  const [fbThanks, setFbThanks] = useState(false);

  if (!user) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="js-card p-8 sm:p-10">
          <div className="flex justify-center mb-4">
            <JanSathiLogo variant="full" theme="light" size="md" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Sign in to view your Citizen Dashboard
          </h1>
          <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Track saved schemes, manage application statuses, discover family opportunities, and locate nearby Common Service Centres.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link to="/login" className="px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold">
              Sign In
            </Link>
            <Link to="/register" className="px-5 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9]">
              Create Account
            </Link>
            <button
              type="button"
              onClick={() => loginWithDemo('citizen')}
              className="px-5 py-2.5 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold cursor-pointer"
            >
              Try Demo Citizen Dashboard
            </button>
          </div>
        </div>
      </main>
    );
  }

  const completion = calculateProfileCompletion(user);
  const allSchemesForSaved = [...supabaseSchemes, ...schemes.filter((s) => !supabaseSchemes.some((api) => api.id === s.id))];
  const allJobsForSaved = [...supabaseJobs, ...jobs.filter((j) => !supabaseJobs.some((api) => api.id === j.id))];
  const savedSchemes = allSchemesForSaved.filter((s) => savedSchemeIds.includes(s.id));
  const savedJobs = allJobsForSaved.filter((j) => savedJobIds.includes(j.id));
  const recommendedSchemes = schemes.filter((s) => s.state === 'All India' || s.state === user.state).slice(0, 2);
  const recommendedJobs = jobs.slice(0, 2);
  const upcomingDeadlines = jobs.slice(0, 3);
  const filteredCscs = cscState === 'All' ? SAMPLE_CSCS : SAMPLE_CSCS.filter((c) => c.state === cscState);

  const navItems: { id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'profile', label: 'My Profile', icon: UserIcon },
    { id: 'saved', label: `Saved (${savedSchemes.length + savedJobs.length})`, icon: Bookmark },
    { id: 'family', label: 'Family Discovery', icon: Users },
    { id: 'csc', label: 'Nearby CSC Finder', icon: MapPin },
    { id: 'feedback', label: 'Feedback & Rating', icon: Star },
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Desktop Sidebar */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="js-card p-5">
            <div className="pb-4 mb-4 border-b border-[#E2E8F0] dark:border-[#26384F]">
              <JanSathiLogo variant="full" theme="light" size="sm" />
            </div>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[#15345B] text-[#F29D38] flex items-center justify-center font-bold text-base shrink-0">
                {user.fullName.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9] truncate">{user.fullName}</p>
                <p className="text-xs text-[#66758A] dark:text-[#AAB8C8] truncate">
                  {user.district}, {user.state}
                </p>
              </div>
            </div>

            {/* Profile Completion */}
            <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F]">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#66758A] dark:text-[#AAB8C8]">Profile Completion</span>
                <span className="font-mono font-bold text-[#168C83] dark:text-[#2CB6A7] tabular-nums">{completion}%</span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-[#E7EEF7] dark:bg-[#101B2B] overflow-hidden">
                <div className="h-full bg-[#168C83] rounded-full" style={{ width: `${completion}%` }} />
              </div>
            </div>

            <nav aria-label="Dashboard sections" className="mt-5 flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-[11px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#168C83] text-white'
                        : 'text-[#243449] dark:text-[#AAB8C8] hover:bg-[#E7EEF7] dark:hover:bg-[#1E324B]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}

              <Link
                to="/applications"
                className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-[11px] text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] hover:bg-[#E7EEF7] dark:hover:bg-[#1E324B] whitespace-nowrap shrink-0"
              >
                <ClipboardList className="w-4 h-4" />
                My Applications ({applications.length})
              </Link>

              <Link
                to="/notifications"
                className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-[11px] text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] hover:bg-[#E7EEF7] dark:hover:bg-[#1E324B] whitespace-nowrap shrink-0"
              >
                <Bell className="w-4 h-4" />
                Notifications ({notifications.filter((n) => !n.read).length})
              </Link>
            </nav>
          </div>

          <button
            type="button"
            onClick={() => setChatbotOpen(true)}
            className="w-full rounded-[15px] border border-[#168C83]/30 bg-[#E8F5F2] dark:bg-[#132F35] p-4 text-left hover:border-[#168C83] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-[#168C83] dark:text-[#2CB6A7] font-bold text-sm">
              <Bot className="w-5 h-5" /> AI Assistant Shortcut
            </div>
            <p className="mt-1 text-xs text-[#243449] dark:text-[#AAB8C8]">
              Ask about eligibility, documents, or state-specific schemes.
            </p>
          </button>
        </aside>

        {/* Main Content */}
        <div className="lg:col-span-9 space-y-6">
          {firebaseUser && user.id === firebaseUser.uid && !isFirebaseVerified && (
            <div className="rounded-[15px] border border-[#D99527]/40 bg-[#D99527]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs">
                <p className="font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  Verify your email ({firebaseUser.email}) to sync your saved schemes & applications to the cloud
                </p>
                {verifyMsg && (
                  <p className="mt-1 font-medium text-[#168C83] dark:text-[#2CB6A7]">{verifyMsg}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await refreshEmailVerification();
                    setVerifyMsg(
                      res.verified
                        ? 'Email verified! Your profile is now synced.'
                        : res.error || 'Still pending — click the link in your email inbox first.',
                    );
                  }}
                  className="px-3 py-1.5 rounded-[9px] bg-[#168C83] text-white text-xs font-semibold cursor-pointer"
                >
                  Check Status
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await resendEmailVerification();
                    setVerifyMsg(res.ok ? 'Verification email sent!' : res.error || 'Unable to send email.');
                  }}
                  className="px-3 py-1.5 rounded-[9px] border border-[#15345B]/25 dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] cursor-pointer"
                >
                  Resend Email
                </button>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <>
              <section className="js-card p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                      Welcome back, {user.fullName.split(' ')[0]}
                    </h1>
                    <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                      {user.occupation} · {user.educationQualification} · {user.state}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTab('profile')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:border-[#168C83] whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" /> Edit Profile
                    </button>
                    <Link
                      to="/eligibility"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold whitespace-nowrap"
                    >
                      Run Full Eligibility Check <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>

                <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">Saved Schemes</p>
                    <p className="font-mono text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] tabular-nums mt-0.5">
                      {savedSchemes.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">Saved Jobs</p>
                    <p className="font-mono text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] tabular-nums mt-0.5">
                      {savedJobs.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">Tracked Applications</p>
                    <p className="font-mono text-2xl font-bold text-[#168C83] dark:text-[#2CB6A7] tabular-nums mt-0.5">
                      {applications.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">Unread Alerts</p>
                    <p className="font-mono text-2xl font-bold text-[#D99527] dark:text-[#F29D38] tabular-nums mt-0.5">
                      {notifications.filter((n) => !n.read).length}
                    </p>
                  </div>
                </div>
              </section>

              <section>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                    Recommended Schemes for You
                  </h2>
                  <Link to="/schemes" className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
                    Explore all
                  </Link>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {recommendedSchemes.map((s) => (
                    <SchemeCard key={s.id} scheme={s} />
                  ))}
                </div>
              </section>

              <section>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                    Recommended Government Recruitments
                  </h2>
                  <Link to="/jobs" className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
                    View all jobs
                  </Link>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {recommendedJobs.map((j) => (
                    <JobCard key={j.id} job={j} />
                  ))}
                </div>
              </section>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section className="js-card p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">Upcoming Deadlines</h2>
                    <Link to="/notifications" className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
                      Calendar
                    </Link>
                  </div>
                  <ul className="mt-4 divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-xs">
                    {upcomingDeadlines.map((j) => (
                      <li key={j.id} className="py-2.5 flex items-center justify-between gap-2">
                        <Link to={`/jobs/${j.id}`} className="font-medium text-[#243449] dark:text-[#E2E8F0] hover:text-[#168C83] truncate">
                          {j.title}
                        </Link>
                        <span className="font-mono font-semibold text-[#D99527] dark:text-[#F29D38] shrink-0 tabular-nums">{j.closingDate}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="js-card p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">Recent Activity</h2>
                    <Link to="/applications" className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7] hover:underline">
                      My Applications
                    </Link>
                  </div>
                  <ul className="mt-4 divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-xs">
                    {recentActivity.slice(0, 5).map((act) => (
                      <li key={act.id} className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[#243449] dark:text-[#CBD5E1] truncate">{act.action}</span>
                        <span className="font-mono text-[#94A3B8] shrink-0 tabular-nums">{act.timestamp}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )}

          {tab === 'profile' && <UserProfile />}

          {tab === 'saved' && (
            <section className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Saved Opportunities</h1>
                <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                  Your bookmarked government schemes and recruitment notifications.
                </p>
              </div>

              {savedSchemes.length === 0 && savedJobs.length === 0 ? (
                <div className="js-card p-8 text-center">
                  <p className="text-sm text-[#66758A] dark:text-[#AAB8C8]">You have not saved any schemes or jobs yet.</p>
                  <Link to="/schemes" className="mt-4 inline-block px-4 py-2 rounded-[11px] bg-[#168C83] text-white text-xs font-semibold">
                    Browse Schemes
                  </Link>
                </div>
              ) : (
                <>
                  {savedSchemes.length > 0 && (
                    <div>
                      <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] mb-3">
                        Saved Schemes ({savedSchemes.length})
                      </h2>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {savedSchemes.map((s) => (
                          <SchemeCard key={s.id} scheme={s} />
                        ))}
                      </div>
                    </div>
                  )}
                  {savedJobs.length > 0 && (
                    <div>
                      <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] mb-3">
                        Saved Recruitments ({savedJobs.length})
                      </h2>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {savedJobs.map((j) => (
                          <JobCard key={j.id} job={j} />
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {tab === 'family' && (
            <section className="space-y-6">
              <div className="js-card p-6">
                <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  Family Opportunity Discovery
                </h1>
                <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                  Add household members (parents, spouse, children) to discover schemes such as PM-KISAN, Sukanya Samriddhi, or Senior Citizen welfare tailored to each family member.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!fmName.trim()) return;
                    addFamilyMember({
                      name: fmName.trim(),
                      relation: fmRelation,
                      age: Number(fmAge) || 30,
                      gender: fmGender,
                      education: fmEducation,
                      occupation: fmOccupation,
                      annualIncome: Number(fmIncome) || 150000,
                    });
                    setFmName('');
                  }}
                  className="mt-5 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <input
                    type="text"
                    required
                    value={fmName}
                    onChange={(e) => setFmName(e.target.value)}
                    placeholder="Family Member Name"
                    aria-label="Family Member Name"
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                  <select
                    aria-label="Relation"
                    value={fmRelation}
                    onChange={(e) => setFmRelation(e.target.value as FamilyMember['relation'])}
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    <option value="Parent">Parent</option>
                    <option value="Spouse">Spouse</option>
                    <option value="Child">Child</option>
                    <option value="Senior Dependent">Senior Dependent</option>
                    <option value="Sibling">Sibling</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={105}
                    value={fmAge}
                    onChange={(e) => setFmAge(e.target.value)}
                    placeholder="Age"
                    aria-label="Family member age"
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                  <select
                    aria-label="Family member gender"
                    value={fmGender}
                    onChange={(e) => setFmGender(e.target.value as FamilyMember['gender'])}
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                  <select
                    aria-label="Family member occupation"
                    value={fmOccupation}
                    onChange={(e) => setFmOccupation(e.target.value)}
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    {OCCUPATIONS.map((occ) => (
                      <option key={occ} value={occ}>
                        {occ}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Family member education"
                    value={fmEducation}
                    onChange={(e) => setFmEducation(e.target.value)}
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    {EDUCATION_LEVELS.map((ed) => (
                      <option key={ed} value={ed}>
                        {ed}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={fmIncome}
                    onChange={(e) => setFmIncome(e.target.value)}
                    placeholder="Annual Income (INR)"
                    aria-label="Annual Income"
                    className="px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                  <button
                    type="submit"
                    className="sm:col-span-2 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Add Family Member & Match Schemes
                  </button>
                </form>
              </div>

              {(user.familyMembers || []).map((member) => {
                const matches = evaluateFamilyMemberMatches(member, user.state, schemes).slice(0, 3);
                return (
                  <div key={member.id} className="js-card p-6">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                          {member.name} ({member.relation})
                        </h2>
                        <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
                          {member.age} yrs · {member.gender} · {member.occupation}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFamilyMember(member.id)}
                        aria-label={`Remove ${member.name}`}
                        className="p-2 rounded-lg text-[#94A3B8] hover:text-[#D94B4B] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
                      {matches.map((m) => (
                        <Link
                          key={m.scheme.id}
                          to={`/schemes/${m.scheme.id}`}
                          className="p-3.5 rounded-[12px] border border-[#E2E8F0] dark:border-[#26384F] hover:border-[#168C83] transition-colors"
                        >
                          <p className="text-[11px] font-semibold text-[#21865B] dark:text-[#34D399]">{m.status}</p>
                          <p className="mt-1 text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9] line-clamp-1">
                            {m.scheme.shortTitle || m.scheme.title}
                          </p>
                          <p className="mt-1 text-xs text-[#66758A] dark:text-[#AAB8C8] line-clamp-2">{m.scheme.benefits[0]}</p>
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {tab === 'csc' && (
            <section className="space-y-6">
              <div className="js-card overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
                <div className="md:col-span-5 h-52 md:h-auto bg-[#E7EEF7] dark:bg-[#1E324B]">
                  <img
                    src="/src/assets/images/csc_digital_kendra_1795206022844.jpg"
                    alt="Common Service Centre digital kiosk desk"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="md:col-span-7 p-6 flex flex-col justify-center">
                  <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                    Nearby Common Service Centre (CSC) Finder
                  </h1>
                  <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8] leading-relaxed">
                    Prefer in-person assistance for biometric e-KYC, income certificates, or form uploads? Locate verified CSC / Grama One / Seva Kendra facilitation desks.
                  </p>
                  <div className="mt-4">
                    <label htmlFor="csc-state" className="block text-xs font-semibold text-[#66758A] dark:text-[#AAB8C8] mb-1">
                      Filter by State
                    </label>
                    <select
                      id="csc-state"
                      value={cscState}
                      onChange={(e) => setCscState(e.target.value)}
                      className="px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    >
                      <option value="All">All Listed States</option>
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredCscs.length === 0 ? (
                  <div className="md:col-span-2 js-card p-6 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                    No demonstration CSC entries listed for {cscState} yet. Visit locator.csccloud.in for the full national directory.
                  </div>
                ) : (
                  filteredCscs.map((c) => (
                    <article key={c.id} className="js-card p-5">
                      <p className="text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7]">
                        {c.district} · {c.state}
                      </p>
                      <h2 className="mt-1 font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9]">{c.name}</h2>
                      <p className="mt-2 text-xs text-[#243449] dark:text-[#CBD5E1]">{c.address}</p>
                      <div className="mt-3 space-y-1 text-xs text-[#66758A] dark:text-[#AAB8C8]">
                        <p className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> {c.hours}</p>
                        <p className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> {c.phone}</p>
                      </div>
                      <p className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] text-xs text-[#243449] dark:text-[#CBD5E1]">
                        Services: {c.services.join(' · ')}
                      </p>
                    </article>
                  ))
                )}
              </div>
            </section>
          )}

          {tab === 'feedback' && (
            <section className="space-y-6">
              <div className="js-card p-6">
                <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                  Citizen Feedback & Platform Rating
                </h1>
                <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8]">
                  Help us make scheme explanations clearer and easier for first-time applicants.
                </p>

                {fbThanks && (
                  <div className="mt-4 p-3 rounded-[10px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#21865B]/30 text-xs text-[#21865B] dark:text-[#34D399] font-medium">
                    Thank you! Your feedback has been recorded.
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!fbComment.trim()) return;
                    submitFeedback(fbRating, fbComment.trim(), fbCategory);
                    setFbComment('');
                    setFbThanks(true);
                  }}
                  className="mt-5 space-y-4"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-2">Rating</p>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setFbRating(star)}
                          aria-label={`Rate ${star} out of 5`}
                          className={`p-2 rounded-[10px] border cursor-pointer ${
                            fbRating >= star
                              ? 'border-[#F29D38] bg-[#F29D38]/15 text-[#D99527] dark:text-[#F29D38]'
                              : 'border-[#E2E8F0] dark:border-[#26384F] text-[#94A3B8]'
                          }`}
                        >
                          <Star className={`w-4 h-4 ${fbRating >= star ? 'fill-current' : ''}`} />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="fb-cat" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                        Feature Area
                      </label>
                      <select
                        id="fb-cat"
                        value={fbCategory}
                        onChange={(e) => setFbCategory(e.target.value)}
                        className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                      >
                        <option value="Overall Platform">Overall Platform</option>
                        <option value="Eligibility Checker">Eligibility Checker</option>
                        <option value="Job Finder">Job Finder</option>
                        <option value="AI Assistant">AI Assistant</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="fb-comment" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                      Your Suggestions
                    </label>
                    <textarea
                      id="fb-comment"
                      required
                      rows={3}
                      value={fbComment}
                      onChange={(e) => setFbComment(e.target.value)}
                      placeholder="Share how we can improve regional language support or scheme clarity..."
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                    />
                  </div>

                  <button type="submit" className="px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold cursor-pointer">
                    Submit Feedback
                  </button>
                </form>
              </div>

              <div className="space-y-3">
                {feedbackList.map((f) => (
                  <div key={f.id} className="js-card p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">{f.userName} · {f.category}</span>
                      <span className="font-mono font-bold text-[#D99527] dark:text-[#F29D38] tabular-nums">{f.rating}/5 ★</span>
                    </div>
                    <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#CBD5E1]">{f.comment}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
};
