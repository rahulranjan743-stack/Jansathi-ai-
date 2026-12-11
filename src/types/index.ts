export type Language = 'en' | 'hi' | 'kn';

export type SchemeCategory =
  | 'Healthcare'
  | 'Education'
  | 'Agriculture'
  | 'Housing'
  | 'Women and Child Development'
  | 'Employment'
  | 'Business'
  | 'Pension'
  | 'Financial Assistance'
  | 'Skill Development';

export type JobCategory =
  | 'UPSC'
  | 'SSC'
  | 'Banking'
  | 'Railway'
  | 'Defence'
  | 'Police'
  | 'State Government'
  | 'Teaching'
  | 'PSU'
  | 'Apprenticeships';

export type ApplicationStatus =
  | 'Interested'
  | 'Preparing Documents'
  | 'Applied'
  | 'Under Verification'
  | 'Approved'
  | 'Rejected';

export type NotificationCategory =
  | 'New Schemes'
  | 'New Jobs'
  | 'Deadlines'
  | 'Scholarships'
  | 'Important Updates'
  | 'Saved Updates';

export interface FAQItem {
  question: string;
  answer: string;
}

export interface ApiSource {
  id: string;
  name: string;
  website_url: string | null;
  source_type: string | null;
  is_active: boolean | null;
  last_checked_at: string | null;
}

export interface ApiEligibilityDetails {
  summary?: string;
  topicalCategory?: string;
  subcategory?: string;
  beneficiaryGroups?: string[];
  criteria?: string[];
  exclusions?: string[];
  reservation?: string;
  renewalCriteria?: string;
  educationRequirement?: string;
  incomeLimitInr?: number;
  registrationFeeInr?: number;
  matchedKeywordGroups?: string[];
  matchedKeywords?: string[];
  relevanceScore?: number;
  priorityScore?: number;
  priorityTier?: 'high' | 'medium' | 'standard';
  canonicalSlug?: string;
  aliases?: string[];
}

export interface ApiBenefitsDetails {
  summary?: string;
  items?: string[];
  coveredExpenses?: string[];
  disbursementMode?: string;
  annualSlots?: string | number;
  helpline?: string[];
  amountsInr?: Record<string, number>;
  amountPerAnnumInr?: number;
  maxDurationYears?: Record<string, number>;
}

export interface EmploymentPortal {
  id: string;
  title: string;
  description: string;
  department: string;
  topicalCategory: string;
  level: 'Central' | 'State';
  state: string;
  stateScope: string;
  benefitsSummary: string;
  services: string[];
  disbursementMode?: string;
  eligibilitySummary: string;
  eligibilityCriteria: string[];
  registrationFeeInr?: number;
  applicationUrl: string;
  sourceName?: string;
  sourceUrl?: string;
  sourceLastCheckedAt?: string;
  lastVerifiedAt?: string;
  verifiedSource: boolean;
  verificationLabel:
    | 'Verified Official Portal'
    | 'Auto-discovered — Verification Pending'
    | 'Pending Verification'
    | 'Demonstration Sample';
}

