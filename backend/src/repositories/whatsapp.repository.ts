import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { queryDb, withTransaction } from '../database/pgPool';
import type { EncryptedTokenEnvelope } from '../utils/tokenCrypto';
import type { AuditLogInput } from './auth.repository';

export type WhatsAppConnectionStatus = 'CONNECTED' | 'EXPIRED' | 'ERROR' | 'DISCONNECTED';

export interface WhatsAppOnboardingSessionRecord {
  id: string;
  userId: string;
  stateNonceHash: string;
  status: 'INITIATED' | 'COMPLETED' | 'FAILED' | 'EXPIRED';
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface WhatsAppConnectionRecord {
  id: string;
  userId: string;
  wabaAccountId: string;
  metaBusinessId: string | null;
  wabaId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  businessDisplayName: string;
  codeVerificationStatus: string | null;
  qualityRating: string | null;
  connectionStatus: WhatsAppConnectionStatus;
  statusReason: string | null;
  tokenExpiresAt: Date | null;
  lastVerifiedAt: Date | null;
  connectedAt: Date;
  disconnectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WhatsAppConnectionWithCredentialsRecord {
  connection: WhatsAppConnectionRecord;
  credentials: EncryptedTokenEnvelope & {
    grantedScopes: string[];
    tokenExpiresAt: Date | null;
  };
}

export type ConsumeOnboardingSessionOutcome =
  | { status: 'CONSUMED'; session: WhatsAppOnboardingSessionRecord }
  | { status: 'NOT_FOUND' | 'EXPIRED' | 'ALREADY_CONSUMED' | 'INVALID_STATE' };

export type PersistVerifiedWhatsAppConnectionResult =
  | { status: 'CREATED'; connection: WhatsAppConnectionRecord }
  | { status: 'DUPLICATE_USER_CONNECTION' | 'DUPLICATE_PHONE_NUMBER' };

export interface PersistVerifiedConnectionInput {
  connectionId: string;
  userId: string;
  wabaId: string;
  metaBusinessId: string | null;
  businessName: string;
  wabaVerificationStatus: string;
  accountReviewStatus: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  businessDisplayName: string;
  codeVerificationStatus: string | null;
  qualityRating: string | null;
  tokenExpiresAt: Date | null;
  grantedScopes: string[];
  encryptedToken: EncryptedTokenEnvelope;
  auditEvents: AuditLogInput[];
}

export interface UpdateRefreshedConnectionInput {
  connectionId: string;
  userId: string;
  connectionStatus: WhatsAppConnectionStatus;
  statusReason: string | null;
  verifiedName: string;
  businessDisplayName: string;
  codeVerificationStatus: string | null;
  qualityRating: string | null;
  tokenExpiresAt: Date | null;
  lastVerifiedAt: Date;
  rotatedToken?: EncryptedTokenEnvelope;
  auditLog?: AuditLogInput;
}

export interface WhatsAppRepository {
  createOnboardingSession(params: {
    userId: string;
    stateNonceHash: string;
    expiresAt: Date;
    auditLog: AuditLogInput;
  }): Promise<WhatsAppOnboardingSessionRecord>;
  consumeOnboardingSession(params: {
    onboardingSessionId: string;
    userId: string;
    verifyStateNonceHash: (expectedHash: string) => boolean;
  }): Promise<ConsumeOnboardingSessionOutcome>;
  getActiveConnectionByUserId(userId: string): Promise<WhatsAppConnectionRecord | null>;
  getConnectionWithCredentialsForOwner(
    connectionId: string,
    userId: string,
  ): Promise<WhatsAppConnectionWithCredentialsRecord | null>;
  findActiveConnectionOwnerByPhoneNumberId(
    phoneNumberId: string,
  ): Promise<{ id: string; userId: string } | null>;
  persistVerifiedConnection(
    input: PersistVerifiedConnectionInput,
  ): Promise<PersistVerifiedWhatsAppConnectionResult>;
  updateRefreshedConnection(
    input: UpdateRefreshedConnectionInput,
  ): Promise<WhatsAppConnectionRecord | null>;
  disconnectConnectionForOwner(
    connectionId: string,
    userId: string,
    auditLog: AuditLogInput,
  ): Promise<WhatsAppConnectionRecord | null>;
  recordAuditLog(input: AuditLogInput): Promise<void>;
}

interface ConnectionRow {
  id: string;
  user_id: string;
  waba_account_id: string;
  meta_business_id: string | null;
  waba_id: string;
  phone_number_id: string;
  display_phone_number: string;
  verified_name: string;
  business_display_name: string;
  code_verification_status: string | null;
  quality_rating: string | null;
  connection_status: WhatsAppConnectionStatus;
  status_reason: string | null;
  token_expires_at: Date | null;
  last_verified_at: Date | null;
  connected_at: Date;
  disconnected_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface ConnectionWithCredentialsRow extends ConnectionRow {
  encrypted_access_token: string;
  token_iv: string;
  token_auth_tag: string;
  key_version: string;
  granted_scopes: string[];
  cred_token_expires_at: Date | null;
}

interface OnboardingSessionRow {
  id: string;
  user_id: string;
  state_nonce_hash: string;
  status: 'INITIATED' | 'COMPLETED' | 'FAILED' | 'EXPIRED';
  expires_at: Date;
  consumed_at: Date | null;
  created_at: Date;
}

function mapConnectionRow(row: ConnectionRow): WhatsAppConnectionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    wabaAccountId: row.waba_account_id,
    metaBusinessId: row.meta_business_id,
    wabaId: row.waba_id,
    phoneNumberId: row.phone_number_id,
    displayPhoneNumber: row.display_phone_number,
    verifiedName: row.verified_name,
    businessDisplayName: row.business_display_name,
    codeVerificationStatus: row.code_verification_status,
    qualityRating: row.quality_rating,
    connectionStatus: row.connection_status,
    statusReason: row.status_reason,
    tokenExpiresAt: row.token_expires_at,
    lastVerifiedAt: row.last_verified_at,
    connectedAt: row.connected_at,
    disconnectedAt: row.disconnected_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function insertAuditRow(client: PoolClient, input: AuditLogInput): Promise<void> {
  await client.query(
    `
    INSERT INTO admin_audit_logs (
      actor_user_id,
      target_user_id,
      action,
      entity_type,
      entity_id,
      metadata,
      ip_address,
      user_agent,
      request_id
    )
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::inet, $8, $9)
    `,
    [
      input.actorUserId ?? null,
      input.targetUserId ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.ipAddress ?? null,
      input.userAgent ?? null,
      input.requestId ?? null,
    ],
  );
}

const CONNECTION_SELECT_COLUMNS = `
  id,
  user_id,
  waba_account_id,
  meta_business_id,
  waba_id,
  phone_number_id,
  display_phone_number,
  verified_name,
  business_display_name,
  code_verification_status,
  quality_rating,
  connection_status,
  status_reason,
  token_expires_at,
  last_verified_at,
  connected_at,
  disconnected_at,
  created_at,
  updated_at
`;

export class PgWhatsAppRepository implements WhatsAppRepository {
  async createOnboardingSession(params: {
    userId: string;
    stateNonceHash: string;
    expiresAt: Date;
    auditLog: AuditLogInput;
  }): Promise<WhatsAppOnboardingSessionRecord> {
    return withTransaction(async (client) => {
      const id = crypto.randomUUID();
      const result = await client.query<OnboardingSessionRow>(
        `
        INSERT INTO whatsapp_onboarding_sessions (id, user_id, state_nonce_hash, status, expires_at)
        VALUES ($1, $2, $3, 'INITIATED', $4)
        RETURNING id, user_id, state_nonce_hash, status, expires_at, consumed_at, created_at
        `,
        [id, params.userId, params.stateNonceHash, params.expiresAt],
      );

      await insertAuditRow(client, params.auditLog);
      const row = result.rows[0]!;
      return {
        id: row.id,
        userId: row.user_id,
        stateNonceHash: row.state_nonce_hash,
        status: row.status,
        expiresAt: row.expires_at,
        consumedAt: row.consumed_at,
        createdAt: row.created_at,
      };
    });
  }

  async consumeOnboardingSession(params: {
    onboardingSessionId: string;
    userId: string;
    verifyStateNonceHash: (expectedHash: string) => boolean;
  }): Promise<ConsumeOnboardingSessionOutcome> {
    return withTransaction(async (client) => {
      const result = await client.query<OnboardingSessionRow>(
        `
        SELECT id, user_id, state_nonce_hash, status, expires_at, consumed_at, created_at
        FROM whatsapp_onboarding_sessions
        WHERE id = $1 AND user_id = $2
        FOR UPDATE
        `,
        [params.onboardingSessionId, params.userId],
      );

      const row = result.rows[0];
      if (!row) {
        return { status: 'NOT_FOUND' };
      }
      if (row.consumed_at !== null || row.status !== 'INITIATED') {
        return { status: 'ALREADY_CONSUMED' };
      }
      if (row.expires_at.getTime() <= Date.now()) {
        await client.query(
          `UPDATE whatsapp_onboarding_sessions SET status = 'EXPIRED' WHERE id = $1`,
          [row.id],
        );
        return { status: 'EXPIRED' };
      }
      if (!params.verifyStateNonceHash(row.state_nonce_hash)) {
        return { status: 'INVALID_STATE' };
      }

      const updated = await client.query<OnboardingSessionRow>(
        `
        UPDATE whatsapp_onboarding_sessions
        SET status = 'COMPLETED', consumed_at = NOW()
        WHERE id = $1
        RETURNING id, user_id, state_nonce_hash, status, expires_at, consumed_at, created_at
        `,
        [row.id],
      );

      const consumed = updated.rows[0]!;
      return {
        status: 'CONSUMED',
        session: {
          id: consumed.id,
          userId: consumed.user_id,
          stateNonceHash: consumed.state_nonce_hash,
          status: consumed.status,
          expiresAt: consumed.expires_at,
          consumedAt: consumed.consumed_at,
          createdAt: consumed.created_at,
        },
      };
    });
  }

  async getActiveConnectionByUserId(userId: string): Promise<WhatsAppConnectionRecord | null> {
    const result = await queryDb<ConnectionRow>(
      `
      SELECT ${CONNECTION_SELECT_COLUMNS}
      FROM whatsapp_connections
      WHERE user_id = $1
        AND disconnected_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [userId],
    );
    const row = result.rows[0];
    return row ? mapConnectionRow(row) : null;
  }

  async getConnectionWithCredentialsForOwner(
    connectionId: string,
    userId: string,
  ): Promise<WhatsAppConnectionWithCredentialsRecord | null> {
    const result = await queryDb<ConnectionWithCredentialsRow>(
      `
      SELECT
        c.id,
        c.user_id,
        c.waba_account_id,
        c.meta_business_id,
        c.waba_id,
        c.phone_number_id,
        c.display_phone_number,
        c.verified_name,
        c.business_display_name,
        c.code_verification_status,
        c.quality_rating,
        c.connection_status,
        c.status_reason,
        c.token_expires_at,
        c.last_verified_at,
        c.connected_at,
        c.disconnected_at,
        c.created_at,
        c.updated_at,
        cred.encrypted_access_token,
        cred.token_iv,
        cred.token_auth_tag,
        cred.key_version,
        cred.granted_scopes,
        cred.token_expires_at AS cred_token_expires_at
      FROM whatsapp_connections c
      JOIN whatsapp_connection_credentials cred
        ON cred.connection_id = c.id
       AND cred.user_id = c.user_id
      WHERE c.id = $1
        AND c.user_id = $2
        AND c.disconnected_at IS NULL
      LIMIT 1
      `,
      [connectionId, userId],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      connection: mapConnectionRow(row),
      credentials: {
        ciphertextBase64: row.encrypted_access_token,
        ivBase64: row.token_iv,
        authTagBase64: row.token_auth_tag,
        keyVersion: row.key_version,
        grantedScopes: row.granted_scopes ?? [],
        tokenExpiresAt: row.cred_token_expires_at,
      },
    };
  }

  async findActiveConnectionOwnerByPhoneNumberId(
    phoneNumberId: string,
  ): Promise<{ id: string; userId: string } | null> {
    const result = await queryDb<{ id: string; user_id: string }>(
      `
      SELECT id, user_id
      FROM whatsapp_connections
      WHERE phone_number_id = $1
        AND disconnected_at IS NULL
      LIMIT 1
      `,
      [phoneNumberId],
    );
    const row = result.rows[0];
    return row ? { id: row.id, userId: row.user_id } : null;
  }

  async persistVerifiedConnection(
    input: PersistVerifiedConnectionInput,
  ): Promise<PersistVerifiedWhatsAppConnectionResult> {
    try {
      return await withTransaction(async (client) => {
        const wabaResult = await client.query<{ id: string }>(
          `
          INSERT INTO whatsapp_business_accounts (
            user_id,
            waba_id,
            business_id,
            business_name,
            verification_status,
            account_review_status
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (user_id, waba_id) DO UPDATE SET
            business_id = COALESCE(EXCLUDED.business_id, whatsapp_business_accounts.business_id),
            business_name = EXCLUDED.business_name,
            verification_status = EXCLUDED.verification_status,
            account_review_status = EXCLUDED.account_review_status
          RETURNING id
          `,
          [
            input.userId,
            input.wabaId,
            input.metaBusinessId,
            input.businessName,
            input.wabaVerificationStatus,
            input.accountReviewStatus,
          ],
        );

        const wabaAccountId = wabaResult.rows[0]!.id;

        const connResult = await client.query<ConnectionRow>(
          `
          INSERT INTO whatsapp_connections (
            id,
            user_id,
            waba_account_id,
            meta_business_id,
            waba_id,
            phone_number_id,
            display_phone_number,
            verified_name,
            business_display_name,
            code_verification_status,
            quality_rating,
            connection_status,
            status_reason,
            token_expires_at,
            last_verified_at,
            connected_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'CONNECTED', NULL, $12, NOW(), NOW())
          RETURNING ${CONNECTION_SELECT_COLUMNS}
          `,
          [
            input.connectionId,
            input.userId,
            wabaAccountId,
            input.metaBusinessId,
            input.wabaId,
            input.phoneNumberId,
            input.displayPhoneNumber,
            input.verifiedName,
            input.businessDisplayName,
            input.codeVerificationStatus,
            input.qualityRating,
            input.tokenExpiresAt,
          ],
        );

        await client.query(
          `
          INSERT INTO whatsapp_connection_credentials (
            connection_id,
            user_id,
            encrypted_access_token,
            token_iv,
            token_auth_tag,
            key_version,
            granted_scopes,
            token_expires_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8)
          `,
          [
            input.connectionId,
            input.userId,
            input.encryptedToken.ciphertextBase64,
            input.encryptedToken.ivBase64,
            input.encryptedToken.authTagBase64,
            input.encryptedToken.keyVersion,
            input.grantedScopes,
            input.tokenExpiresAt,
          ],
        );

        for (const audit of input.auditEvents) {
          await insertAuditRow(client, audit);
        }

        return {
          status: 'CREATED',
          connection: mapConnectionRow(connResult.rows[0]!),
        };
      });
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string };
      if (pgError?.code === '23505') {
        if (pgError.constraint === 'idx_wa_connections_active_phone_unique') {
          return { status: 'DUPLICATE_PHONE_NUMBER' };
        }
        if (pgError.constraint === 'idx_wa_connections_active_user_unique') {
          return { status: 'DUPLICATE_USER_CONNECTION' };
        }
        return { status: 'DUPLICATE_PHONE_NUMBER' };
      }
      throw error;
    }
  }

  async updateRefreshedConnection(
    input: UpdateRefreshedConnectionInput,
  ): Promise<WhatsAppConnectionRecord | null> {
    return withTransaction(async (client) => {
      const updated = await client.query<ConnectionRow>(
        `
        UPDATE whatsapp_connections
        SET connection_status = $3,
            status_reason = $4,
            verified_name = $5,
            business_display_name = $6,
            code_verification_status = $7,
            quality_rating = $8,
            token_expires_at = $9,
            last_verified_at = $10
        WHERE id = $1
          AND user_id = $2
          AND disconnected_at IS NULL
        RETURNING ${CONNECTION_SELECT_COLUMNS}
        `,
        [
          input.connectionId,
          input.userId,
          input.connectionStatus,
          input.statusReason,
          input.verifiedName,
          input.businessDisplayName,
          input.codeVerificationStatus,
          input.qualityRating,
          input.tokenExpiresAt,
          input.lastVerifiedAt,
        ],
      );

      const row = updated.rows[0];
      if (!row) {
        return null;
      }

      if (input.rotatedToken) {
        await client.query(
          `
          UPDATE whatsapp_connection_credentials
          SET encrypted_access_token = $3,
              token_iv = $4,
              token_auth_tag = $5,
              key_version = $6
          WHERE connection_id = $1 AND user_id = $2
          `,
          [
            input.connectionId,
            input.userId,
            input.rotatedToken.ciphertextBase64,
            input.rotatedToken.ivBase64,
            input.rotatedToken.authTagBase64,
            input.rotatedToken.keyVersion,
          ],
        );
      }

      if (input.auditLog) {
        await insertAuditRow(client, input.auditLog);
      }

      return mapConnectionRow(row);
    });
  }

  async disconnectConnectionForOwner(
    connectionId: string,
    userId: string,
    auditLog: AuditLogInput,
  ): Promise<WhatsAppConnectionRecord | null> {
    return withTransaction(async (client) => {
      const result = await client.query<ConnectionRow>(
        `
        UPDATE whatsapp_connections
        SET connection_status = 'DISCONNECTED',
            status_reason = 'Disconnected by account owner',
            disconnected_at = NOW()
        WHERE id = $1
          AND user_id = $2
          AND disconnected_at IS NULL
        RETURNING ${CONNECTION_SELECT_COLUMNS}
        `,
        [connectionId, userId],
      );

      const row = result.rows[0];
      if (!row) {
        return null;
      }

      // Immediately purge encrypted credential material upon disconnect
      await client.query(
        `
        DELETE FROM whatsapp_connection_credentials
        WHERE connection_id = $1 AND user_id = $2
        `,
        [connectionId, userId],
      );

      await insertAuditRow(client, auditLog);
      return mapConnectionRow(row);
    });
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    await queryDb(
      `
      INSERT INTO admin_audit_logs (
        actor_user_id,
        target_user_id,
        action,
        entity_type,
        entity_id,
        metadata,
        ip_address,
        user_agent,
        request_id
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::inet, $8, $9)
      `,
      [
        input.actorUserId ?? null,
        input.targetUserId ?? null,
        input.action,
        input.entityType,
        input.entityId ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.requestId ?? null,
      ],
    );
  }
}

export const defaultWhatsAppRepository = new PgWhatsAppRepository();
