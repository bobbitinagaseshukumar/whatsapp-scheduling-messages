import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updateProfile,
  type Auth,
} from 'firebase/auth';
import * as frontendEnvModule from '../config/env';

const { applyRuntimeFirebaseConfig, frontendEnv, isFirebaseClientConfigured } = frontendEnvModule;

function resolveFirebaseConfig() {
  if (typeof frontendEnvModule.getResolvedFirebaseClientConfig === 'function') {
    return frontendEnvModule.getResolvedFirebaseClientConfig(frontendEnv);
  }
  if (!isFirebaseClientConfigured(frontendEnv)) {
    return null;
  }
  return {
    apiKey: frontendEnv.VITE_FIREBASE_API_KEY!,
    authDomain: frontendEnv.VITE_FIREBASE_AUTH_DOMAIN!,
    projectId: frontendEnv.VITE_FIREBASE_PROJECT_ID!,
    ...(frontendEnv.VITE_FIREBASE_APP_ID ? { appId: frontendEnv.VITE_FIREBASE_APP_ID } : {}),
    ...(frontendEnv.VITE_FIREBASE_STORAGE_BUCKET
      ? { storageBucket: frontendEnv.VITE_FIREBASE_STORAGE_BUCKET }
      : {}),
    ...(frontendEnv.VITE_FIREBASE_MESSAGING_SENDER_ID
      ? { messagingSenderId: frontendEnv.VITE_FIREBASE_MESSAGING_SENDER_ID }
      : {}),
  };
}

export class FirebaseRedirectInProgressError extends Error {
  constructor() {
    super('Redirecting to Google Sign-In...');
    this.name = 'FirebaseRedirectInProgressError';
  }
}

export function isFirebaseRedirectInProgressError(error: unknown): boolean {
  return (
    error instanceof FirebaseRedirectInProgressError ||
    (error instanceof Error && error.message === 'Redirecting to Google Sign-In...')
  );
}

let runtimeHydrationPromise: Promise<boolean> | null = null;
let runtimeBackendProjectIdMismatch: {
  frontendProjectId: string;
  backendProjectId: string;
} | null = null;

function extractFirebaseClientCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  return String((error as { code?: unknown }).code ?? '').toLowerCase();
}

function getFirebaseAuthInstance(): Auth | null {
  const resolved = resolveFirebaseConfig();
  if (!resolved) {
    return null;
  }

  let app: FirebaseApp;
  if (getApps().length > 0) {
    app = getApp();
  } else {
    app = initializeApp({
      apiKey: resolved.apiKey,
      authDomain: resolved.authDomain,
      projectId: resolved.projectId,
      ...(resolved.appId ? { appId: resolved.appId } : {}),
      ...(resolved.storageBucket ? { storageBucket: resolved.storageBucket } : {}),
      ...(resolved.messagingSenderId ? { messagingSenderId: resolved.messagingSenderId } : {}),
    });
  }

  return getAuth(app);
}

export function shouldFallbackToLegacyPasswordLogin(error: unknown): boolean {
  const code = extractFirebaseClientCode(error);
  return (
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/operation-not-allowed'
  );
}

export function mapFirebaseClientErrorMessage(error: unknown, fallback: string): string {
  const code = extractFirebaseClientCode(error);
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/weak-password':
      return 'Password does not meet security strength requirements.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/user-disabled':
      return 'Your account has been disabled. Please contact an administrator.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please try again later.';
    case 'auth/network-request-failed':
      return 'Unable to reach authentication service. Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in Firebase Authentication Console yet.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was canceled before completion.';
    case 'auth/popup-blocked':
      return 'Browser blocked the Google sign-in pop-up. Allow pop-ups and try again.';
    case 'auth/cancelled-popup-request':
      return 'Another Google sign-in window is already open.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Console (Authentication -> Settings -> Authorized domains).';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Popup sign-in is not supported in this browser environment.';
    case 'auth/internal-error':
      return 'Authentication service returned an internal error. Please try again.';
    default:
      return error instanceof Error && error.message ? error.message : fallback;
  }
}

export interface FirebaseRegistrationHandle {
  uid: string;
  idToken: string;
  cleanupUnlinkedUser: () => Promise<void>;
}

