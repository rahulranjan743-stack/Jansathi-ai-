import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  ConfirmationResult,
  RecaptchaVerifier,
  User as FirebaseUser,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  isSignInWithEmailLink,
  linkWithPhoneNumber,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updateProfile as fbUpdateProfile,
  verifyPasswordResetCode,
} from 'firebase/auth';
import {
  Unsubscribe,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { INITIAL_COMMUNITY_EVENTS, INITIAL_NOTIFICATIONS } from '../data/community';
import { INITIAL_JOBS } from '../data/jobs';
import { INITIAL_SCHEMES } from '../data/schemes';
import { TRANSLATIONS, TranslationBundle } from '../data/translations';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  mapFirebaseAuthError,
} from '../firebase';
import {
  ApplicationItem,
  ApplicationStatus,
  ChatMessage,
  CommunityEvent,
  CommunityReport,
  EmploymentPortal,
  FamilyMember,
  FeedbackItem,
  GovJob,
  Language,
  NotificationItem,
  ReminderPreferences,
  Scheme,
  SchemeFeedState,
  UserProfile,
} from '../types';
import {
  deduplicateSchemes,
  normalizeSchemeForFirestore,
} from '../utils/schemeSync';
import {
  canUserModifyApplication,
  sliceApplicationTimeline,
} from '../utils/applicationHelpers';
import {
  fetchOpportunities,
  isEmploymentPortalOpportunity,
  mapOpportunityToJob,
  mapOpportunityToPortal,
  mapOpportunityToScheme,
} from '../services/opportunitiesService';
import { subscribeToOpportunitiesRealtime } from '../services/supabaseRealtime';
import {
  clearUserChatHistoryInFirestore,
  saveChatMessageToFirestore,
  sortAndLimitChatMessages,
  subscribeToUserChatHistory,
} from '../services/chatHistoryService';
import { redactChatMessageForStorage } from '../utils/piiRedaction';
import {
  StorageScope,
  clearScopeStorage,
  getScopeId,
  purgeLegacySharedStorage,
  readScopedStorage,
  writeScopedStorage,
} from '../utils/userStorage';

export interface ActivityEntry {
  id: string;
  action: string;
  timestamp: string;
}

export interface VolunteerRegistration {
  id: string;
  name: string;
  email: string;
  state: string;
  district: string;
  areaOfHelp: string;
  createdAt: string;
}

export type { ReminderPreferences };

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  code?: string;
  needsProviderEnable?: 'email' | 'phone' | 'google';
  needsEmailVerification?: boolean;
  verificationEmailSent?: boolean;
}

export interface OtpSendResult extends AuthActionResult {
  confirmationResult?: ConfirmationResult;
}

export interface ProfileSaveResult {
  ok: boolean;
  syncedToFirestore: boolean;
  error?: string;
}

interface AppContextValue {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  isFirebaseVerified: boolean;
  isSyncedFirebaseSession: boolean;
  isVerifiedFirebaseAdmin: boolean;
  t: TranslationBundle;
  language: Language;
  setLanguage: (lang: Language) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  highContrast: boolean;
  toggleHighContrast: () => void;
  largeText: boolean;
  toggleLargeText: () => void;

  schemes: Scheme[];
  firestoreSchemesCount: number;
  isFirestoreCatalogLive: boolean;
  serverFeed: SchemeFeedState;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: (enabled: boolean) => void;
  isSyncingFeed: boolean;
  latestSyncLog: {
    checkedAt: string;
    trigger: string;
    discoveredCount: number;
    publishedCount: number;
  } | null;
  jobs: GovJob[];
  supabaseSchemes: Scheme[];
  supabaseJobs: GovJob[];
  supabasePortals: EmploymentPortal[];
  supabaseLoading: boolean;
  supabaseError: string | null;
  reloadSupabaseOpportunities: () => Promise<void>;
  communityEvents: CommunityEvent[];
  reports: CommunityReport[];
  notifications: NotificationItem[];
  applications: ApplicationItem[];
  savedSchemeIds: string[];
  savedJobIds: string[];
  compareIds: string[];
  checkedDocs: Record<string, boolean>;
  recentActivity: ActivityEntry[];
  reminderPrefs: ReminderPreferences;
  feedbackList: FeedbackItem[];
  volunteerRegistrations: VolunteerRegistration[];
  chatbotOpen: boolean;
  setChatbotOpen: (open: boolean) => void;
  chatMessages: ChatMessage[];
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  recordChatMessage: (message: ChatMessage) => Promise<void>;
  clearChatHistory: () => Promise<boolean>;
  chatHistoryLoading: boolean;
  chatHistoryError: string | null;

  login: (email: string, password: string) => Promise<AuthActionResult>;
  register: (
    payload: Omit<UserProfile, 'id' | 'role' | 'familyMembers' | 'createdAt'> & { password: string },
  ) => Promise<AuthActionResult>;
  loginWithGoogle: () => Promise<AuthActionResult>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult>;
  verifyResetCode: (oobCode: string) => Promise<{ ok: boolean; email?: string; error?: string }>;
  confirmResetPassword: (oobCode: string, newPassword: string) => Promise<AuthActionResult>;
  resendEmailVerification: () => Promise<AuthActionResult>;
  refreshEmailVerification: () => Promise<{ verified: boolean; error?: string }>;
  sendEmailOtpLink: (email: string) => Promise<AuthActionResult>;
  completeEmailOtpLink: (email?: string) => Promise<AuthActionResult>;
  sendPhoneOtp: (phoneNumber: string, containerId: string) => Promise<OtpSendResult>;
  verifyPhoneOtp: (confirmationResult: ConfirmationResult, code: string) => Promise<AuthActionResult>;
  linkPhoneOtp: (phoneNumber: string, containerId: string) => Promise<OtpSendResult>;
  confirmLinkPhoneOtp: (confirmationResult: ConfirmationResult, code: string) => Promise<AuthActionResult>;
  loginWithDemo: (role: 'citizen' | 'admin') => void;
  logout: () => Promise<void>;
  updateProfile: (updates: Partial<UserProfile>) => Promise<ProfileSaveResult>;
  addFamilyMember: (member: Omit<FamilyMember, 'id'>) => void;
  removeFamilyMember: (id: string) => void;

  toggleSaveScheme: (id: string) => void;
  toggleSaveJob: (id: string) => void;
  toggleCompareScheme: (id: string) => void;
  clearCompare: () => void;
  toggleDocCheck: (schemeId: string, docName: string) => void;

  addApplication: (item: Omit<ApplicationItem, 'id' | 'updatedAt' | 'timeline'>) => void;
  updateApplication: (id: string, updates: Partial<ApplicationItem>, timelineNote?: string) => void;
  deleteApplication: (id: string) => void;

  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  updateReminderPrefs: (prefs: Partial<ReminderPreferences>) => void;

  addCommunityEvent: (evt: Omit<CommunityEvent, 'id' | 'registeredCount' | 'isDemoSample'>) => void;
  registerForEvent: (eventId: string) => void;
  submitReport: (report: Omit<CommunityReport, 'id' | 'createdAt' | 'status'>) => void;
  updateReportStatus: (id: string, status: CommunityReport['status']) => void;
  registerVolunteer: (v: Omit<VolunteerRegistration, 'id' | 'createdAt'>) => void;

  addScheme: (scheme: Omit<Scheme, 'id' | 'lastUpdated'>) => Promise<{ ok: boolean; syncedToFirestore: boolean; error?: string }>;
  updateScheme: (id: string, updates: Partial<Scheme>) => Promise<void>;
  deleteScheme: (id: string) => Promise<void>;
  publishSchemeToFirestore: (scheme: Scheme) => Promise<{ ok: boolean; syncedToFirestore: boolean; error?: string }>;
  seedCatalogToFirestore: () => Promise<{ ok: boolean; count: number; error?: string }>;
  syncGovtSchemesNow: (opts?: {
    publishToFirestore?: boolean;
    stateFocus?: string;
  }) => Promise<{ ok: boolean; discoveredCount: number; publishedToFirestore: number; error?: string }>;
  addJob: (job: Omit<GovJob, 'id'>) => void;
  updateJob: (id: string, updates: Partial<GovJob>) => void;
  deleteJob: (id: string) => void;

  submitFeedback: (rating: number, comment: string, category: string) => void;
  logActivity: (action: string) => void;
}

const GLOBAL_STORAGE_KEYS = {
  demoRole: 'jansathi_demo_role_v1',
  schemes: 'jansathi_schemes_v1',
  jobs: 'jansathi_jobs_v1',
  events: 'jansathi_events_v1',
  reports: 'jansathi_reports_v1',
  lang: 'jansathi_lang_v1',
  dark: 'jansathi_dark_v1',
  contrast: 'jansathi_contrast_v1',
  largeText: 'jansathi_largetext_v1',
  feedback: 'jansathi_feedback_v1',
  volunteers: 'jansathi_volunteers_v1',
  emailLinkAddr: 'jansathi_email_link_addr_v1',
  autoSync: 'jansathi_auto_sync_v1',
};

const ADMIN_EMAIL = 'rahunlsingh743@gmail.com';

const INITIAL_FEED_STATE: SchemeFeedState = {
  status: 'idle',
  lastCheckedAt: null,
  nextAutoCheckAt: null,
  lastTrigger: null,
  sourcesChecked: ['Press Information Bureau (pib.gov.in)', 'MyScheme Portal (myscheme.gov.in)', 'India.gov.in'],
  rssHeadlines: [],
  groundingSources: [],
  discoveredSchemes: [],
  error: null,
};

const pendingProfileKey = (uid: string) => `jansathi_pending_profile_${uid}`;

function getSafeBrowserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const DEMO_CITIZEN: UserProfile = {
  id: 'demo-citizen-1',
  fullName: 'Ananya Deshmukh',
  email: 'ananya.citizen@jansathi.demo',
  role: 'citizen',
  state: 'Karnataka',
  district: 'Bengaluru Urban',
  age: 22,
  gender: 'Female',
  educationQualification: 'Undergraduate / Graduate',
  occupation: 'Student',
  annualIncomeRange: '1.5 - 3 Lakh',
  interests: ['Education', 'Healthcare', 'Employment'],
  familyMembers: [
    {
      id: 'fm-demo-1',
      name: 'Suresh Deshmukh',
      relation: 'Parent',
      age: 56,
      gender: 'Male',
      education: '10th Pass',
      occupation: 'Farmer / Agricultural Worker',
      annualIncome: 180000,
    },
  ],
  emailVerified: true,
  createdAt: '2026-10-15',
};

