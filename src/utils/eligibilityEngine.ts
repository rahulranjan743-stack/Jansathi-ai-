import { INCOME_RANGES } from '../data/constants';
import {
  EligibilityInput,
  EligibilityMatchStatus,
  EligibilityResult,
  FamilyMember,
  Scheme,
  UserProfile,
} from '../types';

export function getIncomeCeiling(incomeRangeLabel: string): number {
  const found = INCOME_RANGES.find((r) => r.label === incomeRangeLabel);
  return found ? found.maxAmount : 600000;
}

export function evaluateSchemeEligibility(
  input: EligibilityInput,
  schemes: Scheme[],
): EligibilityResult[] {
  const userIncomeMax = getIncomeCeiling(input.incomeRange);

  const results = schemes.map((scheme): EligibilityResult => {
    const rules = scheme.eligibilityRules;
    const reasons: string[] = [];
    const missingRequirements: string[] = [];
    let hardFail = false;
    let needsVerify = false;
    let score = 50;

    // 1. State / Geography check
    if (rules.states && !rules.states.includes('All India')) {
      if (rules.states.includes(input.state)) {
        reasons.push(`Available to residents of ${input.state}`);
        score += 20;
      } else {
        hardFail = true;
        missingRequirements.push(`Restricted to residents of ${rules.states.join(', ')}`);
      }
    } else {
      reasons.push('Pan-India Central Government scheme');
      score += 10;
    }

    // 2. Age check
    if (typeof rules.minAge === 'number' && input.age < rules.minAge) {
      hardFail = true;
      missingRequirements.push(`Minimum age requirement is ${rules.minAge} years (entered ${input.age})`);
    } else if (typeof rules.maxAge === 'number' && input.age > rules.maxAge) {
      hardFail = true;
      missingRequirements.push(`Maximum age limit is ${rules.maxAge} years (entered ${input.age})`);
    } else {
      reasons.push(`Age (${input.age} yrs) falls within eligible bracket`);
      score += 10;
    }

    // 3. Gender check
    if (rules.allowedGenders && !rules.allowedGenders.includes('All')) {
      if (input.gender === 'Prefer not to say') {
        needsVerify = true;
        missingRequirements.push(`Scheme applies specifically to ${rules.allowedGenders.join(' / ')} beneficiaries; confirm on official portal`);
      } else if (rules.allowedGenders.includes(input.gender)) {
        reasons.push(`Matches beneficiary gender criteria (${input.gender})`);
        score += 15;
      } else {
        hardFail = true;
        missingRequirements.push(`Targeted specifically for ${rules.allowedGenders.join(' / ')} applicants`);
      }
    }

    // 4. Income check
    if (typeof rules.maxIncome === 'number') {
      if (userIncomeMax <= rules.maxIncome) {
        reasons.push(`Annual family income bracket aligns with threshold (up to ₹${(rules.maxIncome / 100000).toFixed(1)}L)`);
        score += 15;
      } else if (userIncomeMax <= rules.maxIncome * 1.5) {
        needsVerify = true;
        missingRequirements.push(`Income may exceed standard threshold of ₹${rules.maxIncome.toLocaleString('en-IN')}; verify category exemptions`);
      } else {
        hardFail = true;
        missingRequirements.push(`Exceeds indicative family income ceiling of ₹${rules.maxIncome.toLocaleString('en-IN')}/year`);
      }
    }

    // 5. Occupation check
    if (rules.occupations && !rules.occupations.includes('All')) {
      if (rules.occupations.includes(input.occupation)) {
        reasons.push(`Tailored for your occupation (${input.occupation})`);
        score += 20;
      } else {
        needsVerify = true;
        missingRequirements.push(`Primarily designed for: ${rules.occupations.join(', ')}`);
        score -= 10;
      }
    }

    // 6. Education check
    if (rules.educationLevels && !rules.educationLevels.includes('All')) {
      if (rules.educationLevels.includes(input.qualification)) {
        reasons.push(`Education qualification (${input.qualification}) matches scheme track`);
        score += 10;
      } else {
        needsVerify = true;
        missingRequirements.push(`Typically requires: ${rules.educationLevels.slice(0, 3).join(', ')}`);
      }
    }

    // 7. Interest boost
    const categoryMatchesInterest = input.interests.some((interest) =>
      scheme.category.toLowerCase().includes(interest.toLowerCase()) ||
      (interest === 'Social welfare' && (scheme.category === 'Pension' || scheme.category === 'Financial Assistance' || scheme.category === 'Women and Child Development')) ||
      (interest === 'Employment' && (scheme.category === 'Employment' || scheme.category === 'Skill Development'))
    );

    if (categoryMatchesInterest) {
      reasons.push(`Aligns with your selected interest in ${scheme.category}`);
      score += 15;
    }

    let status: EligibilityMatchStatus = 'Potential Match';
    if (hardFail) {
      status = 'Not Eligible';
      score = Math.min(score, 25);
    } else if (needsVerify) {
      status = 'Needs Verification';
      score = Math.min(Math.max(score, 40), 75);
    } else {
      status = 'Potential Match';
      score = Math.min(score, 98);
    }

    return {
      scheme,
      status,
      reasons: reasons.length > 0 ? reasons : ['Review official portal guidelines for full household criteria'],
      missingRequirements,
      score,
    };
  });

  const statusOrder: Record<EligibilityMatchStatus, number> = {
    'Potential Match': 0,
    'Needs Verification': 1,
    'Not Eligible': 2,
  };

  return results.sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    return b.score - a.score;
  });
}

export function calculateProfileCompletion(user: UserProfile | null): number {
  if (!user) return 0;
  const checks = [
    Boolean(user.fullName?.trim()),
    Boolean(user.email?.trim()),
    Boolean(user.state?.trim()),
    Boolean(user.district?.trim()),
    user.age > 0,
    Boolean(user.educationQualification?.trim()),
    Boolean(user.occupation?.trim()),
    Boolean(user.annualIncomeRange?.trim()),
    Boolean(user.interests && user.interests.length > 0),
    Boolean(user.gender),
  ];
  const completed = checks.filter(Boolean).length;
  return Math.round((completed / checks.length) * 100);
}

export function evaluateFamilyMemberMatches(
  member: FamilyMember,
  state: string,
  schemes: Scheme[],
): EligibilityResult[] {
  const incomeRange: EligibilityInput['incomeRange'] =
    member.annualIncome <= 150000
      ? 'Below 1.5 Lakh'
      : member.annualIncome <= 300000
        ? '1.5 - 3 Lakh'
        : member.annualIncome <= 600000
          ? '3 - 6 Lakh'
          : member.annualIncome <= 1000000
            ? '6 - 10 Lakh'
            : 'Above 10 Lakh';

  const input: EligibilityInput = {
    age: member.age,
    gender: member.gender,
    state,
    district: '',
    qualification: member.education,
    educationStatus: member.occupation === 'Student' ? 'Currently Studying' : 'Completed',
    incomeRange,
    occupation: member.occupation,
    interests: ['Healthcare', 'Education', 'Social welfare', 'Agriculture', 'Business'],
  };

  return evaluateSchemeEligibility(input, schemes).filter((r) => r.status !== 'Not Eligible');
}
