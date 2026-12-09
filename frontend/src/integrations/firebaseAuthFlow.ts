import type { NavigateFunction } from 'react-router-dom';
import { ApiClientError } from '../api/client';
import { ADMIN_ROUTES, AUTH_ROUTES } from '../constants/routes';
import { authService, maskEmailDisplay } from '../services/authService';
import type {
  AdminLoginOtpChallengeResponse,
  AuthUser,
  GoogleAuthResponse,
  LoginPayload,
  LoginResponse,
} from '../types/auth';
import {
  firebaseClient,
  mapFirebaseClientErrorMessage,
  shouldFallbackToLegacyPasswordLogin,
} from './firebaseClient';

/**
 * Shared Firebase-first login + safe legacy PostgreSQL fallback orchestrator for
 * both standard users (`/login`) and administrators (`/admin/login`).
 */
export async function authenticateWithFirebaseAndBackend(params: {
  email: string;
  password: string;
  rememberMe?: boolean;
  backendLogin: (payload: LoginPayload) => Promise<LoginResponse>;
}): Promise<LoginResponse> {
  await firebaseClient.ensureInitialized?.();

  if (!firebaseClient.isConfigured()) {
    return params.backendLogin({
      email: params.email,
      password: params.password,
      rememberMe: params.rememberMe,
    });
  }

  let firebaseIdToken: string | null = null;
  try {
    firebaseIdToken = await firebaseClient.signInWithEmailPassword({
      email: params.email,
      password: params.password,
      rememberMe: params.rememberMe,
    });
  } catch (error) {
    if (!shouldFallbackToLegacyPasswordLogin(error)) {
      throw new Error(mapFirebaseClientErrorMessage(error, 'Unable to sign in right now.'));
    }

    const fallbackResponse = await params.backendLogin({
      email: params.email,
      password: params.password,
      rememberMe: params.rememberMe,
    });

    if ('migratedToFirebase' in fallbackResponse && fallbackResponse.migratedToFirebase) {
      await firebaseClient
        .signInWithEmailPassword({
          email: params.email,
          password: params.password,
          rememberMe: params.rememberMe,
        })
        .catch(() => undefined);
    }

    return fallbackResponse;
  }

  if (firebaseIdToken) {
    try {
      return await params.backendLogin({
        firebaseIdToken,
        rememberMe: params.rememberMe,
      });
    } catch (error) {
      await firebaseClient.signOut();
      throw error;
    }
  }

  return params.backendLogin({
    email: params.email,
    password: params.password,
    rememberMe: params.rememberMe,
  });
}

/**
 * Navigates to the matching account-status page when login or Google auth returns
 * an unverified/pending/rejected/suspended state; returns `true` when handled.
 */
export function navigateForAccountStateError(
  error: ApiClientError,
  navigate: NavigateFunction,
  email?: string,
): boolean {
  const masked = email ? maskEmailDisplay(email) : undefined;

  if (error.code === 'EMAIL_NOT_VERIFIED') {
    navigate(AUTH_ROUTES.VERIFY_EMAIL, {
      state: {
        email: email ?? '',
        emailMasked: masked,
        emailSent: false,
        deliveryMessage:
          'Your email address has not been verified yet. Enter your code or request a new OTP.',
      },
    });
    return true;
  }

  if (error.code === 'ACCOUNT_PENDING_APPROVAL') {
    navigate(AUTH_ROUTES.ACCOUNT_PENDING, {
      state: masked ? { emailMasked: masked } : undefined,
    });
    return true;
  }

  if (error.code === 'ACCOUNT_REJECTED') {
    navigate(AUTH_ROUTES.ACCOUNT_REJECTED);
    return true;
  }

  if (error.code === 'ACCOUNT_SUSPENDED') {
    navigate(AUTH_ROUTES.ACCOUNT_SUSPENDED);
    return true;
  }

  return false;
}

/**
 * Shared Firebase Google Sign-In flow for `/login`, `/register`, and `/admin/login`.
 */
