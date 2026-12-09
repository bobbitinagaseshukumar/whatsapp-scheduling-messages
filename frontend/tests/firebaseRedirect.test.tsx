import { beforeEach, describe, expect, it, vi } from 'vitest';

const authMocks = vi.hoisted(() => ({
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
  setPersistence: vi.fn().mockResolvedValue(undefined),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
  getAuth: vi.fn(() => ({ currentUser: null })),
  getApps: vi.fn(() => [{ name: '[DEFAULT]' }]),
  getApp: vi.fn(() => ({ name: '[DEFAULT]' })),
  initializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
  googleProviderInstances: [] as Array<{ setCustomParameters: ReturnType<typeof vi.fn> }>,
}));

vi.mock('../src/config/env', () => ({
  frontendEnv: {
    VITE_API_BASE_URL: '/api/v1',
    VITE_FIREBASE_API_KEY: 'AIzaTestKey123456',
    VITE_FIREBASE_AUTH_DOMAIN: 'test-app.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: 'test-app',
    VITE_FIREBASE_APP_ID: '1:123456:web:abcdef',
  },
  getResolvedFirebaseClientConfig: () => ({
    apiKey: 'AIzaTestKey123456',
    authDomain: 'test-app.firebaseapp.com',
    projectId: 'test-app',
    appId: '1:123456:web:abcdef',
  }),
  isFirebaseClientConfigured: () => true,
  hasRuntimeFirebaseConfigOverride: () => true,
  applyRuntimeFirebaseConfig: vi.fn(),
}));

vi.mock('firebase/app', () => ({
  getApp: authMocks.getApp,
  getApps: authMocks.getApps,
  initializeApp: authMocks.initializeApp,
}));

vi.mock('firebase/auth', () => {
  class MockGoogleAuthProvider {
    public setCustomParameters = vi.fn();
    constructor() {
      authMocks.googleProviderInstances.push(this);
    }
  }
  return {
    browserLocalPersistence: 'LOCAL',
    browserSessionPersistence: 'SESSION',
    createUserWithEmailAndPassword: vi.fn(),
    deleteUser: vi.fn(),
    EmailAuthProvider: { credential: vi.fn() },
    getAuth: authMocks.getAuth,
    getRedirectResult: authMocks.getRedirectResult,
    GoogleAuthProvider: MockGoogleAuthProvider,
    reauthenticateWithCredential: vi.fn(),
    setPersistence: authMocks.setPersistence,
    signInWithEmailAndPassword: authMocks.signInWithEmailAndPassword,
    signInWithPopup: authMocks.signInWithPopup,
    signInWithRedirect: authMocks.signInWithRedirect,
    signOut: authMocks.signOut,
    updateProfile: vi.fn(),
  };
});

import {
  firebaseClient,
  isFirebaseRedirectInProgressError,
} from '../src/integrations/firebaseClient';

describe('Firebase Google Redirect Fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('falls back to signInWithRedirect automatically when Google popup is blocked', async () => {
    authMocks.signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
    authMocks.signInWithRedirect.mockResolvedValueOnce(undefined);

    let thrown: unknown;
    try {
      await firebaseClient.signInWithGoogle(true);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe('Redirecting to Google Sign-In...');
    expect(isFirebaseRedirectInProgressError(thrown)).toBe(true);
    expect(firebaseClient.hasPendingGoogleRedirect()).toBe(true);
    expect(authMocks.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(authMocks.signInWithRedirect).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem('ws_google_redirect_pending')).toContain(
      '"rememberMe":true',
    );
  });

  it('falls back to signInWithRedirect when environment disables popups', async () => {
    authMocks.signInWithPopup.mockRejectedValueOnce({
      code: 'auth/operation-not-supported-in-this-environment',
    });
    authMocks.signInWithRedirect.mockResolvedValueOnce(undefined);

    await expect(firebaseClient.signInWithGoogle(false)).rejects.toThrow(
      'Redirecting to Google Sign-In...',
    );
    expect(authMocks.signInWithRedirect).toHaveBeenCalledTimes(1);
  });

  it('consumes pending Google redirect credential cleanly on return', async () => {
    window.sessionStorage.setItem(
      'ws_google_redirect_pending',
      JSON.stringify({ rememberMe: true, startedAt: Date.now() }),
    );
    authMocks.getRedirectResult.mockResolvedValueOnce({
      user: {
        uid: 'fb-redirect-uid-1',
        email: 'redirect.user@gmail.com',
        displayName: 'Redirect User',
        getIdToken: vi.fn().mockResolvedValue('firebase-redirect-id-token'),
      },
    });

    const res = await firebaseClient.consumeGoogleRedirectResult();
    expect(res).toEqual({
      uid: 'fb-redirect-uid-1',
      email: 'redirect.user@gmail.com',
      fullName: 'Redirect User',
      idToken: 'firebase-redirect-id-token',
      rememberMe: true,
    });
    expect(window.sessionStorage.getItem('ws_google_redirect_pending')).toBeNull();
    expect(firebaseClient.hasPendingGoogleRedirect()).toBe(false);
  });

  it('surfaces actionable errors for disabled Google provider and unauthorized domain', async () => {
    authMocks.signInWithPopup.mockRejectedValueOnce({ code: 'auth/operation-not-allowed' });
    await expect(firebaseClient.signInWithGoogle(false)).rejects.toThrow(
      'Google sign-in is not enabled in Firebase Authentication Console yet.',
    );
    expect(authMocks.signInWithRedirect).not.toHaveBeenCalled();

    authMocks.signInWithPopup.mockRejectedValueOnce({ code: 'auth/unauthorized-domain' });
    await expect(firebaseClient.signInWithGoogle(false)).rejects.toThrow(
      'This domain is not authorized in Firebase Console (Authentication -> Settings -> Authorized domains).',
    );
  });
});
