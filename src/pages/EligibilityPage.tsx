import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRight,
  ArrowLeft,
  ExternalLink,
  Bookmark,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EDUCATION_LEVELS, INCOME_RANGES, INDIAN_STATES, OCCUPATIONS } from '../data/constants';
import { EligibilityInput, EligibilityMatchStatus, EligibilityResult } from '../types';
import { evaluateSchemeEligibility } from '../utils/eligibilityEngine';
import { ScamAwarenessBanner } from '../components/ScamAwarenessBanner';

const INTEREST_OPTIONS = [
  'Healthcare',
  'Education',
  'Employment',
  'Agriculture',
  'Business',
  'Housing',
  'Social welfare',
];

export const EligibilityPage: React.FC = () => {
  const { schemes, user, savedSchemeIds, toggleSaveScheme, logActivity } = useApp();

  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  const [results, setResults] = useState<EligibilityResult[] | null>(null);
  const [statusFilter, setStatusFilter] = useState<'All' | EligibilityMatchStatus>('All');

  const [form, setForm] = useState<EligibilityInput>({
    age: user?.age || 22,
    gender: (user?.gender as EligibilityInput['gender']) || 'Prefer not to say',
    state: user?.state || 'Karnataka',
    district: user?.district || '',
    qualification: user?.educationQualification || 'Undergraduate / Graduate',
    educationStatus: user?.occupation === 'Student' ? 'Currently Studying' : 'Completed',
    incomeRange: (user?.annualIncomeRange as EligibilityInput['incomeRange']) || '1.5 - 3 Lakh',
    occupation: user?.occupation || 'Student',
    interests: user?.interests?.length ? user.interests : ['Healthcare', 'Education'],
  });

  const toggleInterest = (item: string) => {
    setForm((prev) => ({
      ...prev,
      interests: prev.interests.includes(item)
        ? prev.interests.filter((x) => x !== item)
        : [...prev.interests, item],
    }));
  };

  const handleNext = () => {
    setError('');
    if (step === 1) {
      if (!form.age || form.age < 1 || form.age > 110) {
        setError('Please enter a valid age between 1 and 110.');
        return;
      }
      if (!form.state) {
        setError('Please select your State.');
        return;
      }
      if (!form.district.trim()) {
        setError('Please enter your District name.');
        return;
      }
    }
    if (step === 4) {
      if (form.interests.length === 0) {
        setError('Please select at least one area of interest.');
        return;
      }
      const computed = evaluateSchemeEligibility(form, schemes);
      setResults(computed);
      logActivity(`Completed AI Eligibility Check (${form.state}, ${form.occupation})`);
      return;
    }
    setStep((s) => s + 1);
  };

  const statusMeta: Record<
    EligibilityMatchStatus,
    { label: string; colorClass: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    'Potential Match': {
      label: 'Potential Match',
      colorClass: 'text-[#21865B] dark:text-[#34D399]',
      icon: CheckCircle2,
    },
    'Needs Verification': {
      label: 'Needs Verification',
      colorClass: 'text-[#D99527] dark:text-[#F29D38]',
      icon: AlertTriangle,
    },
    'Not Eligible': {
      label: 'Not Eligible',
      colorClass: 'text-[#66758A] dark:text-[#AAB8C8]',
      icon: XCircle,
    },
  };

  const visibleResults =
    results?.filter((r) => (statusFilter === 'All' ? true : r.status === statusFilter)) || [];

  const potentialCount = results?.filter((r) => r.status === 'Potential Match').length || 0;
  const verifyCount = results?.filter((r) => r.status === 'Needs Verification').length || 0;

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="pb-6 border-b border-[#E2E8F0] dark:border-[#26384F]">
        <h1 className="font-display text-3xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
          AI Eligibility Checker
        </h1>
        <p className="mt-1.5 text-sm text-[#66758A] dark:text-[#AAB8C8]">
          Answer 4 quick steps to discover government schemes matching your profile. Final confirmation always happens on official government portals.
        </p>
      </div>

      {!results ? (
        <section className="mt-8 js-card p-6 sm:p-8">
          {/* Progress Steps */}
          <div className="grid grid-cols-4 gap-2 mb-8">
            {[
              { num: 1, title: 'Personal' },
              { num: 2, title: 'Education' },
              { num: 3, title: 'Financial' },
              { num: 4, title: 'Interests' },
            ].map((s) => (
              <div key={s.num} className="space-y-1.5">
                <div
                  className={`h-2 rounded-full transition-colors ${
                    step >= s.num ? 'bg-[#168C83]' : 'bg-[#E2E8F0] dark:bg-[#26384F]'
                  }`}
                />
                <p
                  className={`text-xs font-semibold ${
                    step === s.num ? 'text-[#168C83] dark:text-[#2CB6A7]' : 'text-[#66758A] dark:text-[#AAB8C8]'
                  }`}
                >
                  0{s.num}. {s.title}
                </p>
              </div>
            ))}
          </div>

          {error && (
            <div role="alert" className="mb-5 p-3.5 rounded-[11px] border border-[#D94B4B]/40 bg-[#D94B4B]/10 text-xs font-medium text-[#D94B4B] dark:text-[#F87171]">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Step 1: Personal Details</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="elig-age" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    Age (Years) *
                  </label>
                  <input
                    id="elig-age"
                    type="number"
                    min={1}
                    max={110}
                    value={form.age}
                    onChange={(e) => setForm({ ...form, age: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                </div>

                <div>
                  <label htmlFor="elig-gender" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    Gender (Optional)
                  </label>
                  <select
                    id="elig-gender"
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value as EligibilityInput['gender'] })}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    <option value="Prefer not to say">Prefer not to say</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="elig-state" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    State / UT *
                  </label>
                  <select
                    id="elig-state"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="elig-district" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    District *
                  </label>
                  <input
                    id="elig-district"
                    type="text"
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    placeholder="e.g., Bengaluru Urban, Pune, Varanasi"
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Step 2: Education</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="elig-qual" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    Highest Qualification
                  </label>
                  <select
                    id="elig-qual"
                    value={form.qualification}
                    onChange={(e) => setForm({ ...form, qualification: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    {EDUCATION_LEVELS.map((ed) => (
                      <option key={ed} value={ed}>
                        {ed}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="elig-edstatus" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    Current Education Status
                  </label>
                  <select
                    id="elig-edstatus"
                    value={form.educationStatus}
                    onChange={(e) =>
                      setForm({ ...form, educationStatus: e.target.value as EligibilityInput['educationStatus'] })
                    }
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    <option value="Currently Studying">Currently Studying</option>
                    <option value="Completed">Completed</option>
                    <option value="Not Enrolled">Not Enrolled</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Step 3: Financial & Occupation Details</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="elig-income" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    Annual Family Income Range
                  </label>
                  <select
                    id="elig-income"
                    value={form.incomeRange}
                    onChange={(e) => setForm({ ...form, incomeRange: e.target.value as EligibilityInput['incomeRange'] })}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    {INCOME_RANGES.map((r) => (
                      <option key={r.label} value={r.label}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="elig-occ" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1.5">
                    Primary Occupation
                  </label>
                  <select
                    id="elig-occ"
                    value={form.occupation}
                    onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9]"
                  >
                    {OCCUPATIONS.map((occ) => (
                      <option key={occ} value={occ}>
                        {occ}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">Step 4: Select Your Interests</h2>
              <p className="text-sm text-[#66758A] dark:text-[#AAB8C8]">
                Choose the categories most relevant to you or your household.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {INTEREST_OPTIONS.map((item) => {
                  const active = form.interests.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleInterest(item)}
                      aria-pressed={active}
                      className={`px-4 py-3 rounded-[11px] border text-sm font-semibold text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7]'
                          : 'border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8] hover:border-[#168C83]'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Navigation Buttons */}
          <div className="mt-8 pt-5 border-t border-[#E2E8F0] dark:border-[#26384F] flex items-center justify-between gap-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep((s) => s - 1);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-semibold text-[#243449] dark:text-[#F1F5F9] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> Previous
              </button>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={handleNext}
              className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-[11px] text-sm font-bold transition-colors cursor-pointer ${
                step === 4
                  ? 'bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B]'
                  : 'bg-[#168C83] hover:bg-[#12776f] text-white'
              }`}
            >
              {step === 4 ? 'Check Eligibility Results' : 'Continue'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      ) : (
        <section className="mt-8 space-y-6">
          {/* Summary Banner */}
          <div className="js-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Personalized Eligibility Assessment
              </h2>
              <p className="mt-1 text-sm text-[#243449] dark:text-[#AAB8C8] tabular-nums">
                Found <span className="font-bold text-[#21865B] dark:text-[#34D399]">{potentialCount} Potential Matches</span> and{' '}
                <span className="font-bold text-[#D99527] dark:text-[#F29D38]">{verifyCount} Needing Verification</span> for {form.state} ({form.occupation}, {form.incomeRange}).
              </p>
              <p className="mt-1 text-xs text-[#66758A] dark:text-[#94A3B8]">
                Disclaimer: Indicative screening only. Authoritative eligibility is confirmed exclusively by official government departments.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setResults(null);
                setStep(1);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Re-check Profile
            </button>
          </div>

          {/* Filter Results */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter eligibility results">
            {(['All', 'Potential Match', 'Needs Verification', 'Not Eligible'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#168C83] text-white'
                    : 'bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="space-y-4">
            {visibleResults.map(({ scheme, status, reasons, missingRequirements }) => {
              const meta = statusMeta[status];
              const StatusIcon = meta.icon;
              const isSaved = savedSchemeIds.includes(scheme.id);

              return (
                <article key={scheme.id} className="js-card p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`inline-flex items-center gap-1.5 font-bold ${meta.colorClass}`}>
                          <StatusIcon className="w-4 h-4" /> {meta.label}
                        </span>
                        <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                        <span className="text-[#168C83] dark:text-[#2CB6A7] font-semibold">{scheme.category}</span>
                        <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                        <span className="text-[#66758A] dark:text-[#AAB8C8]">{scheme.department}</span>
                      </div>
                      <h3 className="mt-2 font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                        <Link to={`/schemes/${scheme.id}`} className="hover:text-[#168C83] dark:hover:text-[#2CB6A7]">
                          {scheme.title}
                        </Link>
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleSaveScheme(scheme.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-xs font-semibold cursor-pointer ${
                        isSaved
                          ? 'border-[#168C83] bg-[#E8F5F2] text-[#168C83] dark:bg-[#132F35] dark:text-[#2CB6A7]'
                          : 'border-[#E2E8F0] dark:border-[#26384F] text-[#243449] dark:text-[#AAB8C8]'
                      }`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                      {isSaved ? 'Saved' : 'Save'}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] text-xs">
                    <div>
                      <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Why You May Qualify</p>
                      <ul className="mt-1.5 space-y-1 text-[#66758A] dark:text-[#AAB8C8] list-disc pl-4">
                        {reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">
                        {missingRequirements.length > 0 ? 'Missing / To Verify' : 'Key Benefits'}
                      </p>
                      <ul className="mt-1.5 space-y-1 text-[#66758A] dark:text-[#AAB8C8] list-disc pl-4">
                        {(missingRequirements.length > 0 ? missingRequirements : scheme.benefits.slice(0, 2)).map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">Required Documents</p>
                      <ul className="mt-1.5 space-y-1 text-[#66758A] dark:text-[#AAB8C8] list-disc pl-4">
                        {scheme.requiredDocuments.slice(0, 3).map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
                      Key Benefit: <span className="text-[#15345B] dark:text-[#F1F5F9] font-semibold">{scheme.benefits[0]}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/schemes/${scheme.id}`}
                        className="px-3.5 py-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]"
                      >
                        Full Guide
                      </Link>
                      <a
                        href={scheme.officialWebsite}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold"
                      >
                        Official Portal <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <ScamAwarenessBanner />
        </section>
      )}
    </main>
  );
};
