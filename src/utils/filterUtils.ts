import { GovJob, Scheme } from '../types';
import { extractBeneficiaryGroups } from './agricultureCatalog';

export interface SchemeFilterCriteria {
  query?: string;
  category?: string;
  subcategory?: string;
  beneficiaryGroup?: string;
  state?: string;
  level?: 'All' | 'Central' | 'State';
  ageGroup?: string;
  education?: string;
  incomeRange?: string;
  gender?: string;
  applicationStatus?: string;
}

export interface JobFilterCriteria {
  query?: string;
  category?: string;
  level?: 'All' | 'Central' | 'State';
  qualification?: string;
  sortBy?: 'closingSoon' | 'vacancies' | 'latest';
}

export function getDaysRemaining(
  deadlineStr: string,
  referenceDate = new Date(new Date().toISOString().slice(0, 10)),
): number | null {
  if (!deadlineStr || deadlineStr.toLowerCase() === 'ongoing') return null;
  const target = new Date(deadlineStr);
  if (Number.isNaN(target.getTime())) return null;
  const diffMs = target.getTime() - referenceDate.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function filterSchemes(schemes: Scheme[], criteria: SchemeFilterCriteria): Scheme[] {
  const q = (criteria.query || '').trim().toLowerCase();

  return schemes.filter((scheme) => {
    if (q) {
      const haystack = `${scheme.title} ${scheme.shortTitle || ''} ${scheme.category} ${scheme.subcategory || ''} ${scheme.department} ${scheme.description} ${scheme.state} ${scheme.eligibilitySummary} ${scheme.benefits.join(' ')} ${scheme.sourceName || ''}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (criteria.category && criteria.category !== 'All' && scheme.category !== criteria.category) {
      return false;
    }

    if (criteria.subcategory && criteria.subcategory !== 'All') {
      if ((scheme.subcategory || '').toLowerCase() !== criteria.subcategory.toLowerCase()) {
        return false;
      }
    }

    if (criteria.beneficiaryGroup && criteria.beneficiaryGroup !== 'All') {
      const groups =
        scheme.beneficiaryGroups && scheme.beneficiaryGroups.length > 0
          ? scheme.beneficiaryGroups
          : extractBeneficiaryGroups(
              `${scheme.title} ${scheme.description} ${scheme.eligibilitySummary} ${scheme.benefits.join(' ')}`,
            );
      if (!groups.some((g) => g.toLowerCase() === criteria.beneficiaryGroup!.toLowerCase())) {
        return false;
      }
    }

    if (criteria.level && criteria.level !== 'All' && scheme.level !== criteria.level) {
      return false;
    }

    if (criteria.state && criteria.state !== 'All') {
      if (scheme.state !== 'All India' && scheme.state !== criteria.state) {
        return false;
      }
    }

    if (criteria.applicationStatus && criteria.applicationStatus !== 'All') {
      if (scheme.applicationStatus !== criteria.applicationStatus) return false;
    }

    if (criteria.gender && criteria.gender !== 'All') {
      const allowed = scheme.eligibilityRules.allowedGenders || ['All'];
      if (!allowed.includes('All') && !allowed.includes(criteria.gender as 'Male' | 'Female' | 'Other')) {
        return false;
      }
    }

    if (criteria.education && criteria.education !== 'All') {
      const eduList = scheme.eligibilityRules.educationLevels || ['All'];
      if (!eduList.includes('All') && !eduList.includes(criteria.education)) {
        return false;
      }
    }

    if (criteria.ageGroup && criteria.ageGroup !== 'All') {
      const min = scheme.eligibilityRules.minAge ?? 0;
      const max = scheme.eligibilityRules.maxAge ?? 100;
      if (criteria.ageGroup === 'Under 18' && min > 17) return false;
      if (criteria.ageGroup === '18 - 35' && (max < 18 || min > 35)) return false;
      if (criteria.ageGroup === '36 - 59' && (max < 36 || min > 59)) return false;
      if (criteria.ageGroup === '60+ Senior' && max < 60) return false;
    }

    if (criteria.incomeRange && criteria.incomeRange !== 'All') {
      const maxIncome = scheme.eligibilityRules.maxIncome;
      if (typeof maxIncome === 'number') {
        if (criteria.incomeRange === 'Up to 2.5 Lakh' && maxIncome < 150000) return false;
        if (criteria.incomeRange === '2.5 - 6 Lakh' && maxIncome < 250000) return false;
        if (criteria.incomeRange === 'Above 6 Lakh' && maxIncome < 600000) return false;
      }
    }

    return true;
  });
}

export function filterAndSortJobs(jobs: GovJob[], criteria: JobFilterCriteria): GovJob[] {
  const q = (criteria.query || '').trim().toLowerCase();

  const filtered = jobs.filter((job) => {
    if (q) {
      const haystack = `${job.title} ${job.organization} ${job.category} ${job.qualification} ${job.state} ${job.description}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (criteria.category && criteria.category !== 'All' && job.category !== criteria.category) {
      return false;
    }

    if (criteria.level && criteria.level !== 'All' && job.level !== criteria.level) {
      return false;
    }

    if (criteria.qualification && criteria.qualification !== 'All') {
      if (job.minQualificationLevel !== criteria.qualification) {
        return false;
      }
    }

    return true;
  });

  const sortBy = criteria.sortBy || 'closingSoon';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'closingSoon') {
      return new Date(a.closingDate).getTime() - new Date(b.closingDate).getTime();
    }
    if (sortBy === 'latest') {
      return new Date(b.openingDate).getTime() - new Date(a.openingDate).getTime();
    }
    const numA = typeof a.vacancies === 'number' ? a.vacancies : parseInt(String(a.vacancies).replace(/,/g, ''), 10) || 0;
    const numB = typeof b.vacancies === 'number' ? b.vacancies : parseInt(String(b.vacancies).replace(/,/g, ''), 10) || 0;
    return numB - numA;
  });
}
