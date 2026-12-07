import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type Auth,
} from 'firebase/auth';
import { frontendEnv, isFirebaseClientConfigured } from '../config/env';

function extractFirebaseClientCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  return String((error as { code?: unknown }).code ?? '').toLowerCase();
}

function getFirebaseAuthInstance(): Auth | null {
  if (!isFirebaseClientConfigured(frontendEnv)) {
    return null;
  }

  let app: FirebaseApp;
  if (getApps().length > 0) {
    app = getApp();
  } else {
    app = initializeApp({
      apiKey: frontendEnv.VITE_FIREBASE_API_KEY!,
      authDomain: frontendEnv.VITE_FIREBASE_AUTH_DOMAIN!,
      projectId: frontendEnv.VITE_FIREBASE_PROJECT_ID!,
      appId: frontendEnv.VITE_FIREBASE_APP_ID!,
      ...(frontendEnv.VITE_FIREBASE_STORAGE_BUCKET
        ? { storageBucket: frontendEnv.VITE_FIREBASE_STORAGE_BUCKET }
        : {}),
      ...(frontendEnv.VITE_FIREBASE_MESSAGING_SENDER_ID
        ? { messagingSenderId: frontendEnv.VITE_FIREBASE_MESSAGING_SENDER_ID }
        : {}),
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
      return 'Your account has been disabled.';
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
      return 'This domain is not authorized in Firebase Authentication settings.';
    default:
      return error instanceof Error && error.message ? error.message : fallback;
  }
}

export interface FirebaseRegistrationHandle {
  uid: string;
  idToken: string;
  cleanupUnlinkedUser: () => Promise<void>;
}

export const firebaseClient = {
  isConfigured(): boolean {
    return isFirebaseClientConfigured(frontendEnv);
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
      if (extractFirebaseClientCode(error) === 'auth/operation-not-allowed') {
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

    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    return user.getIdToken(true);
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
