import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_SHARED_STORAGE_KEYS,
  StorageLike,
  StorageScope,
  clearScopeStorage,
  getScopedStorageKey,
  purgeLegacySharedStorage,
  readScopedStorage,
  writeScopedStorage,
} from './userStorage.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

test('authenticated users, guest, and demo accounts use isolated localStorage keys', () => {
  const storage = createMemoryStorage();
  const guest: StorageScope = { kind: 'guest' };
  const demoCitizen: StorageScope = { kind: 'demo', role: 'citizen' };
  const userA: StorageScope = { kind: 'auth', uid: 'uid-citizen-A' };
  const userB: StorageScope = { kind: 'auth', uid: 'uid-citizen-B' };

  writeScopedStorage(storage, guest, 'notifications', [{ id: 'g1', title: 'Guest Notice' }]);
  writeScopedStorage(storage, demoCitizen, 'notifications', [{ id: 'd1', title: 'Demo Notice' }]);
  writeScopedStorage(storage, userA, 'notifications', [{ id: 'a1', title: 'User A Notice' }]);
  writeScopedStorage(storage, userB, 'notifications', [{ id: 'b1', title: 'User B Notice' }]);

  writeScopedStorage(storage, userA, 'activity', [{ id: 'act-a', action: 'User A Viewed PMJDY' }]);
  writeScopedStorage(storage, userA, 'reminderPrefs', { emailAlerts: false, deadlineDaysBefore: 3 });

  assert.equal(readScopedStorage<Array<{ id: string }>>(storage, guest, 'notifications', [])[0].id, 'g1');
  assert.equal(readScopedStorage<Array<{ id: string }>>(storage, demoCitizen, 'notifications', [])[0].id, 'd1');
  assert.equal(readScopedStorage<Array<{ id: string }>>(storage, userA, 'notifications', [])[0].id, 'a1');
  assert.equal(readScopedStorage<Array<{ id: string }>>(storage, userB, 'notifications', [])[0].id, 'b1');

  // User B has no access to User A's activity or reminder preferences
  assert.deepEqual(readScopedStorage(storage, userB, 'activity', []), []);
  assert.equal(readScopedStorage(storage, userB, 'reminderPrefs', null), null);

  // Scoped keys include distinct prefixes
  assert.notEqual(getScopedStorageKey(userA, 'chat'), getScopedStorageKey(userB, 'chat'));
  assert.notEqual(getScopedStorageKey(userA, 'chat'), getScopedStorageKey(guest, 'chat'));
  assert.notEqual(getScopedStorageKey(demoCitizen, 'chat'), getScopedStorageKey(guest, 'chat'));
});

test('logout cleanup clears departing user localStorage without affecting other users or guest data', () => {
  const storage = createMemoryStorage();
  const guest: StorageScope = { kind: 'guest' };
  const userA: StorageScope = { kind: 'auth', uid: 'uid-A' };
  const userB: StorageScope = { kind: 'auth', uid: 'uid-B' };

  writeScopedStorage(storage, guest, 'chat', [{ id: 'g-chat', content: 'Guest question' }]);
  writeScopedStorage(storage, userA, 'chat', [{ id: 'a-chat', content: 'User A secret chat' }]);
  writeScopedStorage(storage, userA, 'notifications', [{ id: 'a-notif' }]);
  writeScopedStorage(storage, userA, 'activity', [{ id: 'a-act' }]);
  writeScopedStorage(storage, userA, 'reminderPrefs', { deadlineDaysBefore: 14 });
  writeScopedStorage(storage, userB, 'chat', [{ id: 'b-chat', content: 'User B chat' }]);

  // Simulate User A logout
  clearScopeStorage(storage, userA);

  assert.deepEqual(readScopedStorage(storage, userA, 'chat', []), []);
  assert.deepEqual(readScopedStorage(storage, userA, 'notifications', []), []);
  assert.deepEqual(readScopedStorage(storage, userA, 'activity', []), []);
  assert.equal(readScopedStorage(storage, userA, 'reminderPrefs', null), null);

  // Guest and User B data remain untouched
  assert.equal(readScopedStorage<Array<{ id: string }>>(storage, guest, 'chat', [])[0].id, 'g-chat');
  assert.equal(readScopedStorage<Array<{ id: string }>>(storage, userB, 'chat', [])[0].id, 'b-chat');
});

test('purgeLegacySharedStorage removes all legacy un-namespaced jansathi_*_v1 keys', () => {
  const legacySeed: Record<string, string> = {};
  for (const key of LEGACY_SHARED_STORAGE_KEYS) {
    legacySeed[key] = JSON.stringify({ leaked: true });
  }
  const storage = createMemoryStorage(legacySeed);

  purgeLegacySharedStorage(storage);

  for (const key of LEGACY_SHARED_STORAGE_KEYS) {
    assert.equal(storage.getItem(key), null, `Expected legacy key ${key} to be purged`);
  }
});
