import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CHAT_FIRESTORE_LIMITS,
  FirestoreChatMessagePayload,
  createChatMessageId,
  deleteUserChatHistoryPaged,
  isValidFirestoreChatDocId,
  mapFirestoreDocToChatMessage,
  prepareChatMessageForFirestore,
  sortAndLimitChatMessages,
} from './chatHistoryHelpers.ts';
import type { ChatMessage } from '../types/index.ts';

interface InMemoryFirestoreChatStore {
  byUid: Map<string, Map<string, FirestoreChatMessagePayload>>;
  save(uid: string, msg: ChatMessage, order: number): FirestoreChatMessagePayload;
  loadLatestChronological(uid: string): ChatMessage[];
  clearUserChat(uid: string): number;
}

function createInMemoryFirestoreChatStore(): InMemoryFirestoreChatStore {
  const byUid = new Map<string, Map<string, FirestoreChatMessagePayload>>();

  const getBucket = (uid: string) => {
    let bucket = byUid.get(uid);
    if (!bucket) {
      bucket = new Map<string, FirestoreChatMessagePayload>();
      byUid.set(uid, bucket);
    }
    return bucket;
  };

  return {
    byUid,
    save(uid: string, msg: ChatMessage, order: number) {
      const { payload } = prepareChatMessageForFirestore(msg, uid, order, {
        toDate: () => new Date(1763970000000 + order * 1000),
      });
      getBucket(uid).set(payload.id, payload);
      return payload;
    },
    loadLatestChronological(uid: string) {
      const bucket = getBucket(uid);
      const mapped = Array.from(bucket.entries())
        .map(([docId, data]) =>
          mapFirestoreDocToChatMessage(docId, data as unknown as Record<string, unknown>),
        )
        .filter((item): item is NonNullable<typeof item> => item !== null);
      return sortAndLimitChatMessages(mapped, CHAT_FIRESTORE_LIMITS.maxMessagesFetch);
    },
    clearUserChat(uid: string) {
      const bucket = getBucket(uid);
      const count = bucket.size;
      bucket.clear();
      return count;
    },
  };
}

test('prepareChatMessageForFirestore redacts PII from user & assistant messages and enforces doc/field bounds', () => {
  const rawUser: ChatMessage = {
    id: 'invalid/doc..id!',
    role: 'user',
    content: 'Check scholarship for Aadhaar 1234 5678 9012 and email me@citizen.in',
    timestamp: '2026-11-24T09:00:00Z',
    followUpQuestions: ['Send OTP otp=998877 to me?'],
  };

  const prepUser = prepareChatMessageForFirestore(rawUser, 'uid-user-1', 100, 'SERVER_TIME');
  assert.equal(prepUser.hadRedactions, true);
  assert.equal(isValidFirestoreChatDocId(prepUser.payload.id), true);
  assert.equal(prepUser.payload.ownerId, 'uid-user-1');
  assert.ok(!prepUser.payload.content.includes('1234 5678 9012'));
  assert.ok(!prepUser.payload.content.includes('me@citizen.in'));
  assert.ok(prepUser.payload.content.includes('[REDACTED_AADHAAR]'));
  assert.ok(prepUser.payload.content.includes('[REDACTED_EMAIL]'));
  assert.equal(prepUser.payload.privacyRedacted, true);
  assert.ok(!prepUser.payload.followUpQuestions?.[0].includes('998877'));

  const rawAssistant: ChatMessage = {
    id: createChatMessageId('assistant', 1763970001000, 'abc1'),
    role: 'assistant',
    content: 'Please do not share PAN ABCDE1234F or IFSC SBIN0001234.',
    timestamp: '2026-11-24T09:00:02Z',
    detectedLanguage: 'en',
    recommendedOpportunities: [
      {
        id: 'opp-1',
        title: 'PM-USP CSSS',
        category: 'scheme',
        topicalCategory: 'Education',
        department: 'Ministry of Education',
        deadline: '2026-11-30',
        applicationUrl: 'https://scholarships.gov.in/',
        sourceName: 'NSP',
        sourceUrl: 'https://scholarships.gov.in/',
        isPortal: false,
        detailPath: '/schemes/opp-1',
      },
      {
        id: 'opp-2',
        title: 'Pragati Scholarship',
        category: 'scheme',
        topicalCategory: 'Education',
        department: 'AICTE',
        deadline: '2026-12-15',
        applicationUrl: 'javascript:alert(1)',
        sourceName: 'AICTE',
        sourceUrl: 'https://www.aicte-india.org/',
        isPortal: false,
        detailPath: '/schemes/',
      },
    ],
  };

  const prepAssistant = prepareChatMessageForFirestore(rawAssistant, 'uid-user-1', 101, 'SERVER_TIME');
  assert.equal(prepAssistant.hadRedactions, true);
  assert.ok(!prepAssistant.payload.content.includes('ABCDE1234F'));
  assert.ok(!prepAssistant.payload.content.includes('SBIN0001234'));
  assert.equal(prepAssistant.payload.recommendedOpportunities?.length, 2);
  assert.equal(prepAssistant.payload.recommendedOpportunities?.[1].applicationUrl, null);
  assert.equal(prepAssistant.payload.recommendedOpportunities?.[1].detailPath, '/schemes/opp-2');
});