const DEMO_ADMIN: UserProfile = {
  id: 'demo-admin-1',
  fullName: 'Rajesh Kulkarni (Portal Moderator)',
  email: 'admin@jansathi.demo',
  role: 'admin',
  state: 'Karnataka',
  district: 'Bengaluru Urban',
  age: 34,
  gender: 'Male',
  educationQualification: 'Postgraduate',
  occupation: 'Salaried Employee',
  annualIncomeRange: '6 - 10 Lakh',
  interests: ['Employment', 'Education'],
  familyMembers: [],
  emailVerified: true,
  createdAt: '2026-09-01',
};

const INITIAL_APPLICATIONS: ApplicationItem[] = [
  {
    id: 'app-demo-1',
    opportunityId: 'nsp-post-matric-scholarship',
    opportunityType: 'scheme',
    title: 'National Scholarship Portal – Post-Matric Scholarship',
    departmentOrOrg: 'Ministry of Education',
    status: 'Preparing Documents',
    applicationDate: '2026-11-12',
    referenceNumber: 'NSP-DEMO-2026-8841',
    notes: 'College bonafide certificate collected; awaiting tehsildar income certificate renewal.',
    followUpDate: '2026-11-28',
    updatedAt: '2026-11-15',
    timeline: [
      { status: 'Interested', date: '2026-11-10', note: 'Bookmarked after eligibility check.' },
      { status: 'Preparing Documents', date: '2026-11-12', note: 'Started collecting academic & income proofs.' },
    ],
  },
];

const INITIAL_REPORTS: CommunityReport[] = [
  {
    id: 'rep-1',
    targetTitle: 'Mukhyamantri Majhi Ladki Bahin Yojana (Maharashtra – Sample Guide)',
    targetType: 'scheme',
    targetId: 'maharashtra-ladki-bahin-demo',
    reason: 'Deadline verification requested',
    details: 'Citizen asked to confirm whether November extension applies to rural gram panchayat submissions.',
    reporterEmail: 'citizen.feedback@example.in',
    createdAt: '2026-11-18',
    status: 'Pending Review',
  },
];

const DEFAULT_REMINDER_PREFS: ReminderPreferences = {
  emailAlerts: true,
  deadlineDaysBefore: 7,
  scholarshipUpdates: true,
  jobNotifications: true,
};

const INITIAL_DEMO_ACTIVITY: ActivityEntry[] = [
  { id: 'act-1', action: 'Saved Ayushman Bharat PM-JAY guide', timestamp: '2026-11-18' },
  { id: 'act-2', action: 'Added National Scholarship Portal to Application Tracker', timestamp: '2026-11-15' },
];

const DEFAULT_DEMO_SAVED_SCHEMES = ['ayushman-bharat-pmjay', 'nsp-post-matric-scholarship'];
const DEFAULT_DEMO_SAVED_JOBS = ['ssc-chsl-12th-2026'];

function createInitialChat(): ChatMessage[] {
  return [
    {
      id: 'chat-welcome',
      role: 'assistant',
      content:
        'Namaste! I am JanSathi AI Assistant. Ask me about verified Indian government schemes, scholarships, financial inclusion programs, and official employment portals.',
      timestamp: new Date().toISOString(),
    },
  ];
}

function sanitizeChatListForStorage(list: ChatMessage[]): ChatMessage[] {
  return list
    .filter((msg) => !msg.error && typeof msg.content === 'string' && msg.content.trim().length > 0)
    .map((msg) => redactChatMessageForStorage(msg).sanitized);
}

function readInitialDemoUser(): UserProfile | null {
  purgeLegacySharedStorage(getSafeBrowserStorage());
  const demoRole = readLS<'citizen' | 'admin' | null>(GLOBAL_STORAGE_KEYS.demoRole, null);
  if (demoRole === 'citizen') return DEMO_CITIZEN;
  if (demoRole === 'admin') return DEMO_ADMIN;
  return null;
}

function resolveStorageScope(user: UserProfile | null, fbUser: FirebaseUser | null): StorageScope {
  if (fbUser?.uid) {
    return { kind: 'auth', uid: fbUser.uid };
  }
  if (user?.id === DEMO_CITIZEN.id) {
    return { kind: 'demo', role: 'citizen' };
  }
  if (user?.id === DEMO_ADMIN.id) {
    return { kind: 'demo', role: 'admin' };
  }
  return { kind: 'guest' };
}

function loadScopedDefaults(scope: StorageScope) {
  const storage = getSafeBrowserStorage();
  const isAuthScope = scope.kind === 'auth';

  const rawChat = readScopedStorage<ChatMessage[]>(storage, scope, 'chat', createInitialChat());
  const safeChat = Array.isArray(rawChat) && rawChat.length > 0 ? sanitizeChatListForStorage(rawChat) : createInitialChat();

  const notifications = readScopedStorage<NotificationItem[]>(
    storage,
    scope,
    'notifications',
    isAuthScope ? [] : INITIAL_NOTIFICATIONS,
  );
  const recentActivity = readScopedStorage<ActivityEntry[]>(
    storage,
    scope,
    'activity',
    isAuthScope ? [] : INITIAL_DEMO_ACTIVITY,
  );
  const reminderPrefs = readScopedStorage<ReminderPreferences>(
    storage,
    scope,
    'reminderPrefs',
    DEFAULT_REMINDER_PREFS,
  );
  const applications = isAuthScope
    ? []
    : readScopedStorage<ApplicationItem[]>(storage, scope, 'applications', INITIAL_APPLICATIONS);
  const savedSchemeIds = isAuthScope
    ? []
    : readScopedStorage<string[]>(storage, scope, 'savedSchemes', DEFAULT_DEMO_SAVED_SCHEMES);
  const savedJobIds = isAuthScope
    ? []
    : readScopedStorage<string[]>(storage, scope, 'savedJobs', DEFAULT_DEMO_SAVED_JOBS);
  const checkedDocs = isAuthScope
    ? {}
    : readScopedStorage<Record<string, boolean>>(storage, scope, 'checkedDocs', {});

  return {
    chatMessages: safeChat.length > 0 ? safeChat : createInitialChat(),
    notifications: Array.isArray(notifications) ? notifications : [],
    recentActivity: Array.isArray(recentActivity) ? recentActivity : [],
    reminderPrefs: reminderPrefs && typeof reminderPrefs === 'object' ? { ...DEFAULT_REMINDER_PREFS, ...reminderPrefs } : DEFAULT_REMINDER_PREFS,
    applications: Array.isArray(applications) ? applications : [],
    savedSchemeIds: Array.isArray(savedSchemeIds) ? savedSchemeIds : [],
    savedJobIds: Array.isArray(savedJobIds) ? savedJobIds : [],
    checkedDocs: checkedDocs && typeof checkedDocs === 'object' ? checkedDocs : {},
  };
}

function isVerifiedFirebaseUser(fbUser: FirebaseUser | null): boolean {
  if (!fbUser) return false;
  return (
    fbUser.emailVerified ||
    fbUser.providerData.some((provider) => provider.providerId === 'phone')
  );
}

