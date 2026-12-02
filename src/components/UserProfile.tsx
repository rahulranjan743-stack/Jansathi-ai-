import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Edit3,
  Globe,
  Loader2,
  Mail,
  MapPin,
  Phone,
  ShieldAlert,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  EDUCATION_LEVELS,
  INCOME_RANGES,
  INDIAN_STATES,
  OCCUPATIONS,
  SCHEME_CATEGORIES,
} from '../data/constants';
import { Language, ReminderPreferences } from '../types';
import { calculateProfileCompletion } from '../utils/eligibilityEngine';
import {
  PROFILE_LIMITS,
  ProfileValidationErrors,
  buildProfileUpdatesFromSanitized,
  validateProfileForm,
} from '../utils/profileValidation';

interface UserProfileProps {
  standalone?: boolean;
}

const LANGUAGE_LABELS: Record<Language, string> = {
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  kn: 'ಕನ್ನಡ (Kannada)',
};

function parseFriendlySaveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unable to save profile.');
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied by Firestore rules. Please confirm your email or phone is verified and try again.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw;
}

export const UserProfile: React.FC<UserProfileProps> = ({ standalone = false }) => {
  const {
    user,
    firebaseUser,
    isFirebaseVerified,
    isSyncedFirebaseSession,
    language,
    reminderPrefs,
    updateProfile,
    resendEmailVerification,
    refreshEmailVerification,
    loginWithDemo,
  } = useApp();

  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [verifyMsg, setVerifyMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<ProfileValidationErrors>({});

  // Draft form state
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [age, setAge] = useState('25');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other' | ''>('');
  const [stateName, setStateName] = useState<string>(INDIAN_STATES[11]);
  const [district, setDistrict] = useState('');
  const [educationQualification, setEducationQualification] = useState<string>(EDUCATION_LEVELS[4]);
  const [occupation, setOccupation] = useState<string>(OCCUPATIONS[0]);
  const [annualIncomeRange, setAnnualIncomeRange] = useState<string>(INCOME_RANGES[1].label);
  const [interests, setInterests] = useState<string[]>([]);
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(language);
  const [draftReminderPrefs, setDraftReminderPrefs] = useState<ReminderPreferences>(reminderPrefs);

  const hydrateDraftFromUser = () => {
    if (!user) return;
    setFullName(user.fullName || '');
    setPhoneNumber(user.phoneNumber || '');
    setAge(String(user.age || 25));
    setGender(user.gender || '');
    setStateName(user.state || INDIAN_STATES[11]);
    setDistrict(user.district || '');
    setEducationQualification(user.educationQualification || EDUCATION_LEVELS[4]);
    setOccupation(user.occupation || OCCUPATIONS[0]);
    setAnnualIncomeRange(user.annualIncomeRange || INCOME_RANGES[1].label);
    setInterests(user.interests || []);
    setPreferredLanguage(user.preferredLanguage || language);
    setDraftReminderPrefs(user.reminderPrefs || reminderPrefs);
    setFieldErrors({});
  };

  useEffect(() => {
    if (!isEditing) {
      hydrateDraftFromUser();
    }
  }, [user, language, reminderPrefs, isEditing]);

  if (!user) {
    return (
      <div className={standalone ? 'max-w-3xl mx-auto px-4 py-12' : ''}>
        <div className="js-card p-8 text-center">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#E7EEF7] dark:bg-[#1E324B] text-[#15345B] dark:text-[#2CB6A7] flex items-center justify-center mb-4">
            <UserIcon className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9]">
            Sign in to view your Citizen Profile
          </h1>
          <p className="mt-2 text-sm text-[#66758A] dark:text-[#AAB8C8]">
            Manage your saved name, state & district location, and scheme alert preferences with Firebase Firestore sync.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/login"
              className="px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-sm font-bold"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="px-5 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-sm font-semibold text-[#15345B] dark:text-[#F1F5F9]"
            >
              Create Account
            </Link>
            <button
              type="button"
              onClick={() => loginWithDemo('citizen')}
              className="px-5 py-2.5 rounded-[11px] bg-[#168C83] hover:bg-[#12776f] text-white text-sm font-semibold cursor-pointer"
            >
              Try Demo Citizen Profile
            </button>
          </div>
        </div>
      </div>
    );
  }

  const completion = calculateProfileCompletion(user);
  const activeLanguage = user.preferredLanguage || language;
  const activeReminders = user.reminderPrefs || reminderPrefs;

  const handleToggleInterest = (category: string) => {
    setInterests((prev) => {
      if (prev.includes(category)) {
        return prev.filter((item) => item !== category);
      }
      if (prev.length >= PROFILE_LIMITS.interestsMax) {
        return prev;
      }
      return [...prev, category];
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMessage('');
    setSaveError('');

    const validation = validateProfileForm({
      fullName,
      state: stateName,
      district,
      age,
      gender,
      educationQualification,
      occupation,
      annualIncomeRange,
      phoneNumber,
      interests,
      preferredLanguage,
      reminderPrefs: draftReminderPrefs,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setSaveError('Please fix the highlighted profile fields before saving.');
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const updates = buildProfileUpdatesFromSanitized(validation.sanitized);
      const res = await updateProfile(updates);
      setIsEditing(false);
      setSaveMessage(
        res.syncedToFirestore
          ? 'Profile changes saved to Firebase Firestore.'
          : 'Profile changes updated locally (sign in with a verified Firebase account for cloud sync).',
      );
    } catch (err) {
      setSaveError(parseFriendlySaveError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    hydrateDraftFromUser();
    setSaveError('');
    setIsEditing(false);
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-sm text-[#243449] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#168C83]';

  return (
    <section
      aria-label="Citizen Profile"
      className={standalone ? 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6' : 'space-y-6'}
    >
      {/* Profile Header Card */}
      <div className="js-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-full bg-[#15345B] text-[#F29D38] flex items-center justify-center font-display font-bold text-xl shrink-0">
              {user.fullName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl font-bold text-[#15345B] dark:text-[#F1F5F9] truncate">
                  {user.fullName}
                </h1>
                {isSyncedFirebaseSession ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[8px] bg-[#E8F5F2] dark:bg-[#132F35] text-[#21865B] dark:text-[#34D399] text-[11px] font-semibold">
                    <Cloud className="w-3 h-3" /> Synced to Firestore
                  </span>
                ) : firebaseUser && !isFirebaseVerified ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[8px] bg-[#D99527]/15 text-[#D99527] dark:text-[#F29D38] text-[11px] font-semibold">
                    <ShieldAlert className="w-3 h-3" /> Verification Pending
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[8px] bg-[#E7EEF7] dark:bg-[#1E324B] text-[#204A78] dark:text-[#AAB8C8] text-[11px] font-semibold">
                    Demo Preview Profile
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[#66758A] dark:text-[#AAB8C8] flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" />
                  {user.district ? `${user.district}, ${user.state}` : user.state}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" />
                  {LANGUAGE_LABELS[activeLanguage]}
                </span>
              </p>
            </div>
          </div>

          {!isEditing && (
            <button
              type="button"
              onClick={() => {
                setSaveMessage('');
                setSaveError('');
                hydrateDraftFromUser();
                setIsEditing(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit Profile
            </button>
          )}
        </div>

        {/* Completion meter */}
        <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-[#26384F]">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-[#66758A] dark:text-[#AAB8C8]">
              Profile Completeness (used for eligibility accuracy)
            </span>
            <span className="font-mono font-bold text-[#168C83] dark:text-[#2CB6A7] tabular-nums">{completion}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#E7EEF7] dark:bg-[#101B2B] overflow-hidden">
            <div
              className="h-full bg-[#168C83] rounded-full transition-all duration-300"
              style={{ width: `${completion}%` }}
            />
          </div>
        </div>
      </div>

      {/* Email verification notice for unverified Firebase users */}
      {firebaseUser && user.id === firebaseUser.uid && !isFirebaseVerified && (
        <div className="rounded-[15px] border border-[#D99527]/40 bg-[#D99527]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Verify your email ({firebaseUser.email}) to sync profile edits directly to Firestore
            </p>
            {verifyMsg && <p className="mt-1 font-medium text-[#168C83] dark:text-[#2CB6A7]">{verifyMsg}</p>}
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const res = await refreshEmailVerification();
                setVerifyMsg(
                  res.verified
                    ? 'Email verified! Your profile is now synced with Firestore.'
                    : res.error || 'Verification still pending — click the link in your inbox first.',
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
                setVerifyMsg(res.ok ? 'Verification email sent!' : res.error || 'Unable to resend verification email.');
              }}
              className="px-3 py-1.5 rounded-[9px] border border-[#15345B]/25 dark:border-[#26384F] text-xs font-semibold text-[#15345B] dark:text-[#F1F5F9] cursor-pointer"
            >
              Resend Email
            </button>
          </div>
        </div>
      )}

      {/* Feedback alerts */}
      {saveMessage && (
        <div
          role="status"
          className="rounded-[12px] border border-[#21865B]/30 bg-[#E8F5F2] dark:bg-[#132F35] p-3.5 flex items-center justify-between gap-3 text-xs font-medium text-[#21865B] dark:text-[#34D399]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {saveMessage}
          </span>
          <button
            type="button"
            onClick={() => setSaveMessage('')}
            aria-label="Dismiss save confirmation"
            className="p-1 rounded hover:bg-[#21865B]/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="rounded-[12px] border border-[#D94B4B]/40 bg-[#D94B4B]/10 p-3.5 flex items-start gap-2 text-xs font-medium text-[#D94B4B]"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{saveError}</span>
        </div>
      )}

      {/* View Mode vs Edit Mode */}
      {!isEditing ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Basic Information */}
          <div className="js-card p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-[#168C83] dark:text-[#2CB6A7]" />
              Basic Information
            </h2>
            <dl className="divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Full Name</dt>
                <dd className="font-semibold text-[#15345B] dark:text-[#F1F5F9] text-right">{user.fullName}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8] flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" /> Email
                </dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right truncate max-w-[220px]">
                  {user.email || 'Not provided'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8] flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5" /> Mobile Number
                </dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right">
                  {user.phoneNumber || 'Not added'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Age & Gender</dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right">
                  {user.age} yrs · {user.gender || 'Not specified'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Location & Background */}
          <div className="js-card p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#168C83] dark:text-[#2CB6A7]" />
              Location & Eligibility Profile
            </h2>
            <dl className="divide-y divide-[#E2E8F0] dark:divide-[#26384F] text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">State / UT</dt>
                <dd className="font-semibold text-[#15345B] dark:text-[#F1F5F9] text-right">{user.state}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">District</dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right">
                  {user.district || 'Not specified'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Education</dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right">
                  {user.educationQualification}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Occupation</dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right">{user.occupation}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#66758A] dark:text-[#AAB8C8]">Annual Family Income</dt>
                <dd className="font-medium text-[#243449] dark:text-[#E2E8F0] text-right">{user.annualIncomeRange}</dd>
              </div>
            </dl>
          </div>

          {/* Preferences */}
          <div className="js-card p-6 md:col-span-2 space-y-5">
            <h2 className="font-display text-base font-bold text-[#15345B] dark:text-[#F1F5F9] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F29D38]" />
              Saved Preferences & Interests
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-[12px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F] space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8] flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7]" />
                  Language & Alert Preferences
                </p>
                <ul className="space-y-1.5 text-sm">
                  <li className="flex items-center justify-between">
                    <span className="text-[#66758A] dark:text-[#AAB8C8]">Preferred Language</span>
                    <span className="font-semibold text-[#15345B] dark:text-[#F1F5F9]">
                      {LANGUAGE_LABELS[activeLanguage]}
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-[#66758A] dark:text-[#AAB8C8]">Email Deadline Alerts</span>
                    <span className="font-semibold text-[#168C83] dark:text-[#2CB6A7]">
                      {activeReminders.emailAlerts ? 'Enabled' : 'Paused'}
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-[#66758A] dark:text-[#AAB8C8]">Reminder Lead Time</span>
                    <span className="font-mono font-semibold text-[#15345B] dark:text-[#F1F5F9]">
                      {activeReminders.deadlineDaysBefore} days before
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-[#66758A] dark:text-[#AAB8C8]">Scholarship & Job Alerts</span>
                    <span className="font-medium text-[#243449] dark:text-[#E2E8F0]">
                      {[
                        activeReminders.scholarshipUpdates ? 'Scholarships' : null,
                        activeReminders.jobNotifications ? 'Gov Jobs' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'None'}
                    </span>
                  </li>
                </ul>
              </div>

              <div className="p-4 rounded-[12px] bg-[#F5F7FA] dark:bg-[#101B2B] border border-[#E2E8F0] dark:border-[#26384F]">
                <p className="text-xs font-bold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8] mb-3">
                  Preferred Opportunity Categories
                </p>
                {user.interests && user.interests.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {user.interests.map((interest) => (
                      <span
                        key={interest}
                        className="px-3 py-1 rounded-[9px] bg-[#E8F5F2] dark:bg-[#132F35] border border-[#168C83]/25 text-xs font-semibold text-[#168C83] dark:text-[#2CB6A7]"
                      >
                        {interest}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
                    No categories selected yet. Click Edit Profile to choose your areas of interest.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="js-card p-6 space-y-6" noValidate>
          <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#26384F] pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#15345B] dark:text-[#F1F5F9]">
                Edit Profile & Preferences
              </h2>
              <p className="text-xs text-[#66758A] dark:text-[#AAB8C8]">
                Update your name, location, eligibility details, and opportunity alert preferences.
              </p>
            </div>
          </div>

          {/* Section 1: Basic Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="profile-fullname" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Full Name *
              </label>
              <input
                id="profile-fullname"
                type="text"
                required
                maxLength={PROFILE_LIMITS.fullNameMax}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={Boolean(fieldErrors.fullName)}
                className={inputClass}
                placeholder="Enter your full name"
              />
              {fieldErrors.fullName && (
                <p role="alert" className="mt-1 text-xs text-[#D94B4B]">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-phone" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Mobile Number (Optional)
              </label>
              <input
                id="profile-phone"
                type="tel"
                maxLength={PROFILE_LIMITS.phoneMax}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                aria-invalid={Boolean(fieldErrors.phoneNumber)}
                className={inputClass}
                placeholder="+91 9876543210"
              />
              {fieldErrors.phoneNumber && (
                <p role="alert" className="mt-1 text-xs text-[#D94B4B]">
                  {fieldErrors.phoneNumber}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-age" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Age *
              </label>
              <input
                id="profile-age"
                type="number"
                min={PROFILE_LIMITS.ageMin}
                max={PROFILE_LIMITS.ageMax}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                aria-invalid={Boolean(fieldErrors.age)}
                className={inputClass}
              />
              {fieldErrors.age && (
                <p role="alert" className="mt-1 text-xs text-[#D94B4B]">
                  {fieldErrors.age}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-gender" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Gender (Optional)
              </label>
              <select
                id="profile-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as 'Male' | 'Female' | 'Other' | '')}
                className={inputClass}
              >
                <option value="">Prefer not to specify</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          {/* Section 2: Location & Background */}
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="profile-state" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                State / Union Territory *
              </label>
              <select
                id="profile-state"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                aria-invalid={Boolean(fieldErrors.state)}
                className={inputClass}
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              {fieldErrors.state && (
                <p role="alert" className="mt-1 text-xs text-[#D94B4B]">
                  {fieldErrors.state}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-district" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                District / City
              </label>
              <input
                id="profile-district"
                type="text"
                maxLength={PROFILE_LIMITS.districtMax}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                aria-invalid={Boolean(fieldErrors.district)}
                className={inputClass}
                placeholder="e.g. Bengaluru Urban, Pune, Lucknow"
              />
              {fieldErrors.district && (
                <p role="alert" className="mt-1 text-xs text-[#D94B4B]">
                  {fieldErrors.district}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-education" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Highest Education
              </label>
              <select
                id="profile-education"
                value={educationQualification}
                onChange={(e) => setEducationQualification(e.target.value)}
                className={inputClass}
              >
                {EDUCATION_LEVELS.map((ed) => (
                  <option key={ed} value={ed}>
                    {ed}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="profile-occupation" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Primary Occupation
              </label>
              <select
                id="profile-occupation"
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                className={inputClass}
              >
                {OCCUPATIONS.map((occ) => (
                  <option key={occ} value={occ}>
                    {occ}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="profile-income" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                Annual Household Income Bracket
              </label>
              <select
                id="profile-income"
                value={annualIncomeRange}
                onChange={(e) => setAnnualIncomeRange(e.target.value)}
                className={inputClass}
              >
                {INCOME_RANGES.map((inc) => (
                  <option key={inc.label} value={inc.label}>
                    {inc.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Section 3: Preferences */}
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-4">
            <h3 className="font-display text-sm font-bold text-[#15345B] dark:text-[#F1F5F9]">
              Language, Alerts & Opportunity Preferences
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="profile-language" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                  Preferred Language
                </label>
                <select
                  id="profile-language"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value as Language)}
                  className={inputClass}
                >
                  <option value="en">English</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                  <option value="kn">ಕನ್ನಡ (Kannada)</option>
                </select>
              </div>

              <div>
                <label htmlFor="profile-deadline-days" className="block text-xs font-semibold text-[#243449] dark:text-[#AAB8C8] mb-1">
                  Deadline Reminder Lead Time
                </label>
                <select
                  id="profile-deadline-days"
                  value={draftReminderPrefs.deadlineDaysBefore}
                  onChange={(e) =>
                    setDraftReminderPrefs((prev) => ({
                      ...prev,
                      deadlineDaysBefore: Number(e.target.value) || 7,
                    }))
                  }
                  className={inputClass}
                >
                  <option value={3}>3 days before closing</option>
                  <option value={7}>7 days before closing</option>
                  <option value={14}>14 days before closing</option>
                  <option value={30}>30 days before closing</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] cursor-pointer text-xs font-medium text-[#243449] dark:text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={draftReminderPrefs.emailAlerts}
                  onChange={(e) =>
                    setDraftReminderPrefs((prev) => ({ ...prev, emailAlerts: e.target.checked }))
                  }
                  className="accent-[#168C83] w-4 h-4"
                />
                Email Deadline Alerts
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] cursor-pointer text-xs font-medium text-[#243449] dark:text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={draftReminderPrefs.scholarshipUpdates}
                  onChange={(e) =>
                    setDraftReminderPrefs((prev) => ({ ...prev, scholarshipUpdates: e.target.checked }))
                  }
                  className="accent-[#168C83] w-4 h-4"
                />
                Scholarship Updates
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] cursor-pointer text-xs font-medium text-[#243449] dark:text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={draftReminderPrefs.jobNotifications}
                  onChange={(e) =>
                    setDraftReminderPrefs((prev) => ({ ...prev, jobNotifications: e.target.checked }))
                  }
                  className="accent-[#168C83] w-4 h-4"
                />
                Gov Job Notifications
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#243449] dark:text-[#AAB8C8]">
                  Interested Opportunity Categories
                </span>
                <span className="font-mono text-[11px] text-[#66758A] dark:text-[#AAB8C8] tabular-nums">
                  {interests.length}/{PROFILE_LIMITS.interestsMax} selected
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {SCHEME_CATEGORIES.map((category) => {
                  const selected = interests.includes(category);
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleInterest(category)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#168C83] bg-[#168C83] text-white'
                          : 'border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#CBD5E1] hover:border-[#168C83]'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5" />}
                      {category}
                    </button>
                  );
                })}
              </div>
              {fieldErrors.interests && (
                <p role="alert" className="mt-1 text-xs text-[#D94B4B]">
                  {fieldErrors.interests}
                </p>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26384F] flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleCancel}
              disabled={saving}
              className="px-4 py-2.5 rounded-[11px] border border-[#E2E8F0] dark:border-[#26384F] text-xs font-semibold text-[#243449] dark:text-[#F1F5F9] hover:bg-[#E7EEF7] dark:hover:bg-[#1E324B] cursor-pointer disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[11px] bg-[#F29D38] hover:bg-[#e38d27] text-[#15345B] text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {saving ? 'Saving to Firestore...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};

export default UserProfile;