export interface Scheme {
  id: string;
  title: string;
  shortTitle?: string;
  category: SchemeCategory;
  subcategory?: string;
  beneficiaryGroups?: string[];
  department: string;
  level: 'Central' | 'State';
  state: string; // 'All India' or specific state
  description: string;
  benefits: string[];
  eligibilitySummary: string;
  eligibilityRules: {
    minAge?: number;
    maxAge?: number;
    maxIncome?: number; // annual family income in INR
    allowedGenders?: Array<'Male' | 'Female' | 'Other' | 'All'>;
    educationLevels?: string[];
    occupations?: string[];
    states?: string[];
  };
  requiredDocuments: string[];
  applicationSteps: string[];
  faqs: FAQItem[];
  deadline: string; // ISO date string or 'Ongoing'
  applicationStatus: 'Open' | 'Closing Soon' | 'Upcoming' | 'Expired' | 'Inactive' | 'Discontinued';
  lifecycleStatus?: 'active' | 'expired' | 'inactive' | 'discontinued';
  officialWebsite: string;
  isDemoSample: boolean;
  verificationLabel:
    | 'Verified Official Portal'
    | 'Auto-discovered — Verification Pending'
    | 'Pending Verification'
    | 'Demonstration Sample';
  verifiedSource: boolean;
  isPublished?: boolean;
  sourceFeed?: string;
  discoveredAt?: string;
  launchDate?: string;
  lastUpdated: string;
  sourceName?: string;
  sourceUrl?: string;
  sourceLastCheckedAt?: string;
  lastVerifiedAt?: string;
  canonicalSlug?: string;
  aliases?: string[];
  apiEligibility?: ApiEligibilityDetails;
  apiBenefits?: ApiBenefitsDetails;
  fromApi?: boolean;
  matchedKeywordGroups?: string[];
  matchedKeywords?: string[];
  relevanceScore?: number;
  priorityScore?: number;
  priorityTier?: 'high' | 'medium' | 'standard';
}

export interface RelatedSchemeMatch {
  scheme: Scheme;
  score: number;
  matchReasons: string[];
  sharedBeneficiaries: string[];
  sharedKeywords: string[];
}

export interface SchemeFeedHeadline {
  title: string;
  link: string;
  pubDate: string;
  feedName: string;
}

export interface SchemeSyncGroundingSource {
  title: string;
  uri: string;
}

export interface DiscoverySyncReportSummary {
  sourcesIntegrated: string[];
  sourcesDisabledOptional?: string[];
  sourcesSucceeded: string[];
  sourcesFailed: Array<{ id: string; name: string; reason: string }>;
  rawItemsFetched: number;
  opportunitiesDiscovered: number;
  insertedCount: number;
  updatedCount: number;
  expiredDetectedCount: number;
  expiredUpdatedCount: number;
  duplicatesSkippedCount: number;
  rejectedCount: number;
  pendingVerificationCount: number;
  prioritizedCount?: number;
  matchedGroupCounts?: Record<string, number>;
  keywordConfigVersion?: number;
  writeMode: 'curator_jwt' | 'curator_env' | 'service_role' | 'read_only_discovery';
  writeBlockedReason: string | null;
  paidServiceRequired: false;
  googleSearchUsed: false;
}

export interface SchemeFeedState {
  status: 'idle' | 'syncing' | 'ready' | 'error';
  lastCheckedAt: string | null;
  nextAutoCheckAt: string | null;
  lastTrigger: 'startup' | 'scheduled' | 'manual' | null;
  sourcesChecked: string[];
  rssHeadlines: SchemeFeedHeadline[];
  groundingSources: SchemeSyncGroundingSource[];
  discoveredSchemes: Scheme[];
  discoveryReport?: DiscoverySyncReportSummary;
  error?: string | null;
}

export interface GovJob {
  id: string;
  title: string;
  organization: string;
  category: JobCategory;
  level: 'Central' | 'State';
  state: string;
  vacancies: number | string;
  qualification: string;
  minQualificationLevel: '10th' | '12th' | 'Diploma' | 'Graduate' | 'Postgraduate';
  ageLimit: string;
  salaryInfo: string;
  openingDate: string;
  closingDate: string; // ISO date
  applicationFee: string;
  officialNotificationUrl: string;
  applyUrl: string;
  selectionProcess: string[];
  description: string;
  isDemoSample: boolean;
  verificationLabel:
    | 'Verified Official Portal'
    | 'Auto-discovered — Verification Pending'
    | 'Pending Verification'
    | 'Demonstration Sample';
  verifiedSource: boolean;
  sourceName?: string;
  sourceUrl?: string;
  lastUpdated?: string;
  lastVerifiedAt?: string;
}

export interface FamilyMember {
  id: string;
  name: string;
  relation: 'Parent' | 'Spouse' | 'Child' | 'Sibling' | 'Senior Dependent';
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  education: string;
  occupation: string;
  annualIncome: number;
}

