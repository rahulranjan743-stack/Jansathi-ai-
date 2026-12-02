import { after, before, beforeEach, test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'jansathi-rules-emulator-test';

function parseHostPort(rawHost: string | undefined): { host: string; port: number } {
  const fallback = { host: '127.0.0.1', port: 8088 };
  if (!rawHost) return fallback;
  const [host, portStr] = rawHost.split(':');
  const port = Number(portStr);
  return {
    host: host || fallback.host,
    port: Number.isFinite(port) && port > 0 ? port : fallback.port,
  };
}

async function checkFirestoreEmulatorAvailable(host: string, port: number): Promise<boolean> {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    return false;
  }
  try {
    const res = await fetch(`http://${host}:${port}/`, { signal: AbortSignal.timeout(700) });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) return false;
    return res.ok;
  } catch {
    return false;
  }
}

const emulatorTarget = parseHostPort(process.env.FIRESTORE_EMULATOR_HOST);
const emulatorAvailable = await checkFirestoreEmulatorAvailable(emulatorTarget.host, emulatorTarget.port);
const skipReason = emulatorAvailable
  ? false
  : 'Firestore Emulator unavailable (FIRESTORE_EMULATOR_HOST not set and Java JRE required for firebase emulators:exec)';

let testEnv: RulesTestEnvironment | null = null;

function validProfileDoc(uid: string, email: string) {
  return {
    id: uid,
    fullName: 'Citizen Tester',
    email,
    role: 'citizen',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    age: 24,
    educationQualification: 'Graduate',
    occupation: 'Student',
    annualIncomeRange: 'Below 1.5 Lakh',
    interests: ['Education'],
    createdAt: '2026-11-24T09:00:00.000Z',
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
  };
}

function validOpportunityItem(index: number) {
  return {
    id: `opp-${index}`,
    title: `Verified Opportunity #${index}`,
    category: 'scheme',
    topicalCategory: 'Education',
    department: 'Ministry of Education',
    deadline: '2026-12-31',
    applicationUrl: 'https://scholarships.gov.in/',
    sourceName: 'National Scholarship Portal',
    sourceUrl: 'https://scholarships.gov.in/',
    isPortal: false,
    detailPath: `/schemes/opp-${index}`,
  };
}

function validChatMessageDoc(uid: string, messageId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: messageId,
    ownerId: uid,
    role: 'assistant',
    content: 'Here are verified scholarship opportunities for you.',
    clientTimestamp: '2026-11-24T09:30:00.000Z',
    clientOrder: 10,
    createdAt: serverTimestamp(),
    detectedLanguage: 'en',
    recommendedOpportunities: [validOpportunityItem(1), validOpportunityItem(2)],
    followUpQuestions: ['What documents are required?', 'What is the income limit?'],
    privacyRedacted: false,
    ...overrides,
  };
}

before(async () => {
  if (!emulatorAvailable) return;
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: emulatorTarget.host,
      port: emulatorTarget.port,
      rules,
    },
  });
});

beforeEach(async () => {
  if (!testEnv) return;
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', 'userA'), validProfileDoc('userA', 'usera@example.com'));
    await setDoc(doc(db, 'users', 'userB'), validProfileDoc('userB', 'userb@example.com'));
    await setDoc(doc(db, 'users', 'unverifiedUser'), validProfileDoc('unverifiedUser', 'unverified@example.com'));
    await setDoc(
      doc(db, 'users', 'userA', 'chatMessages', 'msg-a-1'),
      validChatMessageDoc('userA', 'msg-a-1', { role: 'user', content: 'Hello from User A' }),
    );
    await setDoc(
      doc(db, 'users', 'userB', 'chatMessages', 'msg-b-1'),
      validChatMessageDoc('userB', 'msg-b-1', { role: 'user', content: 'Private query from User B' }),
    );
    await setDoc(
      doc(db, 'users', 'unverifiedUser', 'chatMessages', 'msg-unv-1'),
      validChatMessageDoc('unverifiedUser', 'msg-unv-1', { role: 'user', content: 'Seeded unverified doc' }),
    );
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test('Emulator: Verified User A can read (get and list) and create their own chat messages', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertSucceeds(getDoc(doc(dbA, 'users', 'userA', 'chatMessages', 'msg-a-1')));
  await assertSucceeds(
    getDocs(query(collection(dbA, 'users', 'userA', 'chatMessages'), orderBy('createdAt', 'desc'), limit(50))),
  );
  await assertSucceeds(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-a-2'),
      validChatMessageDoc('userA', 'msg-a-2'),
    ),
  );
});