function normalizePhoneNumber(input: string): string {
  const cleaned = input.replace(/[\s()-]/g, '').trim();
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

function buildDefaultProfile(fbUser: FirebaseUser, partial?: Partial<UserProfile>): UserProfile {
  const rawName =
    partial?.fullName?.trim() ||
    fbUser.displayName?.trim() ||
    fbUser.email?.split('@')[0] ||
    'JanSathi Citizen';
  const safeName = rawName.length >= 2 ? rawName.slice(0, 120) : 'JanSathi Citizen';

  return {
    id: fbUser.uid,
    fullName: safeName,
    email: (partial?.email || fbUser.email || '').slice(0, 160),
    role: 'citizen',
    state: (partial?.state || 'Karnataka').slice(0, 80),
    district: (partial?.district || '').slice(0, 100),
    age: typeof partial?.age === 'number' && partial.age >= 13 && partial.age <= 105 ? partial.age : 25,
    gender: partial?.gender,
    educationQualification: (partial?.educationQualification || 'Undergraduate / Graduate').slice(0, 100),
    occupation: (partial?.occupation || 'Student').slice(0, 100),
    annualIncomeRange: (partial?.annualIncomeRange || '1.5 - 3 Lakh').slice(0, 80),
    interests: (partial?.interests?.length ? partial.interests : ['Healthcare', 'Education', 'Employment']).slice(0, 15),
    familyMembers: partial?.familyMembers || [],
    emailVerified: fbUser.emailVerified,
    phoneNumber: fbUser.phoneNumber || partial?.phoneNumber || undefined,
    preferredLanguage: partial?.preferredLanguage,
    reminderPrefs: partial?.reminderPrefs,
    createdAt: partial?.createdAt || new Date().toISOString().slice(0, 10),
  };
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(() => readInitialDemoUser());
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);

  const initialScopeRef = useRef<StorageScope | null>(null);
  if (!initialScopeRef.current) {
    initialScopeRef.current = resolveStorageScope(user, null);
  }
  const initialScopedDataRef = useRef<ReturnType<typeof loadScopedDefaults> | null>(null);
  if (!initialScopedDataRef.current) {
    initialScopedDataRef.current = loadScopedDefaults(initialScopeRef.current);
  }

  const activeScope = resolveStorageScope(user, firebaseUser);
  const activeScopeKey = getScopeId(activeScope);
  const [hydratedScopeKey, setHydratedScopeKey] = useState<string>(() => getScopeId(initialScopeRef.current!));

  const [language, setLanguageState] = useState<Language>(() => readLS(GLOBAL_STORAGE_KEYS.lang, 'en'));
  const [darkMode, setDarkMode] = useState<boolean>(() => readLS(GLOBAL_STORAGE_KEYS.dark, false));
  const [highContrast, setHighContrast] = useState<boolean>(() => readLS(GLOBAL_STORAGE_KEYS.contrast, false));
  const [largeText, setLargeText] = useState<boolean>(() => readLS(GLOBAL_STORAGE_KEYS.largeText, false));

  const [localSchemes, setLocalSchemes] = useState<Scheme[]>(() => readLS(GLOBAL_STORAGE_KEYS.schemes, INITIAL_SCHEMES));
  const [firestoreSchemes, setFirestoreSchemes] = useState<Scheme[]>([]);
  const [isFirestoreCatalogLive, setIsFirestoreCatalogLive] = useState<boolean>(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => readLS(GLOBAL_STORAGE_KEYS.autoSync, true));
  const [serverFeed, setServerFeed] = useState<SchemeFeedState>(INITIAL_FEED_STATE);
  const [isSyncingFeed, setIsSyncingFeed] = useState<boolean>(false);
  const [latestSyncLog, setLatestSyncLog] = useState<{
    checkedAt: string;
    trigger: string;
    discoveredCount: number;
    publishedCount: number;
  } | null>(null);

  const [jobs, setJobs] = useState<GovJob[]>(() => readLS(GLOBAL_STORAGE_KEYS.jobs, INITIAL_JOBS));
  const [supabaseSchemes, setSupabaseSchemes] = useState<Scheme[]>([]);
  const [supabaseJobs, setSupabaseJobs] = useState<GovJob[]>([]);
  const [supabasePortals, setSupabasePortals] = useState<EmploymentPortal[]>([]);
  const [supabaseLoading, setSupabaseLoading] = useState<boolean>(true);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);
  const [communityEvents, setCommunityEvents] = useState<CommunityEvent[]>(() =>
    readLS(GLOBAL_STORAGE_KEYS.events, INITIAL_COMMUNITY_EVENTS),
  );
  const [reports, setReports] = useState<CommunityReport[]>(() => readLS(GLOBAL_STORAGE_KEYS.reports, INITIAL_REPORTS));
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => initialScopedDataRef.current!.notifications);
  const [applications, setApplications] = useState<ApplicationItem[]>(() => initialScopedDataRef.current!.applications);
  const [savedSchemeIds, setSavedSchemeIds] = useState<string[]>(() => initialScopedDataRef.current!.savedSchemeIds);
  const [savedJobIds, setSavedJobIds] = useState<string[]>(() => initialScopedDataRef.current!.savedJobIds);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [checkedDocs, setCheckedDocs] = useState<Record<string, boolean>>(() => initialScopedDataRef.current!.checkedDocs);
  const [recentActivity, setRecentActivity] = useState<ActivityEntry[]>(() => initialScopedDataRef.current!.recentActivity);
  const [reminderPrefs, setReminderPrefs] = useState<ReminderPreferences>(() => initialScopedDataRef.current!.reminderPrefs);
  const [feedbackList, setFeedbackList] = useState<FeedbackItem[]>(() =>
    readLS(GLOBAL_STORAGE_KEYS.feedback, [
      {
        id: 'fb-1',
        rating: 5,
        comment: 'Clear document checklists helped me organize my scholarship papers without visiting multiple agents.',
        category: 'Eligibility Checker',
        userName: 'Karthik M.',
        createdAt: '2026-11-14',
      },
    ]),
  );
  const [volunteerRegistrations, setVolunteerRegistrations] = useState<VolunteerRegistration[]>(() =>
    readLS(GLOBAL_STORAGE_KEYS.volunteers, []),
  );
  const [chatbotOpen, setChatbotOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => initialScopedDataRef.current!.chatMessages);
  const [chatHistoryLoading, setChatHistoryLoading] = useState<boolean>(false);
  const [chatHistoryError, setChatHistoryError] = useState<string | null>(null);

  const themeTransitionTimerRef = useRef<number | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const firestoreUnsubsRef = useRef<Unsubscribe[]>([]);
  const knownSchemeIdsRef = useRef<Set<string>>(new Set(INITIAL_SCHEMES.map((s) => s.id)));
  const catalogInitializedRef = useRef<boolean>(false);
  const sessionSeqRef = useRef<number>(0);
  const syncPromiseRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const persistedChatIdsRef = useRef<Set<string>>(new Set());
  const pendingChatMessagesRef = useRef<Map<string, ChatMessage>>(new Map());
  const chatOrderRef = useRef<number>(Date.now() * 10);

  const isFirebaseVerified = isVerifiedFirebaseUser(firebaseUser);
  const isSyncedFirebaseSession = Boolean(firebaseUser && isFirebaseVerified && user?.id === firebaseUser.uid);
  const isVerifiedFirebaseAdmin = Boolean(
    firebaseUser &&
      firebaseUser.email?.toLowerCase() === ADMIN_EMAIL &&
      firebaseUser.emailVerified,
  );

  // Merge Firestore live catalog over base/local catalog
  const schemes: Scheme[] = React.useMemo(() => {
    const byId = new Map<string, Scheme>();
    for (const s of firestoreSchemes) {
      byId.set(s.id, s);
    }
    for (const s of localSchemes) {
      if (!byId.has(s.id)) {
        byId.set(s.id, s);
      }
    }
    return Array.from(byId.values());
  }, [firestoreSchemes, localSchemes]);

  const clearFirestoreListeners = () => {
    firestoreUnsubsRef.current.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // ignore cleanup error
      }
    });
    firestoreUnsubsRef.current = [];
  };

  // Hydrate isolated state whenever storage scope switches (guest <-> demo <-> auth UID A <-> auth UID B)
  useEffect(() => {
    if (hydratedScopeKey === activeScopeKey) return;
    const nextData = loadScopedDefaults(activeScope);
    persistedChatIdsRef.current.clear();
    pendingChatMessagesRef.current.clear();
    setChatHistoryError(null);
    setChatHistoryLoading(activeScope.kind === 'auth' && isVerifiedFirebaseUser(firebaseUser));
    setNotifications(nextData.notifications);
    setRecentActivity(nextData.recentActivity);
    setReminderPrefs(nextData.reminderPrefs);
    setChatMessages(nextData.chatMessages);
    setApplications(nextData.applications);
    setSavedSchemeIds(nextData.savedSchemeIds);
    setSavedJobIds(nextData.savedJobIds);
    setCheckedDocs(nextData.checkedDocs);
    setHydratedScopeKey(activeScopeKey);
  }, [activeScopeKey, hydratedScopeKey, activeScope, firebaseUser]);

  const syncVerifiedSessionToFirestore = (fbUser: FirebaseUser, explicitProfile?: Partial<UserProfile>): Promise<void> => {
    const uid = fbUser.uid;
    const seq = ++sessionSeqRef.current;

    const task = (async () => {
      const userPath = `users/${uid}`;
      const userRef = doc(db, 'users', uid);

      const pending = readLS<Partial<UserProfile> | null>(pendingProfileKey(uid), null);
      const seedProfile = buildDefaultProfile(fbUser, { ...(pending || {}), ...(explicitProfile || {}) });

      let resolvedProfile = seedProfile;

      try {
        const snap = await getDoc(userRef);
        if (sessionSeqRef.current !== seq) return;

        if (!snap.exists()) {
          const createPayload: Record<string, unknown> = {
            id: uid,
            fullName: seedProfile.fullName,
            email: seedProfile.email,
            role: 'citizen',
            state: seedProfile.state,
            district: seedProfile.district,
            age: seedProfile.age,
            educationQualification: seedProfile.educationQualification,
            occupation: seedProfile.occupation,
            annualIncomeRange: seedProfile.annualIncomeRange,
            interests: seedProfile.interests.slice(0, 15),
            emailVerified: fbUser.emailVerified,
            createdAt: seedProfile.createdAt,
            updatedAt: new Date().toISOString().slice(0, 10),
            serverCreatedAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          };
          if (seedProfile.gender) createPayload.gender = seedProfile.gender;
          if (seedProfile.phoneNumber) createPayload.phoneNumber = seedProfile.phoneNumber.slice(0, 24);

          await setDoc(userRef, createPayload);
          if (sessionSeqRef.current !== seq) return;
          localStorage.removeItem(pendingProfileKey(uid));
        } else {
          const data = snap.data() as Partial<UserProfile>;
          resolvedProfile = buildDefaultProfile(fbUser, {
            ...data,
            emailVerified: fbUser.emailVerified,
            phoneNumber: fbUser.phoneNumber || data.phoneNumber,
          });

          if (data.preferredLanguage === 'en' || data.preferredLanguage === 'hi' || data.preferredLanguage === 'kn') {
            setLanguageState(data.preferredLanguage);
          }
          if (data.reminderPrefs && typeof data.reminderPrefs === 'object') {
            setReminderPrefs((prev) => ({ ...prev, ...data.reminderPrefs }));
          }

          if (data.emailVerified !== fbUser.emailVerified || (fbUser.phoneNumber && data.phoneNumber !== fbUser.phoneNumber)) {
            const patch: Record<string, unknown> = {
              emailVerified: fbUser.emailVerified,
              updatedAt: new Date().toISOString().slice(0, 10),
              serverUpdatedAt: serverTimestamp(),
            };
            if (fbUser.phoneNumber) patch.phoneNumber = fbUser.phoneNumber.slice(0, 24);
            await updateDoc(userRef, patch);
            if (sessionSeqRef.current !== seq) return;
          }
        }
      } catch (error) {
        if (sessionSeqRef.current !== seq) return;
        handleFirestoreError(error, OperationType.WRITE, userPath);
      }

      if (sessionSeqRef.current !== seq) return;

      const isAdminSession =
        fbUser.email?.toLowerCase() === ADMIN_EMAIL && fbUser.emailVerified;

      setUser((prev) => ({
        ...resolvedProfile,
        role: isAdminSession ? 'admin' : resolvedProfile.role,
        familyMembers: prev?.id === uid ? prev.familyMembers : [],
      }));

      // Ensure savedState/bookmarks exists
      const bookmarksPath = `users/${uid}/savedState/bookmarks`;
      const bookmarksRef = doc(db, 'users', uid, 'savedState', 'bookmarks');
      try {
        const bmSnap = await getDoc(bookmarksRef);
        if (sessionSeqRef.current !== seq) return;
        if (!bmSnap.exists()) {
          await setDoc(bookmarksRef, {
            ownerId: uid,
            savedSchemeIds: [],
            savedJobIds: [],
            checkedDocs: {},
            serverCreatedAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
          if (sessionSeqRef.current !== seq) return;
        }
      } catch (error) {
        if (sessionSeqRef.current !== seq) return;
        handleFirestoreError(error, OperationType.WRITE, bookmarksPath);
      }

      if (sessionSeqRef.current !== seq) return;

      clearFirestoreListeners();
      setChatHistoryLoading(true);
      setChatHistoryError(null);

      const unsubUser = onSnapshot(
        userRef,
        (snap) => {
          if (sessionSeqRef.current !== seq || !snap.exists()) return;
          const data = snap.data() as Partial<UserProfile>;
          if (data.preferredLanguage === 'en' || data.preferredLanguage === 'hi' || data.preferredLanguage === 'kn') {
            setLanguageState(data.preferredLanguage);
          }
          if (data.reminderPrefs && typeof data.reminderPrefs === 'object') {
            setReminderPrefs((prev) => ({ ...prev, ...data.reminderPrefs }));
          }
          setUser((prev) => {
            const merged = buildDefaultProfile(fbUser, {
              ...data,
              familyMembers: prev?.id === uid ? prev.familyMembers : [],
            });
            return merged;
          });
        },
        (error) => {
          if (sessionSeqRef.current !== seq) return;
          handleFirestoreError(error, OperationType.GET, userPath);
        },
      );

      const familyPath = `users/${uid}/familyMembers`;
      const unsubFamily = onSnapshot(
        collection(db, 'users', uid, 'familyMembers'),
        (snap) => {
          if (sessionSeqRef.current !== seq) return;
          const members: FamilyMember[] = snap.docs.map((d) => {
            const data = d.data() as FamilyMember;
            return {
              id: d.id,
              name: data.name,
              relation: data.relation,
              age: data.age,
              gender: data.gender,
              education: data.education,
              occupation: data.occupation,
              annualIncome: data.annualIncome,
            };
          });
          setUser((prev) => (prev && prev.id === uid ? { ...prev, familyMembers: members } : prev));
        },
        (error) => {
          if (sessionSeqRef.current !== seq) return;
          handleFirestoreError(error, OperationType.LIST, familyPath);
        },
      );

      const appsPath = `users/${uid}/applications`;
      const unsubApps = onSnapshot(
        collection(db, 'users', uid, 'applications'),
        (snap) => {
          if (sessionSeqRef.current !== seq) return;
          const list: ApplicationItem[] = snap.docs.map((d) => {
            const data = d.data() as ApplicationItem;
            return {
              id: d.id,
              opportunityId: data.opportunityId,
              opportunityType: data.opportunityType,
              title: data.title,
              departmentOrOrg: data.departmentOrOrg,
              status: data.status,
              applicationDate: data.applicationDate,
              referenceNumber: data.referenceNumber,
              notes: data.notes,
              followUpDate: data.followUpDate,
              updatedAt: data.updatedAt,
              timeline: data.timeline || [],
            };
          });
          setApplications(list);
        },
        (error) => {
          if (sessionSeqRef.current !== seq) return;
          handleFirestoreError(error, OperationType.LIST, appsPath);
        },
      );

      const unsubBookmarks = onSnapshot(
        bookmarksRef,
        (snap) => {
          if (sessionSeqRef.current !== seq || !snap.exists()) return;
          const data = snap.data() as {
            savedSchemeIds?: string[];
            savedJobIds?: string[];
            checkedDocs?: Record<string, boolean>;
          };
          setSavedSchemeIds(Array.isArray(data.savedSchemeIds) ? data.savedSchemeIds : []);
          setSavedJobIds(Array.isArray(data.savedJobIds) ? data.savedJobIds : []);
          setCheckedDocs(data.checkedDocs && typeof data.checkedDocs === 'object' ? data.checkedDocs : {});
        },
        (error) => {
          if (sessionSeqRef.current !== seq) return;
          handleFirestoreError(error, OperationType.GET, bookmarksPath);
        },
      );

      const unsubChat = subscribeToUserChatHistory(
        uid,
        (loadedMessages) => {
          if (sessionSeqRef.current !== seq) return;
          setChatHistoryLoading(false);
          setChatHistoryError(null);

          const loadedIds = new Set(loadedMessages.map((m) => m.id));
          for (const id of loadedIds) {
            persistedChatIdsRef.current.add(id);
            pendingChatMessagesRef.current.delete(id);
          }

          const remainingPending = Array.from(pendingChatMessagesRef.current.values()).filter(
            (m) => !loadedIds.has(m.id),
          );
          const combined = sortAndLimitChatMessages([...loadedMessages, ...remainingPending]);

          setChatMessages((prev) => {
            const transientErrors = prev.filter((m) => m.error);
            if (combined.length === 0) {
              const hasReset = prev.some((m) => m.id.startsWith('chat-reset-'));
              const base = hasReset
                ? prev.filter((m) => m.id.startsWith('chat-reset-'))
                : createInitialChat();
              return [...base, ...transientErrors];
            }
            return [...combined, ...transientErrors];
          });
        },
        (friendlyError) => {
          if (sessionSeqRef.current !== seq) return;
          setChatHistoryLoading(false);
          setChatHistoryError(friendlyError);
        },
      );

      firestoreUnsubsRef.current = [unsubUser, unsubFamily, unsubApps, unsubBookmarks, unsubChat];
    })();

    syncPromiseRef.current = { uid, promise: task };
    return task;
  };

  // Observe Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);

      if (!fbUser) {
        sessionSeqRef.current += 1;
        syncPromiseRef.current = null;
        clearFirestoreListeners();
        setChatHistoryLoading(false);
        setChatHistoryError(null);
        setUser((prev) => (prev && (prev.id === DEMO_CITIZEN.id || prev.id === DEMO_ADMIN.id) ? prev : null));
        setAuthReady(true);
        return;
      }

      try {
        localStorage.removeItem(GLOBAL_STORAGE_KEYS.demoRole);
      } catch {
        // ignore storage errors
      }

      if (isVerifiedFirebaseUser(fbUser)) {
        try {
          await syncVerifiedSessionToFirestore(fbUser);
        } catch (err) {
          console.error('Failed to sync verified Firebase session:', err);
        }
      } else {
        sessionSeqRef.current += 1;
        syncPromiseRef.current = null;
        clearFirestoreListeners();
        setChatHistoryLoading(false);
        setChatHistoryError(null);
        const pending = readLS<Partial<UserProfile> | null>(pendingProfileKey(fbUser.uid), null);
        setUser(buildDefaultProfile(fbUser, pending || undefined));
      }

      setAuthReady(true);
    });

    return () => {
      unsub();
      clearFirestoreListeners();
    };
  }, []);

  // Real-time Firestore listener for shared published /schemes catalog + sync audit logs
  useEffect(() => {
    const schemesRef = isVerifiedFirebaseAdmin
      ? collection(db, 'schemes')
      : query(collection(db, 'schemes'), where('isPublished', '==', true));

    const unsubSchemes = onSnapshot(
      schemesRef,
      (snap) => {
        const list: Scheme[] = snap.docs
          .map((d) => {
            const raw = d.data() as Partial<Scheme>;
            return normalizeSchemeForFirestore({ ...raw, id: d.id });
          })
          .sort((a, b) => (b.lastUpdated || '').localeCompare(a.lastUpdated || ''));

        if (catalogInitializedRef.current) {
          const newlyAdded = list.filter((s) => !knownSchemeIdsRef.current.has(s.id));
          if (newlyAdded.length > 0) {
            setNotifications((prev) => [
              ...newlyAdded.slice(0, 5).map((scheme) => ({
                id: `notif-scheme-${scheme.id}-${Date.now()}`,
                title: `New Govt Scheme Synced: ${scheme.shortTitle || scheme.title}`,
                message: `${scheme.department} (${scheme.state}) — ${scheme.benefits[0] || scheme.description}`,
                category: 'New Schemes' as const,
                date: new Date().toISOString().slice(0, 10),
                read: false,
                relatedId: scheme.id,
                relatedType: 'scheme' as const,
                isDemoSample: false,
              })),
              ...prev,
            ]);
          }
        }
        list.forEach((s) => knownSchemeIdsRef.current.add(s.id));
        catalogInitializedRef.current = true;
        setFirestoreSchemes(list);
        setIsFirestoreCatalogLive(true);
      },
      (error) => {
        console.warn('Firestore /schemes listener error:', error);
      },
    );

    const logsQuery = query(collection(db, 'schemeSyncLogs'), where('isPublic', '==', true), limit(10));
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const logs = snap.docs
          .map((d) => d.data() as { checkedAt: string; trigger: string; discoveredCount: number; publishedCount: number })
          .sort((a, b) => (b.checkedAt || '').localeCompare(a.checkedAt || ''));
        if (logs.length > 0) {
          setLatestSyncLog(logs[0]);
        }
      },
      () => {
        // Ignore if no sync logs yet
      },
    );

    return () => {
      unsubSchemes();
      unsubLogs();
    };
  }, [isVerifiedFirebaseAdmin]);

  const loadSupabaseOpportunities = React.useCallback(async (signal?: AbortSignal, options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setSupabaseLoading(true);
    }
    setSupabaseError(null);
    try {
      const payload = await fetchOpportunities({ include_sources: true, limit: 100 }, signal);
      const nextSchemes: Scheme[] = [];
      const nextJobs: GovJob[] = [];
      const nextPortals: EmploymentPortal[] = [];

      for (const opp of payload.opportunities) {
        const cat = (opp.category || '').trim().toLowerCase();
        if (cat === 'scheme') {
          nextSchemes.push(mapOpportunityToScheme(opp));
        } else if (cat === 'job') {
          if (isEmploymentPortalOpportunity(opp)) {
            nextPortals.push(mapOpportunityToPortal(opp));
          } else {
            nextJobs.push(mapOpportunityToJob(opp));
          }
        }
      }

      setSupabaseSchemes(nextSchemes);
      setSupabaseJobs(nextJobs);
      setSupabasePortals(nextPortals);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (!options?.silent) {
        const msg = err instanceof Error ? err.message : 'Unable to load verified opportunities.';
        setSupabaseError(msg);
      }
    } finally {
      if (!options?.silent) {
        setSupabaseLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSupabaseOpportunities(controller.signal);
    const unsubscribeRealtime = subscribeToOpportunitiesRealtime(() => {
      void loadSupabaseOpportunities(undefined, { silent: true });
    });
    return () => {
      controller.abort();
      unsubscribeRealtime();
    };
  }, [loadSupabaseOpportunities]);

  // Sync theme & accessibility classes on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    root.classList.toggle('high-contrast', highContrast);
    root.classList.toggle('large-text', largeText);
  }, [darkMode, highContrast, largeText]);

  useEffect(() => {
    return () => {
      if (themeTransitionTimerRef.current !== null) {
        window.clearTimeout(themeTransitionTimerRef.current);
      }
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Persist non-sensitive UI preferences & strictly scope-isolated user data
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.lang, JSON.stringify(language)), [language]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.dark, JSON.stringify(darkMode)), [darkMode]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.contrast, JSON.stringify(highContrast)), [highContrast]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.largeText, JSON.stringify(largeText)), [largeText]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.autoSync, JSON.stringify(autoSyncEnabled)), [autoSyncEnabled]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.schemes, JSON.stringify(localSchemes)), [localSchemes]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.jobs, JSON.stringify(jobs)), [jobs]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.events, JSON.stringify(communityEvents)), [communityEvents]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.reports, JSON.stringify(reports)), [reports]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.feedback, JSON.stringify(feedbackList)), [feedbackList]);
  useEffect(() => localStorage.setItem(GLOBAL_STORAGE_KEYS.volunteers, JSON.stringify(volunteerRegistrations)), [volunteerRegistrations]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey || activeScope.kind === 'auth') return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'savedSchemes', savedSchemeIds);
  }, [savedSchemeIds, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey || activeScope.kind === 'auth') return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'savedJobs', savedJobIds);
  }, [savedJobIds, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey || activeScope.kind === 'auth') return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'applications', applications);
  }, [applications, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey || activeScope.kind === 'auth') return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'checkedDocs', checkedDocs);
  }, [checkedDocs, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey) return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'notifications', notifications);
  }, [notifications, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey) return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'activity', recentActivity);
  }, [recentActivity, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey) return;
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'reminderPrefs', reminderPrefs);
  }, [reminderPrefs, activeScope, activeScopeKey, hydratedScopeKey]);

  useEffect(() => {
    if (hydratedScopeKey !== activeScopeKey) return;
    const redactedForStorage = sanitizeChatListForStorage(chatMessages).slice(-50);
    writeScopedStorage(getSafeBrowserStorage(), activeScope, 'chat', redactedForStorage);
  }, [chatMessages, activeScope, activeScopeKey, hydratedScopeKey]);

  const recordChatMessage = async (message: ChatMessage): Promise<void> => {
    const { sanitized } = redactChatMessageForStorage(message);
    if (!sanitized.content) return;

    const order = ++chatOrderRef.current;

    if (sanitized.error) {
      setChatMessages((prev) => [...prev, sanitized]);
      return;
    }

    setChatMessages((prev) => {
      const withoutErrors = prev.filter((m) => !m.error);
      const exists = withoutErrors.some((m) => m.id === sanitized.id);
      if (exists) {
        return withoutErrors.map((m) => (m.id === sanitized.id ? sanitized : m));
      }
      return [...withoutErrors, sanitized];
    });

    if (isSyncedFirebaseSession && firebaseUser) {
      const uid = firebaseUser.uid;
      if (persistedChatIdsRef.current.has(sanitized.id)) {
        return;
      }

      const seq = sessionSeqRef.current;
      persistedChatIdsRef.current.add(sanitized.id);
      pendingChatMessagesRef.current.set(sanitized.id, sanitized);

      try {
        if (syncPromiseRef.current?.uid === uid) {
          await syncPromiseRef.current.promise.catch(() => undefined);
        }
        if (sessionSeqRef.current !== seq) return;
        await saveChatMessageToFirestore(uid, sanitized, order);
        if (sessionSeqRef.current === seq) {
          setChatHistoryError(null);
        }
      } catch {
        persistedChatIdsRef.current.delete(sanitized.id);
        pendingChatMessagesRef.current.delete(sanitized.id);
        if (sessionSeqRef.current === seq) {
          setChatHistoryError('Unable to save this message to cloud history right now.');
        }
      }
    }
  };

  const clearChatHistory = async (): Promise<boolean> => {
    setChatHistoryError(null);
    pendingChatMessagesRef.current.clear();
    persistedChatIdsRef.current.clear();

    if (isSyncedFirebaseSession && firebaseUser) {
      const uid = firebaseUser.uid;
      const seq = sessionSeqRef.current;
      setChatHistoryLoading(true);
      try {
        if (syncPromiseRef.current?.uid === uid) {
          await syncPromiseRef.current.promise.catch(() => undefined);
        }
        if (sessionSeqRef.current !== seq) return false;
        await clearUserChatHistoryInFirestore(uid);
      } catch {
        if (sessionSeqRef.current === seq) {
          setChatHistoryLoading(false);
          setChatHistoryError('Could not clear saved cloud chat history. Please try again.');
        }
        return false;
      }
      if (sessionSeqRef.current === seq) {
        setChatHistoryLoading(false);
      }
    }

    clearScopeStorage(getSafeBrowserStorage(), activeScope, ['chat']);
    setChatMessages([
      {
        id: `chat-reset-${Date.now()}`,
        role: 'assistant',
        content: TRANSLATIONS[language].chatbot.clearedMessage,
        timestamp: new Date().toISOString(),
      },
    ]);
    return true;
  };

  const logActivity = (action: string) => {
    setRecentActivity((prev) => [
      { id: `act-${Date.now()}`, action, timestamp: new Date().toISOString().slice(0, 10) },
      ...prev.slice(0, 14),
    ]);
  };

  const setLanguage = (lang: Language) => setLanguageState(lang);
  const toggleDarkMode = () => {
    const root = document.documentElement;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!prefersReduced) {
      root.classList.add('theme-transition');
      if (themeTransitionTimerRef.current !== null) {
        window.clearTimeout(themeTransitionTimerRef.current);
      }
      themeTransitionTimerRef.current = window.setTimeout(() => {
        root.classList.remove('theme-transition');
        themeTransitionTimerRef.current = null;
      }, 380);
    }

    setDarkMode((d) => !d);
  };
  const toggleHighContrast = () => setHighContrast((c) => !c);
  const toggleLargeText = () => setLargeText((l) => !l);

  const login = async (email: string, password: string): Promise<AuthActionResult> => {
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      return {
        ok: true,
        needsEmailVerification: !cred.user.emailVerified,
      };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.needsProviderEnable,
      };
    }
  };

  const register: AppContextValue['register'] = async (payload) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, payload.email.trim(), payload.password);
      const cleanName = payload.fullName.trim().slice(0, 120);
      await fbUpdateProfile(cred.user, { displayName: cleanName });

      const pendingProfile: UserProfile = {
        id: cred.user.uid,
        fullName: cleanName,
        email: payload.email.trim().slice(0, 160),
        role: 'citizen',
        state: payload.state,
        district: payload.district.trim().slice(0, 100),
        age: payload.age,
        gender: payload.gender,
        educationQualification: payload.educationQualification,
        occupation: payload.occupation,
        annualIncomeRange: payload.annualIncomeRange || '1.5 - 3 Lakh',
        interests: payload.interests?.length ? payload.interests.slice(0, 15) : ['Healthcare', 'Education'],
        familyMembers: [],
        emailVerified: false,
        createdAt: new Date().toISOString().slice(0, 10),
      };

      localStorage.setItem(pendingProfileKey(cred.user.uid), JSON.stringify(pendingProfile));
      setUser(pendingProfile);

      let verificationEmailSent = false;
      try {
        await sendEmailVerification(cred.user);
        verificationEmailSent = true;
      } catch {
        verificationEmailSent = false;
      }

      return {
        ok: true,
        needsEmailVerification: !cred.user.emailVerified,
        verificationEmailSent,
      };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.needsProviderEnable,
      };
    }
  };

  const loginWithGoogle = async (): Promise<AuthActionResult> => {
    try {
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.needsProviderEnable,
      };
    }
  };

  const sendPasswordReset = async (email: string): Promise<AuthActionResult> => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.needsProviderEnable,
      };
    }
  };

  const verifyResetCode = async (oobCode: string) => {
    try {
      const email = await verifyPasswordResetCode(auth, oobCode);
      return { ok: true, email };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { ok: false, error: mapped.message };
    }
  };

  const confirmResetPassword = async (oobCode: string, newPassword: string): Promise<AuthActionResult> => {
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { ok: false, error: mapped.message, code: mapped.code };
    }
  };

  const resendEmailVerification = async (): Promise<AuthActionResult> => {
    if (!auth.currentUser) {
      return { ok: false, error: 'Please sign in first to resend the verification email.' };
    }
    try {
      await sendEmailVerification(auth.currentUser);
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { ok: false, error: mapped.message, code: mapped.code };
    }
  };

  const refreshEmailVerification = async (): Promise<{ verified: boolean; error?: string }> => {
    if (!auth.currentUser) {
      return { verified: false, error: 'No signed-in Firebase account found.' };
    }
    try {
      await reload(auth.currentUser);
      await auth.currentUser.getIdToken(true);
      const refreshed = auth.currentUser;
      setFirebaseUser(refreshed);

      if (isVerifiedFirebaseUser(refreshed)) {
        await syncVerifiedSessionToFirestore(refreshed, user?.id === refreshed.uid ? user : undefined);
        logActivity('Verified citizen account email');
        return { verified: true };
      }
      return { verified: false };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { verified: false, error: mapped.message };
    }
  };

  const sendEmailOtpLink = async (email: string): Promise<AuthActionResult> => {
    const cleanEmail = email.trim();
    try {
      await sendSignInLinkToEmail(auth, cleanEmail, {
        url: `${window.location.origin}/login`,
        handleCodeInApp: true,
      });
      localStorage.setItem(GLOBAL_STORAGE_KEYS.emailLinkAddr, cleanEmail);
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.needsProviderEnable,
      };
    }
  };

  const completeEmailOtpLink = async (email?: string): Promise<AuthActionResult> => {
    if (!isSignInWithEmailLink(auth, window.location.href)) {
      return { ok: false, error: 'No email verification sign-in link detected in URL.' };
    }
    const targetEmail = (email || localStorage.getItem(GLOBAL_STORAGE_KEYS.emailLinkAddr) || '').trim();
    if (!targetEmail) {
      return { ok: false, error: 'Please enter your email address to complete sign-in.' };
    }
    try {
      await signInWithEmailLink(auth, targetEmail, window.location.href);
      localStorage.removeItem(GLOBAL_STORAGE_KEYS.emailLinkAddr);
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { ok: false, error: mapped.message, code: mapped.code };
    }
  };

  const createRecaptchaVerifier = (containerId: string) => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // ignore
      }
      recaptchaVerifierRef.current = null;
    }
    const verifier = new RecaptchaVerifier(auth, containerId, { size: 'invisible' });
    recaptchaVerifierRef.current = verifier;
    return verifier;
  };

  const sendPhoneOtp = async (phoneNumber: string, containerId: string): Promise<OtpSendResult> => {
    const normalized = normalizePhoneNumber(phoneNumber);
    try {
      const verifier = createRecaptchaVerifier(containerId);
      const confirmationResult = await signInWithPhoneNumber(auth, normalized, verifier);
      return { ok: true, confirmationResult };
    } catch (error) {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.code === 'auth/operation-not-allowed' ? 'phone' : mapped.needsProviderEnable,
      };
    }
  };

  const verifyPhoneOtp = async (
    confirmationResult: ConfirmationResult,
    code: string,
  ): Promise<AuthActionResult> => {
    try {
      await confirmationResult.confirm(code.trim());
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { ok: false, error: mapped.message, code: mapped.code };
    }
  };

  const linkPhoneOtp = async (phoneNumber: string, containerId: string): Promise<OtpSendResult> => {
    if (!auth.currentUser) {
      return { ok: false, error: 'Please create or sign in to an account before verifying a phone number.' };
    }
    const normalized = normalizePhoneNumber(phoneNumber);
    try {
      const verifier = createRecaptchaVerifier(containerId);
      const confirmationResult = await linkWithPhoneNumber(auth.currentUser, normalized, verifier);
      return { ok: true, confirmationResult };
    } catch (error) {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
      const mapped = mapFirebaseAuthError(error);
      return {
        ok: false,
        error: mapped.message,
        code: mapped.code,
        needsProviderEnable: mapped.code === 'auth/operation-not-allowed' ? 'phone' : mapped.needsProviderEnable,
      };
    }
  };

  const confirmLinkPhoneOtp = async (
    confirmationResult: ConfirmationResult,
    code: string,
  ): Promise<AuthActionResult> => {
    try {
      const cred = await confirmationResult.confirm(code.trim());
      await cred.user.getIdToken(true);
      await syncVerifiedSessionToFirestore(cred.user, user || undefined);
      logActivity(`Verified phone number via OTP (${cred.user.phoneNumber || 'Phone'})`);
      return { ok: true };
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      return { ok: false, error: mapped.message, code: mapped.code };
    }
  };

  const loginWithDemo = (role: 'citizen' | 'admin') => {
    sessionSeqRef.current += 1;
    syncPromiseRef.current = null;
    if (auth.currentUser) {
      void signOut(auth);
    }
    clearFirestoreListeners();
    persistedChatIdsRef.current.clear();
    pendingChatMessagesRef.current.clear();
    setChatHistoryLoading(false);
    setChatHistoryError(null);
    const target = role === 'admin' ? DEMO_ADMIN : DEMO_CITIZEN;
    try {
      localStorage.setItem(GLOBAL_STORAGE_KEYS.demoRole, JSON.stringify(role));
    } catch {
      // ignore storage errors
    }
    setUser(target);
  };

  const logout = async () => {
    const departingScope = resolveStorageScope(user, firebaseUser);
    const departingUid = firebaseUser?.uid;

    sessionSeqRef.current += 1;
    syncPromiseRef.current = null;
    clearFirestoreListeners();
    persistedChatIdsRef.current.clear();
    pendingChatMessagesRef.current.clear();

    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch (err) {
        console.error('Firebase signOut error:', err);
      }
    }

    const storage = getSafeBrowserStorage();
    if (departingScope.kind === 'auth') {
      // Clear local cached keys for the departing authenticated UID without touching Firestore documents
      clearScopeStorage(storage, departingScope);
    }
    if (departingUid) {
      try {
        localStorage.removeItem(pendingProfileKey(departingUid));
      } catch {
        // ignore storage errors
      }
    }
    try {
      localStorage.removeItem(GLOBAL_STORAGE_KEYS.demoRole);
    } catch {
      // ignore storage errors
    }

    const guestScope: StorageScope = { kind: 'guest' };
    const guestDefaults = loadScopedDefaults(guestScope);
    setFirebaseUser(null);
    setUser(null);
    setChatHistoryLoading(false);
    setChatHistoryError(null);
    setNotifications(guestDefaults.notifications);
    setRecentActivity(guestDefaults.recentActivity);
    setReminderPrefs(guestDefaults.reminderPrefs);
    setChatMessages(guestDefaults.chatMessages);
    setApplications(guestDefaults.applications);
    setSavedSchemeIds(guestDefaults.savedSchemeIds);
    setSavedJobIds(guestDefaults.savedJobIds);
    setCheckedDocs(guestDefaults.checkedDocs);
    setHydratedScopeKey(getScopeId(guestScope));
  };

  const updateProfile = async (updates: Partial<UserProfile>): Promise<ProfileSaveResult> => {
    if (updates.preferredLanguage) {
      setLanguageState(updates.preferredLanguage);
    }
    if (updates.reminderPrefs) {
      setReminderPrefs((prev) => ({ ...prev, ...updates.reminderPrefs }));
    }

    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, ...updates };
      if (firebaseUser && prev.id === firebaseUser.uid && !isFirebaseVerified) {
        localStorage.setItem(pendingProfileKey(firebaseUser.uid), JSON.stringify(updated));
      }
      return updated;
    });

    if (isSyncedFirebaseSession && firebaseUser) {
      const userPath = `users/${firebaseUser.uid}`;
      const patch: Record<string, unknown> = {
        updatedAt: new Date().toISOString().slice(0, 10),
        serverUpdatedAt: serverTimestamp(),
      };
      if (updates.fullName !== undefined) patch.fullName = updates.fullName.trim().slice(0, 120);
      if (updates.email !== undefined) patch.email = updates.email.trim().slice(0, 160);
      if (updates.state !== undefined) patch.state = updates.state.slice(0, 80);
      if (updates.district !== undefined) patch.district = updates.district.trim().slice(0, 100);
      if (updates.age !== undefined) patch.age = updates.age;
      if ('gender' in updates) {
        patch.gender = updates.gender ? updates.gender : deleteField();
      }
      if (updates.educationQualification !== undefined) {
        patch.educationQualification = updates.educationQualification.slice(0, 100);
      }
      if (updates.occupation !== undefined) patch.occupation = updates.occupation.slice(0, 100);
      if (updates.annualIncomeRange !== undefined) patch.annualIncomeRange = updates.annualIncomeRange.slice(0, 80);
      if (updates.interests !== undefined) patch.interests = updates.interests.slice(0, 15);
      if ('phoneNumber' in updates) {
        const cleanPhone = updates.phoneNumber?.trim().slice(0, 24);
        patch.phoneNumber = cleanPhone ? cleanPhone : deleteField();
      }
      if (updates.preferredLanguage !== undefined) {
        patch.preferredLanguage = updates.preferredLanguage;
      }
      if (updates.reminderPrefs !== undefined) {
        patch.reminderPrefs = {
          emailAlerts: Boolean(updates.reminderPrefs.emailAlerts),
          deadlineDaysBefore: Math.min(30, Math.max(1, Math.round(updates.reminderPrefs.deadlineDaysBefore || 7))),
          scholarshipUpdates: Boolean(updates.reminderPrefs.scholarshipUpdates),
          jobNotifications: Boolean(updates.reminderPrefs.jobNotifications),
        };
      }

      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), patch);
        if (updates.fullName && auth.currentUser) {
          void fbUpdateProfile(auth.currentUser, {
            displayName: updates.fullName.trim().slice(0, 120),
          }).catch(() => undefined);
        }
        logActivity('Saved citizen profile changes to Firestore');
        return { ok: true, syncedToFirestore: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    }

    logActivity('Updated citizen profile details');
    return { ok: true, syncedToFirestore: false };
  };

  const addFamilyMember = (member: Omit<FamilyMember, 'id'>) => {
    if (!user) return;
    const memberId = `fm-${Date.now()}`;
    const nextMember: FamilyMember = { ...member, id: memberId };

    if (isSyncedFirebaseSession && firebaseUser) {
      const path = `users/${firebaseUser.uid}/familyMembers/${memberId}`;
      void setDoc(doc(db, 'users', firebaseUser.uid, 'familyMembers', memberId), {
        id: memberId,
        ownerId: firebaseUser.uid,
        name: member.name.trim().slice(0, 120),
        relation: member.relation,
        age: member.age,
        gender: member.gender,
        education: member.education.slice(0, 100),
        occupation: member.occupation.slice(0, 100),
        annualIncome: member.annualIncome,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.CREATE, path));
    } else {
      updateProfile({ familyMembers: [...(user.familyMembers || []), nextMember] });
    }
    logActivity(`Added family member (${member.relation}) for scheme discovery`);
  };

  const removeFamilyMember = (id: string) => {
    if (!user) return;
    if (isSyncedFirebaseSession && firebaseUser) {
      const path = `users/${firebaseUser.uid}/familyMembers/${id}`;
      void deleteDoc(doc(db, 'users', firebaseUser.uid, 'familyMembers', id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, path),
      );
    } else {
      updateProfile({ familyMembers: (user.familyMembers || []).filter((m) => m.id !== id) });
    }
  };

  const persistBookmarksToFirestore = (
    nextSchemes: string[],
    nextJobs: string[],
    nextChecked: Record<string, boolean>,
  ) => {
    if (!isSyncedFirebaseSession || !firebaseUser) return;
    const path = `users/${firebaseUser.uid}/savedState/bookmarks`;
    void updateDoc(doc(db, 'users', firebaseUser.uid, 'savedState', 'bookmarks'), {
      savedSchemeIds: nextSchemes.slice(0, 200),
      savedJobIds: nextJobs.slice(0, 200),
      checkedDocs: nextChecked,
      serverUpdatedAt: serverTimestamp(),
    }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, path));
  };

  const toggleSaveScheme = (id: string) => {
    const scheme = schemes.find((s) => s.id === id) || supabaseSchemes.find((s) => s.id === id);
    setSavedSchemeIds((prev) => {
      const exists = prev.includes(id);
      if (!exists && scheme) logActivity(`Bookmarked scheme: ${scheme.shortTitle || scheme.title}`);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      persistBookmarksToFirestore(next, savedJobIds, checkedDocs);
      return next;
    });
  };

  const toggleSaveJob = (id: string) => {
    const job =
      jobs.find((j) => j.id === id) ||
      supabaseJobs.find((j) => j.id === id) ||
      supabasePortals.find((p) => p.id === id);
    setSavedJobIds((prev) => {
      const exists = prev.includes(id);
      if (!exists && job) logActivity(`Bookmarked employment opportunity: ${job.title}`);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      persistBookmarksToFirestore(savedSchemeIds, next, checkedDocs);
      return next;
    });
  };

  const toggleCompareScheme = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const clearCompare = () => setCompareIds([]);

  const toggleDocCheck = (schemeId: string, docName: string) => {
    const key = `${schemeId}::${docName}`;
    setCheckedDocs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      persistBookmarksToFirestore(savedSchemeIds, savedJobIds, next);
      return next;
    });
  };

  const addApplication: AppContextValue['addApplication'] = (item) => {
    const today = new Date().toISOString().slice(0, 10);
    const appId = `app-${Date.now()}`;
    const created: ApplicationItem = {
      ...item,
      id: appId,
      updatedAt: today,
      timeline: [
        {
          status: item.status,
          date: item.applicationDate || today,
          note: item.notes || `Tracked as ${item.status}`,
        },
      ],
    };

    if (isSyncedFirebaseSession && firebaseUser) {
      const path = `users/${firebaseUser.uid}/applications/${appId}`;
      void setDoc(doc(db, 'users', firebaseUser.uid, 'applications', appId), {
        id: appId,
        ownerId: firebaseUser.uid,
        opportunityId: created.opportunityId.slice(0, 128),
        opportunityType: created.opportunityType,
        title: created.title.slice(0, 200),
        departmentOrOrg: created.departmentOrOrg.slice(0, 160),
        status: created.status,
        applicationDate: (created.applicationDate || today).slice(0, 40),
        referenceNumber: (created.referenceNumber || '').slice(0, 100),
        notes: (created.notes || '').slice(0, 1000),
        followUpDate: (created.followUpDate || '').slice(0, 40),
        updatedAt: today,
        timeline: sliceApplicationTimeline(created.timeline),
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.CREATE, path));
    } else {
      setApplications((prev) => [created, ...prev]);
    }
    logActivity(`Added "${item.title}" to Application Tracker`);
  };

  const updateApplication: AppContextValue['updateApplication'] = (id, updates, timelineNote) => {
    const today = new Date().toISOString().slice(0, 10);
    const existingApp = applications.find((a) => a.id === id);

    if (isSyncedFirebaseSession && firebaseUser && existingApp) {
      if (!canUserModifyApplication(existingApp.status, user?.role)) {
        return;
      }
      const nextStatus: ApplicationStatus = updates.status || existingApp.status;
      const statusChanged = updates.status && updates.status !== existingApp.status;
      const nextTimeline = statusChanged
        ? sliceApplicationTimeline([
            ...existingApp.timeline,
            { status: nextStatus, date: today, note: timelineNote || `Updated status to ${nextStatus}` },
          ])
        : existingApp.timeline;

      const patch: Record<string, unknown> = {
        applicationDate: (updates.applicationDate ?? existingApp.applicationDate).slice(0, 40),
        referenceNumber: (updates.referenceNumber ?? existingApp.referenceNumber).slice(0, 100),
        notes: (updates.notes ?? existingApp.notes).slice(0, 1000),
        followUpDate: (updates.followUpDate ?? existingApp.followUpDate).slice(0, 40),
        updatedAt: today,
        serverUpdatedAt: serverTimestamp(),
      };
      if (statusChanged) {
        patch.status = nextStatus;
        patch.timeline = nextTimeline;
      }

      const path = `users/${firebaseUser.uid}/applications/${id}`;
      void updateDoc(doc(db, 'users', firebaseUser.uid, 'applications', id), patch).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, path),
      );
    } else {
      setApplications((prev) =>
        prev.map((app) => {
          if (app.id !== id) return app;
          const nextStatus: ApplicationStatus = updates.status || app.status;
          const statusChanged = updates.status && updates.status !== app.status;
          const nextTimeline = statusChanged
            ? [...app.timeline, { status: nextStatus, date: today, note: timelineNote || `Updated status to ${nextStatus}` }]
            : app.timeline;
          return {
            ...app,
            ...updates,
            updatedAt: today,
            timeline: nextTimeline,
          };
        }),
      );
    }
    logActivity(`Updated application status`);
  };

  const deleteApplication = (id: string) => {
    if (isSyncedFirebaseSession && firebaseUser) {
      const path = `users/${firebaseUser.uid}/applications/${id}`;
      void deleteDoc(doc(db, 'users', firebaseUser.uid, 'applications', id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, path),
      );
    } else {
      setApplications((prev) => prev.filter((a) => a.id !== id));
    }
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const updateReminderPrefs = (prefs: Partial<ReminderPreferences>) => {
    setReminderPrefs((prev) => ({ ...prev, ...prefs }));
  };

  const addCommunityEvent: AppContextValue['addCommunityEvent'] = (evt) => {
    const created: CommunityEvent = {
      ...evt,
      id: `camp-${Date.now()}`,
      registeredCount: 1,
      isDemoSample: true,
    };
    setCommunityEvents((prev) => [created, ...prev]);
    logActivity(`Published community event: ${evt.title}`);
  };

  const registerForEvent = (eventId: string) => {
    setCommunityEvents((prev) =>
      prev.map((ev) => (ev.id === eventId ? { ...ev, registeredCount: ev.registeredCount + 1 } : ev)),
    );
    logActivity('Registered for local community camp');
  };

  const submitReport: AppContextValue['submitReport'] = (report) => {
    const created: CommunityReport = {
      ...report,
      id: `rep-${Date.now()}`,
      createdAt: new Date().toISOString().slice(0, 10),
      status: 'Pending Review',
    };
    setReports((prev) => [created, ...prev]);
    logActivity(`Submitted accuracy report for ${report.targetTitle}`);
  };

  const updateReportStatus = (id: string, status: CommunityReport['status']) => {
    setReports((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
  };

  const registerVolunteer: AppContextValue['registerVolunteer'] = (v) => {
    setVolunteerRegistrations((prev) => [
      { ...v, id: `vol-${Date.now()}`, createdAt: new Date().toISOString().slice(0, 10) },
      ...prev,
    ]);
    logActivity('Registered as community awareness volunteer');
  };

  const buildFirestoreSchemeCreateDoc = (scheme: Scheme) => {
    const clean = normalizeSchemeForFirestore(scheme);
    const payload: Record<string, unknown> = {
      id: clean.id,
      title: clean.title,
      category: clean.category,
      department: clean.department,
      level: clean.level,
      state: clean.state,
      description: clean.description,
      benefits: clean.benefits,
      eligibilitySummary: clean.eligibilitySummary,
      eligibilityRules: clean.eligibilityRules,
      requiredDocuments: clean.requiredDocuments,
      applicationSteps: clean.applicationSteps,
      faqs: clean.faqs,
      deadline: clean.deadline,
      applicationStatus: clean.applicationStatus,
      officialWebsite: clean.officialWebsite,
      isDemoSample: clean.isDemoSample,
      verificationLabel: clean.verificationLabel,
      verifiedSource: clean.verifiedSource,
      isPublished: clean.isPublished ?? true,
      lastUpdated: clean.lastUpdated,
      serverCreatedAt: serverTimestamp(),
      serverUpdatedAt: serverTimestamp(),
    };
    if (clean.shortTitle) payload.shortTitle = clean.shortTitle;
    if (clean.sourceFeed) payload.sourceFeed = clean.sourceFeed;
    if (clean.discoveredAt) payload.discoveredAt = clean.discoveredAt;
    return { clean, payload };
  };

  const publishSchemeToFirestore = async (
    scheme: Scheme,
  ): Promise<{ ok: boolean; syncedToFirestore: boolean; error?: string }> => {
    const { clean, payload } = buildFirestoreSchemeCreateDoc(scheme);
    knownSchemeIdsRef.current.add(clean.id);

    if (!isVerifiedFirebaseAdmin) {
      setLocalSchemes((prev) => {
        const exists = prev.some((s) => s.id === clean.id);
        return exists ? prev.map((s) => (s.id === clean.id ? clean : s)) : [clean, ...prev];
      });
      return {
        ok: true,
        syncedToFirestore: false,
      };
    }

    const path = `schemes/${clean.id}`;
    try {
      const existingSnap = await getDoc(doc(db, 'schemes', clean.id));
      if (existingSnap.exists()) {
        const updatePayload: Record<string, unknown> = { ...payload };
        delete updatePayload.id;
        delete updatePayload.serverCreatedAt;
        await updateDoc(doc(db, 'schemes', clean.id), updatePayload);
      } else {
        await setDoc(doc(db, 'schemes', clean.id), payload);
      }
      logActivity(`Published "${clean.shortTitle || clean.title}" to Firestore catalog`);
      return { ok: true, syncedToFirestore: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const seedCatalogToFirestore = async (): Promise<{ ok: boolean; count: number; error?: string }> => {
    if (!isVerifiedFirebaseAdmin) {
      return {
        ok: false,
        count: 0,
        error: `Sign in with verified Firebase Admin (${ADMIN_EMAIL}) to write directly to Firestore.`,
      };
    }
    try {
      const batch = writeBatch(db);
      const existingIds = new Set(firestoreSchemes.map((s) => s.id));
      let count = 0;

      for (const base of INITIAL_SCHEMES) {
        if (existingIds.has(base.id)) continue;
        const { clean, payload } = buildFirestoreSchemeCreateDoc({
          ...base,
          isPublished: true,
          sourceFeed: 'JanSathi Core Curated Seed',
        });
        knownSchemeIdsRef.current.add(clean.id);
        batch.set(doc(db, 'schemes', clean.id), payload);
        count++;
      }

      if (count > 0 && firebaseUser) {
        const logId = `seed-${Date.now()}`;
        batch.set(doc(db, 'schemeSyncLogs', logId), {
          id: logId,
          syncedByUid: firebaseUser.uid,
          checkedAt: new Date().toISOString(),
          trigger: 'seed',
          discoveredCount: count,
          publishedCount: count,
          sourcesChecked: ['JanSathi Core Curated Catalog'],
          isPublic: true,
          serverCreatedAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });
        await batch.commit();
        logActivity(`Seeded ${count} core schemes into Firestore database`);
      }

      return { ok: true, count };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to seed Firestore schemes catalog.';
      return { ok: false, count: 0, error: message };
    }
  };

  const applyDiscoveredSchemes = async (
    feed: SchemeFeedState,
    options?: { publishToFirestore?: boolean; trigger?: 'auto' | 'manual' },
  ): Promise<number> => {
    // Only auto-publish records that already carry verified provenance; pending discoveries stay in verification queue
    const verifiedReady = (feed.discoveredSchemes || []).filter(
      (item) => item.verifiedSource && item.isPublished !== false,
    );
    const candidates = deduplicateSchemes(verifiedReady, schemes).filter(
      (item) => !knownSchemeIdsRef.current.has(item.id),
    );
    if (candidates.length === 0) return 0;

    // Mark IDs synchronously to prevent concurrent boot/manual syncs from emitting duplicate notifications
    candidates.forEach((item) => knownSchemeIdsRef.current.add(item.id));

    let publishedCount = 0;
    const shouldPublishFirestore =
      (options?.publishToFirestore ?? true) && isVerifiedFirebaseAdmin && Boolean(firebaseUser);

    if (shouldPublishFirestore && firebaseUser) {
      try {
        const batch = writeBatch(db);
        for (const item of candidates.slice(0, 10)) {
          const { payload } = buildFirestoreSchemeCreateDoc({
            ...item,
            isPublished: true,
          });
          batch.set(doc(db, 'schemes', item.id), payload);
          publishedCount++;
        }

        const logId = `sync-${Date.now()}`;
        batch.set(doc(db, 'schemeSyncLogs', logId), {
          id: logId,
          syncedByUid: firebaseUser.uid,
          checkedAt: new Date().toISOString(),
          trigger: options?.trigger || 'auto',
          discoveredCount: candidates.length,
          publishedCount,
          sourcesChecked: (feed.sourcesChecked || []).slice(0, 12),
          isPublic: true,
          serverCreatedAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'schemes');
      }
    } else {
      setLocalSchemes((prev) => {
        const existingIds = new Set(prev.map((s) => s.id));
        const toPrepend = candidates.filter((c) => !existingIds.has(c.id));
        return toPrepend.length > 0 ? [...toPrepend, ...prev] : prev;
      });
    }

    setNotifications((prev) => [
      ...candidates.slice(0, 4).map((scheme) => ({
        id: `notif-govt-${scheme.id}-${Date.now()}`,
        title: `New Govt Scheme Discovered: ${scheme.shortTitle || scheme.title}`,
        message: `${scheme.department} (${scheme.state}) — ${scheme.benefits[0] || scheme.description}`,
        category: 'New Schemes' as const,
        date: new Date().toISOString().slice(0, 10),
        read: false,
        relatedId: scheme.id,
        relatedType: 'scheme' as const,
        isDemoSample: false,
      })),
      ...prev,
    ]);

    logActivity(`Synced ${candidates.length} new government scheme updates`);
    return publishedCount;
  };

  // Poll server feed on boot and periodically when Auto-Sync is enabled
  useEffect(() => {
    let cancelled = false;

    const checkFeed = async () => {
      try {
        const res = await fetch('/api/schemes/feed');
        if (!res.ok) return;
        const data = (await res.json()) as SchemeFeedState;
        if (cancelled) return;
        setServerFeed(data);
        if (autoSyncEnabled && data.status === 'ready' && data.discoveredSchemes.length > 0) {
          void applyDiscoveredSchemes(data, {
            publishToFirestore: isVerifiedFirebaseAdmin,
            trigger: 'auto',
          });
        }
      } catch {
        // Ignore transient network errors during background feed polling
      }
    };

    const bootTimer = window.setTimeout(() => {
      void checkFeed();
    }, 300);

    const intervalId = autoSyncEnabled
      ? window.setInterval(() => {
          void checkFeed();
        }, 30 * 60 * 1000)
      : null;

    return () => {
      cancelled = true;
      window.clearTimeout(bootTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSyncEnabled, isVerifiedFirebaseAdmin]);

  const syncGovtSchemesNow: AppContextValue['syncGovtSchemesNow'] = async (opts) => {
    setIsSyncingFeed(true);
    try {
      const res = await fetch('/api/schemes/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existingTitles: schemes.map((s) => s.title),
          existingIds: schemes.map((s) => s.id),
          stateFocus: opts?.stateFocus || user?.state,
        }),
      });
      const data = (await res.json()) as SchemeFeedState & { ok?: boolean };
      setServerFeed(data);

      if (!res.ok || data.status === 'error') {
        return {
          ok: false,
          discoveredCount: 0,
          publishedToFirestore: 0,
          error: data.error || 'Government scheme sync failed.',
        };
      }

      const reportDiscovered = data.discoveryReport?.opportunitiesDiscovered;
      const fresh = deduplicateSchemes(data.discoveredSchemes || [], schemes);
      const publishedToFirestore = await applyDiscoveredSchemes(data, {
        publishToFirestore: opts?.publishToFirestore ?? false,
        trigger: 'manual',
      });

      void loadSupabaseOpportunities(undefined, { silent: true });

      return {
        ok: true,
        discoveredCount: typeof reportDiscovered === 'number' ? reportDiscovered : fresh.length,
        publishedToFirestore,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach scheme sync service.';
      return {
        ok: false,
        discoveredCount: 0,
        publishedToFirestore: 0,
        error: message,
      };
    } finally {
      setIsSyncingFeed(false);
    }
  };

  const addScheme: AppContextValue['addScheme'] = async (scheme) => {
    const normalized = normalizeSchemeForFirestore({
      ...scheme,
      id: `scheme-${Date.now()}`,
      isPublished: true,
      lastUpdated: new Date().toISOString().slice(0, 10),
    });
    return publishSchemeToFirestore(normalized);
  };

  const updateScheme = async (id: string, updates: Partial<Scheme>) => {
    const target = schemes.find((s) => s.id === id);
    if (!target) return;
    const merged = normalizeSchemeForFirestore({
      ...target,
      ...updates,
      id,
      lastUpdated: new Date().toISOString().slice(0, 10),
    });

    if (isVerifiedFirebaseAdmin && firestoreSchemes.some((s) => s.id === id)) {
      const path = `schemes/${id}`;
      try {
        const { payload } = buildFirestoreSchemeCreateDoc(merged);
        delete payload.id;
        delete payload.serverCreatedAt;
        await updateDoc(doc(db, 'schemes', id), payload);
        return;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }

    setLocalSchemes((prev) =>
      prev.some((s) => s.id === id) ? prev.map((s) => (s.id === id ? merged : s)) : [merged, ...prev],
    );
  };

  const deleteScheme = async (id: string) => {
    if (isVerifiedFirebaseAdmin && firestoreSchemes.some((s) => s.id === id)) {
      const path = `schemes/${id}`;
      try {
        await deleteDoc(doc(db, 'schemes', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
    setLocalSchemes((prev) => prev.filter((s) => s.id !== id));
  };

  const addJob: AppContextValue['addJob'] = (job) => {
    const created: GovJob = { ...job, id: `job-${Date.now()}` };
    setJobs((prev) => [created, ...prev]);
  };

  const updateJob = (id: string, updates: Partial<GovJob>) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...updates } : j)));
  };

  const deleteJob = (id: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== id));
  };

  const submitFeedback = (rating: number, comment: string, category: string) => {
    setFeedbackList((prev) => [
      {
        id: `fb-${Date.now()}`,
        rating,
        comment,
        category,
        userName: user?.fullName || 'Citizen Visitor',
        createdAt: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
  };

  return (
    <AppContext.Provider
      value={{
        user,
        firebaseUser,
        authReady,
        isFirebaseVerified,
        isSyncedFirebaseSession,
        isVerifiedFirebaseAdmin,
        t: TRANSLATIONS[language],
        language,
        setLanguage,
        darkMode,
        toggleDarkMode,
        highContrast,
        toggleHighContrast,
        largeText,
        toggleLargeText,
        schemes,
        firestoreSchemesCount: firestoreSchemes.length,
        isFirestoreCatalogLive,
        serverFeed,
        autoSyncEnabled,
        setAutoSyncEnabled,
        isSyncingFeed,
        latestSyncLog,
        jobs,
        supabaseSchemes,
        supabaseJobs,
        supabasePortals,
        supabaseLoading,
        supabaseError,
        reloadSupabaseOpportunities: () => loadSupabaseOpportunities(),
        communityEvents,
        reports,
        notifications,
        applications,
        savedSchemeIds,
        savedJobIds,
        compareIds,
        checkedDocs,
        recentActivity,
        reminderPrefs,
        feedbackList,
        volunteerRegistrations,
        chatbotOpen,
        setChatbotOpen,
        chatMessages,
        setChatMessages,
        recordChatMessage,
        clearChatHistory,
        chatHistoryLoading,
        chatHistoryError,
        login,
        register,
        loginWithGoogle,
        sendPasswordReset,
        verifyResetCode,
        confirmResetPassword,
        resendEmailVerification,
        refreshEmailVerification,
        sendEmailOtpLink,
        completeEmailOtpLink,
        sendPhoneOtp,
        verifyPhoneOtp,
        linkPhoneOtp,
        confirmLinkPhoneOtp,
        loginWithDemo,
        logout,
        updateProfile,
        addFamilyMember,
        removeFamilyMember,
        toggleSaveScheme,
        toggleSaveJob,
        toggleCompareScheme,
        clearCompare,
        toggleDocCheck,
        addApplication,
        updateApplication,
        deleteApplication,
        markNotificationRead,
        markAllNotificationsRead,
        updateReminderPrefs,
        addCommunityEvent,
        registerForEvent,
        submitReport,
        updateReportStatus,
        registerVolunteer,
        addScheme,
        updateScheme,
        deleteScheme,
        publishSchemeToFirestore,
        seedCatalogToFirestore,
        syncGovtSchemesNow,
        addJob,
        updateJob,
        deleteJob,
        submitFeedback,
        logActivity,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
