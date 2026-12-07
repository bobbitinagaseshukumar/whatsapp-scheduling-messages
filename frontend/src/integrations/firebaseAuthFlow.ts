import type { LoginPayload, LoginResponse } from '../types/auth';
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

    if (fallbackResponse.migratedToFirebase) {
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
