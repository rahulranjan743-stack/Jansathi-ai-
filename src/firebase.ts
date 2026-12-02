import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  buildFirestoreRestProbeUrl,
  classifyRestProbeStatus,
  hasValidFirebaseConfig,
  isFirestoreOfflineError,
} from './utils/firebaseConnectionCheck';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function probeFirestoreRestEndpoint(): Promise<'reachable' | 'invalid-config' | 'unreachable'> {
  if (!hasValidFirebaseConfig(firebaseConfig) || typeof fetch !== 'function') {
    return hasValidFirebaseConfig(firebaseConfig) ? 'unreachable' : 'invalid-config';
  }
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(buildFirestoreRestProbeUrl(firebaseConfig), {
      method: 'GET',
      signal: controller.signal,
    });
    return classifyRestProbeStatus(res.status);
  } catch {
    return 'unreachable';
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

async function testConnection() {
  if (typeof window === 'undefined') {
    return;
  }
  if (!hasValidFirebaseConfig(firebaseConfig)) {
    console.error('Please check your Firebase configuration.');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      if (!isFirestoreOfflineError(error)) {
        return;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        continue;
      }
      const probeOutcome = await probeFirestoreRestEndpoint();
      if (probeOutcome === 'invalid-config') {
        console.error('Please check your Firebase configuration.');
      } else {
        console.warn(
          'Firestore real-time channel timed out; continuing with cached data until connectivity resumes.',
        );
      }
    }
  }
}

void testConnection();

export function mapFirebaseAuthError(error: unknown): {
  code: string;
  message: string;
  needsProviderEnable?: 'email' | 'phone' | 'google';
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : 'auth/unknown';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        message: 'Invalid email or password. Please check your credentials or reset your password.',
      };
    case 'auth/email-already-in-use':
      return {
        code,
        message: 'An account with this email is already registered. Please sign in or reset your password.',
      };
    case 'auth/invalid-email':
      return { code, message: 'Please enter a valid email address.' };
    case 'auth/weak-password':
      return { code, message: 'Password should be at least 6 characters long.' };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many attempts detected. Please wait a few minutes and try again.',
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return { code, message: 'Sign-in popup was closed before completing.' };
    case 'auth/popup-blocked':
      return {
        code,
        message: 'Browser blocked the sign-in popup. Please allow popups for this site and try again.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'This sign-in provider is not enabled in Firebase Authentication yet. Enable Email/Password and Phone providers in the Firebase Console under Authentication → Sign-in method.',
        needsProviderEnable: 'email',
      };
    case 'auth/invalid-phone-number':
      return {
        code,
        message: 'Enter a valid mobile number with country code (e.g., +91 9876543210).',
      };
    case 'auth/invalid-verification-code':
      return { code, message: 'The 6-digit OTP code is incorrect. Please check and re-enter.' };
    case 'auth/code-expired':
      return { code, message: 'This OTP code has expired. Please request a new OTP.' };
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return {
        code,
        message: 'This verification or reset link has expired or already been used. Request a fresh link.',
      };
    case 'auth/provider-already-linked':
      return { code, message: 'This phone number or provider is already linked to your account.' };
    case 'auth/credential-already-in-use':
      return { code, message: 'This phone number is already linked to another citizen account.' };
    case 'auth/requires-recent-login':
      return { code, message: 'Please sign in again briefly before updating security credentials.' };
    case 'auth/network-request-failed':
      return { code, message: 'Network error connecting to Firebase. Please check your internet connection.' };
    default: {
      const raw = error instanceof Error ? error.message : 'Authentication request failed.';
      return { code, message: raw };
    }
  }
}
