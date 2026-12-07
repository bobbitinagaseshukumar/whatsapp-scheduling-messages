import postgres from 'npm:postgres@3.4.5';
import {
  createEdgeDispatchHandler,
  type BeginJobExecutionRow,
  type ClaimedJobItem,
  type FinalizeJobExecutionInput,
  type FinalizeJobExecutionResult,
  type SchedulerDbClient,
} from '../_shared/messaging/edgeDispatcher.ts';

function readRequiredEnv(name: string): string | undefined {
  const val = Deno.env.get(name)?.trim();
  return val && val.length > 0 ? val : undefined;
}

function createSupavisorSchedulerDbClient(databaseUrl: string): SchedulerDbClient & {
  close: () => Promise<void>;
} {
  // Use Supavisor transaction pooling compatibility (`prepare: false`) and single pooled connection per invoke
  const sql = postgres(databaseUrl, {
    prepare: false,
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
    ssl: 'require',
  });

  return {
    async releaseStaleLocks(): Promise<number> {
      const rows = await sql<{ released: number }[]>`
        SELECT scheduler_internal.release_stale_locks() AS released
      `;
      return Number(rows[0]?.released ?? 0);
    },

    async claimDueJobs(workerId: string, limit: number): Promise<ClaimedJobItem[]> {
      const rows = await sql<
        Array<{
          scheduled_message_id: string;
          user_id: string;
          idempotency_key: string;
          scheduled_for_utc: string | Date;
        }>
      >`
        SELECT scheduled_message_id, user_id, idempotency_key, scheduled_for_utc
        FROM scheduler_internal.claim_due_jobs(${workerId}, ${limit})
      `;

      return rows.map((r) => ({
        scheduledMessageId: r.scheduled_message_id,
        userId: r.user_id,
        idempotencyKey: r.idempotency_key,
        scheduledForUtc:
          r.scheduled_for_utc instanceof Date
            ? r.scheduled_for_utc.toISOString()
            : String(r.scheduled_for_utc),
      }));
    },

    async beginJobExecution(
      scheduledMessageId: string,
      workerId: string,
    ): Promise<BeginJobExecutionRow | null> {
      const rows = await sql<
        Array<{
          action: BeginJobExecutionRow['action'];
          scheduled_message_id: string;
          user_id: string | null;
          campaign_id: string | null;
          whatsapp_connection_id: string | null;
          message_type: BeginJobExecutionRow['messageType'];
          status: string | null;
          recipient_phone_e164: string | null;
          rendered_body: string | null;
          template_name: string | null;
          template_language: string | null;
          template_variables_json: unknown;
          idempotency_key: string | null;
          retry_count: number | null;
          max_retries: number | null;
          meta_message_id: string | null;
          user_account_status: string | null;
          user_deleted_at: string | Date | null;
          connection_status: string | null;
          connection_disconnected_at: string | Date | null;
          phone_number_id: string | null;
          encrypted_access_token: string | null;
          token_iv: string | null;
          token_auth_tag: string | null;
          key_version: string | null;
          contact_exists: boolean | null;
          contact_is_active: boolean | null;
          contact_validation_status: string | null;
          contact_consent_status: string | null;
          contact_last_inbound_at: string | Date | null;
          template_status: string | null;
          block_code: string | null;
          block_reason: string | null;
        }>
      >`
        SELECT *
        FROM scheduler_internal.begin_job_execution(${scheduledMessageId}::uuid, ${workerId})
      `;

      const row = rows[0];
      if (!row) return null;

      return {
        action: row.action,
        scheduledMessageId: row.scheduled_message_id,
        userId: row.user_id,
        campaignId: row.campaign_id,
        whatsappConnectionId: row.whatsapp_connection_id,
        messageType: row.message_type,
        status: row.status,
        recipientPhoneE164: row.recipient_phone_e164,
        renderedBody: row.rendered_body,
        templateName: row.template_name,
        templateLanguage: row.template_language,
        templateVariables: Array.isArray(row.template_variables_json)
          ? row.template_variables_json.map((v) => String(v ?? ''))
          : [],
        idempotencyKey: row.idempotency_key,
        retryCount: row.retry_count,
        maxRetries: row.max_retries,
        metaMessageId: row.meta_message_id,
        userAccountStatus: row.user_account_status,
        userDeletedAt: row.user_deleted_at,
        connectionStatus: row.connection_status,
        connectionDisconnectedAt: row.connection_disconnected_at,
        phoneNumberId: row.phone_number_id,
        encryptedAccessToken: row.encrypted_access_token,
        tokenIv: row.token_iv,
        tokenAuthTag: row.token_auth_tag,
        keyVersion: row.key_version,
        contactExists: row.contact_exists,
        contactIsActive: row.contact_is_active,
        contactValidationStatus: row.contact_validation_status,
        contactConsentStatus: row.contact_consent_status,
        contactLastInboundAt: row.contact_last_inbound_at,
        templateStatus: row.template_status,
        blockCode: row.block_code,
        blockReason: row.block_reason,
      };
    },

    async finalizeJobExecution(
      input: FinalizeJobExecutionInput,
    ): Promise<FinalizeJobExecutionResult> {
      const rows = await sql<
        Array<{
          scheduled_message_id: string;
          status: string;
          meta_message_id: string | null;
          retry_count: number;
          next_retry_at: string | Date | null;
          failure_code: string | null;
          failure_reason: string | null;
        }>
      >`
        SELECT *
        FROM scheduler_internal.finalize_job_execution(
          ${input.scheduledMessageId}::uuid,
          ${input.workerId}::text,
          ${input.outcome}::text,
          ${input.httpStatus ?? null}::integer,
          ${input.metaMessageId ?? null}::varchar(128),
          ${input.errorCode ?? null}::varchar(64),
          ${input.errorMessage ?? null}::text,
          ${input.nextRetryAtIso ?? null}::timestamptz,
          ${input.rawResponseSanitized ? JSON.stringify(input.rawResponseSanitized) : null}::jsonb
        )
      `;
      const row = rows[0]!;
      return {
        scheduledMessageId: row.scheduled_message_id,
        status: row.status,
        metaMessageId: row.meta_message_id,
        retryCount: Number(row.retry_count ?? 0),
        nextRetryAt:
          row.next_retry_at instanceof Date
            ? row.next_retry_at.toISOString()
            : row.next_retry_at
              ? String(row.next_retry_at)
              : null,
        failureCode: row.failure_code,
        failureReason: row.failure_reason,
      };
    },

    async close(): Promise<void> {
      await sql.end({ timeout: 2 });
    },
  };
}

const seenNonces = new Map<string, number>();

const handler = createEdgeDispatchHandler({
  createDbClient: async () => {
    const dbUrl = readRequiredEnv('SCHEDULER_DB_URL');
    if (!dbUrl) {
      throw new Error('SCHEDULER_DB_URL secret is missing.');
    }
    return createSupavisorSchedulerDbClient(dbUrl);
  },
  cronDispatchSecret: readRequiredEnv('CRON_DISPATCH_SECRET'),
  encryptionKey: readRequiredEnv('WHATSAPP_TOKEN_ENCRYPTION_KEY'),
  encryptionKeyVersion: readRequiredEnv('WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION') ?? 'v1',
  previousEncryptionKeys: readRequiredEnv('WHATSAPP_TOKEN_PREVIOUS_KEYS'),
  metaAppSecret: readRequiredEnv('META_APP_SECRET'),
  metaGraphApiVersion: readRequiredEnv('META_GRAPH_API_VERSION') ?? 'v22.0',
  defaultBatchLimit: 10,
  workerIdPrefix: 'supabase-edge',
  seenNonces,
});

Deno.serve(handler);
