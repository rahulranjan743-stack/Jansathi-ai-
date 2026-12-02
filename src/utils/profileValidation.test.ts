import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFILE_LIMITS,
  buildProfileUpdatesFromSanitized,
  validateProfileForm,
} from './profileValidation';

test('validateProfileForm accepts valid profile input and trims fields', () => {
  const result = validateProfileForm({
    fullName: '  Aarav Sharma  ',
    state: 'Karnataka',
    district: '  Bengaluru Urban ',
    age: '24',
    gender: 'Male',
    educationQualification: 'Undergraduate / Graduate',
    occupation: 'Student',
    annualIncomeRange: '1.5 - 3 Lakh',
    phoneNumber: ' +91 9876543210 ',
    interests: ['Education', 'Healthcare', 'Education'],
    preferredLanguage: 'hi',
    reminderPrefs: {
      emailAlerts: true,
      deadlineDaysBefore: 14,
      scholarshipUpdates: true,
      jobNotifications: false,
    },
  });

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, {});
  assert.equal(result.sanitized.fullName, 'Aarav Sharma');
  assert.equal(result.sanitized.district, 'Bengaluru Urban');
  assert.equal(result.sanitized.age, 24);
  assert.equal(result.sanitized.phoneNumber, '+91 9876543210');
  assert.deepEqual(result.sanitized.interests, ['Education', 'Healthcare']);
  assert.equal(result.sanitized.preferredLanguage, 'hi');
  assert.equal(result.sanitized.reminderPrefs.deadlineDaysBefore, 14);
});

test('validateProfileForm rejects invalid name, state, age, and too many interests', () => {
  const tooMany = Array.from({ length: PROFILE_LIMITS.interestsMax + 2 }, (_, i) => `Cat ${i}`);
  const result = validateProfileForm({
    fullName: 'A',
    state: '',
    district: 'Mysuru',
    age: 10,
    gender: '',
    educationQualification: '12th Pass',
    occupation: 'Student',
    annualIncomeRange: 'Below 1.5 Lakh',
    phoneNumber: 'invalid-phone-!@#',
    interests: tooMany,
    preferredLanguage: 'en',
    reminderPrefs: {
      emailAlerts: true,
      deadlineDaysBefore: 99,
      scholarshipUpdates: true,
      jobNotifications: true,
    },
  });

  assert.equal(result.valid, false);
  assert.ok(result.errors.fullName);
  assert.ok(result.errors.state);
  assert.ok(result.errors.age);
  assert.ok(result.errors.phoneNumber);
  assert.ok(result.errors.interests);
  assert.equal(result.sanitized.interests.length, PROFILE_LIMITS.interestsMax);
  assert.equal(result.sanitized.reminderPrefs.deadlineDaysBefore, PROFILE_LIMITS.deadlineDaysMax);
  assert.equal(result.sanitized.gender, undefined);
});

test('buildProfileUpdatesFromSanitized preserves normalized fields for Firestore update', () => {
  const { sanitized } = validateProfileForm({
    fullName: 'Priya Nair',
    state: 'Kerala',
    district: 'Ernakulam',
    age: 29,
    gender: 'Female',
    educationQualification: 'Postgraduate',
    occupation: 'Salaried Employee',
    annualIncomeRange: '3 - 6 Lakh',
    phoneNumber: '',
    interests: ['Healthcare', 'Business'],
    preferredLanguage: 'kn',
    reminderPrefs: {
      emailAlerts: false,
      deadlineDaysBefore: 3,
      scholarshipUpdates: false,
      jobNotifications: true,
    },
  });

  const patch = buildProfileUpdatesFromSanitized(sanitized);
  assert.equal(patch.fullName, 'Priya Nair');
  assert.equal(patch.state, 'Kerala');
  assert.equal(patch.preferredLanguage, 'kn');
  assert.equal(patch.phoneNumber, undefined);
  assert.deepEqual(patch.reminderPrefs, {
    emailAlerts: false,
    deadlineDaysBefore: 3,
    scholarshipUpdates: false,
    jobNotifications: true,
  });
});
