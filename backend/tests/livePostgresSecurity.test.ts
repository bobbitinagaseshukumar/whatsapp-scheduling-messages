import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { buildPgPoolSslConfig } from '../src/database/pgPool';

dns.setDefaultResultOrder('ipv4first');

const hasLiveDb = Boolean(env.DATABASE_URL);

async function withDnsRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < 10; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (!/EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|timeout/i.test(msg) || i === 9) {
        throw error;
      }
      await new Promise((r) => setTimeout(r, Math.min(2000, 300 * (i + 1))));
    }
  }
  throw lastError;
}

describe.skipIf(!hasLiveDb)(
  'Live Supabase Postgres 0012-0013 Retention, Triggers & FORCE RLS',
  () => {
    let pool: Pool;

    beforeAll(() => {
      pool = new Pool({
        connectionString: env.DATABASE_URL!,
        ssl: buildPgPoolSslConfig(env.DATABASE_URL!, env.NODE_ENV, env.DATABASE_SSL_CA),
        max: 2,
        connectionTimeoutMillis: 20_000,
      });
    });

    afterAll(async () => {
      if (pool) {
        await pool.end();
      }
    });

    it('enforces FORCE RLS tenant isolation, blocks physical DELETE on permanent history tables, and validates 0013 archiving protections inside rolled-back tx', async () => {
      const client: PoolClient = await withDnsRetry(() => pool.connect());
      const userA = crypto.randomUUID();
      const userB = crypto.randomUUID();
      const wabaA = crypto.randomUUID();
      const connA = crypto.randomUUID();
      const contactA = crypto.randomUUID();
      const campaignA = crypto.randomUUID();
      const msgA = crypto.randomUUID();
      const historyA = crypto.randomUUID();

      try {
        await client.query('BEGIN');

        // Apply 0013 ephemerally inside the rolled-back tx if not yet applied in live DB
        const migCheck = await client.query<{ exists: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_users_no_delete') AS exists`,
        );
        if (!migCheck.rows[0]?.exists) {
          const sql0013 = fs.readFileSync(
            path.resolve(
              process.cwd(),
              '..',
              'database',
              'migrations',
              '0013_reversible_archiving_and_status_history_protection.sql',
            ),
            'utf8',
          );
          await client.query(sql0013);
        }

        // Apply 0014 ephemerally inside the rolled-back tx if not yet applied in live DB
        const mig0014Check = await client.query<{ exists: boolean }>(
          `SELECT (to_regclass('public.api_rate_limit_buckets') IS NOT NULL) AS exists`,
        );
        if (!mig0014Check.rows[0]?.exists) {
          const sql0014 = fs.readFileSync(
            path.resolve(
              process.cwd(),
              '..',
              'database',
              'migrations',
              '0014_production_security_rate_limits_and_outbox.sql',
            ),
            'utf8',
          );
          await client.query(sql0014);
        }

        // Verify atomic rate-limit upsert and replay-resistant webhook deduplication inside tx
        const bucketKey = `rls-rate-${userA}`;
        const rl1 = await client.query<{ request_count: number }>(
          `INSERT INTO api_rate_limit_buckets (bucket_key, scope, window_start, request_count, expires_at)
           VALUES ($1, 'auth', NOW(), 1, NOW() + INTERVAL '15 minutes')
           ON CONFLICT (bucket_key) DO UPDATE
             SET request_count = api_rate_limit_buckets.request_count + 1
           RETURNING request_count`,
          [bucketKey],
        );
        const rl2 = await client.query<{ request_count: number }>(
          `INSERT INTO api_rate_limit_buckets (bucket_key, scope, window_start, request_count, expires_at)
           VALUES ($1, 'auth', NOW(), 1, NOW() + INTERVAL '15 minutes')
           ON CONFLICT (bucket_key) DO UPDATE
             SET request_count = api_rate_limit_buckets.request_count + 1
           RETURNING request_count`,
          [bucketKey],
        );
        expect(rl1.rows[0]?.request_count).toBe(1);
        expect(rl2.rows[0]?.request_count).toBe(2);

        const replayEventKey = `brevo-ev-${userA}`;
        const wh1 = await client.query(
          `INSERT INTO processed_webhook_events (provider, event_key, provider_message_id, event_status)
           VALUES ('BREVO', $1, '<msg-live-tx@brevo>', 'delivered')
           ON CONFLICT (provider, event_key) DO NOTHING`,
          [replayEventKey],
        );
        const wh2 = await client.query(
          `INSERT INTO processed_webhook_events (provider, event_key, provider_message_id, event_status)
           VALUES ('BREVO', $1, '<msg-live-tx@brevo>', 'delivered')
           ON CONFLICT (provider, event_key) DO NOTHING`,
          [replayEventKey],
        );
        expect(wh1.rowCount).toBe(1);
        expect(wh2.rowCount).toBe(0);

        // Seed ephemeral tenant A + B inside rolled-back transaction
        await client.query(
          `INSERT INTO users (id, email, password_hash, auth_provider, account_status, email_verified, email_verified_at)
         VALUES ($1, $2, 'rls-test-hash-a', 'LOCAL', 'APPROVED', TRUE, NOW()), ($3, $4, 'rls-test-hash-b', 'LOCAL', 'APPROVED', TRUE, NOW())`,
          [
            userA,
            `rls-a-${userA.slice(0, 8)}@test.local`,
            userB,
            `rls-b-${userB.slice(0, 8)}@test.local`,
          ],
        );
        await client.query(
          `INSERT INTO user_profiles (user_id, full_name, terms_accepted_at)
         VALUES ($1, 'Tenant A Test', NOW()), ($2, 'Tenant B Test', NOW())`,
          [userA, userB],
        );
        await client.query(
          `INSERT INTO approval_requests (id, user_id, status) VALUES ($1, $2, 'APPROVED')`,
          [crypto.randomUUID(), userA],
        );
        await client.query(
          `INSERT INTO whatsapp_business_accounts (id, user_id, waba_id, business_name)
         VALUES ($1, $2, $3, 'Test WABA')`,
          [wabaA, userA, `waba_${userA.slice(0, 8)}`],
        );
        await client.query(
          `INSERT INTO whatsapp_connections (
           id, user_id, waba_account_id, waba_id, phone_number_id,
           display_phone_number, verified_name, business_display_name, connection_status
         ) VALUES ($1, $2, $3, $4, $5, '+14155550101', 'Test Biz', 'Test Biz', 'CONNECTED')`,
          [connA, userA, wabaA, `waba_${userA.slice(0, 8)}`, `pn_${userA.slice(0, 8)}`],
        );
        await client.query(
          `INSERT INTO whatsapp_connection_credentials (
           connection_id, user_id, encrypted_access_token, token_iv, token_auth_tag, key_version, granted_scopes
         ) VALUES ($1, $2, 'cipher', 'iv', 'tag', 'v1', ARRAY['whatsapp_business_messaging']::text[])`,
          [connA, userA],
        );
        await client.query(
          `INSERT INTO contacts (id, user_id, full_name, country_code, phone_number, phone_e164)
         VALUES ($1, $2, 'Contact A', '+1', '4155550102', '+14155550102')`,
          [contactA, userA],
        );
        await client.query(`INSERT INTO message_campaigns (id, user_id) VALUES ($1, $2)`, [
          campaignA,
          userA,
        ]);
        await client.query(
          `INSERT INTO scheduled_messages (
           id, user_id, campaign_id, whatsapp_connection_id, contact_id,
           recipient_name, recipient_phone_e164, consent_verified_at,
           message_type, rendered_body, idempotency_key, scheduled_for_utc, status
         ) VALUES ($1, $2, $3, $4, $5, 'Contact A', '+14155550102', NOW(), 'SESSION_TEXT', 'Hello live test', $6, NOW(), 'SENT')`,
          [msgA, userA, campaignA, connA, contactA, `idem_${msgA}`],
        );
        await client.query(
          `INSERT INTO message_delivery_attempts (
           id, user_id, scheduled_message_id, attempt_number, worker_id, idempotency_key, outcome
         ) VALUES ($1, $2, $3, 1, 'live-rls-test', $4, 'ACCEPTED_BY_META')`,
          [crypto.randomUUID(), userA, msgA, `att_${msgA}`],
        );
        await client.query(
          `INSERT INTO message_status_history (
           id, user_id, scheduled_message_id, previous_status, new_status, change_source
         ) VALUES ($1, $2, $3, 'SCHEDULED', 'SENT', 'SCHEDULED')`,
          [historyA, userA, msgA],
        );
        await client.query(
          `INSERT INTO in_app_notifications (user_id, category, title, message)
         VALUES ($1, 'MESSAGE_SENT', 'Sent', 'Live notification test')`,
          [userA],
        );
        await client.query(
          `INSERT INTO profile_change_otps (user_id, change_type, otp_hash, expires_at)
         VALUES ($1, 'FULL_NAME_CHANGE', 'hashed-secret', NOW() + interval '10 minutes')`,
          [userA],
        );

        // 1. Immutability triggers must block DELETE on permanent history tables even as table owner
        await client.query('SAVEPOINT sp_del_msg');
        await expect(
          client.query(`DELETE FROM scheduled_messages WHERE id = $1`, [msgA]),
        ).rejects.toThrow(/cannot be deleted/i);
        await client.query('ROLLBACK TO SAVEPOINT sp_del_msg');

        await client.query('SAVEPOINT sp_del_attempt');
        await expect(
          client.query(`DELETE FROM message_delivery_attempts WHERE scheduled_message_id = $1`, [
            msgA,
          ]),
        ).rejects.toThrow(/cannot be deleted/i);
        await client.query('ROLLBACK TO SAVEPOINT sp_del_attempt');

        await client.query('SAVEPOINT sp_del_approval');
        await expect(
          client.query(`DELETE FROM approval_requests WHERE user_id = $1`, [userA]),
        ).rejects.toThrow(/cannot be deleted/i);
        await client.query('ROLLBACK TO SAVEPOINT sp_del_approval');

        // 0013 trigger protections on retained entities (users, contacts, WABA, connections, campaigns)
        for (const [sp, sql, params] of [
          ['sp_del_contact', `DELETE FROM contacts WHERE id = $1`, [contactA]],
          ['sp_del_campaign', `DELETE FROM message_campaigns WHERE id = $1`, [campaignA]],
          ['sp_del_conn', `DELETE FROM whatsapp_connections WHERE id = $1`, [connA]],
          ['sp_del_waba', `DELETE FROM whatsapp_business_accounts WHERE id = $1`, [wabaA]],
          ['sp_del_user', `DELETE FROM users WHERE id = $1`, [userA]],
        ] as const) {
          await client.query(`SAVEPOINT ${sp}`);
          await expect(client.query(sql, [...params])).rejects.toThrow(/cannot be deleted/i);
          await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        }

        // 0013 message_status_history sync trigger + extended change_source check constraint
        const syncHistoryRes = await client.query<{
          provider_message_id: string | null;
          meta_message_id: string | null;
          event_source: string | null;
        }>(
          `INSERT INTO message_status_history (
           id, user_id, scheduled_message_id, previous_status, new_status, change_source, meta_message_id
         ) VALUES ($1, $2, $3, 'FAILED', 'SCHEDULED', 'ADMIN_RESTORE', 'wamid.sync.0013')
         RETURNING provider_message_id, meta_message_id, event_source`,
          [crypto.randomUUID(), userA, msgA],
        );
        expect(syncHistoryRes.rows[0]).toEqual({
          provider_message_id: 'wamid.sync.0013',
          meta_message_id: 'wamid.sync.0013',
          event_source: 'ADMIN_RESTORE',
        });

        // 0013 scheduler_internal archived-message & archived-contact guards
        const campaignDue = crypto.randomUUID();
        const campaignArchived = crypto.randomUUID();
        await client.query(
          `INSERT INTO message_campaigns (id, user_id) VALUES ($1, $3), ($2, $3)`,
          [campaignDue, campaignArchived, userA],
        );
        const dueMsgId = crypto.randomUUID();
        const archivedDueMsgId = crypto.randomUUID();
        await client.query(
          `INSERT INTO scheduled_messages (
           id, user_id, campaign_id, whatsapp_connection_id, contact_id,
           recipient_name, recipient_phone_e164, consent_verified_at,
           message_type, rendered_body, idempotency_key, scheduled_for_utc, status, archived_at
         ) VALUES
           ($1, $2, $8, $3, $4, 'Contact A', '+14155550102', NOW(), 'SESSION_TEXT', 'Due check', $5, NOW() - interval '1 minute', 'SCHEDULED', NULL),
           ($6, $2, $9, $3, $4, 'Contact A', '+14155550102', NOW(), 'SESSION_TEXT', 'Archived due', $7, NOW() - interval '1 minute', 'SCHEDULED', NOW())`,
          [
            dueMsgId,
            userA,
            connA,
            contactA,
            `idem_${dueMsgId}`,
            archivedDueMsgId,
            `idem_${archivedDueMsgId}`,
            campaignDue,
            campaignArchived,
          ],
        );
        // Claim due jobs while contact is active -> must claim dueMsgId and exclude archivedDueMsgId
        const claimedRows = await client.query<{ scheduled_message_id: string }>(
          `SELECT scheduled_message_id FROM scheduler_internal.claim_due_jobs('worker-0013-test', 50)`,
        );
        const claimedIds = claimedRows.rows.map((r) => r.scheduled_message_id);
        expect(claimedIds).toContain(dueMsgId);
        expect(claimedIds).not.toContain(archivedDueMsgId);

        // Archive the contact after claim -> begin_job_execution must return BLOCKED_PRECHECK + CONTACT_INACTIVE
        await client.query(
          `UPDATE contacts SET is_active = FALSE, archived_at = NOW(), archived_by = $2, archive_reason = 'Test archive' WHERE id = $1`,
          [contactA, userA],
        );
        const beginRes = await client.query<{
          action: string;
          status: string;
          block_code: string | null;
        }>(
          `SELECT action, status, block_code FROM scheduler_internal.begin_job_execution($1, 'worker-0013-test')`,
          [dueMsgId],
        );
        expect(beginRes.rows[0]?.action).toBe('BLOCKED_PRECHECK');
        expect(beginRes.rows[0]?.status).toBe('FAILED');
        expect(beginRes.rows[0]?.block_code).toBe('CONTACT_INACTIVE');

        await client.query('SAVEPOINT sp_mut_history');
        await expect(
          client.query(`UPDATE message_status_history SET new_status = 'FAILED' WHERE id = $1`, [
            historyA,
          ]),
        ).rejects.toThrow(/immutable and append-only/i);
        await client.query('ROLLBACK TO SAVEPOINT sp_mut_history');

        // 2. Check PostgREST / client RLS isolation under Supabase 'authenticated' role
        const roleCheck = await client.query<{ exists: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AS exists`,
        );
        if (roleCheck.rows[0]?.exists) {
          // First confirm sensitive OTP table cannot be read by authenticated client role at all
          await client.query('SAVEPOINT sp_priv_check');
          await client.query(`SET LOCAL ROLE authenticated`);
          await expect(
            client.query(`SELECT id FROM profile_change_otps WHERE user_id = $1`, [userA]),
          ).rejects.toThrow(/permission denied/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_priv_check');

          // Grant transactional SELECT (reverted on final ROLLBACK) so Postgres evaluates FORCE RLS policies directly
          await client.query('SAVEPOINT sp_rls');
          await client.query(`
          GRANT USAGE ON SCHEMA public TO authenticated;
          GRANT SELECT ON scheduled_messages, in_app_notifications, message_status_history, profile_change_otps, api_rate_limit_buckets, processed_webhook_events, email_outbox_jobs TO authenticated;
        `);
          await client.query(`SET LOCAL ROLE authenticated`);

          // Act as Tenant A: sees own rows, 0 rows on USING(FALSE) tables
          await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [userA]);
          const tenantAMsgs = await client.query(
            `SELECT id FROM scheduled_messages WHERE id = $1`,
            [msgA],
          );
          const tenantANotifs = await client.query(
            `SELECT id FROM in_app_notifications WHERE user_id = $1`,
            [userA],
          );
          const tenantAHist = await client.query(
            `SELECT id FROM message_status_history WHERE scheduled_message_id = $1`,
            [msgA],
          );
          const tenantAOtps = await client.query(
            `SELECT id FROM profile_change_otps WHERE user_id = $1`,
            [userA],
          );
          const tenantARateBuckets = await client.query(
            `SELECT bucket_key FROM api_rate_limit_buckets WHERE bucket_key = $1`,
            [bucketKey],
          );
          const tenantAWebhookEvents = await client.query(
            `SELECT event_key FROM processed_webhook_events WHERE event_key = $1`,
            [replayEventKey],
          );
          expect(tenantAMsgs.rows).toHaveLength(1);
          expect(tenantANotifs.rows).toHaveLength(1);
          expect(tenantAHist.rows).toHaveLength(2);
          expect(tenantAOtps.rows).toHaveLength(0);
          expect(tenantARateBuckets.rows).toHaveLength(0);
          expect(tenantAWebhookEvents.rows).toHaveLength(0);

          // Switch to Tenant B: Tenant B cannot read any of Tenant A's rows
          await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [userB]);
          const tenantBReadA = await client.query(
            `SELECT id FROM scheduled_messages WHERE id = $1`,
            [msgA],
          );
          const tenantBReadANotifs = await client.query(
            `SELECT id FROM in_app_notifications WHERE user_id = $1`,
            [userA],
          );
          const tenantBReadAHist = await client.query(
            `SELECT id FROM message_status_history WHERE scheduled_message_id = $1`,
            [msgA],
          );
          expect(tenantBReadA.rows).toHaveLength(0);
          expect(tenantBReadANotifs.rows).toHaveLength(0);
          expect(tenantBReadAHist.rows).toHaveLength(0);

          await client.query('ROLLBACK TO SAVEPOINT sp_rls');
        }
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release();
      }
    }, 60_000);
  },
);
