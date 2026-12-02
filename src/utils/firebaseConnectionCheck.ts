export interface MinimalFirebaseConfig {
  projectId?: unknown;
  apiKey?: unknown;
  appId?: unknown;
  firestoreDatabaseId?: unknown;
}

const PLACEHOLDER_TOKENS = ['remixed-project-id', 'your-project-id', 'your-api-key', 'placeholder'];

function isNonPlaceholderString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return !PLACEHOLDER_TOKENS.some((token) => lower === token || lower.includes(token));
}

export function hasValidFirebaseConfig(config: MinimalFirebaseConfig | null | undefined): boolean {
  if (!config || typeof config !== 'object') return false;
  return (
    isNonPlaceholderString(config.projectId) &&
    isNonPlaceholderString(config.apiKey) &&
    isNonPlaceholderString(config.appId) &&
    isNonPlaceholderString(config.firestoreDatabaseId)
  );
}

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const message = 'message' in error && typeof error.message === 'string' ? error.message.toLowerCase() : '';
  const code = 'code' in error && typeof error.code === 'string' ? error.code.toLowerCase() : '';
  return (
    message.includes('the client is offline') ||
    message.includes("backend didn't respond") ||
    code === 'unavailable'
  );
}

export type RestProbeOutcome = 'reachable' | 'invalid-config' | 'unreachable';

export function classifyRestProbeStatus(httpStatus: number): RestProbeOutcome {
  if (httpStatus === 200 || httpStatus === 403) {
    return 'reachable';
  }
  if (httpStatus === 400 || httpStatus === 404) {
    return 'invalid-config';
  }
  return 'unreachable';
}

export function buildFirestoreRestProbeUrl(config: {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
}): string {
  const project = encodeURIComponent(config.projectId.trim());
  const database = encodeURIComponent(config.firestoreDatabaseId.trim());
  const key = encodeURIComponent(config.apiKey.trim());
  return `https://firestore.googleapis.com/v1/projects/${project}/databases/${database}/documents/test/connection?key=${key}`;
}
