export type StorageScope =
  | { kind: 'guest' }
  | { kind: 'demo'; role: 'citizen' | 'admin' }
  | { kind: 'auth'; uid: string };

export type ScopedStorageDomain =
  | 'chat'
  | 'notifications'
  | 'activity'
  | 'reminderPrefs'
  | 'savedSchemes'
  | 'savedJobs'
  | 'applications'
  | 'checkedDocs';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const LEGACY_SHARED_STORAGE_KEYS = [
  'jansathi_user_v1',
  'jansathi_chat_v1',
  'jansathi_notifications_v1',
  'jansathi_activity_v1',
  'jansathi_reminder_prefs_v1',
  'jansathi_saved_schemes_v1',
  'jansathi_saved_jobs_v1',
  'jansathi_applications_v1',
  'jansathi_checked_docs_v1',
] as const;

const DOMAIN_KEY_SEGMENT: Record<ScopedStorageDomain, string> = {
  chat: 'chat',
  notifications: 'notifications',
  activity: 'activity',
  reminderPrefs: 'reminder_prefs',
  savedSchemes: 'saved_schemes',
  savedJobs: 'saved_jobs',
  applications: 'applications',
  checkedDocs: 'checked_docs',
};

const SAFE_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeUidForKey(uid: string): string {
  const trimmed = uid.trim();
  if (SAFE_UID_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'unknown';
}

export function getScopeId(scope: StorageScope): string {
  if (scope.kind === 'guest') return 'guest';
  if (scope.kind === 'demo') return `demo_${scope.role}`;
  return `uid_${sanitizeUidForKey(scope.uid)}`;
}

export function getScopedStorageKey(scope: StorageScope, domain: ScopedStorageDomain): string {
  return `jansathi_${getScopeId(scope)}_${DOMAIN_KEY_SEGMENT[domain]}_v1`;
}

export function readScopedStorage<T>(
  storage: StorageLike | null | undefined,
  scope: StorageScope,
  domain: ScopedStorageDomain,
  fallback: T,
): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(getScopedStorageKey(scope, domain));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeScopedStorage<T>(
  storage: StorageLike | null | undefined,
  scope: StorageScope,
  domain: ScopedStorageDomain,
  value: T,
): void {
  if (!storage) return;
  try {
    storage.setItem(getScopedStorageKey(scope, domain), JSON.stringify(value));
  } catch {
    // Ignore storage quota / private-mode write errors
  }
}

export function clearScopeStorage(
  storage: StorageLike | null | undefined,
  scope: StorageScope,
  domains: readonly ScopedStorageDomain[] = Object.keys(DOMAIN_KEY_SEGMENT) as ScopedStorageDomain[],
): void {
  if (!storage) return;
  for (const domain of domains) {
    try {
      storage.removeItem(getScopedStorageKey(scope, domain));
    } catch {
      // Ignore storage errors
    }
  }
}

export function purgeLegacySharedStorage(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  for (const key of LEGACY_SHARED_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
}