test('chat history loads latest 50 in chronological order, persists across refresh, isolates UID A vs UID B, and clears only active UID', () => {
  const store = createInMemoryFirestoreChatStore();
  const uidA = 'uid-citizen-alpha';
  const uidB = 'uid-citizen-beta';

  for (let i = 1; i <= 55; i++) {
    store.save(
      uidA,
      {
        id: `msg-u-${i}`,
        role: i % 2 === 1 ? 'user' : 'assistant',
        content: `Alpha message #${i}`,
        timestamp: `2026-11-24T09:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`,
      },
      i,
    );
  }

  store.save(
    uidA,
    {
      id: 'msg-u-55',
      role: 'user',
      content: 'Alpha message #55',
      timestamp: '2026-11-24T09:00:55Z',
    },
    55,
  );

  store.save(
    uidB,
    { id: 'msg-b-1', role: 'user', content: 'Beta question on PMJDY', timestamp: '2026-11-24T10:00:00Z' },
    1,
  );
  store.save(
    uidB,
    { id: 'msg-b-2', role: 'assistant', content: 'Beta verified response', timestamp: '2026-11-24T10:00:02Z' },
    2,
  );

  const loadedA = store.loadLatestChronological(uidA);
  assert.equal(loadedA.length, 50);
  assert.equal(loadedA[0].content, 'Alpha message #6');
  assert.equal(loadedA[49].content, 'Alpha message #55');
  assert.ok(loadedA.every((m) => !m.content.includes('Beta')));

  const loadedB = store.loadLatestChronological(uidB);
  assert.equal(loadedB.length, 2);
  assert.equal(loadedB[0].content, 'Beta question on PMJDY');
  assert.equal(loadedB[1].content, 'Beta verified response');

  const deletedCount = store.clearUserChat(uidA);
  assert.equal(deletedCount, 55);
  assert.equal(store.loadLatestChronological(uidA).length, 0);
  assert.equal(store.loadLatestChronological(uidB).length, 2);
});

test('deleteUserChatHistoryPaged deletes >400 documents across bounded pages and refuses mismatched auth UID', async () => {
  const userADocs = Array.from({ length: 950 }, (_, idx) => ({
    id: `msg-${idx}`,
    ref: `users/userA/chatMessages/msg-${idx}`,
    parentUserId: 'userA',
    ownerId: 'userA',
  }));
  const userBDocs = [
    {
      id: 'msg-b-1',
      ref: 'users/userB/chatMessages/msg-b-1',
      parentUserId: 'userB',
      ownerId: 'userB',
    },
  ];
  const committedSizes: number[] = [];

  await assert.rejects(() =>
    deleteUserChatHistoryPaged({
      targetUid: 'userB',
      authenticatedUid: 'userA',
      fetchPage: async () => [],
      commitBatchDelete: async () => {},
    }),
  );

  const result = await deleteUserChatHistoryPaged({
    targetUid: 'userA',
    authenticatedUid: 'userA',
    pageSize: 400,
    fetchPage: async (limitCount) => userADocs.slice(0, limitCount),
    commitBatchDelete: async (refs) => {
      committedSizes.push(refs.length);
      for (const ref of refs) {
        const idx = userADocs.findIndex((d) => d.ref === ref);
        if (idx >= 0) userADocs.splice(idx, 1);
      }
    },
  });

  assert.equal(result.deletedCount, 950);
  assert.equal(result.pageCount, 3);
  assert.deepEqual(committedSizes, [400, 400, 150]);
  assert.equal(userADocs.length, 0);
  assert.equal(userBDocs.length, 1);
});

