import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const host = window.location.hostname;

  if (code === 'auth/unauthorized-domain') {
    if (host === '0.0.0.0' || host === '127.0.0.1') {
      return `Use http://localhost:${window.location.port || '3000'} instead of ${host}, or add '${host}' to Firebase Console → Authentication → Settings → Authorized domains (project: ${firebaseConfig.projectId}).`;
    }
    return `Domain '${host}' is not authorized in Firebase Auth (project: ${firebaseConfig.projectId}). Add '${host}' under Firebase Console → Authentication → Settings → Authorized domains, or open the hosted AI Studio preview URL.`;
  }
  if (code === 'auth/popup-blocked') {
    return `Sign-in popup was blocked by your browser. Allow popups for ${window.location.origin} and try again.`;
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in window was closed before completing login.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Previous sign-in request was cancelled. Please click Sign in with Google again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Firebase Authentication.';
  }
  return error instanceof Error ? error.message : 'Google sign-in failed.';
}

export async function checkRedirectSignIn(): Promise<void> {
  await getRedirectResult(auth);
}

export async function signInWithGoogle() {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    const isTopLevel = window.self === window.top;
    if (
      isTopLevel &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw error;
  }
}

export function logOut() {
  return signOut(auth);
}

export { onAuthStateChanged, type User };
