import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { queryDb, queryDbAsUser, withTransaction, withUserTransaction } from '../database/pgPool';
import type { AccountStatus } from '../types/accountStatus';
import type { AuditLogInput } from './auth.repository';
import type { PaginatedResult } from './base.repository';
import type { ContactConsentStatus, ContactValidationStatus } from './contacts.repository';
import type { WhatsAppConnectionStatus } from './whatsapp.repository';

export type MessageType = 'TEMPLATE' | 'SESSION_TEXT';
export type ScheduleMode = 'DRAFT' | 'NOW' | 'LATER';
export type CampaignStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'PROCESSING'
  | 'PARTIALLY_COMPLETED'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'CANCELLED';

export type ScheduledMessageStatus =
  'DRAFT' | 'SCHEDULED' | 'PROCESSING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'CANCELLED';

export type MessageListView = 'SCHEDULED' | 'DRAFTS' | 'SENT' | 'FAILED' | 'ALL';

export interface MessageTemplateRecord {
  id: string;
  userId: string;
  wabaAccountId: string;
  metaTemplateId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components: Array<{ type: string; format?: string; text?: string }>;
  lastSyncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ActiveConnectionContext {
  id: string;
  wabaAccountId: string;
  wabaId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  businessDisplayName: string;
  connectionStatus: WhatsAppConnectionStatus;
  tokenExpiresAt: Date | null;
}

export interface EligibilityCandidateContact {
  id: string;
  userId: string;
  fullName: string;
  phoneE164: string;
  validationStatus: ContactValidationStatus;
  validationError: string | null;
  consentStatus: ContactConsentStatus;
  isActive: boolean;
  archivedAt?: Date | null;
  lastInboundMessageAt: Date | null;
  tags: Array<{ id: string; name: string }>;
}

export interface DraftCampaignRecord {
  id: string;
  userId: string;
  whatsappConnectionId: string | null;
  templateId: string | null;
  title: string | null;
  messageType: MessageType;
  messageBody: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string[];
  selectedTagIds: string[];
  targetContactIds: string[];
  scheduleMode: ScheduleMode;
  scheduledForUtc: Date | null;
  timezone: string;
  status: CampaignStatus;
  totalRecipients: number;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ScheduledMessageRecord {
  id: string;
  userId: string;
  campaignId: string;
  campaignTitle: string | null;
  contactId: string | null;
  whatsappConnectionId: string;
  templateId: string | null;
  recipientName: string;
  recipientPhoneE164: string;
  consentVerifiedAt: Date;
  messageType: MessageType;
  renderedBody: string;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string[];
  idempotencyKey: string;
  status: ScheduledMessageStatus;
  scheduledForUtc: Date;
  timezone: string;
  retryCount: number;
  maxRetries: number;
  nextRetryAt: Date | null;
  metaMessageId: string | null;
  failureCode: string | null;
  failureReason: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  readAt: Date | null;
  failedAt: Date | null;
  cancelledAt: Date | null;
  archivedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageSummaryCounts {
  draftsCount: number;
  scheduledCount: number;
  sentCount: number;
  failedCount: number;
}

export interface WorkerExecutionContext {
  message: ScheduledMessageRecord;
  messageArchivedAt?: Date | null;
  userAccountStatus: AccountStatus;
  userDeletedAt: Date | null;
  connectionStatus: WhatsAppConnectionStatus;
  connectionDisconnectedAt: Date | null;
  phoneNumberId: string;
  wabaId: string;
  encryptedAccessToken: string | null;
  tokenIv: string | null;
  tokenAuthTag: string | null;
  keyVersion: string | null;
  contactExists: boolean;
  contactIsActive: boolean | null;
  contactArchivedAt?: Date | null;
  contactValidationStatus: ContactValidationStatus | null;
  contactConsentStatus: ContactConsentStatus | null;
  contactPhoneE164: string | null;
  contactLastInboundAt: Date | null;
  templateStatus: string | null;
}

export interface MessagesRepository {
  getActiveConnectionContext(userId: string): Promise<ActiveConnectionContext | null>;
  listTemplates(userId: string): Promise<MessageTemplateRecord[]>;
  getTemplateById(userId: string, templateId: string): Promise<MessageTemplateRecord | null>;
  upsertSyncedTemplates(
    userId: string,
    wabaAccountId: string,
    templates: Array<{
      metaTemplateId: string;
      name: string;
      language: string;
      category: string;
      status: string;
      components: Array<{ type: string; format?: string; text?: string }>;
    }>,
    auditLog: AuditLogInput,
  ): Promise<MessageTemplateRecord[]>;
  resolveTargetContacts(
    userId: string,
    params: { contactIds: string[]; tagIds: string[]; selectAllEligible: boolean },
  ): Promise<{ contacts: EligibilityCandidateContact[]; missingContactIds: string[] }>;
  upsertDraftCampaign(params: {
    userId: string;
    draftId?: string;
    whatsappConnectionId: string | null;
    templateId: string | null;
    title: string | null;
    messageType: MessageType;
    messageBody: string | null;
    templateName: string | null;
    templateLanguage: string | null;
    templateVariables: string[];
    selectedTagIds: string[];
    targetContactIds: string[];
    scheduleMode: ScheduleMode;
    scheduledForUtc: Date | null;
    timezone: string;
    auditLog: AuditLogInput;
  }): Promise<DraftCampaignRecord>;
  getDraftCampaignById(userId: string, draftId: string): Promise<DraftCampaignRecord | null>;
  archiveDraftCampaign(userId: string, draftId: string, auditLog: AuditLogInput): Promise<boolean>;
  createScheduledCampaignAndMessages(params: {
    userId: string;
    draftId?: string;
    whatsappConnectionId: string;
    templateId: string | null;
    title: string | null;
    messageType: MessageType;
    messageBody: string;
    templateName: string | null;
    templateLanguage: string | null;
    templateVariables: string[];
    selectedTagIds: string[];
    scheduleMode: 'NOW' | 'LATER';
    scheduledForUtc: Date;
    timezone: string;
    recipients: Array<{
      contactId: string;
      fullName: string;
      phoneE164: string;
      consentVerifiedAt: Date;
    }>;
    auditLog: AuditLogInput;
  }): Promise<{ campaign: DraftCampaignRecord; messages: ScheduledMessageRecord[] }>;
  listDrafts(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<DraftCampaignRecord> & { totalPages: number; counts: MessageSummaryCounts }
  >;
  listScheduledMessages(params: {
    userId: string;
    view: MessageListView;
    status?: string;
    search?: string;
    campaignId?: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<ScheduledMessageRecord> & { totalPages: number; counts: MessageSummaryCounts }
  >;
  getScheduledMessageById(
    userId: string,
    messageId: string,
    includeArchived?: boolean,
  ): Promise<ScheduledMessageRecord | null>;
  getDraftCampaignById(
    userId: string,
    draftId: string,
    includeArchived?: boolean,
  ): Promise<DraftCampaignRecord | null>;
  listMessageStatusHistory?(
    userId: string,
    messageId: string,
  ): Promise<
    Array<{
      id: string;
      previousStatus: string | null;
      newStatus: string;
      changeSource: string;
      metaMessageId: string | null;
      failureCode: string | null;
      failureReason: string | null;
      previousBody: string | null;
      newBody: string | null;
      previousScheduledForUtc: Date | null;
      newScheduledForUtc: Date | null;
      createdAt: Date;
    }>
  >;
  listMessageDeliveryAttempts?(
    userId: string,
    messageId: string,
  ): Promise<
    Array<{
      id: string;
      attemptNumber: number;
      workerId: string;
      outcome: string;
      httpStatus: number | null;
      metaMessageId: string | null;
      errorCode: string | null;
      errorMessage: string | null;
      attemptedAt: Date;
    }>
  >;
  archiveScheduledMessage?(
    userId: string,
    messageId: string,
    auditLog: AuditLogInput,
  ): Promise<boolean>;
  restoreUserMessageOrDraft?(
    userId: string,
    id: string,
    auditLog: AuditLogInput,
  ): Promise<'RESTORED_MESSAGE' | 'RESTORED_DRAFT' | 'NOT_FOUND' | 'CONFLICT'>;
  listArchivedMessagesAndDrafts?(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<{
    messages: ScheduledMessageRecord[];
    drafts: DraftCampaignRecord[];
    totalMessagesCount: number;
    totalDraftsCount: number;
  }>;
  updateScheduledMessage(params: {
    userId: string;
    messageId: string;
    renderedBody?: string;
    scheduledForUtc?: Date;
    timezone?: string;
    auditLog: AuditLogInput;
  }): Promise<
    { status: 'UPDATED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  >;
  cancelScheduledMessage(
    userId: string,
    messageId: string,
    auditLog: AuditLogInput,
  ): Promise<
    { status: 'CANCELLED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  >;
  retryFailedMessage(params: {
    userId: string;
    messageId: string;
    newIdempotencyKey: string;
    auditLog: AuditLogInput;
  }): Promise<
    { status: 'REQUEUED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  >;
  claimDueJobsForExecution(workerId: string, limit: number): Promise<ScheduledMessageRecord[]>;
  releaseStaleLocks(): Promise<number>;
  executeJobTransaction<T>(
    scheduledMessageId: string,
    fn: (
      ctx: WorkerExecutionContext,
      helpers: {
        recordAttempt: (attempt: {
          outcome:
            'ACCEPTED_BY_META' | 'FAILED_RETRYABLE' | 'FAILED_PERMANENT' | 'BLOCKED_PRECHECK';
          workerId: string;
          httpStatus?: number | null;
          metaMessageId?: string | null;
          errorCode?: string | null;
          errorMessage?: string | null;
          rawResponseSanitized?: Record<string, unknown> | null;
        }) => Promise<void>;
        updateJobState: (update: {
          status: ScheduledMessageStatus;
          metaMessageId?: string | null;
          retryCount?: number;
          nextRetryAt?: Date | null;
          failureCode?: string | null;
          failureReason?: string | null;
          sentAt?: Date | null;
          failedAt?: Date | null;
        }) => Promise<ScheduledMessageRecord>;
      },
    ) => Promise<T>,
  ): Promise<T | null>;
  applyMetaWebhookStatus(params: {
    metaMessageId: string;
    status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
    eventTimestamp: Date;
    failureCode?: string | null;
    failureReason?: string | null;
  }): Promise<ScheduledMessageRecord | null>;
  recordInboundWhatsAppMessages?(
    events: Array<{
      phoneNumberId: string;
      fromPhoneE164: string;
      metaMessageId: string;
      messageType: string;
      messageBody: string | null;
      receivedAt: Date;
      rawPayloadSanitized: Record<string, unknown>;
    }>,
  ): Promise<{ recordedCount: number; optOutCount: number }>;
  getMessageNotificationContext?(scheduledMessageId: string): Promise<{
    userId: string;
    userEmail: string;
    userFullName: string;
    emailDeliveryNotifications: boolean;
    emailScheduleReminders: boolean;
  } | null>;
}

interface TemplateRow {
  id: string;
  user_id: string;
  waba_account_id: string;
  meta_template_id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components_json: Array<{ type: string; format?: string; text?: string }>;
  last_synced_at: Date;
  created_at: Date;
  updated_at: Date;
}

interface CampaignRow {
  id: string;
  user_id: string;
  whatsapp_connection_id: string | null;
  template_id: string | null;
  title: string | null;
  message_type: MessageType;
  message_body: string | null;
  template_name: string | null;
  template_language: string | null;
  template_variables_json: string[];
  selected_tag_ids: string[];
  target_contact_ids: string[];
  schedule_mode: ScheduleMode;
  scheduled_for_utc: Date | null;
  timezone: string;
  status: CampaignStatus;
  total_recipients: number;
  cancelled_at: Date | null;
  archived_at?: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface ScheduledMessageRow {
  id: string;
  user_id: string;
  campaign_id: string;
  campaign_title?: string | null;
  contact_id: string | null;
  whatsapp_connection_id: string;
  template_id: string | null;
  recipient_name: string;
  recipient_phone_e164: string;
  consent_verified_at: Date;
  message_type: MessageType;
  rendered_body: string;
  template_name: string | null;
  template_language: string | null;
  template_variables_json: string[];
  idempotency_key: string;
  status: ScheduledMessageStatus;
  scheduled_for_utc: Date;
  timezone: string;
  retry_count: number;
  max_retries: number;
  next_retry_at: Date | null;
  meta_message_id: string | null;
  failure_code: string | null;
  failure_reason: string | null;
  sent_at: Date | null;
  delivered_at: Date | null;
  read_at: Date | null;
  failed_at: Date | null;
  cancelled_at: Date | null;
  archived_at?: Date | null;
  created_at: Date;
  updated_at: Date;
}

function mapTemplateRow(row: TemplateRow): MessageTemplateRecord {
  return {
    id: row.id,
    userId: row.user_id,
    wabaAccountId: row.waba_account_id,
    metaTemplateId: row.meta_template_id,
    name: row.name,
    language: row.language,
    category: row.category,
    status: row.status,
    components: Array.isArray(row.components_json) ? row.components_json : [],
    lastSyncedAt: row.last_synced_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCampaignRow(row: CampaignRow): DraftCampaignRecord {
  return {
    id: row.id,
    userId: row.user_id,
    whatsappConnectionId: row.whatsapp_connection_id,
    templateId: row.template_id,
    title: row.title,
    messageType: row.message_type,
    messageBody: row.message_body,
    templateName: row.template_name,
    templateLanguage: row.template_language,
    templateVariables: Array.isArray(row.template_variables_json)
      ? row.template_variables_json
      : [],
    selectedTagIds: Array.isArray(row.selected_tag_ids) ? row.selected_tag_ids : [],
    targetContactIds: Array.isArray(row.target_contact_ids) ? row.target_contact_ids : [],
    scheduleMode: row.schedule_mode,
    scheduledForUtc: row.scheduled_for_utc,
    timezone: row.timezone,
    status: row.status,
    totalRecipients: row.total_recipients,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapScheduledMessageRow(row: ScheduledMessageRow): ScheduledMessageRecord {
  return {
    id: row.id,
    userId: row.user_id,
    campaignId: row.campaign_id,
    campaignTitle: row.campaign_title ?? null,
    contactId: row.contact_id,
    whatsappConnectionId: row.whatsapp_connection_id,
    templateId: row.template_id,
    recipientName: row.recipient_name,
    recipientPhoneE164: row.recipient_phone_e164,
    consentVerifiedAt: row.consent_verified_at,
    messageType: row.message_type,
    renderedBody: row.rendered_body,
    templateName: row.template_name,
    templateLanguage: row.template_language,
    templateVariables: Array.isArray(row.template_variables_json)
      ? row.template_variables_json
      : [],
    idempotencyKey: row.idempotency_key,
    status: row.status,
    scheduledForUtc: row.scheduled_for_utc,
    timezone: row.timezone,
    retryCount: row.retry_count,
    maxRetries: row.max_retries,
    nextRetryAt: row.next_retry_at,
    metaMessageId: row.meta_message_id,
    failureCode: row.failure_code,
    failureReason: row.failure_reason,
    sentAt: row.sent_at,
    deliveredAt: row.delivered_at,
    readAt: row.read_at,
    failedAt: row.failed_at,
    cancelledAt: row.cancelled_at,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function insertAuditRow(client: PoolClient, input: AuditLogInput): Promise<void> {
  await client.query(
    `INSERT INTO admin_audit_logs (
       actor_user_id, target_user_id, action, entity_type, entity_id,
       metadata, ip_address, user_agent, request_id
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::inet, $8, $9)`,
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

async function insertMessageStatusHistory(
  client: PoolClient,
  params: {
    userId: string;
    scheduledMessageId: string;
    previousStatus: string | null;
    newStatus: string;
    changeSource:
      | 'SCHEDULED'
      | 'USER_EDIT'
      | 'USER_CANCEL'
      | 'USER_RETRY'
      | 'USER_ARCHIVE'
      | 'USER_RESTORE'
      | 'WORKER_CLAIM'
      | 'WORKER_SEND'
      | 'META_WEBHOOK'
      | 'SYSTEM_BLOCK'
      | 'ADMIN_ARCHIVE'
      | 'ADMIN_RESTORE';
    actorUserId?: string | null;
    metaMessageId?: string | null;
    eventTimestamp?: Date | null;
    failureCode?: string | null;
    failureReason?: string | null;
    previousBody?: string | null;
    newBody?: string | null;
    previousScheduledForUtc?: Date | null;
    newScheduledForUtc?: Date | null;
    rawMetadata?: Record<string, unknown>;
  },
): Promise<void> {
  const sanitized = JSON.stringify(params.rawMetadata ?? {});
  const ts = params.eventTimestamp ?? new Date();
  await client.query(
    `INSERT INTO message_status_history (
       user_id, scheduled_message_id, previous_status, new_status, change_source, event_source,
       actor_user_id, meta_message_id, provider_message_id, event_timestamp,
       failure_code, failure_reason, previous_body, new_body,
       previous_scheduled_for_utc, new_scheduled_for_utc, raw_metadata, sanitized_event_data
     ) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $15::jsonb)`,
    [
      params.userId,
      params.scheduledMessageId,
      params.previousStatus,
      params.newStatus,
      params.changeSource,
      params.actorUserId ?? null,
      params.metaMessageId ?? null,
      ts,
      params.failureCode ?? null,
      params.failureReason ?? null,
      params.previousBody ?? null,
      params.newBody ?? null,
      params.previousScheduledForUtc ?? null,
      params.newScheduledForUtc ?? null,
      sanitized,
    ],
  );
}

async function recomputeCampaignRollupStatus(
  client: PoolClient,
  campaignId: string,
): Promise<void> {
  const agg = await client.query<{
    total: string;
    scheduled: string;
    processing: string;
    sent: string;
    delivered: string;
    read: string;
    failed: string;
    cancelled: string;
  }>(
    `SELECT
       COUNT(*)::text AS total,
       COUNT(*) FILTER (WHERE status = 'SCHEDULED')::text AS scheduled,
       COUNT(*) FILTER (WHERE status = 'PROCESSING')::text AS processing,
       COUNT(*) FILTER (WHERE status = 'SENT')::text AS sent,
       COUNT(*) FILTER (WHERE status = 'DELIVERED')::text AS delivered,
       COUNT(*) FILTER (WHERE status = 'READ')::text AS read,
       COUNT(*) FILTER (WHERE status = 'FAILED')::text AS failed,
       COUNT(*) FILTER (WHERE status = 'CANCELLED')::text AS cancelled
     FROM scheduled_messages
     WHERE campaign_id = $1`,
    [campaignId],
  );
  const row = agg.rows[0];
  if (!row || Number(row.total) === 0) return;

  const total = Number(row.total);
  const scheduled = Number(row.scheduled);
  const processing = Number(row.processing);
  const sent = Number(row.sent);
  const delivered = Number(row.delivered);
  const read = Number(row.read);
  const failed = Number(row.failed);
  const cancelled = Number(row.cancelled);

  let nextStatus: CampaignStatus = 'PROCESSING';
  if (cancelled === total) nextStatus = 'CANCELLED';
  else if (scheduled === total) nextStatus = 'SCHEDULED';
  else if (processing > 0 || scheduled > 0) nextStatus = 'PROCESSING';
  else if (failed === total) nextStatus = 'FAILED';
  else if (read === total) nextStatus = 'READ';
  else if (delivered + read === total) nextStatus = 'DELIVERED';
  else if (sent + delivered + read === total) nextStatus = 'SENT';
  else nextStatus = 'PARTIALLY_COMPLETED';

  await client.query(
    `UPDATE message_campaigns
     SET status = $2,
         cancelled_at = CASE WHEN $2 = 'CANCELLED' THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END
     WHERE id = $1`,
    [campaignId, nextStatus],
  );
}

async function fetchSummaryCounts(
  client: PoolClient,
  userId: string,
): Promise<MessageSummaryCounts> {
  const [draftRes, msgRes] = await Promise.all([
    client.query<{ drafts_count: string }>(
      `SELECT COUNT(*)::text AS drafts_count
       FROM message_campaigns
       WHERE user_id = $1 AND status = 'DRAFT' AND archived_at IS NULL`,
      [userId],
    ),
    client.query<{ scheduled_count: string; sent_count: string; failed_count: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE sm.status IN ('SCHEDULED', 'PROCESSING'))::text AS scheduled_count,
         COUNT(*) FILTER (WHERE sm.status IN ('SENT', 'DELIVERED', 'READ'))::text AS sent_count,
         COUNT(*) FILTER (WHERE sm.status = 'FAILED')::text AS failed_count
       FROM scheduled_messages sm
       JOIN message_campaigns mc ON mc.id = sm.campaign_id
       WHERE sm.user_id = $1 AND sm.archived_at IS NULL AND mc.archived_at IS NULL`,
      [userId],
    ),
  ]);

  return {
    draftsCount: Number(draftRes.rows[0]?.drafts_count ?? 0),
    scheduledCount: Number(msgRes.rows[0]?.scheduled_count ?? 0),
    sentCount: Number(msgRes.rows[0]?.sent_count ?? 0),
    failedCount: Number(msgRes.rows[0]?.failed_count ?? 0),
  };
}

export class PgMessagesRepository implements MessagesRepository {
  async getActiveConnectionContext(userId: string): Promise<ActiveConnectionContext | null> {
    const res = await queryDbAsUser<{
      id: string;
      waba_account_id: string;
      waba_id: string;
      phone_number_id: string;
      display_phone_number: string;
      business_display_name: string;
      connection_status: WhatsAppConnectionStatus;
      token_expires_at: Date | null;
    }>(
      userId,
      `SELECT id, waba_account_id, waba_id, phone_number_id, display_phone_number,
              business_display_name, connection_status, token_expires_at
       FROM whatsapp_connections
       WHERE user_id = $1 AND disconnected_at IS NULL AND archived_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      wabaAccountId: row.waba_account_id,
      wabaId: row.waba_id,
      phoneNumberId: row.phone_number_id,
      displayPhoneNumber: row.display_phone_number,
      businessDisplayName: row.business_display_name,
      connectionStatus: row.connection_status,
      tokenExpiresAt: row.token_expires_at,
    };
  }

  async listTemplates(userId: string): Promise<MessageTemplateRecord[]> {
    const res = await queryDbAsUser<TemplateRow>(
      userId,
      `SELECT t.*
       FROM whatsapp_message_templates t
       JOIN whatsapp_business_accounts w ON w.id = t.waba_account_id AND w.user_id = t.user_id
       WHERE t.user_id = $1
       ORDER BY CASE WHEN t.status = 'APPROVED' THEN 0 ELSE 1 END, LOWER(t.name) ASC`,
      [userId],
    );
    return res.rows.map(mapTemplateRow);
  }

  async getTemplateById(userId: string, templateId: string): Promise<MessageTemplateRecord | null> {
    const res = await queryDbAsUser<TemplateRow>(
      userId,
      `SELECT * FROM whatsapp_message_templates WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [templateId, userId],
    );
    return res.rows[0] ? mapTemplateRow(res.rows[0]) : null;
  }

  async upsertSyncedTemplates(
    userId: string,
    wabaAccountId: string,
    templates: Array<{
      metaTemplateId: string;
      name: string;
      language: string;
      category: string;
      status: string;
      components: Array<{ type: string; format?: string; text?: string }>;
    }>,
    auditLog: AuditLogInput,
  ): Promise<MessageTemplateRecord[]> {
    return withUserTransaction(userId, async (client) => {
      for (const tpl of templates) {
        const normalizedStatus = [
          'APPROVED',
          'PENDING',
          'REJECTED',
          'PAUSED',
          'DISABLED',
          'IN_APPEAL',
        ].includes(tpl.status)
          ? tpl.status
          : 'PENDING';

        await client.query(
          `INSERT INTO whatsapp_message_templates (
             user_id, waba_account_id, meta_template_id, name, language, category, status, components_json, last_synced_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())
           ON CONFLICT (waba_account_id, meta_template_id)
           DO UPDATE SET
             name = EXCLUDED.name,
             language = EXCLUDED.language,
             category = EXCLUDED.category,
             status = EXCLUDED.status,
             components_json = EXCLUDED.components_json,
             last_synced_at = NOW()`,
          [
            userId,
            wabaAccountId,
            tpl.metaTemplateId,
            tpl.name,
            tpl.language,
            tpl.category,
            normalizedStatus,
            JSON.stringify(tpl.components),
          ],
        );
      }

      await insertAuditRow(client, auditLog);
      const listRes = await client.query<TemplateRow>(
        `SELECT * FROM whatsapp_message_templates WHERE user_id = $1 AND waba_account_id = $2 ORDER BY LOWER(name) ASC`,
        [userId, wabaAccountId],
      );
      return listRes.rows.map(mapTemplateRow);
    });
  }

  async resolveTargetContacts(
    userId: string,
    params: { contactIds: string[]; tagIds: string[]; selectAllEligible: boolean },
  ): Promise<{ contacts: EligibilityCandidateContact[]; missingContactIds: string[] }> {
    return withUserTransaction(userId, async (client) => {
      const uniqueContactIds = Array.from(new Set(params.contactIds));
      const uniqueTagIds = Array.from(new Set(params.tagIds));

      const sqlConditions: string[] = [];
      const values: unknown[] = [userId];
      let idx = 2;

      if (params.selectAllEligible) {
        sqlConditions.push('c.is_active = TRUE AND c.archived_at IS NULL');
      } else {
        const unionBranches: string[] = [];
        if (uniqueContactIds.length > 0) {
          unionBranches.push(`c.id = ANY($${idx}::uuid[])`);
          values.push(uniqueContactIds);
          idx++;
        }
        if (uniqueTagIds.length > 0) {
          unionBranches.push(
            `EXISTS (SELECT 1 FROM contact_tag_assignments ta WHERE ta.contact_id = c.id AND ta.user_id = c.user_id AND ta.tag_id = ANY($${idx}::uuid[]))`,
          );
          values.push(uniqueTagIds);
          idx++;
        }
        if (unionBranches.length === 0) {
          return { contacts: [], missingContactIds: [] };
        }
        sqlConditions.push(`(${unionBranches.join(' OR ')})`);
      }

      const res = await client.query<{
        id: string;
        user_id: string;
        full_name: string;
        phone_e164: string;
        validation_status: ContactValidationStatus;
        validation_error: string | null;
        consent_status: ContactConsentStatus;
        is_active: boolean;
        archived_at: Date | null;
        last_inbound_message_at: Date | null;
        tags_json: Array<{ id: string; name: string }> | null;
      }>(
        `SELECT
           c.id,
           c.user_id,
           c.full_name,
           c.phone_e164,
           c.validation_status,
           c.validation_error,
           c.consent_status,
           c.is_active,
           c.archived_at,
           c.last_inbound_message_at,
           COALESCE(
             (
               SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY LOWER(t.name))
               FROM contact_tag_assignments a
               JOIN contact_tags t ON t.id = a.tag_id AND t.user_id = c.user_id
               WHERE a.contact_id = c.id AND a.user_id = c.user_id
             ),
             '[]'::json
           ) AS tags_json
         FROM contacts c
         WHERE c.user_id = $1 AND ${sqlConditions.join(' AND ')}
         ORDER BY LOWER(c.full_name) ASC`,
        values,
      );

      const foundIds = new Set(res.rows.map((r) => r.id));
      const missingContactIds = uniqueContactIds.filter((cid) => !foundIds.has(cid));

      const contacts: EligibilityCandidateContact[] = res.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        fullName: row.full_name,
        phoneE164: row.phone_e164,
        validationStatus: row.validation_status,
        validationError: row.validation_error,
        consentStatus: row.consent_status,
        isActive: row.is_active && row.archived_at === null,
        archivedAt: row.archived_at,
        lastInboundMessageAt: row.last_inbound_message_at,
        tags: Array.isArray(row.tags_json) ? row.tags_json : [],
      }));

      return { contacts, missingContactIds };
    });
  }

  async upsertDraftCampaign(params: {
    userId: string;
    draftId?: string;
    whatsappConnectionId: string | null;
    templateId: string | null;
    title: string | null;
    messageType: MessageType;
    messageBody: string | null;
    templateName: string | null;
    templateLanguage: string | null;
    templateVariables: string[];
    selectedTagIds: string[];
    targetContactIds: string[];
    scheduleMode: ScheduleMode;
    scheduledForUtc: Date | null;
    timezone: string;
    auditLog: AuditLogInput;
  }): Promise<DraftCampaignRecord> {
    return withUserTransaction(params.userId, async (client) => {
      let row: CampaignRow | undefined;

      if (params.draftId) {
        const updateRes = await client.query<CampaignRow>(
          `UPDATE message_campaigns
           SET whatsapp_connection_id = $3,
               template_id = $4,
               title = $5,
               message_type = $6,
               message_body = $7,
               template_name = $8,
               template_language = $9,
               template_variables_json = $10::jsonb,
               selected_tag_ids = $11::uuid[],
               target_contact_ids = $12::uuid[],
               schedule_mode = $13,
               scheduled_for_utc = $14,
               timezone = $15,
               total_recipients = $16
           WHERE id = $1 AND user_id = $2 AND status = 'DRAFT' AND archived_at IS NULL
           RETURNING *`,
          [
            params.draftId,
            params.userId,
            params.whatsappConnectionId,
            params.templateId,
            params.title,
            params.messageType,
            params.messageBody,
            params.templateName,
            params.templateLanguage,
            JSON.stringify(params.templateVariables),
            params.selectedTagIds,
            params.targetContactIds,
            params.scheduleMode,
            params.scheduledForUtc,
            params.timezone,
            params.targetContactIds.length,
          ],
        );
        row = updateRes.rows[0];
      }

      if (!row) {
        const draftId = params.draftId ?? crypto.randomUUID();
        const insertRes = await client.query<CampaignRow>(
          `INSERT INTO message_campaigns (
             id, user_id, whatsapp_connection_id, template_id, title, message_type, message_body,
             template_name, template_language, template_variables_json, selected_tag_ids,
             target_contact_ids, schedule_mode, scheduled_for_utc, timezone, status, total_recipients
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::uuid[], $12::uuid[], $13, $14, $15, 'DRAFT', $16)
           RETURNING *`,
          [
            draftId,
            params.userId,
            params.whatsappConnectionId,
            params.templateId,
            params.title,
            params.messageType,
            params.messageBody,
            params.templateName,
            params.templateLanguage,
            JSON.stringify(params.templateVariables),
            params.selectedTagIds,
            params.targetContactIds,
            params.scheduleMode,
            params.scheduledForUtc,
            params.timezone,
            params.targetContactIds.length,
          ],
        );
        row = insertRes.rows[0]!;
      }

      await insertAuditRow(client, { ...params.auditLog, entityId: row.id });
      return mapCampaignRow(row);
    });
  }

  async getDraftCampaignById(
    userId: string,
    draftId: string,
    includeArchived = false,
  ): Promise<DraftCampaignRecord | null> {
    const archiveClause = includeArchived ? '' : ' AND archived_at IS NULL';
    const res = await queryDbAsUser<CampaignRow>(
      userId,
      `SELECT * FROM message_campaigns WHERE id = $1 AND user_id = $2${archiveClause} LIMIT 1`,
      [draftId, userId],
    );
    return res.rows[0] ? mapCampaignRow(res.rows[0]) : null;
  }

  async archiveDraftCampaign(
    userId: string,
    draftId: string,
    auditLog: AuditLogInput,
  ): Promise<boolean> {
    return withUserTransaction(userId, async (client) => {
      const archiveRes = await client.query<{ id: string }>(
        `UPDATE message_campaigns
         SET archived_at = NOW(),
             archived_by = $2,
             archive_reason = 'Draft archived by user'
         WHERE id = $1 AND user_id = $2 AND status = 'DRAFT' AND archived_at IS NULL
         RETURNING id`,
        [draftId, userId],
      );
      if ((archiveRes.rowCount ?? 0) === 0) return false;
      await insertAuditRow(client, auditLog);
      return true;
    });
  }

  async archiveScheduledMessage(
    userId: string,
    messageId: string,
    auditLog: AuditLogInput,
  ): Promise<boolean> {
    return withUserTransaction(userId, async (client) => {
      const lockRes = await client.query<ScheduledMessageRow>(
        `SELECT * FROM scheduled_messages WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE`,
        [messageId, userId],
      );
      const existing = lockRes.rows[0];
      if (!existing || existing.status === 'PROCESSING') {
        return false;
      }

      await client.query(
        `UPDATE scheduled_messages
         SET archived_at = NOW(),
             archived_by = $2,
             archive_reason = 'Archived from active user queue'
         WHERE id = $1 AND user_id = $2`,
        [messageId, userId],
      );
      await insertMessageStatusHistory(client, {
        userId,
        scheduledMessageId: messageId,
        previousStatus: existing.status,
        newStatus: existing.status,
        changeSource: 'USER_ARCHIVE',
        actorUserId: userId,
        rawMetadata: { archivedByUser: true },
      });
      await insertAuditRow(client, auditLog);
      return true;
    });
  }

  async restoreUserMessageOrDraft(
    userId: string,
    id: string,
    auditLog: AuditLogInput,
  ): Promise<'RESTORED_MESSAGE' | 'RESTORED_DRAFT' | 'NOT_FOUND' | 'CONFLICT'> {
    return withUserTransaction(userId, async (client) => {
      const msgRes = await client.query<ScheduledMessageRow>(
        `SELECT * FROM scheduled_messages WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [id, userId],
      );
      const msg = msgRes.rows[0];
      if (msg) {
        if (!msg.archived_at) {
          return 'CONFLICT';
        }
        await client.query(
          `UPDATE scheduled_messages
           SET archived_at = NULL, archived_by = NULL, archive_reason = NULL
           WHERE id = $1 AND user_id = $2`,
          [id, userId],
        );
        await client.query(
          `UPDATE message_campaigns
           SET archived_at = NULL, archived_by = NULL, archive_reason = NULL
           WHERE id = $1 AND user_id = $2 AND archived_at IS NOT NULL`,
          [msg.campaign_id, userId],
        );
        await insertMessageStatusHistory(client, {
          userId,
          scheduledMessageId: id,
          previousStatus: msg.status,
          newStatus: msg.status,
          changeSource: 'USER_RESTORE',
          actorUserId: userId,
          rawMetadata: { restoredByUser: true },
        });
        await insertAuditRow(client, { ...auditLog, entityType: 'SCHEDULED_MESSAGE' });
        return 'RESTORED_MESSAGE';
      }

      const campRes = await client.query<CampaignRow>(
        `SELECT * FROM message_campaigns WHERE id = $1 AND user_id = $2 AND status = 'DRAFT' FOR UPDATE`,
        [id, userId],
      );
      const draft = campRes.rows[0];
      if (!draft) return 'NOT_FOUND';
      if (!draft.archived_at) return 'CONFLICT';

      await client.query(
        `UPDATE message_campaigns
         SET archived_at = NULL, archived_by = NULL, archive_reason = NULL
         WHERE id = $1 AND user_id = $2`,
        [id, userId],
      );
      await insertAuditRow(client, { ...auditLog, entityType: 'MESSAGE_CAMPAIGN' });
      return 'RESTORED_DRAFT';
    });
  }

  async listArchivedMessagesAndDrafts(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<{
    messages: ScheduledMessageRecord[];
    drafts: DraftCampaignRecord[];
    totalMessagesCount: number;
    totalDraftsCount: number;
  }> {
    return withUserTransaction(params.userId, async (client) => {
      const msgConditions = [
        'sm.user_id = $1',
        '(sm.archived_at IS NOT NULL OR mc.archived_at IS NOT NULL)',
      ];
      const draftConditions = [`user_id = $1`, `status = 'DRAFT'`, `archived_at IS NOT NULL`];
      const msgValues: unknown[] = [params.userId];
      const draftValues: unknown[] = [params.userId];

      if (params.search && params.search.trim().length > 0) {
        const pattern = `%${params.search.trim()}%`;
        msgConditions.push(
          `(sm.recipient_name ILIKE $2 OR sm.recipient_phone_e164 ILIKE $2 OR sm.rendered_body ILIKE $2)`,
        );
        msgValues.push(pattern);
        draftConditions.push(
          `(COALESCE(title, '') ILIKE $2 OR COALESCE(message_body, '') ILIKE $2 OR COALESCE(template_name, '') ILIKE $2)`,
        );
        draftValues.push(pattern);
      }

      const offset = (params.page - 1) * params.pageSize;
      const msgWhere = `WHERE ${msgConditions.join(' AND ')}`;
      const draftWhere = `WHERE ${draftConditions.join(' AND ')}`;

      const [msgCountRes, draftCountRes, msgRowsRes, draftRowsRes] = await Promise.all([
        client.query<{ total_count: string }>(
          `SELECT COUNT(*)::text AS total_count
           FROM scheduled_messages sm
           JOIN message_campaigns mc ON mc.id = sm.campaign_id
           ${msgWhere}`,
          msgValues,
        ),
        client.query<{ total_count: string }>(
          `SELECT COUNT(*)::text AS total_count FROM message_campaigns ${draftWhere}`,
          draftValues,
        ),
        client.query<ScheduledMessageRow>(
          `SELECT sm.*, mc.title AS campaign_title
           FROM scheduled_messages sm
           JOIN message_campaigns mc ON mc.id = sm.campaign_id
           ${msgWhere}
           ORDER BY COALESCE(sm.archived_at, mc.archived_at) DESC, sm.created_at DESC
           LIMIT $${msgValues.length + 1} OFFSET $${msgValues.length + 2}`,
          [...msgValues, params.pageSize, offset],
        ),
        client.query<CampaignRow>(
          `SELECT * FROM message_campaigns ${draftWhere} ORDER BY archived_at DESC LIMIT $${draftValues.length + 1} OFFSET $${draftValues.length + 2}`,
          [...draftValues, params.pageSize, offset],
        ),
      ]);

      return {
        messages: msgRowsRes.rows.map(mapScheduledMessageRow),
        drafts: draftRowsRes.rows.map(mapCampaignRow),
        totalMessagesCount: Number(msgCountRes.rows[0]?.total_count ?? 0),
        totalDraftsCount: Number(draftCountRes.rows[0]?.total_count ?? 0),
      };
    });
  }

  async createScheduledCampaignAndMessages(params: {
    userId: string;
    draftId?: string;
    whatsappConnectionId: string;
    templateId: string | null;
    title: string | null;
    messageType: MessageType;
    messageBody: string;
    templateName: string | null;
    templateLanguage: string | null;
    templateVariables: string[];
    selectedTagIds: string[];
    scheduleMode: 'NOW' | 'LATER';
    scheduledForUtc: Date;
    timezone: string;
    recipients: Array<{
      contactId: string;
      fullName: string;
      phoneE164: string;
      consentVerifiedAt: Date;
    }>;
    auditLog: AuditLogInput;
  }): Promise<{ campaign: DraftCampaignRecord; messages: ScheduledMessageRecord[] }> {
    return withUserTransaction(params.userId, async (client) => {
      let campaignRow: CampaignRow | undefined;
      const contactIds = params.recipients.map((r) => r.contactId);

      if (params.draftId) {
        const upd = await client.query<CampaignRow>(
          `UPDATE message_campaigns
           SET whatsapp_connection_id = $3,
               template_id = $4,
               title = $5,
               message_type = $6,
               message_body = $7,
               template_name = $8,
               template_language = $9,
               template_variables_json = $10::jsonb,
               selected_tag_ids = $11::uuid[],
               target_contact_ids = $12::uuid[],
               schedule_mode = $13,
               scheduled_for_utc = $14,
               timezone = $15,
               status = 'SCHEDULED',
               total_recipients = $16
           WHERE id = $1 AND user_id = $2 AND status = 'DRAFT' AND archived_at IS NULL
           RETURNING *`,
          [
            params.draftId,
            params.userId,
            params.whatsappConnectionId,
            params.templateId,
            params.title,
            params.messageType,
            params.messageBody,
            params.templateName,
            params.templateLanguage,
            JSON.stringify(params.templateVariables),
            params.selectedTagIds,
            contactIds,
            params.scheduleMode,
            params.scheduledForUtc,
            params.timezone,
            params.recipients.length,
          ],
        );
        campaignRow = upd.rows[0];
      }

      if (!campaignRow) {
        const campaignId = crypto.randomUUID();
        const ins = await client.query<CampaignRow>(
          `INSERT INTO message_campaigns (
             id, user_id, whatsapp_connection_id, template_id, title, message_type, message_body,
             template_name, template_language, template_variables_json, selected_tag_ids,
             target_contact_ids, schedule_mode, scheduled_for_utc, timezone, status, total_recipients
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::uuid[], $12::uuid[], $13, $14, $15, 'SCHEDULED', $16)
           RETURNING *`,
          [
            campaignId,
            params.userId,
            params.whatsappConnectionId,
            params.templateId,
            params.title,
            params.messageType,
            params.messageBody,
            params.templateName,
            params.templateLanguage,
            JSON.stringify(params.templateVariables),
            params.selectedTagIds,
            contactIds,
            params.scheduleMode,
            params.scheduledForUtc,
            params.timezone,
            params.recipients.length,
          ],
        );
        campaignRow = ins.rows[0]!;
      }

      const createdMessages: ScheduledMessageRecord[] = [];

      for (const recipient of params.recipients) {
        const idempotencyKey = crypto
          .createHash('sha256')
          .update(`${params.userId}:${campaignRow.id}:${recipient.phoneE164}`)
          .digest('hex');

        const msgRes = await client.query<ScheduledMessageRow>(
          `INSERT INTO scheduled_messages (
             user_id, campaign_id, contact_id, whatsapp_connection_id, template_id,
             recipient_name, recipient_phone_e164, consent_verified_at,
             message_type, rendered_body, template_name, template_language, template_variables_json,
             idempotency_key, status, scheduled_for_utc, timezone
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, 'SCHEDULED', $15, $16)
           RETURNING *`,
          [
            params.userId,
            campaignRow.id,
            recipient.contactId,
            params.whatsappConnectionId,
            params.templateId,
            recipient.fullName,
            recipient.phoneE164,
            recipient.consentVerifiedAt,
            params.messageType,
            params.messageBody,
            params.templateName,
            params.templateLanguage,
            JSON.stringify(params.templateVariables),
            idempotencyKey,
            params.scheduledForUtc,
            params.timezone,
          ],
        );
        createdMessages.push({
          ...mapScheduledMessageRow(msgRes.rows[0]!),
          campaignTitle: campaignRow.title,
        });
        await insertMessageStatusHistory(client, {
          userId: params.userId,
          scheduledMessageId: msgRes.rows[0]!.id,
          previousStatus: null,
          newStatus: 'SCHEDULED',
          changeSource: 'SCHEDULED',
          actorUserId: params.userId,
          newBody: params.messageBody,
          newScheduledForUtc: params.scheduledForUtc,
          rawMetadata: {
            campaignId: campaignRow.id,
            recipientPhoneE164: recipient.phoneE164,
            scheduleMode: params.scheduleMode,
          },
        });
      }

      await insertAuditRow(client, { ...params.auditLog, entityId: campaignRow.id });
      return { campaign: mapCampaignRow(campaignRow), messages: createdMessages };
    });
  }

  async listDrafts(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<DraftCampaignRecord> & { totalPages: number; counts: MessageSummaryCounts }
  > {
    return withUserTransaction(params.userId, async (client) => {
      const conditions = [`user_id = $1`, `status = 'DRAFT'`, `archived_at IS NULL`];
      const values: unknown[] = [params.userId];
      let idx = 2;

      if (params.search && params.search.trim().length > 0) {
        const pattern = `%${params.search.trim()}%`;
        conditions.push(
          `(COALESCE(title, '') ILIKE $${idx} OR COALESCE(message_body, '') ILIKE $${idx} OR COALESCE(template_name, '') ILIKE $${idx})`,
        );
        values.push(pattern);
        idx++;
      }

      const where = `WHERE ${conditions.join(' AND ')}`;
      const offset = (params.page - 1) * params.pageSize;

      const counts = await fetchSummaryCounts(client, params.userId);
      const countRes = await client.query<{ total_count: string }>(
        `SELECT COUNT(*)::text AS total_count FROM message_campaigns ${where}`,
        values,
      );
      const rowsRes = await client.query<CampaignRow>(
        `SELECT * FROM message_campaigns ${where} ORDER BY updated_at DESC LIMIT $${idx} OFFSET $${idx + 1}`,
        [...values, params.pageSize, offset],
      );

      const totalCount = Number(countRes.rows[0]?.total_count ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));

      return {
        items: rowsRes.rows.map(mapCampaignRow),
        totalCount,
        page: params.page,
        pageSize: params.pageSize,
        totalPages,
        counts,
      };
    });
  }

  async listScheduledMessages(params: {
    userId: string;
    view: MessageListView;
    status?: string;
    search?: string;
    campaignId?: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<ScheduledMessageRecord> & { totalPages: number; counts: MessageSummaryCounts }
  > {
    return withUserTransaction(params.userId, async (client) => {
      const conditions = ['sm.user_id = $1', 'sm.archived_at IS NULL', 'mc.archived_at IS NULL'];
      const values: unknown[] = [params.userId];
      let idx = 2;

      if (params.view === 'SCHEDULED') {
        conditions.push(`sm.status IN ('SCHEDULED', 'PROCESSING')`);
      } else if (params.view === 'SENT') {
        conditions.push(`sm.status IN ('SENT', 'DELIVERED', 'READ')`);
      } else if (params.view === 'FAILED') {
        conditions.push(`sm.status IN ('FAILED', 'CANCELLED')`);
      }

      if (params.status && params.status !== 'ALL') {
        conditions.push(`sm.status = $${idx}`);
        values.push(params.status);
        idx++;
      }

      if (params.campaignId) {
        conditions.push(`sm.campaign_id = $${idx}`);
        values.push(params.campaignId);
        idx++;
      }

      if (params.search && params.search.trim().length > 0) {
        const pattern = `%${params.search.trim()}%`;
        conditions.push(
          `(sm.recipient_name ILIKE $${idx} OR sm.recipient_phone_e164 ILIKE $${idx} OR sm.rendered_body ILIKE $${idx} OR COALESCE(mc.title, '') ILIKE $${idx})`,
        );
        values.push(pattern);
        idx++;
      }

      const where = `WHERE ${conditions.join(' AND ')}`;
      const offset = (params.page - 1) * params.pageSize;

      const counts = await fetchSummaryCounts(client, params.userId);
      const countRes = await client.query<{ total_count: string }>(
        `SELECT COUNT(*)::text AS total_count
         FROM scheduled_messages sm
         JOIN message_campaigns mc ON mc.id = sm.campaign_id
         ${where}`,
        values,
      );
      const rowsRes = await client.query<ScheduledMessageRow>(
        `SELECT sm.*, mc.title AS campaign_title
         FROM scheduled_messages sm
         JOIN message_campaigns mc ON mc.id = sm.campaign_id
         ${where}
         ORDER BY sm.scheduled_for_utc DESC, sm.created_at DESC
         LIMIT $${idx} OFFSET $${idx + 1}`,
        [...values, params.pageSize, offset],
      );

      const totalCount = Number(countRes.rows[0]?.total_count ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));

      return {
        items: rowsRes.rows.map(mapScheduledMessageRow),
        totalCount,
        page: params.page,
        pageSize: params.pageSize,
        totalPages,
        counts,
      };
    });
  }

  async getScheduledMessageById(
    userId: string,
    messageId: string,
    includeArchived = false,
  ): Promise<ScheduledMessageRecord | null> {
    const archiveClause = includeArchived
      ? ''
      : ' AND sm.archived_at IS NULL AND mc.archived_at IS NULL';
    const res = await queryDbAsUser<ScheduledMessageRow>(
      userId,
      `SELECT sm.*, mc.title AS campaign_title
       FROM scheduled_messages sm
       JOIN message_campaigns mc ON mc.id = sm.campaign_id
       WHERE sm.id = $1 AND sm.user_id = $2${archiveClause}
       LIMIT 1`,
      [messageId, userId],
    );
    return res.rows[0] ? mapScheduledMessageRow(res.rows[0]) : null;
  }

  async listMessageDeliveryAttempts(userId: string, messageId: string) {
    const res = await queryDbAsUser<{
      id: string;
      attempt_number: number;
      worker_id: string;
      outcome: string;
      http_status: number | null;
      meta_message_id: string | null;
      error_code: string | null;
      error_message: string | null;
      attempted_at: Date;
    }>(
      userId,
      `SELECT id, attempt_number, worker_id, outcome, http_status, meta_message_id,
              error_code, error_message, attempted_at
       FROM message_delivery_attempts
       WHERE scheduled_message_id = $1 AND user_id = $2
       ORDER BY attempt_number ASC, attempted_at ASC`,
      [messageId, userId],
    );

    return res.rows.map((row) => ({
      id: row.id,
      attemptNumber: row.attempt_number,
      workerId: row.worker_id,
      outcome: row.outcome,
      httpStatus: row.http_status,
      metaMessageId: row.meta_message_id,
      errorCode: row.error_code,
      errorMessage: row.error_message,
      attemptedAt: row.attempted_at,
    }));
  }

  async listMessageStatusHistory(userId: string, messageId: string) {
    const res = await queryDbAsUser<{
      id: string;
      previous_status: string | null;
      new_status: string;
      change_source: string;
      meta_message_id: string | null;
      failure_code: string | null;
      failure_reason: string | null;
      previous_body: string | null;
      new_body: string | null;
      previous_scheduled_for_utc: Date | null;
      new_scheduled_for_utc: Date | null;
      created_at: Date;
    }>(
      userId,
      `SELECT id, previous_status, new_status, COALESCE(event_source, change_source) AS change_source,
              COALESCE(provider_message_id, meta_message_id) AS meta_message_id,
              failure_code, failure_reason,
              previous_body, new_body, previous_scheduled_for_utc,
              new_scheduled_for_utc, created_at
       FROM message_status_history
       WHERE scheduled_message_id = $1 AND user_id = $2
       ORDER BY COALESCE(event_timestamp, created_at) ASC, created_at ASC`,
      [messageId, userId],
    );

    return res.rows.map((row) => ({
      id: row.id,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      changeSource: row.change_source,
      metaMessageId: row.meta_message_id,
      failureCode: row.failure_code,
      failureReason: row.failure_reason,
      previousBody: row.previous_body,
      newBody: row.new_body,
      previousScheduledForUtc: row.previous_scheduled_for_utc,
      newScheduledForUtc: row.new_scheduled_for_utc,
      createdAt: row.created_at,
    }));
  }

  async updateScheduledMessage(params: {
    userId: string;
    messageId: string;
    renderedBody?: string;
    scheduledForUtc?: Date;
    timezone?: string;
    auditLog: AuditLogInput;
  }): Promise<
    { status: 'UPDATED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  > {
    return withUserTransaction(params.userId, async (client) => {
      const lockRes = await client.query<ScheduledMessageRow>(
        `SELECT * FROM scheduled_messages WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE`,
        [params.messageId, params.userId],
      );
      const existing = lockRes.rows[0];
      if (!existing) return { status: 'NOT_FOUND' };
      if (existing.status !== 'SCHEDULED') return { status: 'CONFLICT' };

      const updRes = await client.query<ScheduledMessageRow>(
        `UPDATE scheduled_messages
         SET rendered_body = COALESCE($3, rendered_body),
             scheduled_for_utc = COALESCE($4, scheduled_for_utc),
             timezone = COALESCE($5, timezone)
         WHERE id = $1 AND user_id = $2
         RETURNING *`,
        [
          params.messageId,
          params.userId,
          params.renderedBody ?? null,
          params.scheduledForUtc ?? null,
          params.timezone ?? null,
        ],
      );
      await insertAuditRow(client, params.auditLog);
      await insertMessageStatusHistory(client, {
        userId: params.userId,
        scheduledMessageId: params.messageId,
        previousStatus: existing.status,
        newStatus: updRes.rows[0]!.status,
        changeSource: 'USER_EDIT',
        actorUserId: params.userId,
        previousBody: existing.rendered_body,
        newBody: updRes.rows[0]!.rendered_body,
        previousScheduledForUtc: existing.scheduled_for_utc,
        newScheduledForUtc: updRes.rows[0]!.scheduled_for_utc,
      });
      return { status: 'UPDATED', message: mapScheduledMessageRow(updRes.rows[0]!) };
    });
  }

  async cancelScheduledMessage(
    userId: string,
    messageId: string,
    auditLog: AuditLogInput,
  ): Promise<
    { status: 'CANCELLED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  > {
    return withUserTransaction(userId, async (client) => {
      const lockRes = await client.query<ScheduledMessageRow>(
        `SELECT * FROM scheduled_messages WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE`,
        [messageId, userId],
      );
      const existing = lockRes.rows[0];
      if (!existing) return { status: 'NOT_FOUND' };
      if (existing.status !== 'SCHEDULED') return { status: 'CONFLICT' };

      const updRes = await client.query<ScheduledMessageRow>(
        `UPDATE scheduled_messages
         SET status = 'CANCELLED',
             cancelled_at = NOW(),
             lock_expires_at = NULL
         WHERE id = $1 AND user_id = $2
         RETURNING *`,
        [messageId, userId],
      );

      await insertMessageStatusHistory(client, {
        userId,
        scheduledMessageId: messageId,
        previousStatus: existing.status,
        newStatus: 'CANCELLED',
        changeSource: 'USER_CANCEL',
        actorUserId: userId,
      });
      await recomputeCampaignRollupStatus(client, existing.campaign_id);
      await insertAuditRow(client, auditLog);
      return { status: 'CANCELLED', message: mapScheduledMessageRow(updRes.rows[0]!) };
    });
  }

  async retryFailedMessage(params: {
    userId: string;
    messageId: string;
    newIdempotencyKey: string;
    auditLog: AuditLogInput;
  }): Promise<
    { status: 'REQUEUED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  > {
    return withUserTransaction(params.userId, async (client) => {
      const lockRes = await client.query<ScheduledMessageRow>(
        `SELECT * FROM scheduled_messages WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE`,
        [params.messageId, params.userId],
      );
      const existing = lockRes.rows[0];
      if (!existing) return { status: 'NOT_FOUND' };
      if (
        existing.status !== 'FAILED' ||
        existing.meta_message_id !== null ||
        existing.retry_count >= existing.max_retries
      ) {
        return { status: 'CONFLICT' };
      }

      const updRes = await client.query<ScheduledMessageRow>(
        `UPDATE scheduled_messages
         SET status = 'SCHEDULED',
             idempotency_key = $3,
             retry_count = retry_count + 1,
             scheduled_for_utc = NOW(),
             next_retry_at = NULL,
             claimed_by = NULL,
             claimed_at = NULL,
             lock_expires_at = NULL,
             failure_code = NULL,
             failure_reason = NULL,
             failed_at = NULL
         WHERE id = $1 AND user_id = $2
         RETURNING *`,
        [params.messageId, params.userId, params.newIdempotencyKey],
      );

      await insertMessageStatusHistory(client, {
        userId: params.userId,
        scheduledMessageId: params.messageId,
        previousStatus: existing.status,
        newStatus: 'SCHEDULED',
        changeSource: 'USER_RETRY',
        actorUserId: params.userId,
        newScheduledForUtc: updRes.rows[0]!.scheduled_for_utc,
      });
      await recomputeCampaignRollupStatus(client, existing.campaign_id);
      await insertAuditRow(client, params.auditLog);
      return { status: 'REQUEUED', message: mapScheduledMessageRow(updRes.rows[0]!) };
    });
  }

  async claimDueJobsForExecution(
    workerId: string,
    limit: number,
  ): Promise<ScheduledMessageRecord[]> {
    return withTransaction(async (client) => {
      const res = await client.query<ScheduledMessageRow>(
        `WITH due AS (
           SELECT sm.id
           FROM scheduled_messages sm
           JOIN message_campaigns mc ON mc.id = sm.campaign_id
           JOIN users u ON u.id = sm.user_id
           WHERE sm.status = 'SCHEDULED'
             AND sm.archived_at IS NULL
             AND mc.archived_at IS NULL
             AND sm.meta_message_id IS NULL
             AND sm.scheduled_for_utc <= NOW()
             AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
             AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW())
             AND u.account_status = 'APPROVED'
             AND u.archived_at IS NULL
             AND u.deleted_at IS NULL
           ORDER BY sm.scheduled_for_utc ASC
           FOR UPDATE OF sm SKIP LOCKED
           LIMIT $1
         )
         UPDATE scheduled_messages sm
         SET status = 'PROCESSING',
             claimed_by = $2,
             claimed_at = NOW(),
             lock_expires_at = NOW() + INTERVAL '5 minutes'
         FROM due
         WHERE sm.id = due.id
         RETURNING sm.*`,
        [limit, workerId],
      );
      for (const claimedRow of res.rows) {
        await insertMessageStatusHistory(client, {
          userId: claimedRow.user_id,
          scheduledMessageId: claimedRow.id,
          previousStatus: 'SCHEDULED',
          newStatus: 'PROCESSING',
          changeSource: 'WORKER_CLAIM',
          rawMetadata: { workerId },
        });
      }
      return res.rows.map(mapScheduledMessageRow);
    });
  }

  async releaseStaleLocks(): Promise<number> {
    const res = await queryDb(
      `UPDATE scheduled_messages
       SET status = 'SCHEDULED',
           claimed_by = NULL,
           claimed_at = NULL,
           lock_expires_at = NULL
       WHERE status = 'PROCESSING'
         AND meta_message_id IS NULL
         AND lock_expires_at < NOW()`,
    );
    return res.rowCount ?? 0;
  }

  async executeJobTransaction<T>(
    scheduledMessageId: string,
    fn: (
      ctx: WorkerExecutionContext,
      helpers: {
        recordAttempt: (attempt: {
          outcome:
            'ACCEPTED_BY_META' | 'FAILED_RETRYABLE' | 'FAILED_PERMANENT' | 'BLOCKED_PRECHECK';
          workerId: string;
          httpStatus?: number | null;
          metaMessageId?: string | null;
          errorCode?: string | null;
          errorMessage?: string | null;
          rawResponseSanitized?: Record<string, unknown> | null;
        }) => Promise<void>;
        updateJobState: (update: {
          status: ScheduledMessageStatus;
          metaMessageId?: string | null;
          retryCount?: number;
          nextRetryAt?: Date | null;
          failureCode?: string | null;
          failureReason?: string | null;
          sentAt?: Date | null;
          failedAt?: Date | null;
        }) => Promise<ScheduledMessageRecord>;
      },
    ) => Promise<T>,
  ): Promise<T | null> {
    return withTransaction(async (client) => {
      const lockRes = await client.query<
        ScheduledMessageRow & {
          campaign_archived_at: Date | null;
          user_account_status: AccountStatus;
          user_archived_at: Date | null;
          user_deleted_at: Date | null;
          connection_status: WhatsAppConnectionStatus;
          connection_disconnected_at: Date | null;
          connection_archived_at: Date | null;
          phone_number_id: string;
          waba_id: string;
          encrypted_access_token: string | null;
          token_iv: string | null;
          token_auth_tag: string | null;
          key_version: string | null;
          contact_exists: boolean;
          contact_is_active: boolean | null;
          contact_archived_at: Date | null;
          contact_validation_status: ContactValidationStatus | null;
          contact_consent_status: ContactConsentStatus | null;
          contact_phone_e164: string | null;
          contact_last_inbound_at: Date | null;
          template_status: string | null;
        }
      >(
        `SELECT
           sm.*,
           mc.archived_at AS campaign_archived_at,
           u.account_status AS user_account_status,
           u.archived_at AS user_archived_at,
           u.deleted_at AS user_deleted_at,
           wc.connection_status,
           wc.disconnected_at AS connection_disconnected_at,
           wc.archived_at AS connection_archived_at,
           wc.phone_number_id,
           wc.waba_id,
           wcc.encrypted_access_token,
           wcc.token_iv,
           wcc.token_auth_tag,
           wcc.key_version,
           (c.id IS NOT NULL) AS contact_exists,
           c.is_active AS contact_is_active,
           c.archived_at AS contact_archived_at,
           c.validation_status AS contact_validation_status,
           c.consent_status AS contact_consent_status,
           c.phone_e164 AS contact_phone_e164,
           c.last_inbound_message_at AS contact_last_inbound_at,
           tpl.status AS template_status
         FROM scheduled_messages sm
         JOIN message_campaigns mc ON mc.id = sm.campaign_id
         JOIN users u ON u.id = sm.user_id
         JOIN whatsapp_connections wc ON wc.id = sm.whatsapp_connection_id
         LEFT JOIN whatsapp_connection_credentials wcc ON wcc.connection_id = wc.id
         LEFT JOIN contacts c ON c.id = sm.contact_id AND c.user_id = sm.user_id
         LEFT JOIN whatsapp_message_templates tpl ON tpl.id = sm.template_id AND tpl.user_id = sm.user_id
         WHERE sm.id = $1
         FOR UPDATE OF sm`,
        [scheduledMessageId],
      );

      const row = lockRes.rows[0];
      if (!row) return null;

      const ctx: WorkerExecutionContext = {
        message: mapScheduledMessageRow(row),
        messageArchivedAt: row.archived_at ?? row.campaign_archived_at ?? null,
        userAccountStatus: row.user_account_status,
        userDeletedAt: row.user_archived_at ?? row.user_deleted_at,
        connectionStatus: row.connection_status,
        connectionDisconnectedAt: row.connection_archived_at ?? row.connection_disconnected_at,
        phoneNumberId: row.phone_number_id,
        wabaId: row.waba_id,
        encryptedAccessToken: row.encrypted_access_token,
        tokenIv: row.token_iv,
        tokenAuthTag: row.token_auth_tag,
        keyVersion: row.key_version,
        contactExists: row.contact_exists,
        contactIsActive: row.contact_is_active === true && row.contact_archived_at === null,
        contactArchivedAt: row.contact_archived_at,
        contactValidationStatus: row.contact_validation_status,
        contactConsentStatus: row.contact_consent_status,
        contactPhoneE164: row.contact_phone_e164,
        contactLastInboundAt: row.contact_last_inbound_at,
        templateStatus: row.template_status,
      };

      const recordAttempt = async (attempt: {
        outcome: 'ACCEPTED_BY_META' | 'FAILED_RETRYABLE' | 'FAILED_PERMANENT' | 'BLOCKED_PRECHECK';
        workerId: string;
        httpStatus?: number | null;
        metaMessageId?: string | null;
        errorCode?: string | null;
        errorMessage?: string | null;
        rawResponseSanitized?: Record<string, unknown> | null;
      }) => {
        const nextNumRes = await client.query<{ next_num: number }>(
          `SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_num
           FROM message_delivery_attempts
           WHERE scheduled_message_id = $1`,
          [scheduledMessageId],
        );
        const attemptNum = nextNumRes.rows[0]?.next_num ?? 1;
        await client.query(
          `INSERT INTO message_delivery_attempts (
             user_id, scheduled_message_id, attempt_number, worker_id, idempotency_key,
             outcome, http_status, meta_message_id, error_code, error_message, raw_response_sanitized
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
          [
            row.user_id,
            scheduledMessageId,
            attemptNum,
            attempt.workerId,
            row.idempotency_key,
            attempt.outcome,
            attempt.httpStatus ?? null,
            attempt.metaMessageId ?? null,
            attempt.errorCode ?? null,
            attempt.errorMessage ?? null,
            attempt.rawResponseSanitized ? JSON.stringify(attempt.rawResponseSanitized) : null,
          ],
        );
      };

      const updateJobState = async (update: {
        status: ScheduledMessageStatus;
        metaMessageId?: string | null;
        retryCount?: number;
        nextRetryAt?: Date | null;
        failureCode?: string | null;
        failureReason?: string | null;
        sentAt?: Date | null;
        failedAt?: Date | null;
      }) => {
        const updRes = await client.query<ScheduledMessageRow>(
          `UPDATE scheduled_messages
           SET status = $2,
               meta_message_id = COALESCE($3, meta_message_id),
               retry_count = COALESCE($4, retry_count),
               next_retry_at = $5,
               failure_code = $6,
               failure_reason = $7,
               sent_at = COALESCE($8, sent_at),
               failed_at = $9,
               claimed_by = NULL,
               claimed_at = NULL,
               lock_expires_at = NULL
           WHERE id = $1
           RETURNING *`,
          [
            scheduledMessageId,
            update.status,
            update.metaMessageId ?? null,
            update.retryCount ?? null,
            update.nextRetryAt ?? null,
            update.failureCode ?? null,
            update.failureReason ?? null,
            update.sentAt ?? null,
            update.failedAt ?? null,
          ],
        );
        await insertMessageStatusHistory(client, {
          userId: row.user_id,
          scheduledMessageId,
          previousStatus: row.status,
          newStatus: update.status,
          changeSource:
            update.status === 'FAILED' && update.failureCode === 'CREDENTIALS_DECRYPT_FAILED'
              ? 'SYSTEM_BLOCK'
              : 'WORKER_SEND',
          metaMessageId: update.metaMessageId ?? updRes.rows[0]!.meta_message_id,
          failureCode: update.failureCode ?? null,
          failureReason: update.failureReason ?? null,
          rawMetadata: {
            retryCount: updRes.rows[0]!.retry_count,
          },
        });
        await recomputeCampaignRollupStatus(client, row.campaign_id);
        return mapScheduledMessageRow(updRes.rows[0]!);
      };

      return fn(ctx, { recordAttempt, updateJobState });
    });
  }

  async applyMetaWebhookStatus(params: {
    metaMessageId: string;
    status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
    eventTimestamp: Date;
    failureCode?: string | null;
    failureReason?: string | null;
  }): Promise<ScheduledMessageRecord | null> {
    return withTransaction(async (client) => {
      const lockRes = await client.query<ScheduledMessageRow>(
        `SELECT * FROM scheduled_messages WHERE meta_message_id = $1 FOR UPDATE`,
        [params.metaMessageId],
      );
      const row = lockRes.rows[0];
      if (!row) return null;

      // Monotonic status precedence: SENT -> DELIVERED -> READ; never downgrade DELIVERED/READ to FAILED or lower status
      const rank: Record<ScheduledMessageStatus, number> = {
        DRAFT: 0,
        SCHEDULED: 1,
        PROCESSING: 2,
        FAILED: 2,
        SENT: 3,
        DELIVERED: 4,
        READ: 5,
        CANCELLED: 99,
      };
      const currentRank = rank[row.status];
      const nextRank = rank[params.status];

      const isTerminalState = row.status === 'READ' || row.status === 'CANCELLED';
      const isDeliveredBlockedDowngrade = row.status === 'DELIVERED' && params.status !== 'READ';
      const isDuplicateOrLowerFailed =
        params.status === 'FAILED' &&
        (row.status === 'FAILED' || row.status === 'DELIVERED' || row.status === 'READ');
      const isDuplicateOrLowerProgression = params.status !== 'FAILED' && nextRank <= currentRank;

      if (
        isTerminalState ||
        isDeliveredBlockedDowngrade ||
        isDuplicateOrLowerFailed ||
        isDuplicateOrLowerProgression
      ) {
        await insertMessageStatusHistory(client, {
          userId: row.user_id,
          scheduledMessageId: row.id,
          previousStatus: row.status,
          newStatus: row.status,
          changeSource: 'META_WEBHOOK',
          metaMessageId: params.metaMessageId,
          eventTimestamp: params.eventTimestamp,
          failureCode: params.failureCode ?? null,
          failureReason: params.failureReason ?? null,
          rawMetadata: {
            ignoredOutOfOrderStatus: params.status,
            eventTimestamp: params.eventTimestamp.toISOString(),
          },
        });
        return mapScheduledMessageRow(row);
      }

      const updRes = await client.query<ScheduledMessageRow>(
        `UPDATE scheduled_messages
         SET status = $2,
             sent_at = CASE WHEN $2 IN ('SENT','DELIVERED','READ') THEN COALESCE(sent_at, $3) ELSE sent_at END,
             delivered_at = CASE WHEN $2 IN ('DELIVERED','READ') THEN COALESCE(delivered_at, $3) ELSE delivered_at END,
             read_at = CASE WHEN $2 = 'READ' THEN COALESCE(read_at, $3) ELSE read_at END,
             failed_at = CASE WHEN $2 = 'FAILED' THEN COALESCE(failed_at, $3) ELSE failed_at END,
             failure_code = CASE WHEN $2 = 'FAILED' THEN COALESCE($4, failure_code) ELSE failure_code END,
             failure_reason = CASE WHEN $2 = 'FAILED' THEN COALESCE($5, failure_reason) ELSE failure_reason END
         WHERE id = $1
         RETURNING *`,
        [
          row.id,
          params.status,
          params.eventTimestamp,
          params.failureCode ?? null,
          params.failureReason ?? null,
        ],
      );
      await insertMessageStatusHistory(client, {
        userId: row.user_id,
        scheduledMessageId: row.id,
        previousStatus: row.status,
        newStatus: params.status,
        changeSource: 'META_WEBHOOK',
        metaMessageId: params.metaMessageId,
        eventTimestamp: params.eventTimestamp,
        failureCode: params.failureCode ?? null,
        failureReason: params.failureReason ?? null,
        rawMetadata: {
          eventTimestamp: params.eventTimestamp.toISOString(),
        },
      });
      await recomputeCampaignRollupStatus(client, row.campaign_id);
      return mapScheduledMessageRow(updRes.rows[0]!);
    });
  }

  async recordInboundWhatsAppMessages(
    events: Array<{
      phoneNumberId: string;
      fromPhoneE164: string;
      metaMessageId: string;
      messageType: string;
      messageBody: string | null;
      receivedAt: Date;
      rawPayloadSanitized: Record<string, unknown>;
    }>,
  ): Promise<{ recordedCount: number; optOutCount: number }> {
    if (events.length === 0) {
      return { recordedCount: 0, optOutCount: 0 };
    }

    return withTransaction(async (client) => {
      let recordedCount = 0;
      let optOutCount = 0;

      for (const ev of events) {
        const connRes = await client.query<{ id: string; user_id: string }>(
          `SELECT id, user_id
           FROM whatsapp_connections
           WHERE phone_number_id = $1 AND disconnected_at IS NULL
           ORDER BY connected_at DESC
           LIMIT 1`,
          [ev.phoneNumberId],
        );
        const conn = connRes.rows[0];
        if (!conn) {
          continue;
        }

        const contactRes = await client.query<{
          id: string;
          full_name: string;
          consent_status: string;
        }>(
          `SELECT id, full_name, consent_status
           FROM contacts
           WHERE user_id = $1 AND phone_e164 = $2 AND archived_at IS NULL
           LIMIT 1`,
          [conn.user_id, ev.fromPhoneE164],
        );
        const contact = contactRes.rows[0] ?? null;

        const insertRes = await client.query<{ id: string }>(
          `INSERT INTO inbound_whatsapp_messages (
             user_id, whatsapp_connection_id, contact_id, from_phone_e164,
             meta_message_id, message_type, message_body, raw_payload_sanitized, received_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
           ON CONFLICT (meta_message_id) DO NOTHING
           RETURNING id`,
          [
            conn.user_id,
            conn.id,
            contact?.id ?? null,
            ev.fromPhoneE164,
            ev.metaMessageId,
            ev.messageType,
            ev.messageBody,
            JSON.stringify(ev.rawPayloadSanitized),
            ev.receivedAt,
          ],
        );

        if ((insertRes.rowCount ?? 0) === 0) {
          continue;
        }
        recordedCount++;

        if (contact) {
          const normalizedBody = (ev.messageBody ?? '').trim().toUpperCase();
          const isOptOutKeyword = normalizedBody === 'STOP' || normalizedBody === 'UNSUBSCRIBE';

          await client.query(
            `UPDATE contacts
             SET last_inbound_message_at = GREATEST(
                   COALESCE(last_inbound_message_at, '-infinity'::timestamptz),
                   $3::timestamptz
                 ),
                 consent_status = CASE WHEN $4 THEN 'OPTED_OUT' ELSE consent_status END,
                 opt_out_at = CASE WHEN $4 THEN COALESCE(opt_out_at, $3::timestamptz) ELSE opt_out_at END,
                 opt_out_reason = CASE WHEN $4 THEN 'Inbound WhatsApp opt-out keyword received' ELSE opt_out_reason END
             WHERE id = $1 AND user_id = $2`,
            [contact.id, conn.user_id, ev.receivedAt, isOptOutKeyword],
          );

          if (isOptOutKeyword && contact.consent_status !== 'OPTED_OUT') {
            optOutCount++;
            await client.query(
              `INSERT INTO contact_consent_events (
                 user_id, contact_id, contact_phone_e164, contact_name_snapshot,
                 previous_status, new_status, consent_source, note_or_reason, recorded_by_user_id
               ) VALUES ($1, $2, $3, $4, $5, 'OPTED_OUT', 'WhatsApp Inbound Webhook', 'Customer sent STOP/UNSUBSCRIBE via WhatsApp', NULL)`,
              [
                conn.user_id,
                contact.id,
                ev.fromPhoneE164,
                contact.full_name,
                contact.consent_status,
              ],
            );
          }
        }
      }

      return { recordedCount, optOutCount };
    });
  }

  async getMessageNotificationContext(scheduledMessageId: string): Promise<{
    userId: string;
    userEmail: string;
    userFullName: string;
    emailDeliveryNotifications: boolean;
    emailScheduleReminders: boolean;
  } | null> {
    const res = await queryDb<{
      user_id: string;
      email: string;
      full_name: string;
      email_delivery_notifications: boolean | null;
      email_schedule_reminders: boolean | null;
    }>(
      `SELECT sm.user_id, u.email::text AS email, COALESCE(up.full_name, u.email::text) AS full_name,
              unp.email_delivery_notifications, unp.email_schedule_reminders
       FROM scheduled_messages sm
       JOIN users u ON u.id = sm.user_id
       LEFT JOIN user_profiles up ON up.user_id = sm.user_id
       LEFT JOIN user_notification_preferences unp ON unp.user_id = sm.user_id
       WHERE sm.id = $1
       LIMIT 1`,
      [scheduledMessageId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      userEmail: row.email,
      userFullName: row.full_name,
      emailDeliveryNotifications: row.email_delivery_notifications ?? true,
      emailScheduleReminders: row.email_schedule_reminders ?? false,
    };
  }
}

export const defaultMessagesRepository = new PgMessagesRepository();