const GOOGLE_REDIRECT_STORAGE_KEY = 'ws_google_redirect_pending';
const GOOGLE_REDIRECT_TTL_MS = 10 * 60 * 1000;

function isLikelyMobileOrEmbeddedWebview(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|FBAN|FBAV|Instagram|Line/i.test(
    ua,
  );
}

export const firebaseClient = {
  isConfigured(): boolean {
    return isFirebaseClientConfigured(frontendEnv);
  },

  getProjectIdMismatch(): { frontendProjectId: string; backendProjectId: string } | null {
    return runtimeBackendProjectIdMismatch;
  },

  hasPendingGoogleRedirect(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const raw = window.sessionStorage.getItem(GOOGLE_REDIRECT_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { startedAt?: number };
      return Boolean(
        parsed &&
        typeof parsed.startedAt === 'number' &&
        Date.now() - parsed.startedAt <= GOOGLE_REDIRECT_TTL_MS,
      );
    } catch {
      return false;
    }
  },

  async ensureInitialized(): Promise<boolean> {
    if (isFirebaseClientConfigured(frontendEnv)) {
      return true;
    }

    if (typeof fetch !== 'function') {
      return false;
    }

    if (!runtimeHydrationPromise) {
      runtimeHydrationPromise = (async () => {
        try {
          const response = await fetch(`${frontendEnv.VITE_API_BASE_URL}/health`, {
            method: 'GET',
            credentials: 'include',
          });
          if (!response.ok) {
            return isFirebaseClientConfigured(frontendEnv);
          }

          const payload = (await response.json()) as {
            success?: boolean;
            data?: {
              authConfig?: {
                firebaseProjectId?: string | null;
                firebaseWebConfig?: {
                  apiKey: string;
                  authDomain: string;
                  projectId: string;
                  appId?: string;
                  storageBucket?: string;
                  messagingSenderId?: string;
                } | null;
              };
            };
          };

          const authConfig = payload?.data?.authConfig;
          const staticProjectId = frontendEnv.VITE_FIREBASE_PROJECT_ID;
          if (
            staticProjectId &&
            authConfig?.firebaseProjectId &&
            staticProjectId !== authConfig.firebaseProjectId
          ) {
            runtimeBackendProjectIdMismatch = {
              frontendProjectId: staticProjectId,
              backendProjectId: authConfig.firebaseProjectId,
            };
          } else {
            runtimeBackendProjectIdMismatch = null;
          }

          if (authConfig?.firebaseWebConfig && typeof applyRuntimeFirebaseConfig === 'function') {
            applyRuntimeFirebaseConfig(authConfig.firebaseWebConfig);
          }
        } catch {
          // Non-fatal: falls back to static build-time env or backend password flows
        }
        return isFirebaseClientConfigured(frontendEnv);
      })().finally(() => {
        runtimeHydrationPromise = null;
      });
    }

    return runtimeHydrationPromise;
  },

  async registerWithEmailPassword(params: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<FirebaseRegistrationHandle | null> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return null;

    try {
      const credential = await createUserWithEmailAndPassword(auth, params.email, params.password);
      await updateProfile(credential.user, { displayName: params.fullName }).catch(() => undefined);
      const idToken = await credential.user.getIdToken(true);
      return {
        uid: credential.user.uid,
        idToken,
        cleanupUnlinkedUser: async () => {
          await deleteUser(credential.user).catch(() => undefined);
        },
      };
    } catch (error) {
      const code = extractFirebaseClientCode(error);
      if (code === 'auth/operation-not-allowed') {
        return null;
      }
      if (code === 'auth/email-already-in-use') {
        // Recover cleanly only if caller proves ownership of the unlinked Firebase account
        try {
          const recovered = await signInWithEmailAndPassword(auth, params.email, params.password);
          const idToken = await recovered.user.getIdToken(true);
          return {
            uid: recovered.user.uid,
            idToken,
            cleanupUnlinkedUser: async () => undefined,
          };
        } catch {
          throw new Error(mapFirebaseClientErrorMessage(error, 'Account already exists.'));
        }
      }
      throw new Error(mapFirebaseClientErrorMessage(error, 'Registration failed.'));
    }
  },

  async signInWithEmailPassword(params: {
    email: string;
    password: string;
    rememberMe?: boolean;
  }): Promise<string | null> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return null;

    await setPersistence(
      auth,
      params.rememberMe ? browserLocalPersistence : browserSessionPersistence,
    ).catch(() => undefined);

    const credential = await signInWithEmailAndPassword(auth, params.email, params.password);
    return credential.user.getIdToken(true);
  },

  async signInWithGoogle(rememberMe = false): Promise<{
    uid: string;
    email: string;
    fullName: string;
    idToken: string;
  } | null> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return null;

    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence,
    ).catch(() => undefined);

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const triggerRedirect = async (): Promise<never> => {
      try {
        window.sessionStorage.setItem(
          GOOGLE_REDIRECT_STORAGE_KEY,
          JSON.stringify({ rememberMe, startedAt: Date.now() }),
        );
      } catch {
        // Ignore storage unavailable errors cleanly
      }
      await signInWithRedirect(auth, provider);
      throw new FirebaseRedirectInProgressError();
    };

    try {
      const credential = await signInWithPopup(auth, provider);
      const idToken = await credential.user.getIdToken(true);
      return {
        uid: credential.user.uid,
        email: credential.user.email ?? '',
        fullName: credential.user.displayName ?? '',
        idToken,
      };
    } catch (error) {
      const code = extractFirebaseClientCode(error);
      if (code === 'auth/operation-not-allowed') {
        throw new Error('Google sign-in is not enabled in Firebase Authentication Console yet.');
      }
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        (isLikelyMobileOrEmbeddedWebview() && code === 'auth/popup-closed-by-user')
      ) {
        return triggerRedirect();
      }
      throw new Error(mapFirebaseClientErrorMessage(error, 'Google sign-in failed.'));
    }
  },

  async consumeGoogleRedirectResult(): Promise<{
    uid: string;
    email: string;
    fullName: string;
    idToken: string;
    rememberMe: boolean;
  } | null> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return null;

    let rememberMe = false;
    try {
      const raw = window.sessionStorage.getItem(GOOGLE_REDIRECT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { rememberMe?: boolean };
        rememberMe = Boolean(parsed.rememberMe);
      }
    } catch {
      rememberMe = false;
    }

    try {
      const result = await getRedirectResult(auth);
      try {
        window.sessionStorage.removeItem(GOOGLE_REDIRECT_STORAGE_KEY);
      } catch {
        // Ignore storage cleanup errors
      }
      if (!result || !result.user) {
        return null;
      }
      const idToken = await result.user.getIdToken(true);
      return {
        uid: result.user.uid,
        email: result.user.email ?? '',
        fullName: result.user.displayName ?? '',
        idToken,
        rememberMe,
      };
    } catch (error) {
      try {
        window.sessionStorage.removeItem(GOOGLE_REDIRECT_STORAGE_KEY);
      } catch {
        // Ignore storage cleanup errors
      }
      const code = extractFirebaseClientCode(error);
      if (code === 'auth/operation-not-allowed') {
        throw new Error('Google sign-in is not enabled in Firebase Authentication Console yet.');
      }
      throw new Error(mapFirebaseClientErrorMessage(error, 'Google sign-in failed.'));
    }
  },

  async reauthenticateWithPassword(currentPassword: string): Promise<string | null> {
    const auth = getFirebaseAuthInstance();
    const user = auth?.currentUser;
    if (!auth || !user || !user.email) {
      return null;
    }

    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      return await user.getIdToken(true);
    } catch (error) {
      throw new Error(
        mapFirebaseClientErrorMessage(error, 'Current password verification failed.'),
      );
    }
  },

  async refreshSessionAfterPasswordChange(params: {
    email: string;
    newPassword: string;
  }): Promise<void> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return;

    await signInWithEmailAndPassword(auth, params.email, params.newPassword).catch(() => undefined);
  },

  async refreshSessionAfterEmailChange(params: { email: string; password: string }): Promise<void> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return;

    await signInWithEmailAndPassword(auth, params.email, params.password).catch(() => undefined);
  },

  async getCurrentIdToken(forceRefresh = false): Promise<string | null> {
    const auth = getFirebaseAuthInstance();
    if (!auth?.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  },

  async signOut(): Promise<void> {
    const auth = getFirebaseAuthInstance();
    if (!auth) return;
    await firebaseSignOut(auth).catch(() => undefined);
  },
};
