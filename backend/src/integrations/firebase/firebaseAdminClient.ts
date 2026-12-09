import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { env, getNormalizedFirebasePrivateKey, type EnvConfig } from '../../config/env';
import {
  AppError,
  ConflictError,
  IntegrationNotConfiguredError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../../utils/appError';
import { logger } from '../../utils/logger';
import { withTransientRetry } from '../../utils/retry';

export interface FirebaseDecodedIdToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  authTimeSeconds?: number;
}

export interface FirebaseUserRecordSummary {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  disabled: boolean;
}

export interface FirebaseAuthProvider {
  isConfigured(): boolean;
  hasPasswordVerificationSupport(): boolean;
  verifyIdToken(idToken: string, checkRevoked?: boolean): Promise<FirebaseDecodedIdToken>;
  getUserByUid(uid: string): Promise<FirebaseUserRecordSummary | null>;
  getUserByEmail(email: string): Promise<FirebaseUserRecordSummary | null>;
  createUser(params: {
    email: string;
    password: string;
    displayName?: string;
    emailVerified?: boolean;
  }): Promise<FirebaseUserRecordSummary>;
  updateUser(
    uid: string,
    updates: {
      email?: string;
      password?: string;
      emailVerified?: boolean;
      displayName?: string;
      disabled?: boolean;
    },
  ): Promise<FirebaseUserRecordSummary>;
  deleteUser(uid: string): Promise<void>;
  revokeRefreshTokens(uid: string): Promise<void>;
  verifyPasswordWithRestApi(email: string, password: string): Promise<boolean>;
}

const FIREBASE_REST_TIMEOUT_MS = 8000;

function extractFirebaseCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const errObj = error as { code?: unknown; errorInfo?: { code?: unknown } };
  return String(errObj.errorInfo?.code ?? errObj.code ?? '').toLowerCase();
}

function isRetryableFirebaseAdminError(error: unknown): boolean {
  const code = extractFirebaseCode(error);
  if (
    code === 'auth/id-token-expired' ||
    code === 'auth/id-token-revoked' ||
    code === 'auth/invalid-id-token' ||
    code === 'auth/argument-error' ||
    code === 'auth/user-disabled' ||
    code === 'auth/user-not-found' ||
    code === 'auth/email-already-exists' ||
    code === 'auth/invalid-password' ||
    code === 'auth/weak-password'
  ) {
    return false;
  }

  if (
    code === 'app/network-error' ||
    code === 'app/network-timeout' ||
    code === 'auth/internal-error' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded'
  ) {
    return true;
  }

  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('network')
  );
}

export class FirebaseAdminAuthClient implements FirebaseAuthProvider {
  private readonly retryDelayMs: number;
  private cachedApp: App | null = null;