test('Emulator: User A is denied read (get and list) access to User B chat messages', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(getDoc(doc(dbA, 'users', 'userB', 'chatMessages', 'msg-b-1')));
  await assertFails(getDocs(collection(dbA, 'users', 'userB', 'chatMessages')));
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userB', 'chatMessages', 'msg-spoof'),
      validChatMessageDoc('userB', 'msg-spoof'),
    ),
  );
});

test('Emulator: Unverified users are denied cloud chat read, list, create, and delete access', { skip: skipReason }, async () => {
  const ctxUnverified = testEnv!.authenticatedContext('unverifiedUser', {
    email: 'unverified@example.com',
    email_verified: false,
  });
  const dbUnverified = ctxUnverified.firestore();

  await assertFails(getDoc(doc(dbUnverified, 'users', 'unverifiedUser', 'chatMessages', 'msg-unv-1')));
  await assertFails(getDocs(collection(dbUnverified, 'users', 'unverifiedUser', 'chatMessages')));
  await assertFails(
    setDoc(
      doc(dbUnverified, 'users', 'unverifiedUser', 'chatMessages', 'msg-unv-2'),
      validChatMessageDoc('unverifiedUser', 'msg-unv-2'),
    ),
  );
  await assertFails(deleteDoc(doc(dbUnverified, 'users', 'unverifiedUser', 'chatMessages', 'msg-unv-1')));
});

test('Emulator: Invalid fields, oversized content, and invalid nested items at index > 0 are rejected', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  // Ghost field injection
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-ghost'),
      validChatMessageDoc('userA', 'msg-ghost', { isAdminOverride: true }),
    ),
  );

  // Oversized content (> 4000 chars)
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-huge'),
      validChatMessageDoc('userA', 'msg-huge', { content: 'x'.repeat(4001) }),
    ),
  );

  // Invalid nested opportunity in second element (index 1)
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-bad-opp-2'),
      validChatMessageDoc('userA', 'msg-bad-opp-2', {
        recommendedOpportunities: [
          validOpportunityItem(1),
          { ...validOpportunityItem(2), title: 'T'.repeat(201) },
        ],
      }),
    ),
  );

  // Unsafe applicationUrl in second element (index 1)
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-bad-url-2'),
      validChatMessageDoc('userA', 'msg-bad-url-2', {
        recommendedOpportunities: [
          validOpportunityItem(1),
          { ...validOpportunityItem(2), applicationUrl: 'javascript:alert(1)' },
        ],
      }),
    ),
  );

  // Invalid followUpQuestions in second/third element (index 1 > 160 chars)
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-bad-followup-2'),
      validChatMessageDoc('userA', 'msg-bad-followup-2', {
        followUpQuestions: ['Valid question?', 'q'.repeat(161)],
      }),
    ),
  );
});

test('Emulator: Existing chat messages are immutable (updates rejected even for owner)', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA', 'chatMessages', 'msg-a-1'), {
      content: 'Tampered content',
    }),
  );
});

test('Emulator: Verified User A can delete their own chat messages', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertSucceeds(deleteDoc(doc(dbA, 'users', 'userA', 'chatMessages', 'msg-a-1')));

  // Batch delete across own messages
  await assertSucceeds(
    setDoc(doc(dbA, 'users', 'userA', 'chatMessages', 'msg-a-batch-1'), validChatMessageDoc('userA', 'msg-a-batch-1')),
  );
  const batch = writeBatch(dbA);
  batch.delete(doc(dbA, 'users', 'userA', 'chatMessages', 'msg-a-batch-1'));
  await assertSucceeds(batch.commit());
});

test('Emulator: User A is denied permission to delete User B chat messages', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(deleteDoc(doc(dbA, 'users', 'userB', 'chatMessages', 'msg-b-1')));
});

function validSavedStateDoc(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    ownerId: uid,
    savedSchemeIds: ['ayushman-bharat-pmjay'],
    savedJobIds: ['ssc-chsl-12th-2026'],
    checkedDocs: { 'ayushman-bharat-pmjay::Ration Card': true },
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
    ...overrides,
  };
}

