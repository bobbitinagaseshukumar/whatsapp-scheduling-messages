import { logger } from '../../utils/logger';
import type { AuthProviderType } from '../../repositories/auth.repository';
import type { FirebaseAuthProvider } from './firebaseAdminClient';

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
  if (!params.firebaseAuth.isConfigured()) {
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
