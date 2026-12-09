import { ConflictError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import type { AuthProviderType } from '../../repositories/auth.repository';
import { hasFirebaseAdminSdk, type FirebaseAuthProvider } from './firebaseAdminClient';

export interface SyncFirebasePasswordParams {
  firebaseAuth: FirebaseAuthProvider;
  userId: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  firebaseUid: string | null | undefined;
  newPassword: string;
  revokeTokens?: boolean;
}

export interface SyncFirebasePasswordResult {
  firebaseUid?: string | null;
  authProvider?: AuthProviderType;
}

/**
 * Synchronizes a verified password update (reset or authenticated change) with Firebase Auth
 * and optionally performs JIT Firebase user recovery/provisioning for legacy accounts.
 */
export async function syncFirebaseUserPassword(
  params: SyncFirebasePasswordParams,
): Promise<SyncFirebasePasswordResult | undefined> {
  if (!hasFirebaseAdminSdk(params.firebaseAuth)) {
    return undefined;
  }

  let targetUid = params.firebaseUid ?? null;
  let updatedProvider: AuthProviderType | undefined;

  if (targetUid) {
    await params.firebaseAuth.updateUser(targetUid, {
      password: params.newPassword,
    });
  } else {
    const existingFirebaseUser = await params.firebaseAuth.getUserByEmail(params.email);
    if (existingFirebaseUser) {
      await params.firebaseAuth.updateUser(existingFirebaseUser.uid, {
        password: params.newPassword,
        emailVerified: existingFirebaseUser.emailVerified || params.emailVerified,
      });
      targetUid = existingFirebaseUser.uid;
      updatedProvider = 'HYBRID';
    } else {
      const createdFirebaseUser = await params.firebaseAuth.createUser({
        email: params.email,
        password: params.newPassword,
        displayName: params.fullName,
        emailVerified: params.emailVerified,
      });
      targetUid = createdFirebaseUser.uid;
      updatedProvider = 'HYBRID';
    }
  }

  if (params.revokeTokens !== false && targetUid) {
    try {
      await params.firebaseAuth.revokeRefreshTokens(targetUid);
    } catch (error) {
      logger.warn('Firebase password updated, but token revocation failed asynchronously', {
        userId: params.userId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  return updatedProvider ? { firebaseUid: targetUid, authProvider: updatedProvider } : undefined;
}

export interface SyncFirebaseEmailParams {
  firebaseAuth: FirebaseAuthProvider;
  userId: string;
  currentEmail: string;
  newEmail: string;
  firebaseUid: string | null | undefined;
  revokeTokens?: boolean;
}

export interface SyncFirebaseEmailResult {
  firebaseUid?: string | null;
  authProvider?: AuthProviderType;
}

/**
 * Synchronizes an OTP-verified email address change with Firebase Auth while
 * preventing email collisions against unrelated Firebase users.
 */
export async function syncFirebaseUserEmail(
  params: SyncFirebaseEmailParams,
): Promise<SyncFirebaseEmailResult | undefined> {
  if (!hasFirebaseAdminSdk(params.firebaseAuth)) {
    return undefined;
  }

  let targetUid = params.firebaseUid ?? null;
  let updatedProvider: AuthProviderType | undefined;

  if (!targetUid) {
    const existingCurrent = await params.firebaseAuth.getUserByEmail(params.currentEmail);
    if (existingCurrent) {
      targetUid = existingCurrent.uid;
      updatedProvider = 'HYBRID';
    }
  }

  const conflictingUser = await params.firebaseAuth.getUserByEmail(params.newEmail);
  if (conflictingUser && conflictingUser.uid !== targetUid) {
    throw new ConflictError('An account with this email address already exists.');
  }

  if (targetUid) {
    await params.firebaseAuth.updateUser(targetUid, {
      email: params.newEmail,
      emailVerified: true,
    });

    if (params.revokeTokens !== false) {
      try {
        await params.firebaseAuth.revokeRefreshTokens(targetUid);
      } catch (error) {
        logger.warn('Firebase email updated, but token revocation failed asynchronously', {
          userId: params.userId,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  }

  return updatedProvider ? { firebaseUid: targetUid, authProvider: updatedProvider } : undefined;
}