function validApplicationDoc(uid: string, applicationId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: applicationId,
    ownerId: uid,
    opportunityId: 'nsp-post-matric-scholarship',
    opportunityType: 'scheme',
    title: 'National Scholarship Portal – Post-Matric Scholarship',
    departmentOrOrg: 'Ministry of Education',
    status: 'Preparing Documents',
    applicationDate: '2026-11-12',
    referenceNumber: 'NSP-2026-1001',
    notes: 'Documents under review.',
    followUpDate: '2026-12-01',
    updatedAt: '2026-11-24',
    timeline: [
      { status: 'Interested', date: '2026-11-10', note: 'Saved scheme.' },
      { status: 'Preparing Documents', date: '2026-11-12', note: 'Started collecting papers.' },
    ],
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
    ...overrides,
  };
}

function validSchemeDoc(schemeId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: schemeId,
    title: 'Test Citizen Welfare Scheme',
    shortTitle: 'Test Welfare',
    category: 'Education',
    department: 'Ministry of Education',
    level: 'Central',
    state: 'All India',
    description: 'Verified scholarship and welfare assistance scheme for citizens.',
    benefits: ['Annual tuition support', 'Direct bank transfer'],
    eligibilitySummary: 'Students enrolled in recognized institutions.',
    eligibilityRules: {
      minAge: 16,
      maxAge: 35,
      maxIncome: 500000,
      allowedGenders: ['All'],
      educationLevels: ['12th Pass', 'Undergraduate / Graduate'],
      occupations: ['Student'],
      states: ['All India'],
    },
    requiredDocuments: ['Photo ID', 'Income Certificate'],
    applicationSteps: ['Register on official portal', 'Submit verified form'],
    faqs: [
      { question: 'Is there any fee?', answer: 'No, official registration is free.' },
    ],
    deadline: '2026-12-31',
    applicationStatus: 'Open',
    officialWebsite: 'https://scholarships.gov.in',
    isDemoSample: false,
    verificationLabel: 'Verified Official Portal',
    verifiedSource: true,
    isPublished: true,
    sourceFeed: 'JanSathi Curated Feed',
    discoveredAt: '2026-11-20',
    lastUpdated: '2026-11-24',
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
    ...overrides,
  };
}

function validSyncLogDoc(logId: string, syncedByUid: string, overrides: Record<string, unknown> = {}) {
  return {
    id: logId,
    syncedByUid,
    checkedAt: '2026-11-24T10:00:00.000Z',
    trigger: 'manual',
    discoveredCount: 5,
    publishedCount: 3,
    sourcesChecked: ['Press Information Bureau (pib.gov.in)', 'MyScheme Portal'],
    isPublic: true,
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
    ...overrides,
  };
}

test('Emulator: User profile rejects invalid later items in interests (index > 0)', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA'), {
      interests: ['Education', 'Healthcare', 42],
      updatedAt: '2026-11-24',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA'), {
      interests: ['Education', ''],
      updatedAt: '2026-11-24',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA'), {
      interests: ['Education', 'i'.repeat(81)],
      updatedAt: '2026-11-24',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // Invalid item at index 14 (15th item)
  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA'), {
      interests: [...Array.from({ length: 14 }, (_, i) => `Interest ${i + 1}`), 123],
      updatedAt: '2026-11-24',
      serverUpdatedAt: serverTimestamp(),
    }),
  );
});