test('sortAndLimitChatMessages excludes transient error bubbles from persistence', () => {
  const result = sortAndLimitChatMessages([
    { id: 'u1', role: 'user', content: 'Hello', timestamp: '2026-11-24T10:00:00Z', clientOrder: 1 },
    { id: 'err1', role: 'assistant', content: '503 error', timestamp: '2026-11-24T10:00:01Z', error: true, clientOrder: 2 },
    { id: 'a1', role: 'assistant', content: 'Namaste!', timestamp: '2026-11-24T10:00:02Z', clientOrder: 3 },
  ]);

  assert.deepEqual(
    result.map((m) => m.id),
    ['u1', 'a1'],
  );
});

test('firestore.rules and firebase-blueprint.json enforce strict verified-owner access, immutability, and full-array bounds on /users/{userId}/chatMessages/{messageId}', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));

  assert.ok(blueprint.entities.ChatMessage, 'ChatMessage entity missing from firebase-blueprint.json');
  assert.ok(
    blueprint.firestore['/users/{userId}/chatMessages/{messageId}'],
    '/users/{userId}/chatMessages/{messageId} path missing from firebase-blueprint.json',
  );

  assert.ok(rulesText.includes('function isValidRecommendedOpportunity(opp)'));
  assert.ok(rulesText.includes('function isValidRecommendedOpportunitiesList(items)'));
  assert.ok(rulesText.includes('isValidRecommendedOpportunity(items[0])'));
  assert.ok(rulesText.includes('isValidRecommendedOpportunity(items[1])'));
  assert.ok(rulesText.includes('isValidRecommendedOpportunity(items[2])'));
  assert.ok(rulesText.includes('isValidRecommendedOpportunity(items[3])'));
  assert.ok(rulesText.includes('function isValidFollowUpQuestion(question)'));
  assert.ok(rulesText.includes('function isValidFollowUpQuestionsList(items)'));
  assert.ok(rulesText.includes('isValidFollowUpQuestion(items[0])'));
  assert.ok(rulesText.includes('isValidFollowUpQuestion(items[1])'));
  assert.ok(rulesText.includes('isValidFollowUpQuestion(items[2])'));
  assert.ok(rulesText.includes('function isValidChatMessage(data, userId, messageId)'));
  assert.ok(rulesText.includes('match /chatMessages/{messageId}'));
  assert.ok(rulesText.includes('allow get: if isValidId(userId) && isValidId(messageId) && isVerifiedUser() && isOwner(userId);'));
  assert.ok(rulesText.includes('allow list: if isValidId(userId) && isVerifiedUser() && isOwner(userId);'));
  assert.ok(rulesText.includes('allow update: if false;'));
  assert.ok(rulesText.includes('incoming().createdAt == request.time'));
  assert.ok(rulesText.includes('exists(/databases/$(database)/documents/users/$(userId))'));

  // Preserve existing rules
  assert.ok(rulesText.includes('match /admins/{adminId}'));
  assert.ok(rulesText.includes('match /schemes/{schemeId}'));
  assert.ok(rulesText.includes('match /users/{userId}'));
  assert.ok(rulesText.includes('match /familyMembers/{memberId}'));
  assert.ok(rulesText.includes('match /applications/{applicationId}'));
  assert.ok(rulesText.includes('match /savedState/{stateId}'));
});