  constructor(
    private readonly config: EnvConfig = env,
    options?: { retryDelayMs?: number },
  ) {
    this.retryDelayMs = options?.retryDelayMs ?? 150;
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.FIREBASE_PROJECT_ID &&
      this.config.FIREBASE_CLIENT_EMAIL &&
      getNormalizedFirebasePrivateKey(this.config),
    );
  }

  hasPasswordVerificationSupport(): boolean {
    return Boolean(this.config.FIREBASE_WEB_API_KEY);
  }

  private getAuthInstance(): Auth {
    if (!this.isConfigured()) {
      throw new IntegrationNotConfiguredError('Firebase Authentication (Admin SDK)');
    }

    if (!this.cachedApp) {
      const appName = `whatsapp-scheduler-${this.config.FIREBASE_PROJECT_ID}`;
      const existing = getApps().find((candidate) => candidate.name === appName);
      if (existing) {
        this.cachedApp = existing;
      } else {
        this.cachedApp = initializeApp(
          {
            credential: cert({
              projectId: this.config.FIREBASE_PROJECT_ID!,
              clientEmail: this.config.FIREBASE_CLIENT_EMAIL!,
              privateKey: getNormalizedFirebasePrivateKey(this.config)!,
            }),
            projectId: this.config.FIREBASE_PROJECT_ID!,
          },
          appName,
        );
      }
    }

    return getAuth(this.cachedApp ?? getApp());
  }

  async verifyIdToken(idToken: string, checkRevoked = true): Promise<FirebaseDecodedIdToken> {
    const auth = this.getAuthInstance();
    try {
      const decoded = await withTransientRetry(() => auth.verifyIdToken(idToken, checkRevoked), {
        maxAttempts: 2,
        baseDelayMs: this.retryDelayMs,
        isRetryable: isRetryableFirebaseAdminError,
      });

      const email = decoded.email?.trim().toLowerCase();
      if (!email) {
        throw new UnauthorizedError('Firebase ID token does not include an email claim.');
      }

      return {
        uid: decoded.uid,
        email,
        emailVerified: Boolean(decoded.email_verified),
        name: typeof decoded.name === 'string' ? decoded.name : undefined,
        authTimeSeconds: typeof decoded.auth_time === 'number' ? decoded.auth_time : undefined,
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      const code = extractFirebaseCode(error);
      if (code === 'auth/id-token-revoked') {
        throw new UnauthorizedError('Your session has been revoked. Please sign in again.');
      }
      if (code === 'auth/id-token-expired') {
        throw new UnauthorizedError('Authentication token has expired. Please sign in again.');
      }
      if (code === 'auth/user-disabled') {
        throw new AppError({
          statusCode: 403,
          code: 'ACCOUNT_DISABLED',
          message: 'This authentication account has been disabled.',
        });
      }
      if (
        code === 'auth/invalid-id-token' ||
        code === 'auth/argument-error' ||
        code === 'auth/user-not-found' ||
        code === 'auth/project-not-found'
      ) {
        throw new UnauthorizedError('Invalid Firebase authentication token.');
      }

      logger.error('Firebase verifyIdToken failed unexpectedly', { code });
      throw new AppError({
        statusCode: 503,
        code: 'FIREBASE_UNAVAILABLE',
        message: 'Authentication service is temporarily unavailable. Please try again.',
      });
    }
  }

  async getUserByUid(uid: string): Promise<FirebaseUserRecordSummary | null> {
    const auth = this.getAuthInstance();
    try {
      const record = await withTransientRetry(() => auth.getUser(uid), {
        maxAttempts: 3,
        baseDelayMs: this.retryDelayMs,
        isRetryable: isRetryableFirebaseAdminError,
      });
      if (!record.email) return null;
      return {
        uid: record.uid,
        email: record.email.toLowerCase(),
        emailVerified: record.emailVerified,
        displayName: record.displayName ?? undefined,
        disabled: record.disabled,
      };
    } catch (error) {
      if (extractFirebaseCode(error) === 'auth/user-not-found') {
        return null;
      }
      throw error;
    }
  }

  async getUserByEmail(email: string): Promise<FirebaseUserRecordSummary | null> {
    const auth = this.getAuthInstance();
    try {
      const record = await withTransientRetry(() => auth.getUserByEmail(email.toLowerCase()), {
        maxAttempts: 3,
        baseDelayMs: this.retryDelayMs,
        isRetryable: isRetryableFirebaseAdminError,
      });
      if (!record.email) return null;
      return {
        uid: record.uid,
        email: record.email.toLowerCase(),
        emailVerified: record.emailVerified,
        displayName: record.displayName ?? undefined,
        disabled: record.disabled,
      };
    } catch (error) {
      if (extractFirebaseCode(error) === 'auth/user-not-found') {
        return null;
      }
      throw error;
    }
  }

  async createUser(params: {
    email: string;
    password: string;
    displayName?: string;
    emailVerified?: boolean;
  }): Promise<FirebaseUserRecordSummary> {
    const auth = this.getAuthInstance();
    try {
      const created = await withTransientRetry(
        () =>
          auth.createUser({
            email: params.email.toLowerCase(),
            password: params.password,
            displayName: params.displayName,
            emailVerified: params.emailVerified ?? false,
          }),
        {
          maxAttempts: 3,
          baseDelayMs: this.retryDelayMs,
          isRetryable: isRetryableFirebaseAdminError,
        },
      );
      return {
        uid: created.uid,
        email: (created.email ?? params.email).toLowerCase(),
        emailVerified: created.emailVerified,
        displayName: created.displayName ?? undefined,
        disabled: created.disabled,
      };
    } catch (error) {
      const code = extractFirebaseCode(error);
      if (code === 'auth/email-already-exists') {
        throw new ConflictError('An account with this email address already exists.');
      }
      throw error;
    }
  }

  async updateUser(
    uid: string,
    updates: {
      email?: string;
      password?: string;
      emailVerified?: boolean;
      displayName?: string;
      disabled?: boolean;
    },
  ): Promise<FirebaseUserRecordSummary> {
    const auth = this.getAuthInstance();
    const normalizedUpdates = {
      ...updates,
      ...(updates.email ? { email: updates.email.toLowerCase() } : {}),
    };
    try {
      const updated = await withTransientRetry(() => auth.updateUser(uid, normalizedUpdates), {
        maxAttempts: 3,
        baseDelayMs: this.retryDelayMs,
        isRetryable: isRetryableFirebaseAdminError,
      });
      return {
        uid: updated.uid,
        email: (updated.email ?? '').toLowerCase(),
        emailVerified: updated.emailVerified,
        displayName: updated.displayName ?? undefined,
        disabled: updated.disabled,
      };
    } catch (error) {
      if (extractFirebaseCode(error) === 'auth/email-already-exists') {
        throw new ConflictError('An account with this email address already exists.');
      }
      throw error;
    }
  }

  async deleteUser(uid: string): Promise<void> {
    const auth = this.getAuthInstance();
    try {
      await withTransientRetry(() => auth.deleteUser(uid), {
        maxAttempts: 2,
        baseDelayMs: this.retryDelayMs,
        isRetryable: isRetryableFirebaseAdminError,
      });
    } catch (error) {
      if (extractFirebaseCode(error) !== 'auth/user-not-found') {
        throw error;
      }
    }
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    const auth = this.getAuthInstance();
    await withTransientRetry(() => auth.revokeRefreshTokens(uid), {
      maxAttempts: 3,
      baseDelayMs: this.retryDelayMs,
      isRetryable: isRetryableFirebaseAdminError,
    });
  }

  async verifyPasswordWithRestApi(email: string, password: string): Promise<boolean> {
    if (!this.config.FIREBASE_WEB_API_KEY) {
      throw new IntegrationNotConfiguredError('Firebase Identity Toolkit Web API Key');
    }

    const endpoint = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(this.config.FIREBASE_WEB_API_KEY)}`;

    return withTransientRetry(
      async () => {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: email.toLowerCase(),
            password,
            returnSecureToken: false,
          }),
          signal: AbortSignal.timeout(FIREBASE_REST_TIMEOUT_MS),
        });

        if (response.ok) {
          return true;
        }

        const payload = (await response.json().catch(() => ({}))) as {
          error?: { message?: string; code?: number };
        };
        const errorMessage = payload.error?.message ?? '';

        if (
          errorMessage === 'INVALID_PASSWORD' ||
          errorMessage === 'EMAIL_NOT_FOUND' ||
          errorMessage === 'INVALID_LOGIN_CREDENTIALS' ||
          errorMessage === 'USER_DISABLED' ||
          errorMessage === 'INVALID_EMAIL'
        ) {
          return false;
        }

        if (errorMessage === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
          throw new TooManyRequestsError(
            'Too many failed sign-in attempts. Please wait before trying again.',
          );
        }

        if (errorMessage === 'OPERATION_NOT_ALLOWED') {
          throw new IntegrationNotConfiguredError('Firebase Email/Password Sign-In');
        }

        const err = new Error(
          `Firebase Identity Toolkit error (${response.status}): ${errorMessage || 'unknown'}`,
        ) as Error & { statusCode?: number };
        err.statusCode = response.status;
        throw err;
      },
      {
        maxAttempts: 2,
        baseDelayMs: this.retryDelayMs,
        isRetryable: (err) => {
          if (err instanceof AppError) {
            return false;
          }
          const status = (err as { statusCode?: number }).statusCode;
          return !status || status === 429 || status >= 500;
        },
      },
    );
  }
}

export const defaultFirebaseAuthProvider: FirebaseAuthProvider = new FirebaseAdminAuthClient();