export interface ReminderPreferences {
  emailAlerts: boolean;
  deadlineDaysBefore: number;
  scholarshipUpdates: boolean;
  jobNotifications: boolean;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: 'citizen' | 'admin';
  state: string;
  district: string;
  age: number;
  gender?: 'Male' | 'Female' | 'Other';
  educationQualification: string;
  occupation: string;
  annualIncomeRange: string;
  interests: string[];
  familyMembers: FamilyMember[];
  emailVerified?: boolean;
  phoneNumber?: string;
  preferredLanguage?: Language;
  reminderPrefs?: ReminderPreferences;
  createdAt: string;
}

export interface ApplicationItem {
  id: string;
  opportunityId: string;
  opportunityType: 'scheme' | 'job';
  title: string;
  departmentOrOrg: string;
  status: ApplicationStatus;
  applicationDate: string;
  referenceNumber: string;
  notes: string;
  followUpDate: string;
  updatedAt: string;
  timeline: {
    status: ApplicationStatus;
    date: string;
    note: string;
  }[];
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  date: string;
  read: boolean;
  relatedId?: string;
  relatedType?: 'scheme' | 'job' | 'community';
  isDemoSample: boolean;
}

export interface CommunityEvent {
  id: string;
  title: string;
  type: 'Health Camp' | 'Scholarship Awareness' | 'Registration Camp' | 'State Announcement' | 'District Opportunity';
  state: string;
  district: string;
  location: string;
  date: string;
  time: string;
  description: string;
  registrationInfo: string;
  organizer: string;
  registeredCount: number;
  isDemoSample: boolean;
}

export interface CommunityReport {
  id: string;
  targetTitle: string;
  targetType: 'scheme' | 'job' | 'community';
  targetId: string;
  reason: string;
  details: string;
  reporterEmail: string;
  createdAt: string;
  status: 'Pending Review' | 'Verified & Updated' | 'Dismissed';
}

export interface CSCItem {
  id: string;
  name: string;
  state: string;
  district: string;
  address: string;
  hours: string;
  services: string[];
  phone: string;
}

export interface EligibilityInput {
  age: number;
  gender: 'Male' | 'Female' | 'Other' | 'Prefer not to say';
  state: string;
  district: string;
  qualification: string;
  educationStatus: 'Currently Studying' | 'Completed' | 'Not Enrolled';
  incomeRange: 'Below 1.5 Lakh' | '1.5 - 3 Lakh' | '3 - 6 Lakh' | '6 - 10 Lakh' | 'Above 10 Lakh';
  occupation: string;
  interests: string[];
}

export type EligibilityMatchStatus = 'Potential Match' | 'Needs Verification' | 'Not Eligible';

export interface EligibilityResult {
  scheme: Scheme;
  status: EligibilityMatchStatus;
  reasons: string[];
  missingRequirements: string[];
  score: number;
}

export interface ChatRecommendedOpportunity {
  id: string;
  title: string;
  category: 'scheme' | 'job';
  topicalCategory: string;
  department: string;
  deadline: string;
  applicationUrl: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  isPortal: boolean;
  detailPath: string;
}

export interface ChatWebCitation {
  title: string;
  uri: string;
  domain: string;
  isOfficialSource: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  detectedLanguage?: Language;
  recommendedOpportunities?: ChatRecommendedOpportunity[];
  webCitations?: ChatWebCitation[];
  webSearchQueries?: string[];
  groundingUsed?: boolean;
  followUpQuestions?: string[];
  error?: boolean;
  failedQuery?: string;
  privacyRedacted?: boolean;
  recommendedSchemes?: { id: string; title: string; department: string }[];
  recommendedJobs?: { id: string; title: string; organization: string }[];
}

export interface FeedbackItem {
  id: string;
  rating: number;
  comment: string;
  category: string;
  userName: string;
  createdAt: string;
}