test('Emulator: SavedState rejects invalid later items in savedSchemeIds and savedJobIds', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-scheme-num'),
      validSavedStateDoc('userA', {
        savedSchemeIds: ['valid-scheme-1', 'valid-scheme-2', 999],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-scheme-pipe'),
      validSavedStateDoc('userA', {
        savedSchemeIds: ['valid-scheme-1', 'bad|pipe-id'],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-scheme-chars'),
      validSavedStateDoc('userA', {
        savedSchemeIds: ['valid-scheme-1', 'valid-scheme-2', 'bad/slash$id'],
      }),
    ),
  );

  // Invalid ID at index 199 (200th item)
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-scheme-200'),
      validSavedStateDoc('userA', {
        savedSchemeIds: [
          ...Array.from({ length: 199 }, (_, i) => `scheme-${i + 1}`),
          'bad space id',
        ],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-job-empty'),
      validSavedStateDoc('userA', {
        savedJobIds: ['valid-job-1', ''],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-job-len'),
      validSavedStateDoc('userA', {
        savedJobIds: ['valid-job-1', 'j'.repeat(129)],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-scheme-bool'),
      validSavedStateDoc('userA', {
        savedSchemeIds: ['valid-scheme-1', true],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-job-null'),
      validSavedStateDoc('userA', {
        savedJobIds: ['valid-job-1', null],
      }),
    ),
  );
});

test('Emulator: SavedState rejects invalid non-boolean values inside checkedDocs', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-doc-str'),
      validSavedStateDoc('userA', {
        checkedDocs: { 'scheme-1::Aadhaar': true, 'scheme-1::PAN': 'yes' },
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-doc-map'),
      validSavedStateDoc('userA', {
        checkedDocs: { 'scheme-1::Aadhaar': true, 'scheme-1::Nested': { verified: true } },
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks-bad-doc-null'),
      validSavedStateDoc('userA', {
        checkedDocs: { 'scheme-1::Aadhaar': null },
      }),
    ),
  );
});

test('Emulator: Application rejects invalid later entries in timeline and preserves terminal status lock', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-bad-tl-status'),
      validApplicationDoc('userA', 'app-bad-tl-status', {
        timeline: [
          { status: 'Interested', date: '2026-11-10', note: 'First entry ok' },
          { status: 'HackedStatus', date: '2026-11-11', note: 'Invalid status at index 1' },
        ],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-bad-tl-ghost'),
      validApplicationDoc('userA', 'app-bad-tl-ghost', {
        timeline: [
          { status: 'Interested', date: '2026-11-10', note: 'First entry ok' },
          { status: 'Applied', date: '2026-11-11', note: 'Extra field', extra: true },
        ],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-bad-tl-note'),
      validApplicationDoc('userA', 'app-bad-tl-note', {
        timeline: [
          { status: 'Interested', date: '2026-11-10', note: 'First entry ok' },
          { status: 'Applied', date: '2026-11-11', note: 'n'.repeat(1001) },
        ],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-bad-tl-null'),
      validApplicationDoc('userA', 'app-bad-tl-null', {
        timeline: [
          { status: 'Interested', date: '2026-11-10', note: 'First entry ok' },
          null,
        ],
      }),
    ),
  );

  // Invalid timeline entry at index 14 (15th item)
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-bad-tl-15'),
      validApplicationDoc('userA', 'app-bad-tl-15', {
        timeline: [
          ...Array.from({ length: 14 }, (_, i) => ({
            status: 'Preparing Documents',
            date: '2026-11-10',
            note: `Valid entry ${i + 1}`,
          })),
          { status: 'Applied', date: '', note: 'Empty date at index 14' },
        ],
      }),
    ),
  );

  // Reject timeline exceeding max 15 entries
  await assertFails(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-bad-tl-16'),
      validApplicationDoc('userA', 'app-bad-tl-16', {
        timeline: Array.from({ length: 16 }, (_, i) => ({
          status: 'Preparing Documents',
          date: '2026-11-10',
          note: `Entry ${i + 1}`,
        })),
      }),
    ),
  );

  // Terminal status lock preserved
  await assertSucceeds(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-approved'),
      validApplicationDoc('userA', 'app-approved', { status: 'Approved' }),
    ),
  );
  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA', 'applications', 'app-approved'), {
      status: 'Applied',
      updatedAt: '2026-11-25',
      timeline: [{ status: 'Applied', date: '2026-11-25', note: 'Reverting terminal state' }],
      serverUpdatedAt: serverTimestamp(),
    }),
  );
});

test('Emulator: Scheme rejects invalid later items in faqs, benefits, requiredDocuments, applicationSteps, and eligibilityRules', { skip: skipReason }, async () => {
  const ctxAdmin = testEnv!.authenticatedContext('adminUser', {
    email: 'rahunlsingh743@gmail.com',
    email_verified: true,
  });
  const dbAdmin = ctxAdmin.firestore();

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-faq-2'),
      validSchemeDoc('scheme-bad-faq-2', {
        faqs: [
          { question: 'Valid question?', answer: 'Valid answer.' },
          { question: 'Missing answer field' },
        ],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-faq-ghost'),
      validSchemeDoc('scheme-bad-faq-ghost', {
        faqs: [
          { question: 'Valid question?', answer: 'Valid answer.' },
          { question: 'Q2?', answer: 'A2.', injected: true },
        ],
      }),
    ),
  );

  // Invalid FAQ at index 7 (8th item)
  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-faq-8'),
      validSchemeDoc('scheme-bad-faq-8', {
        faqs: [
          ...Array.from({ length: 7 }, (_, i) => ({ question: `Q${i}?`, answer: `A${i}` })),
          { question: 'Q8?', answer: 'a'.repeat(601) },
        ],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-benefit-2'),
      validSchemeDoc('scheme-bad-benefit-2', {
        benefits: ['Benefit 1', 12345],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-benefit-12'),
      validSchemeDoc('scheme-bad-benefit-12', {
        benefits: [...Array.from({ length: 11 }, (_, i) => `Benefit ${i + 1}`), 'b'.repeat(301)],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-doc-3'),
      validSchemeDoc('scheme-bad-doc-3', {
        requiredDocuments: ['Doc 1', 'Doc 2', ''],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-step-2'),
      validSchemeDoc('scheme-bad-step-2', {
        applicationSteps: ['Step 1', 's'.repeat(301)],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-gender-2'),
      validSchemeDoc('scheme-bad-gender-2', {
        eligibilityRules: {
          allowedGenders: ['Female', 'InvalidGender'],
          educationLevels: ['12th Pass'],
          occupations: ['Student'],
          states: ['Karnataka'],
        },
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemes', 'scheme-bad-state-2'),
      validSchemeDoc('scheme-bad-state-2', {
        eligibilityRules: {
          allowedGenders: ['All'],
          educationLevels: ['12th Pass'],
          occupations: ['Student'],
          states: ['Karnataka', 99],
        },
      }),
    ),
  );
});

test('Emulator: SchemeSyncLog rejects invalid later items in sourcesChecked', { skip: skipReason }, async () => {
  const ctxAdmin = testEnv!.authenticatedContext('adminUser', {
    email: 'rahunlsingh743@gmail.com',
    email_verified: true,
  });
  const dbAdmin = ctxAdmin.firestore();

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemeSyncLogs', 'log-bad-src-num'),
      validSyncLogDoc('log-bad-src-num', 'adminUser', {
        sourcesChecked: ['PIB RSS', 404],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemeSyncLogs', 'log-bad-src-empty'),
      validSyncLogDoc('log-bad-src-empty', 'adminUser', {
        sourcesChecked: ['PIB RSS', ''],
      }),
    ),
  );

  await assertFails(
    setDoc(
      doc(dbAdmin, 'schemeSyncLogs', 'log-bad-src-len'),
      validSyncLogDoc('log-bad-src-len', 'adminUser', {
        sourcesChecked: ['PIB RSS', 'x'.repeat(161)],
      }),
    ),
  );
});

test('Emulator: Valid maximum-sized payloads succeed without hitting Firestore expression limits', { skip: skipReason }, async () => {
  const ctxA = testEnv!.authenticatedContext('userA', {
    email: 'usera@example.com',
    email_verified: true,
  });
  const dbA = ctxA.firestore();

  const ctxAdmin = testEnv!.authenticatedContext('adminUser', {
    email: 'rahunlsingh743@gmail.com',
    email_verified: true,
  });
  const dbAdmin = ctxAdmin.firestore();

  // 1. Max UserProfile (15 interests)
  const maxInterests = Array.from({ length: 15 }, (_, i) => `Interest Category ${i + 1}`);
  await assertSucceeds(
    updateDoc(doc(dbA, 'users', 'userA'), {
      interests: maxInterests,
      preferredLanguage: 'hi',
      reminderPrefs: {
        emailAlerts: true,
        deadlineDaysBefore: 14,
        scholarshipUpdates: true,
        jobNotifications: true,
      },
      updatedAt: '2026-11-25',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // 2. Max SavedState create + update (200 scheme IDs + 200 job IDs + 300 checkedDocs booleans)
  const maxSchemeIds = Array.from({ length: 200 }, (_, i) => `scheme-item-${String(i + 1).padStart(3, '0')}`);
  const maxJobIds = Array.from({ length: 200 }, (_, i) => `job-item-${String(i + 1).padStart(3, '0')}`);
  const maxCheckedDocs: Record<string, boolean> = {};
  for (let i = 0; i < 300; i++) {
    maxCheckedDocs[`scheme-${i}::Document ${i}`] = i % 2 === 0;
  }
  await assertSucceeds(
    setDoc(
      doc(dbA, 'users', 'userA', 'savedState', 'bookmarks'),
      validSavedStateDoc('userA', {
        savedSchemeIds: maxSchemeIds,
        savedJobIds: maxJobIds,
        checkedDocs: maxCheckedDocs,
      }),
    ),
  );
  await assertSucceeds(
    updateDoc(doc(dbA, 'users', 'userA', 'savedState', 'bookmarks'), {
      savedSchemeIds: maxSchemeIds,
      savedJobIds: maxJobIds,
      checkedDocs: maxCheckedDocs,
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // 3. Max ApplicationItem create + update (15 timeline entries)
  const maxTimeline = Array.from({ length: 15 }, (_, i) => ({
    status: i === 14 ? 'Preparing Documents' : 'Interested',
    date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
    note: `Timeline checkpoint #${i + 1}: verified supporting records.`,
  }));
  await assertSucceeds(
    setDoc(
      doc(dbA, 'users', 'userA', 'applications', 'app-max-tl'),
      validApplicationDoc('userA', 'app-max-tl', {
        timeline: maxTimeline,
      }),
    ),
  );
  await assertSucceeds(
    updateDoc(doc(dbA, 'users', 'userA', 'applications', 'app-max-tl'), {
      status: 'Under Verification',
      updatedAt: '2026-11-26',
      timeline: maxTimeline.map((entry, i) =>
        i === 14 ? { ...entry, status: 'Under Verification', note: 'Submitted for verification.' } : entry,
      ),
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // 4. Max ChatMessage (4 recommendedOpportunities + 3 followUpQuestions + 4000-char content)
  await assertSucceeds(
    setDoc(
      doc(dbA, 'users', 'userA', 'chatMessages', 'msg-max-chat'),
      validChatMessageDoc('userA', 'msg-max-chat', {
        content: 'c'.repeat(4000),
        recommendedOpportunities: [
          validOpportunityItem(1),
          validOpportunityItem(2),
          validOpportunityItem(3),
          validOpportunityItem(4),
        ],
        followUpQuestions: ['Question 1?', 'Question 2?', 'Question 3?'],
      }),
    ),
  );

  // 5. Max Scheme create + update (12 benefits, 12 docs, 12 steps, 8 faqs, 4 genders, 12 edu/occ/states)
  const make12 = (prefix: string) => Array.from({ length: 12 }, (_, i) => `${prefix} #${i + 1}: verified citizen details.`);
  const maxFaqs = Array.from({ length: 8 }, (_, i) => ({
    question: `Frequently asked question #${i + 1}?`,
    answer: `Official citizen guidance answer #${i + 1} from portal guidelines.`,
  }));
  const maxSchemePayload = validSchemeDoc('scheme-max-payload', {
    benefits: make12('Benefit'),
    requiredDocuments: make12('Required document'),
    applicationSteps: make12('Application step'),
    faqs: maxFaqs,
    eligibilityRules: {
      minAge: 18,
      maxAge: 65,
      maxIncome: 800000,
      allowedGenders: ['Male', 'Female', 'Other', 'All'],
      educationLevels: make12('Education level'),
      occupations: make12('Occupation'),
      states: make12('State'),
    },
  });
  await assertSucceeds(setDoc(doc(dbAdmin, 'schemes', 'scheme-max-payload'), maxSchemePayload));
  const { id: _omitId, serverCreatedAt: _omitCreated, ...schemeUpdatePatch } = maxSchemePayload;
  await assertSucceeds(
    updateDoc(doc(dbAdmin, 'schemes', 'scheme-max-payload'), {
      ...schemeUpdatePatch,
      title: 'Updated Max Scheme Payload',
      serverUpdatedAt: serverTimestamp(),
    }),
  );

  // 6. Max SchemeSyncLog (12 sourcesChecked)
  await assertSucceeds(
    setDoc(
      doc(dbAdmin, 'schemeSyncLogs', 'log-max-sources'),
      validSyncLogDoc('log-max-sources', 'adminUser', {
        sourcesChecked: make12('Official Feed Source'),
      }),
    ),
  );
});
