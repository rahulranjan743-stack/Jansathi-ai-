import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SCHEMES } from '../data/schemes';
import {
  calculateProfileCompletion,
  evaluateFamilyMemberMatches,
  evaluateSchemeEligibility,
} from './eligibilityEngine';
import { UserProfile } from '../types';

test('evaluateSchemeEligibility marks Karnataka student eligible for Karnataka SSP and NSP', () => {
  const results = evaluateSchemeEligibility(
    {
      age: 20,
      gender: 'Female',
      state: 'Karnataka',
      district: 'Bengaluru Urban',
      qualification: 'Undergraduate / Graduate',
      educationStatus: 'Currently Studying',
      incomeRange: 'Below 1.5 Lakh',
      occupation: 'Student',
      interests: ['Education', 'Healthcare'],
    },
    INITIAL_SCHEMES,
  );

  const ssp = results.find((r) => r.scheme.id === 'karnataka-ssp-vidyasiri-scholarship');
  const nsp = results.find((r) => r.scheme.id === 'nsp-post-matric-scholarship');
  const mh = results.find((r) => r.scheme.id === 'maharashtra-ladki-bahin-demo');

  assert.ok(ssp);
  assert.equal(ssp.status, 'Potential Match');
  assert.ok(nsp);
  assert.equal(nsp.status, 'Potential Match');
  assert.ok(mh);
  assert.equal(mh.status, 'Not Eligible');

  const borderline = evaluateSchemeEligibility(
    {
      age: 20,
      gender: 'Female',
      state: 'Karnataka',
      district: 'Bengaluru Urban',
      qualification: 'Undergraduate / Graduate',
      educationStatus: 'Currently Studying',
      incomeRange: '1.5 - 3 Lakh',
      occupation: 'Student',
      interests: ['Education'],
    },
    INITIAL_SCHEMES,
  ).find((r) => r.scheme.id === 'karnataka-ssp-vidyasiri-scholarship');
  assert.equal(borderline?.status, 'Needs Verification');
});

test('evaluateSchemeEligibility never classifies under-18 as eligible for age 18+ Mudra loan', () => {
  const results = evaluateSchemeEligibility(
    {
      age: 16,
      gender: 'Male',
      state: 'Maharashtra',
      district: 'Pune',
      qualification: '10th Pass',
      educationStatus: 'Currently Studying',
      incomeRange: 'Below 1.5 Lakh',
      occupation: 'Student',
      interests: ['Business'],
    },
    INITIAL_SCHEMES,
  );

  const mudra = results.find((r) => r.scheme.id === 'pm-mudra-yojana');
  assert.ok(mudra);
  assert.equal(mudra.status, 'Not Eligible');
  assert.ok(mudra.missingRequirements.some((m) => m.includes('18')));
});

test('calculateProfileCompletion returns accurate percentage', () => {
  const user: UserProfile = {
    id: 'u1',
    fullName: 'Asha Rao',
    email: 'asha@example.com',
    role: 'citizen',
    state: 'Karnataka',
    district: 'Mysuru',
    age: 24,
    gender: 'Female',
    educationQualification: 'Undergraduate / Graduate',
    occupation: 'Student',
    annualIncomeRange: '1.5 - 3 Lakh',
    interests: ['Education'],
    familyMembers: [],
    createdAt: '2026-11-01',
  };

  assert.equal(calculateProfileCompletion(user), 100);
  assert.equal(calculateProfileCompletion(null), 0);
});

test('evaluateFamilyMemberMatches finds farmer schemes for farmer parent', () => {
  const matches = evaluateFamilyMemberMatches(
    {
      id: 'fm-1',
      name: 'Ramesh Rao',
      relation: 'Parent',
      age: 54,
      gender: 'Male',
      education: '10th Pass',
      occupation: 'Farmer / Agricultural Worker',
      annualIncome: 180000,
    },
    'Karnataka',
    INITIAL_SCHEMES,
  );

  assert.ok(matches.some((m) => m.scheme.id === 'pm-kisan-samman-nidhi' && m.status === 'Potential Match'));
});
