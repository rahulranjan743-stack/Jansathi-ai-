import { Language, ReminderPreferences, UserProfile } from '../types';

/**
 * Volumetric & structural constraints synced with firebase-blueprint.json & firestore.rules.
 */
export const PROFILE_LIMITS = {
  fullNameMin: 2,
  fullNameMax: 120,
  stateMin: 2,
  stateMax: 80,
  districtMax: 100,
  ageMin: 13,
  ageMax: 105,
  educationMax: 100,
  occupationMax: 100,
  incomeRangeMax: 80,
  phoneMax: 24,
  interestsMax: 15,
  deadlineDaysMin: 1,
  deadlineDaysMax: 30,
} as const;

export interface ProfileFormInput {
  fullName: string;
  state: string;
  district: string;
  age: number | string;
  gender?: 'Male' | 'Female' | 'Other' | '';
  educationQualification: string;
  occupation: string;
  annualIncomeRange: string;
  phoneNumber?: string;
  interests: string[];
  preferredLanguage: Language;
  reminderPrefs: ReminderPreferences;
}

export interface ProfileValidationErrors {
  fullName?: string;
  state?: string;
  district?: string;
  age?: string;
  phoneNumber?: string;
  interests?: string;
}

export interface SanitizedProfileUpdate {
  fullName: string;
  state: string;
  district: string;
  age: number;
  gender?: 'Male' | 'Female' | 'Other';
  educationQualification: string;
  occupation: string;
  annualIncomeRange: string;
  phoneNumber?: string;
  interests: string[];
  preferredLanguage: Language;
  reminderPrefs: ReminderPreferences;
}

const VALID_LANGUAGES: readonly Language[] = ['en', 'hi', 'kn'];
const VALID_GENDERS = new Set(['Male', 'Female', 'Other']);

export function validateProfileForm(input: ProfileFormInput): {
  valid: boolean;
  errors: ProfileValidationErrors;
  sanitized: SanitizedProfileUpdate;
} {
  const errors: ProfileValidationErrors = {};

  const fullName = input.fullName.trim();
  if (fullName.length < PROFILE_LIMITS.fullNameMin) {
    errors.fullName = `Full name must be at least ${PROFILE_LIMITS.fullNameMin} characters.`;
  } else if (fullName.length > PROFILE_LIMITS.fullNameMax) {
    errors.fullName = `Full name must be ${PROFILE_LIMITS.fullNameMax} characters or fewer.`;
  }

  const state = input.state.trim();
  if (state.length < PROFILE_LIMITS.stateMin) {
    errors.state = 'Please select your state or union territory.';
  } else if (state.length > PROFILE_LIMITS.stateMax) {
    errors.state = `State must be ${PROFILE_LIMITS.stateMax} characters or fewer.`;
  }

  const district = input.district.trim();
  if (district.length > PROFILE_LIMITS.districtMax) {
    errors.district = `District must be ${PROFILE_LIMITS.districtMax} characters or fewer.`;
  }

  const parsedAge = typeof input.age === 'number' ? input.age : Number(String(input.age).trim());
  if (!Number.isFinite(parsedAge) || parsedAge < PROFILE_LIMITS.ageMin || parsedAge > PROFILE_LIMITS.ageMax) {
    errors.age = `Age must be between ${PROFILE_LIMITS.ageMin} and ${PROFILE_LIMITS.ageMax}.`;
  }

  const phoneNumber = (input.phoneNumber || '').trim();
  if (phoneNumber.length > PROFILE_LIMITS.phoneMax) {
    errors.phoneNumber = `Mobile number must be ${PROFILE_LIMITS.phoneMax} characters or fewer.`;
  } else if (phoneNumber.length > 0 && !/^[+\d\s()-]{7,24}$/.test(phoneNumber)) {
    errors.phoneNumber = 'Enter a valid mobile number (digits, +, spaces, or hyphens only).';
  }

  const uniqueInterests = Array.from(
    new Set(
      (input.interests || [])
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= 60),
    ),
  );
  if (uniqueInterests.length > PROFILE_LIMITS.interestsMax) {
    errors.interests = `Select up to ${PROFILE_LIMITS.interestsMax} interest categories.`;
  }

  const safeLanguage: Language = VALID_LANGUAGES.includes(input.preferredLanguage)
    ? input.preferredLanguage
    : 'en';

  const rawDays = Number(input.reminderPrefs?.deadlineDaysBefore);
  const clampedDays = Number.isFinite(rawDays)
    ? Math.min(PROFILE_LIMITS.deadlineDaysMax, Math.max(PROFILE_LIMITS.deadlineDaysMin, Math.round(rawDays)))
    : 7;

  const safeGender =
    input.gender && VALID_GENDERS.has(input.gender)
      ? (input.gender as 'Male' | 'Female' | 'Other')
      : undefined;

  const sanitized: SanitizedProfileUpdate = {
    fullName: fullName.slice(0, PROFILE_LIMITS.fullNameMax),
    state: state.slice(0, PROFILE_LIMITS.stateMax),
    district: district.slice(0, PROFILE_LIMITS.districtMax),
    age: Number.isFinite(parsedAge)
      ? Math.min(PROFILE_LIMITS.ageMax, Math.max(PROFILE_LIMITS.ageMin, Math.round(parsedAge)))
      : 25,
    gender: safeGender,
    educationQualification: input.educationQualification.trim().slice(0, PROFILE_LIMITS.educationMax),
    occupation: input.occupation.trim().slice(0, PROFILE_LIMITS.occupationMax),
    annualIncomeRange: input.annualIncomeRange.trim().slice(0, PROFILE_LIMITS.incomeRangeMax),
    phoneNumber: phoneNumber ? phoneNumber.slice(0, PROFILE_LIMITS.phoneMax) : undefined,
    interests: uniqueInterests.slice(0, PROFILE_LIMITS.interestsMax),
    preferredLanguage: safeLanguage,
    reminderPrefs: {
      emailAlerts: Boolean(input.reminderPrefs?.emailAlerts),
      deadlineDaysBefore: clampedDays,
      scholarshipUpdates: Boolean(input.reminderPrefs?.scholarshipUpdates),
      jobNotifications: Boolean(input.reminderPrefs?.jobNotifications),
    },
  };

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized,
  };
}

export function buildProfileUpdatesFromSanitized(sanitized: SanitizedProfileUpdate): Partial<UserProfile> {
  return {
    fullName: sanitized.fullName,
    state: sanitized.state,
    district: sanitized.district,
    age: sanitized.age,
    gender: sanitized.gender,
    educationQualification: sanitized.educationQualification,
    occupation: sanitized.occupation,
    annualIncomeRange: sanitized.annualIncomeRange,
    phoneNumber: sanitized.phoneNumber,
    interests: sanitized.interests,
    preferredLanguage: sanitized.preferredLanguage,
    reminderPrefs: sanitized.reminderPrefs,
  };
}