export async function signInWithGoogleAndBackend(params: {
  rememberMe?: boolean;
  backendGoogleAuth?: (payload: {
    firebaseIdToken: string;
    rememberMe?: boolean;
  }) => Promise<GoogleAuthResponse>;
  onAuthenticated: (user: AuthUser, csrfToken: string) => void;
  onAdminOtpRequired?: (challenge: AdminLoginOtpChallengeResponse) => void;
  navigate: NavigateFunction;
  resolveAuthenticatedDestination: (user: AuthUser) => string;
}): Promise<{ redirected: boolean }> {
  await firebaseClient.ensureInitialized?.();
  if (!firebaseClient.isConfigured()) {
    throw new Error(
      'Google sign-in is unavailable until Firebase web environment variables are configured.',
    );
  }

  let googleAccount: Awaited<ReturnType<typeof firebaseClient.signInWithGoogle>>;
  try {
    googleAccount = await firebaseClient.signInWithGoogle(params.rememberMe);
  } catch (error) {
    if (error instanceof Error && error.message === 'Redirecting to Google Sign-In...') {
      return { redirected: true };
    }
    throw error;
  }

  if (!googleAccount) {
    throw new Error(
      'Google sign-in is unavailable until Firebase web environment variables are configured.',
    );
  }

  let response: GoogleAuthResponse;
  try {
    const submitGoogle = params.backendGoogleAuth ?? authService.googleAuth;
    response = await submitGoogle({
      firebaseIdToken: googleAccount.idToken,
      rememberMe: params.rememberMe,
    });
  } catch (error) {
    await firebaseClient.signOut();
    if (
      error instanceof ApiClientError &&
      navigateForAccountStateError(error, params.navigate, googleAccount.email)
    ) {
      return { redirected: false };
    }
    throw error;
  }

  if ('otpRequired' in response) {
    if (params.onAdminOtpRequired) {
      params.onAdminOtpRequired(response);
    } else {
      params.navigate(ADMIN_ROUTES.LOGIN, { state: { adminOtpChallenge: response } });
    }
    return { redirected: false };
  }

  if (response.authenticated) {
    params.onAuthenticated(response.user, response.csrfToken);
    params.navigate(params.resolveAuthenticatedDestination(response.user), { replace: true });
    return { redirected: false };
  }

  await firebaseClient.signOut();
  params.navigate(AUTH_ROUTES.ACCOUNT_PENDING, {
    state: {
      emailMasked: response.emailMasked,
      message: response.message,
    },
  });
  return { redirected: false };
}

/**
 * Handles returning from a Firebase Google `signInWithRedirect` flow on mobile or
 * popup-blocked browsers for `/login`, `/register`, and `/admin/login`.
 */
export async function completePendingGoogleRedirect(params: {
  backendGoogleAuth?: (payload: {
    firebaseIdToken: string;
    rememberMe?: boolean;
  }) => Promise<GoogleAuthResponse>;
  onAuthenticated: (user: AuthUser, csrfToken: string) => void;
  onAdminOtpRequired?: (challenge: AdminLoginOtpChallengeResponse) => void;
  navigate: NavigateFunction;
  resolveAuthenticatedDestination: (user: AuthUser) => string;
}): Promise<boolean> {
  await firebaseClient.ensureInitialized?.();
  if (!firebaseClient.isConfigured() || !firebaseClient.consumeGoogleRedirectResult) {
    return false;
  }

  const redirectOutcome = await firebaseClient.consumeGoogleRedirectResult();
  if (!redirectOutcome) {
    return false;
  }

  let response: GoogleAuthResponse;
  try {
    const submitGoogle = params.backendGoogleAuth ?? authService.googleAuth;
    response = await submitGoogle({
      firebaseIdToken: redirectOutcome.idToken,
      rememberMe: redirectOutcome.rememberMe,
    });
  } catch (error) {
    await firebaseClient.signOut();
    if (
      error instanceof ApiClientError &&
      navigateForAccountStateError(error, params.navigate, redirectOutcome.email)
    ) {
      return true;
    }
    throw error;
  }

  if ('otpRequired' in response) {
    if (params.onAdminOtpRequired) {
      params.onAdminOtpRequired(response);
    } else {
      params.navigate(ADMIN_ROUTES.LOGIN, { state: { adminOtpChallenge: response } });
    }
    return true;
  }

  if (response.authenticated) {
    params.onAuthenticated(response.user, response.csrfToken);
    params.navigate(params.resolveAuthenticatedDestination(response.user), { replace: true });
    return true;
  }

  await firebaseClient.signOut();
  params.navigate(AUTH_ROUTES.ACCOUNT_PENDING, {
    state: {
      emailMasked: response.emailMasked,
      message: response.message,
    },
  });
  return true;
}
