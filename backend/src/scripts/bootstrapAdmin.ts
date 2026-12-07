import { z } from 'zod';
import { getPgPool, withTransaction } from '../database/pgPool';
import { defaultFirebaseAuthProvider } from '../integrations/firebase/firebaseAdminClient';
import { syncFirebaseUserPassword } from '../integrations/firebase/firebaseUserSync';
import { hashPassword } from '../utils/crypto';
import { logger } from '../utils/logger';
import { normalizedEmailSchema, strongPasswordSchema } from '../validators/auth.validator';

const bootstrapAdminEnvSchema = z.object({
  ADMIN_BOOTSTRAP_EMAIL: normalizedEmailSchema,
  ADMIN_BOOTSTRAP_PASSWORD: strongPasswordSchema,
  ADMIN_BOOTSTRAP_FULL_NAME: z
    .string()
    .trim()
    .min(2, 'ADMIN_BOOTSTRAP_FULL_NAME must be at least 2 characters')
    .max(120)
    .default('Platform Administrator'),
});

/**
 * One-time server-side CLI bootstrap for initial SUPER_ADMIN provisioning.
 * Usage:
 *   ADMIN_BOOTSTRAP_EMAIL=... ADMIN_BOOTSTRAP_PASSWORD=... npm --workspace=backend run bootstrap:admin
 */
export async function runAdminBootstrap(rawEnv: NodeJS.ProcessEnv = process.env): Promise<{
  userId: string;
  email: string;
  created: boolean;
}> {
  const parsed = bootstrapAdminEnvSchema.parse(rawEnv);
  const passwordHash = await hashPassword(parsed.ADMIN_BOOTSTRAP_PASSWORD);

  return withTransaction(async (client) => {
    const existingSuperAdmin = await client.query<{ user_id: string }>(
      `SELECT ur.user_id
       FROM user_roles ur
       JOIN users u ON u.id = ur.user_id
       WHERE ur.role = 'SUPER_ADMIN' AND u.deleted_at IS NULL
       LIMIT 1`,
    );

    const existingTargetUser = await client.query<{
      id: string;
      firebase_uid: string | null;
      full_name: string | null;
    }>(
      `SELECT u.id, u.firebase_uid, p.full_name
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.email = $1 AND u.deleted_at IS NULL
       LIMIT 1`,
      [parsed.ADMIN_BOOTSTRAP_EMAIL],
    );

    if (existingSuperAdmin.rows.length > 0 && existingTargetUser.rows.length === 0) {
      throw new Error(
        'A SUPER_ADMIN account already exists. Use an authorized SUPER_ADMIN workflow instead of bootstrapping another email.',
      );
    }

    if (existingTargetUser.rows[0]) {
      const targetUser = existingTargetUser.rows[0];
      const userId = targetUser.id;
      const syncResult = await syncFirebaseUserPassword({
        firebaseAuth: defaultFirebaseAuthProvider,
        userId,
        email: parsed.ADMIN_BOOTSTRAP_EMAIL,
        fullName: targetUser.full_name ?? parsed.ADMIN_BOOTSTRAP_FULL_NAME,
        emailVerified: true,
        firebaseUid: targetUser.firebase_uid,
        newPassword: parsed.ADMIN_BOOTSTRAP_PASSWORD,
        revokeTokens: true,
      });

      await client.query(
        `UPDATE users
         SET password_hash = $2,
             email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             account_status = 'APPROVED',
             firebase_uid = COALESCE($3, firebase_uid),
             auth_provider = COALESCE($4, auth_provider)
         WHERE id = $1`,
        [userId, passwordHash, syncResult?.firebaseUid ?? null, syncResult?.authProvider ?? null],
      );
      await client.query(
        `UPDATE approval_requests
         SET status = 'APPROVED',
             reviewed_at = COALESCE(reviewed_at, NOW()),
             decision_reason = COALESCE(decision_reason, 'Promoted via CLI admin bootstrap')
         WHERE user_id = $1 AND status = 'PENDING'`,
        [userId],
      );
      await client.query(
        `INSERT INTO user_roles (user_id, role)
         VALUES ($1, 'SUPER_ADMIN')
         ON CONFLICT (user_id, role) DO NOTHING`,
        [userId],
      );
      await client.query(
        `INSERT INTO admin_audit_logs (actor_user_id, target_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $1, 'SUPER_ADMIN_BOOTSTRAPPED', 'users', $1, '{"mode":"existing_promoted"}'::jsonb)`,
        [userId],
      );
      return { userId, email: parsed.ADMIN_BOOTSTRAP_EMAIL, created: false };
    }

    const insertedUser = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, account_status, email_verified, email_verified_at)
       VALUES ($1, $2, 'APPROVED', TRUE, NOW())
       RETURNING id`,
      [parsed.ADMIN_BOOTSTRAP_EMAIL, passwordHash],
    );
    const userId = insertedUser.rows[0].id;

    await client.query(
      `INSERT INTO user_profiles (user_id, full_name, terms_accepted_at)
       VALUES ($1, $2, NOW())`,
      [userId, parsed.ADMIN_BOOTSTRAP_FULL_NAME],
    );
    await client.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'SUPER_ADMIN')`, [
      userId,
    ]);
    await client.query(
      `INSERT INTO admin_audit_logs (actor_user_id, target_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $1, 'SUPER_ADMIN_BOOTSTRAPPED', 'users', $1, '{"mode":"created"}'::jsonb)`,
      [userId],
    );

    return { userId, email: parsed.ADMIN_BOOTSTRAP_EMAIL, created: true };
  });
}

if (require.main === module) {
  runAdminBootstrap()
    .then(async (result) => {
      logger.info('Initial SUPER_ADMIN bootstrap succeeded', {
        userId: result.userId,
        created: result.created,
      });
      await getPgPool().end();
      process.exit(0);
    })
    .catch(async (error: unknown) => {
      logger.error('Admin bootstrap failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      await getPgPool()
        .end()
        .catch(() => undefined);
      process.exit(1);
    });
}
