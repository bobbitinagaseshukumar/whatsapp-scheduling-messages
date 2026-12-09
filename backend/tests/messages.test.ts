import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { parseEnv, type EnvConfig } from '../src/config/env';
import type {
  BrevoEmailSender,
  TransactionalEmailDeliveryResult,
} from '../src/integrations/brevo/brevoClient';
import type {
  MetaDebugTokenResult,
  MetaGraphClient,
  MetaPhoneNumberDetails,
  MetaPublicSdkConfig,
  MetaSendMessageRequest,
  MetaSendMessageResult,
  MetaTemplateSummary,
  MetaTokenExchangeResult,
  MetaWabaDetails,
  MetaWhatsAppConfigStatus,
} from '../src/integrations/meta/metaClient';
import { signN8nPayload } from '../src/middleware/automationAuth';
import type {
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  OtpVerificationConsumeOutcome,
  SessionWithUserRecord,
  UserSessionRecord,
} from '../src/repositories/auth.repository';
import type { PaginatedResult } from '../src/repositories/base.repository';
import type {
  ActiveConnectionContext,
  CampaignStatus,
  DraftCampaignRecord,
  EligibilityCandidateContact,
  MessagesRepository,
  MessageSummaryCounts,
  MessageTemplateRecord,
  MessageType,
  ScheduleMode,
  ScheduledMessageRecord,
  ScheduledMessageStatus,
  WorkerExecutionContext,
} from '../src/repositories/messages.repository';
import type {
  PersistVerifiedConnectionInput,
  UpdateRefreshedConnectionInput,
  WhatsAppConnectionRecord,
  WhatsAppConnectionWithCredentialsRecord,
  WhatsAppOnboardingSessionRecord,
  WhatsAppRepository,
} from '../src/repositories/whatsapp.repository';
import { AuthService } from '../src/services/auth.service';
import { MessagesService } from '../src/services/messages.service';
import { ACCOUNT_STATUSES } from '../src/types/accountStatus';
import { AppError } from '../src/utils/appError';
import { hashPassword } from '../src/utils/crypto';
import { convertLocalDateTimeToUtc } from '../src/utils/timezone';
import { WhatsAppTokenCipher } from '../src/utils/tokenCrypto';

const TEST_ENC_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_N8N_API_KEY = 'test-n8n-api-key-value';
const TEST_N8N_SECRET = 'test-n8n-hmac-secret-value';
const TEST_META_APP_SECRET = 'test-meta-app-secret-value';
const TEST_META_VERIFY_TOKEN = 'test-meta-webhook-verify';
const TEST_BREVO_WEBHOOK_SECRET = 'test-brevo-webhook-secret-value';

function buildTestEnvConfig(): EnvConfig {
  return parseEnv({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef0123456789abcdef',
    CSRF_SECRET: 'test-csrf-secret-0123456789abcdef0123456789abcdef',
    WHATSAPP_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY,
    N8N_DISPATCH_API_KEY: TEST_N8N_API_KEY,
    N8N_WEBHOOK_SECRET: TEST_N8N_SECRET,
    META_APP_ID: '123456789012345',
    META_CONFIG_ID: '987654321098765',
    META_APP_SECRET: TEST_META_APP_SECRET,
    META_WEBHOOK_VERIFY_TOKEN: TEST_META_VERIFY_TOKEN,
    BREVO_WEBHOOK_SECRET: TEST_BREVO_WEBHOOK_SECRET,
  });
}

class StubBrevoSender implements BrevoEmailSender {
  async sendEmail(): Promise<TransactionalEmailDeliveryResult> {
    return { status: 'SENT', messageId: '<stub@brevo>' };
  }
}

class MockSchedulingMetaClient implements MetaGraphClient {
  public sentRequests: MetaSendMessageRequest[] = [];
  public nextError: AppError | null = null;
  public templatesToReturn: MetaTemplateSummary[] = [
    {
      metaTemplateId: 'meta_tpl_order_upd',
      name: 'order_update_utility',
      language: 'en_US',
      category: 'UTILITY',
      status: 'APPROVED',
      components: [{ type: 'BODY', text: 'Hi {{1}}, your order {{2}} is confirmed.' }],
    },
    {
      metaTemplateId: 'meta_tpl_pending',
      name: 'promo_pending',
      language: 'en_US',
      category: 'MARKETING',
      status: 'PENDING',
      components: [{ type: 'BODY', text: 'Pending promo' }],
    },
  ];

  getConfigStatus(): MetaWhatsAppConfigStatus {
    return {
      configured: true,
      graphApiVersion: 'v22.0',
      embeddedSignupConfigured: true,
      webhookVerifyTokenConfigured: true,
      encryptionConfigured: true,
    };
  }
  getPublicSdkConfig(): MetaPublicSdkConfig {
    return {
      embeddedSignupReady: true,
      encryptionReady: true,
      appId: '123456789012345',
      configId: '987654321098765',
      graphApiVersion: 'v22.0',
    };
  }
  async exchangeAuthorizationCode(): Promise<MetaTokenExchangeResult> {
    throw new Error('Not used');
  }
  async debugAccessToken(): Promise<MetaDebugTokenResult> {
    throw new Error('Not used');
  }
  async getWabaAccount(): Promise<MetaWabaDetails> {
    throw new Error('Not used');
  }
  async getWabaPhoneNumbers(): Promise<MetaPhoneNumberDetails[]> {
    return [];
  }
  async getWabaMessageTemplates(): Promise<MetaTemplateSummary[]> {
    return this.templatesToReturn;
  }
  async sendWhatsAppMessage(input: MetaSendMessageRequest): Promise<MetaSendMessageResult> {
    if (this.nextError) {
      throw this.nextError;
    }
    this.sentRequests.push(input);
    return {
      metaMessageId: `wamid.msg_${this.sentRequests.length}_${crypto.randomUUID().slice(0, 8)}`,
      httpStatus: 200,
      rawResponseSanitized: { messaging_product: 'whatsapp', message_status: 'accepted' },
    };
  }
}

class InMemoryMessagingPlatformStore
  implements AuthRepository, WhatsAppRepository, MessagesRepository
{
  public users: AuthUserRecord[] = [];
  public sessions: UserSessionRecord[] = [];
  public connections: WhatsAppConnectionWithCredentialsRecord[] = [];
  public templates: MessageTemplateRecord[] = [];
  public contacts: EligibilityCandidateContact[] = [];
  public campaigns: Array<DraftCampaignRecord & { archivedAt?: Date | null }> = [];
  public messages: ScheduledMessageRecord[] = [];
  public deliveryAttempts: Array<{
    id?: string;
    scheduledMessageId: string;
    attemptNumber: number;
    workerId?: string;
    outcome: string;
    httpStatus?: number | null;
    metaMessageId?: string | null;
    errorCode: string | null;
    errorMessage?: string | null;
    attemptedAt?: Date;
  }> = [];
  public auditLogs: AuditLogInput[] = [];

  // AuthRepository methods
  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return (
      this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && !u.deletedAt) ?? null
    );
  }
  async findActiveUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.id === userId && !u.deletedAt) ?? null;
  }
  async createRegisteredUserWithOtp(): Promise<{ user: AuthUserRecord; verificationId: string }> {
    throw new Error('Unused');
  }
  async getLatestEmailVerification() {
    return null;
  }
  async countRecentEmailVerifications() {
    return 0;
  }
  async issueEmailVerificationOtp() {
    return crypto.randomUUID();
  }
  async invalidateEmailVerificationById() {}
  async verifyEmailOtpAndTransitionToPendingApproval(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }
  async createSession(params: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
  }): Promise<UserSessionRecord> {
    const s: UserSessionRecord = {
      id: params.id ?? crypto.randomUUID(),
      userId: params.userId,
      tokenHash: params.tokenHash,
      csrfTokenHash: params.csrfTokenHash,
      idleExpiresAt: params.idleExpiresAt,
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastSeenAt: new Date(),
    };
    this.sessions.push(s);
    return s;
  }
  async findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null> {
    const s = this.sessions.find((row) => row.tokenHash === tokenHash && !row.revokedAt);
    if (!s) return null;
    const u = await this.findActiveUserById(s.userId);
    if (!u) return null;
    return { session: s, user: u };
  }
  async touchSessionIdleExpiry() {}
  async revokeSessionById() {}
  async revokeAllUserSessions() {}
  async getLatestPasswordResetOtp() {
    return null;
  }
  async countRecentPasswordResetOtps() {
    return 0;
  }
  async issuePasswordResetOtp() {
    return crypto.randomUUID();
  }
  async invalidatePasswordResetById() {}
  async verifyPasswordResetOtpAndChangePassword(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }
  async recordEmailDelivery(_input: EmailDeliveryLogInput) {}
  async recordAuditLog(input: AuditLogInput) {
    this.auditLogs.push(input);
  }

  // WhatsAppRepository methods
  async createOnboardingSession(): Promise<WhatsAppOnboardingSessionRecord> {
    throw new Error('Unused');
  }
  async consumeOnboardingSession() {
    return { status: 'NOT_FOUND' as const };
  }
  async getActiveConnectionByUserId(userId: string): Promise<WhatsAppConnectionRecord | null> {
    return (
      this.connections.find(
        (c) => c.connection.userId === userId && c.connection.disconnectedAt === null,
      )?.connection ?? null
    );
  }
  async getConnectionWithCredentialsForOwner(
    connectionId: string,
    userId: string,
  ): Promise<WhatsAppConnectionWithCredentialsRecord | null> {
    return (
      this.connections.find(
        (c) => c.connection.id === connectionId && c.connection.userId === userId,
      ) ?? null
    );
  }
  async findActiveConnectionOwnerByPhoneNumberId() {
    return null;
  }
  async persistVerifiedConnection(_input: PersistVerifiedConnectionInput) {
    return { status: 'DUPLICATE_USER_CONNECTION' as const };
  }
  async updateRefreshedConnection(_input: UpdateRefreshedConnectionInput) {
    return null;
  }
  async disconnectConnectionForOwner() {
    return null;
  }

  // MessagesRepository methods
  async getActiveConnectionContext(userId: string): Promise<ActiveConnectionContext | null> {
    const found = this.connections.find(
      (c) => c.connection.userId === userId && c.connection.disconnectedAt === null,
    )?.connection;
    if (!found) return null;
    return {
      id: found.id,
      wabaAccountId: found.wabaAccountId,
      wabaId: found.wabaId,
      phoneNumberId: found.phoneNumberId,
      displayPhoneNumber: found.displayPhoneNumber,
      businessDisplayName: found.businessDisplayName,
      connectionStatus: found.connectionStatus,
      tokenExpiresAt: found.tokenExpiresAt,
    };
  }

  async listTemplates(userId: string): Promise<MessageTemplateRecord[]> {
    return this.templates.filter((t) => t.userId === userId);
  }

  async getTemplateById(userId: string, templateId: string): Promise<MessageTemplateRecord | null> {
    return this.templates.find((t) => t.id === templateId && t.userId === userId) ?? null;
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
    const now = new Date();
    for (const tpl of templates) {
      const existing = this.templates.find(
        (t) => t.wabaAccountId === wabaAccountId && t.metaTemplateId === tpl.metaTemplateId,
      );
      if (existing) {
        existing.name = tpl.name;
        existing.language = tpl.language;
        existing.category = tpl.category;
        existing.status = tpl.status;
        existing.components = tpl.components;
        existing.lastSyncedAt = now;
        existing.updatedAt = now;
      } else {
        this.templates.push({
          id: crypto.randomUUID(),
          userId,
          wabaAccountId,
          metaTemplateId: tpl.metaTemplateId,
          name: tpl.name,
          language: tpl.language,
          category: tpl.category,
          status: tpl.status,
          components: tpl.components,
          lastSyncedAt: now,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    this.auditLogs.push(auditLog);
    return this.templates.filter((t) => t.userId === userId && t.wabaAccountId === wabaAccountId);
  }

  async resolveTargetContacts(
    userId: string,
    params: { contactIds: string[]; tagIds: string[]; selectAllEligible: boolean },
  ): Promise<{ contacts: EligibilityCandidateContact[]; missingContactIds: string[] }> {
    const owned = this.contacts.filter((c) => c.userId === userId && c.isActive && !c.archivedAt);
    if (params.selectAllEligible) {
      return { contacts: owned, missingContactIds: [] };
    }
    const idSet = new Set(params.contactIds);
    const tagSet = new Set(params.tagIds);
    const matched = owned.filter((c) => idSet.has(c.id) || c.tags.some((t) => tagSet.has(t.id)));
    const matchedIds = new Set(matched.map((c) => c.id));
    const missingContactIds = params.contactIds.filter((cid) => !matchedIds.has(cid));
    return { contacts: matched, missingContactIds };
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
    const now = new Date();
    const existing = params.draftId
      ? this.campaigns.find(
          (c) => c.id === params.draftId && c.userId === params.userId && c.status === 'DRAFT',
        )
      : undefined;

    if (existing) {
      Object.assign(existing, {
        whatsappConnectionId: params.whatsappConnectionId,
        templateId: params.templateId,
        title: params.title,
        messageType: params.messageType,
        messageBody: params.messageBody,
        templateName: params.templateName,
        templateLanguage: params.templateLanguage,
        templateVariables: params.templateVariables,
        selectedTagIds: params.selectedTagIds,
        targetContactIds: params.targetContactIds,
        scheduleMode: params.scheduleMode,
        scheduledForUtc: params.scheduledForUtc,
        timezone: params.timezone,
        totalRecipients: params.targetContactIds.length,
        updatedAt: now,
      });
      this.auditLogs.push(params.auditLog);
      return existing;
    }

    const created: DraftCampaignRecord = {
      id: params.draftId ?? crypto.randomUUID(),
      userId: params.userId,
      whatsappConnectionId: params.whatsappConnectionId,
      templateId: params.templateId,
      title: params.title,
      messageType: params.messageType,
      messageBody: params.messageBody,
      templateName: params.templateName,
      templateLanguage: params.templateLanguage,
      templateVariables: params.templateVariables,
      selectedTagIds: params.selectedTagIds,
      targetContactIds: params.targetContactIds,
      scheduleMode: params.scheduleMode,
      scheduledForUtc: params.scheduledForUtc,
      timezone: params.timezone,
      status: 'DRAFT',
      totalRecipients: params.targetContactIds.length,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.campaigns.push(created);
    this.auditLogs.push({ ...params.auditLog, entityId: created.id });
    return created;
  }

  async getDraftCampaignById(userId: string, draftId: string): Promise<DraftCampaignRecord | null> {
    return (
      this.campaigns.find((c) => c.id === draftId && c.userId === userId && !c.archivedAt) ?? null
    );
  }

  async archiveDraftCampaign(
    userId: string,
    draftId: string,
    auditLog: AuditLogInput,
  ): Promise<boolean> {
    const draft = this.campaigns.find(
      (c) => c.id === draftId && c.userId === userId && c.status === 'DRAFT' && !c.archivedAt,
    );
    if (!draft) return false;
    draft.archivedAt = new Date();
    draft.updatedAt = new Date();
    this.auditLogs.push(auditLog);
    return true;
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
    const now = new Date();
    let campaign = params.draftId
      ? this.campaigns.find((c) => c.id === params.draftId && c.userId === params.userId)
      : undefined;

    if (campaign) {
      Object.assign(campaign, {
        status: 'SCHEDULED' as CampaignStatus,
        scheduleMode: params.scheduleMode,
        scheduledForUtc: params.scheduledForUtc,
        timezone: params.timezone,
        totalRecipients: params.recipients.length,
        updatedAt: now,
      });
    } else {
      campaign = {
        id: crypto.randomUUID(),
        userId: params.userId,
        whatsappConnectionId: params.whatsappConnectionId,
        templateId: params.templateId,
        title: params.title,
        messageType: params.messageType,
        messageBody: params.messageBody,
        templateName: params.templateName,
        templateLanguage: params.templateLanguage,
        templateVariables: params.templateVariables,
        selectedTagIds: params.selectedTagIds,
        targetContactIds: params.recipients.map((r) => r.contactId),
        scheduleMode: params.scheduleMode,
        scheduledForUtc: params.scheduledForUtc,
        timezone: params.timezone,
        status: 'SCHEDULED',
        totalRecipients: params.recipients.length,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.campaigns.push(campaign);
    }

    const createdMsgs: ScheduledMessageRecord[] = [];
    for (const r of params.recipients) {
      const idempotencyKey = crypto
        .createHash('sha256')
        .update(`${params.userId}:${campaign.id}:${r.phoneE164}`)
        .digest('hex');

      const msg: ScheduledMessageRecord = {
        id: crypto.randomUUID(),
        userId: params.userId,
        campaignId: campaign.id,
        campaignTitle: campaign.title,
        contactId: r.contactId,
        whatsappConnectionId: params.whatsappConnectionId,
        templateId: params.templateId,
        recipientName: r.fullName,
        recipientPhoneE164: r.phoneE164,
        consentVerifiedAt: r.consentVerifiedAt,
        messageType: params.messageType,
        renderedBody: params.messageBody,
        templateName: params.templateName,
        templateLanguage: params.templateLanguage,
        templateVariables: params.templateVariables,
        idempotencyKey,
        status: 'SCHEDULED',
        scheduledForUtc: params.scheduledForUtc,
        timezone: params.timezone,
        retryCount: 0,
        maxRetries: 3,
        nextRetryAt: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        failedAt: null,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.messages.push(msg);
      createdMsgs.push(msg);
    }

    this.auditLogs.push({ ...params.auditLog, entityId: campaign.id });
    return { campaign, messages: createdMsgs };
  }

  private getCounts(userId: string): MessageSummaryCounts {
    const ownedMsgs = this.messages.filter((m) => m.userId === userId && !m.archivedAt);
    return {
      draftsCount: this.campaigns.filter(
        (c) => c.userId === userId && c.status === 'DRAFT' && !c.archivedAt,
      ).length,
      scheduledCount: ownedMsgs.filter((m) => ['SCHEDULED', 'PROCESSING'].includes(m.status))
        .length,
      sentCount: ownedMsgs.filter((m) => ['SENT', 'DELIVERED', 'READ'].includes(m.status)).length,
      failedCount: ownedMsgs.filter((m) => m.status === 'FAILED').length,
    };
  }

  async listDrafts(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<DraftCampaignRecord> & { totalPages: number; counts: MessageSummaryCounts }
  > {
    const filtered = this.campaigns.filter(
      (c) => c.userId === params.userId && c.status === 'DRAFT' && !c.archivedAt,
    );
    return {
      items: filtered.slice((params.page - 1) * params.pageSize, params.page * params.pageSize),
      totalCount: filtered.length,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(filtered.length / params.pageSize)),
      counts: this.getCounts(params.userId),
    };
  }

  async listScheduledMessages(params: {
    userId: string;
    view: 'SCHEDULED' | 'DRAFTS' | 'SENT' | 'FAILED' | 'ALL';
    status?: string;
    search?: string;
    campaignId?: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<ScheduledMessageRecord> & { totalPages: number; counts: MessageSummaryCounts }
  > {
    let list = this.messages.filter((m) => m.userId === params.userId && !m.archivedAt);
    if (params.view === 'SCHEDULED') {
      list = list.filter((m) => ['SCHEDULED', 'PROCESSING'].includes(m.status));
    } else if (params.view === 'SENT') {
      list = list.filter((m) => ['SENT', 'DELIVERED', 'READ'].includes(m.status));
    } else if (params.view === 'FAILED') {
      list = list.filter((m) => ['FAILED', 'CANCELLED'].includes(m.status));
    }
    if (params.status && params.status !== 'ALL') {
      list = list.filter((m) => m.status === params.status);
    }
    if (params.search?.trim()) {
      const q = params.search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.recipientName.toLowerCase().includes(q) ||
          m.recipientPhoneE164.toLowerCase().includes(q) ||
          m.renderedBody.toLowerCase().includes(q),
      );
    }
    return {
      items: list.slice((params.page - 1) * params.pageSize, params.page * params.pageSize),
      totalCount: list.length,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(list.length / params.pageSize)),
      counts: this.getCounts(params.userId),
    };
  }

  async getScheduledMessageById(
    userId: string,
    messageId: string,
    includeArchived = false,
  ): Promise<ScheduledMessageRecord | null> {
    return (
      this.messages.find(
        (m) => m.id === messageId && m.userId === userId && (includeArchived || !m.archivedAt),
      ) ?? null
    );
  }

  async listMessageDeliveryAttempts(userId: string, messageId: string) {
    const owned = this.messages.find((m) => m.id === messageId && m.userId === userId);
    if (!owned) return [];
    return this.deliveryAttempts
      .filter((a) => a.scheduledMessageId === messageId)
      .map((a) => ({
        id: a.id ?? crypto.randomUUID(),
        attemptNumber: a.attemptNumber,
        workerId: a.workerId ?? 'test-worker',
        outcome: a.outcome,
        httpStatus: a.httpStatus ?? null,
        metaMessageId: a.metaMessageId ?? null,
        errorCode: a.errorCode,
        errorMessage: a.errorMessage ?? null,
        attemptedAt: a.attemptedAt ?? new Date(),
      }));
  }

  async archiveScheduledMessage(
    userId: string,
    messageId: string,
    auditLog: AuditLogInput,
  ): Promise<boolean> {
    const msg = this.messages.find(
      (m) =>
        m.id === messageId && m.userId === userId && !m.archivedAt && m.status !== 'PROCESSING',
    );
    if (!msg) return false;
    msg.archivedAt = new Date();
    msg.updatedAt = new Date();
    this.auditLogs.push(auditLog);
    return true;
  }

  async restoreUserMessageOrDraft(
    userId: string,
    id: string,
    auditLog: AuditLogInput,
  ): Promise<'RESTORED_MESSAGE' | 'RESTORED_DRAFT' | 'NOT_FOUND' | 'CONFLICT'> {
    const msg = this.messages.find((m) => m.id === id && m.userId === userId);
    if (msg) {
      if (!msg.archivedAt) return 'CONFLICT';
      msg.archivedAt = null;
      msg.updatedAt = new Date();
      this.auditLogs.push(auditLog);
      return 'RESTORED_MESSAGE';
    }
    const draft = this.campaigns.find(
      (c) => c.id === id && c.userId === userId && c.status === 'DRAFT',
    );
    if (draft) {
      if (!draft.archivedAt) return 'CONFLICT';
      draft.archivedAt = null;
      draft.updatedAt = new Date();
      this.auditLogs.push(auditLog);
      return 'RESTORED_DRAFT';
    }
    return 'NOT_FOUND';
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
    const q = params.search?.toLowerCase();
    const msgs = this.messages.filter(
      (m) =>
        m.userId === params.userId &&
        Boolean(m.archivedAt) &&
        (!q ||
          m.recipientName.toLowerCase().includes(q) ||
          m.recipientPhoneE164.toLowerCase().includes(q) ||
          m.renderedBody.toLowerCase().includes(q)),
    );
    const drfs = this.campaigns.filter(
      (c) =>
        c.userId === params.userId &&
        c.status === 'DRAFT' &&
        Boolean(c.archivedAt) &&
        (!q ||
          (c.title ?? '').toLowerCase().includes(q) ||
          (c.messageBody ?? '').toLowerCase().includes(q)),
    );
    const offset = (params.page - 1) * params.pageSize;
    return {
      messages: msgs.slice(offset, offset + params.pageSize),
      drafts: drfs.slice(offset, offset + params.pageSize),
      totalMessagesCount: msgs.length,
      totalDraftsCount: drfs.length,
    };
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
    const msg = this.messages.find(
      (m) => m.id === params.messageId && m.userId === params.userId && !m.archivedAt,
    );
    if (!msg) return { status: 'NOT_FOUND' };
    if (msg.status !== 'SCHEDULED') return { status: 'CONFLICT' };
    if (params.renderedBody !== undefined) msg.renderedBody = params.renderedBody;
    if (params.scheduledForUtc !== undefined) msg.scheduledForUtc = params.scheduledForUtc;
    if (params.timezone !== undefined) msg.timezone = params.timezone;
    msg.updatedAt = new Date();
    this.auditLogs.push(params.auditLog);
    return { status: 'UPDATED', message: msg };
  }

  async cancelScheduledMessage(
    userId: string,
    messageId: string,
    auditLog: AuditLogInput,
  ): Promise<
    { status: 'CANCELLED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  > {
    const msg = this.messages.find(
      (m) => m.id === messageId && m.userId === userId && !m.archivedAt,
    );
    if (!msg) return { status: 'NOT_FOUND' };
    if (msg.status !== 'SCHEDULED') return { status: 'CONFLICT' };
    msg.status = 'CANCELLED';
    msg.cancelledAt = new Date();
    msg.updatedAt = new Date();
    this.auditLogs.push(auditLog);
    return { status: 'CANCELLED', message: msg };
  }

  async retryFailedMessage(params: {
    userId: string;
    messageId: string;
    newIdempotencyKey: string;
    auditLog: AuditLogInput;
  }): Promise<
    { status: 'REQUEUED'; message: ScheduledMessageRecord } | { status: 'NOT_FOUND' | 'CONFLICT' }
  > {
    const msg = this.messages.find(
      (m) => m.id === params.messageId && m.userId === params.userId && !m.archivedAt,
    );
    if (!msg) return { status: 'NOT_FOUND' };
    const contact = msg.contactId
      ? this.contacts.find((c) => c.id === msg.contactId && c.userId === params.userId)
      : undefined;
    if (
      msg.status !== 'FAILED' ||
      msg.metaMessageId !== null ||
      msg.retryCount >= msg.maxRetries ||
      !contact ||
      !contact.isActive ||
      Boolean(contact.archivedAt)
    ) {
      return { status: 'CONFLICT' };
    }
    msg.status = 'SCHEDULED';
    msg.idempotencyKey = params.newIdempotencyKey;
    msg.retryCount += 1;
    msg.scheduledForUtc = new Date();
    msg.failureCode = null;
    msg.failureReason = null;
    msg.failedAt = null;
    msg.updatedAt = new Date();
    this.auditLogs.push(params.auditLog);
    return { status: 'REQUEUED', message: msg };
  }

  async claimDueJobsForExecution(
    _workerId: string,
    limit: number,
  ): Promise<ScheduledMessageRecord[]> {
    const now = Date.now();
    const due = this.messages
      .filter((m) => {
        if (m.status !== 'SCHEDULED' || m.archivedAt) return false;
        const user = this.users.find((u) => u.id === m.userId);
        if (!user || user.deletedAt || user.accountStatus !== 'APPROVED') return false;
        return (
          m.scheduledForUtc.getTime() <= now && (!m.nextRetryAt || m.nextRetryAt.getTime() <= now)
        );
      })
      .slice(0, limit);
    for (const m of due) {
      m.status = 'PROCESSING';
    }
    return due;
  }

  async releaseStaleLocks(): Promise<number> {
    return 0;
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
    const msg = this.messages.find((m) => m.id === scheduledMessageId);
    if (!msg) return null;
    const user = this.users.find((u) => u.id === msg.userId);
    const connWithCreds = this.connections.find(
      (c) => c.connection.id === msg.whatsappConnectionId,
    );
    const contact = this.contacts.find((c) => c.id === msg.contactId && c.userId === msg.userId);
    const tpl = this.templates.find((t) => t.id === msg.templateId && t.userId === msg.userId);

    const ctx: WorkerExecutionContext = {
      message: { ...msg },
      messageArchivedAt: msg.archivedAt ?? null,
      userAccountStatus: user?.accountStatus ?? ACCOUNT_STATUSES.PENDING_APPROVAL,
      userDeletedAt: user?.deletedAt ?? null,
      connectionStatus: connWithCreds?.connection.connectionStatus ?? 'ERROR',
      connectionDisconnectedAt: connWithCreds?.connection.disconnectedAt ?? null,
      phoneNumberId: connWithCreds?.connection.phoneNumberId ?? '',
      wabaId: connWithCreds?.connection.wabaId ?? '',
      encryptedAccessToken: connWithCreds?.credentials.ciphertextBase64 ?? null,
      tokenIv: connWithCreds?.credentials.ivBase64 ?? null,
      tokenAuthTag: connWithCreds?.credentials.authTagBase64 ?? null,
      keyVersion: connWithCreds?.credentials.keyVersion ?? null,
      contactExists: Boolean(contact),
      contactIsActive: contact?.isActive ?? null,
      contactArchivedAt: contact?.archivedAt ?? null,
      contactValidationStatus: contact?.validationStatus ?? null,
      contactConsentStatus: contact?.consentStatus ?? null,
      contactPhoneE164: contact?.phoneE164 ?? null,
      contactLastInboundAt: contact?.lastInboundMessageAt ?? null,
      templateStatus: tpl?.status ?? null,
    };

    const recordAttempt = async (attempt: {
      outcome: 'ACCEPTED_BY_META' | 'FAILED_RETRYABLE' | 'FAILED_PERMANENT' | 'BLOCKED_PRECHECK';
      workerId: string;
      httpStatus?: number | null;
      metaMessageId?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    }) => {
      const attemptNum =
        this.deliveryAttempts.filter((a) => a.scheduledMessageId === msg.id).length + 1;
      this.deliveryAttempts.push({
        id: crypto.randomUUID(),
        scheduledMessageId: msg.id,
        attemptNumber: attemptNum,
        workerId: attempt.workerId,
        outcome: attempt.outcome,
        httpStatus: attempt.httpStatus ?? null,
        metaMessageId: attempt.metaMessageId ?? null,
        errorCode: attempt.errorCode ?? null,
        errorMessage: attempt.errorMessage ?? null,
        attemptedAt: new Date(),
      });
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
      msg.status = update.status;
      if (update.metaMessageId !== undefined) msg.metaMessageId = update.metaMessageId;
      if (update.retryCount !== undefined) msg.retryCount = update.retryCount;
      if (update.nextRetryAt !== undefined) msg.nextRetryAt = update.nextRetryAt;
      if (update.failureCode !== undefined) msg.failureCode = update.failureCode;
      if (update.failureReason !== undefined) msg.failureReason = update.failureReason;
      if (update.sentAt !== undefined) msg.sentAt = update.sentAt;
      if (update.failedAt !== undefined) msg.failedAt = update.failedAt;
      msg.updatedAt = new Date();
      return { ...msg };
    };

    return fn(ctx, { recordAttempt, updateJobState });
  }

  public inboundMessages: Array<{
    phoneNumberId: string;
    fromPhoneE164: string;
    metaMessageId: string;
    messageType: string;
    messageBody: string | null;
    receivedAt: Date;
  }> = [];
  public emailLogs: Array<{
    userId: string | null;
    recipientEmail: string;
    category: string;
    providerMessageId?: string;
    status: string;
    errorMessage?: string;
    dedupeKey?: string | null;
  }> = [];
  public inAppNotifications: Array<{ userId: string; category: string; title: string }> = [];
  public deliveryNotificationsEnabled = true;

  async applyMetaWebhookStatus(params: {
    metaMessageId: string;
    status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
    eventTimestamp: Date;
    failureCode?: string | null;
    failureReason?: string | null;
  }): Promise<ScheduledMessageRecord | null> {
    const msg = this.messages.find((m) => m.metaMessageId === params.metaMessageId);
    if (!msg) return null;

    // Monotonic progression:
    // READ & CANCELLED are strictly terminal.
    // DELIVERED accepts ONLY READ (protects against late FAILED or SENT duplicates).
    if (msg.status === 'READ' || msg.status === 'CANCELLED') {
      return { ...msg };
    }
    if (msg.status === 'DELIVERED' && params.status !== 'READ') {
      return { ...msg };
    }
    if (msg.status === params.status) {
      return { ...msg };
    }

    msg.status = params.status;
    if (params.status === 'SENT' && !msg.sentAt) msg.sentAt = params.eventTimestamp;
    if (params.status === 'DELIVERED') msg.deliveredAt = msg.deliveredAt ?? params.eventTimestamp;
    if (params.status === 'READ') {
      msg.deliveredAt = msg.deliveredAt ?? params.eventTimestamp;
      msg.readAt = msg.readAt ?? params.eventTimestamp;
    }
    if (params.status === 'FAILED') {
      msg.failedAt = params.eventTimestamp;
      msg.failureCode = params.failureCode ?? null;
      msg.failureReason = params.failureReason ?? null;
    }
    msg.updatedAt = new Date();
    return { ...msg };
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
    let recordedCount = 0;
    let optOutCount = 0;
    for (const ev of events) {
      const conn = this.connections.find(
        (c) => c.connection.phoneNumberId === ev.phoneNumberId && !c.connection.disconnectedAt,
      );
      if (!conn) continue;
      if (this.inboundMessages.some((m) => m.metaMessageId === ev.metaMessageId)) continue;
      this.inboundMessages.push(ev);
      recordedCount++;
      const contact = this.contacts.find(
        (c) => c.userId === conn.connection.userId && c.phoneE164 === ev.fromPhoneE164,
      );
      if (contact) {
        contact.lastInboundMessageAt = ev.receivedAt;
        const normalized = (ev.messageBody ?? '').trim().toUpperCase();
        if (normalized === 'STOP' || normalized === 'UNSUBSCRIBE') {
          if (contact.consentStatus !== 'OPTED_OUT') optOutCount++;
          contact.consentStatus = 'OPTED_OUT';
        }
      }
    }
    return { recordedCount, optOutCount };
  }

  async getMessageNotificationContext(scheduledMessageId: string) {
    const msg = this.messages.find((m) => m.id === scheduledMessageId);
    if (!msg) return null;
    const user = this.users.find((u) => u.id === msg.userId);
    if (!user) return null;
    return {
      userId: user.id,
      userEmail: user.email,
      userFullName: user.fullName,
      emailDeliveryNotifications: this.deliveryNotificationsEnabled,
      emailScheduleReminders: false,
    };
  }
}

async function seedApprovedUserWithWhatsAppAndContacts(
  store: InMemoryMessagingPlatformStore,
  cipher: WhatsAppTokenCipher,
  email: string,
  phoneE164: string,
) {
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword('StrongPass!2026');
  store.users.push({
    id: userId,
    email,
    passwordHash,
    fullName: email.split('@')[0]!,
    role: 'USER',
    accountStatus: ACCOUNT_STATUSES.APPROVED,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    lastLoginAt: new Date(),
    deletedAt: null,
    createdAt: new Date(),
  });

  const connId = crypto.randomUUID();
  const wabaAccountId = crypto.randomUUID();
  const encrypted = cipher.encryptToken(`EAAG_SECRET_TOKEN_${userId}`, {
    userId,
    connectionId: connId,
  });

  store.connections.push({
    connection: {
      id: connId,
      userId,
      wabaAccountId,
      metaBusinessId: 'biz_1',
      wabaId: `waba_${userId.slice(0, 6)}`,
      phoneNumberId: `pn_${crypto.randomUUID().slice(0, 6)}`,
      displayPhoneNumber: phoneE164,
      verifiedName: 'Verified Biz',
      businessDisplayName: 'Verified Biz',
      codeVerificationStatus: 'VERIFIED',
      qualityRating: 'GREEN',
      connectionStatus: 'CONNECTED',
      statusReason: null,
      tokenExpiresAt: new Date(Date.now() + 86400_000),
      lastVerifiedAt: new Date(),
      connectedAt: new Date(),
      disconnectedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    credentials: {
      ...encrypted,
      grantedScopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
      tokenExpiresAt: new Date(Date.now() + 86400_000),
    },
  });

  return { userId, connId, wabaAccountId };
}

async function loginAgent(app: ReturnType<typeof createApp>, email: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password: 'StrongPass!2026' });
  expect(res.status).toBe(200);
  return { agent, csrfToken: res.body.data.csrfToken as string };
}

function futureDateInKolkata(hoursAhead: number): { date: string; time: string } {
  const target = new Date(Date.now() + hoursAhead * 3600_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(target);
  const m: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') m[p.type] = p.value;
  return { date: `${m.year}-${m.month}-${m.day}`, time: `${m.hour}:${m.minute}` };
}

describe('WhatsApp Message Composer, Scheduling, Meta Compliance & n8n Execution (Prompt 08/10)', () => {
  it('converts Asia/Kolkata and DST-aware IANA local times cleanly to UTC and rejects invalid/gap dates', () => {
    const utc = convertLocalDateTimeToUtc('2026-07-15', '14:30', 'Asia/Kolkata');
    expect(utc.toISOString()).toBe('2026-07-15T09:00:00.000Z'); // IST +05:30

    // Invalid calendar date rejected
    expect(() => convertLocalDateTimeToUtc('2026-02-30', '10:00', 'Asia/Kolkata')).toThrow();
    // Nonexistent US spring-forward gap time (2026-03-08 02:30 in America/New_York) rejected
    expect(() => convertLocalDateTimeToUtc('2026-03-08', '02:30', 'America/New_York')).toThrow();
  });

  it('enforces eligibility, consent rules, Meta template & 24h rules, past-date rejection, and cross-tenant isolation', async () => {
    const envCfg = buildTestEnvConfig();
    const cipher = new WhatsAppTokenCipher(envCfg);
    const metaClient = new MockSchedulingMetaClient();
    const store = new InMemoryMessagingPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const messagesService = new MessagesService(store, store, metaClient, cipher);
    const app = createApp({ authService, messagesService, envConfig: envCfg });

    const alice = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'alice@example.com',
      '+91 98765 00001',
    );
    const bob = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'bob@example.com',
      '+91 98765 00002',
    );

    const vipTagId = crypto.randomUUID();
    const aliceOptedInId = crypto.randomUUID();
    const aliceUnknownId = crypto.randomUUID();
    const aliceOptedOutId = crypto.randomUUID();
    const bobContactId = crypto.randomUUID();

    store.contacts.push(
      {
        id: aliceOptedInId,
        userId: alice.userId,
        fullName: 'Alice OptIn',
        phoneE164: '+919876543210',
        validationStatus: 'VALID',
        validationError: null,
        consentStatus: 'OPTED_IN',
        isActive: true,
        lastInboundMessageAt: null,
        tags: [{ id: vipTagId, name: 'VIP' }],
      },
      {
        id: aliceUnknownId,
        userId: alice.userId,
        fullName: 'Alice Unknown',
        phoneE164: '+919876543211',
        validationStatus: 'VALID',
        validationError: null,
        consentStatus: 'UNKNOWN',
        isActive: true,
        lastInboundMessageAt: null,
        tags: [{ id: vipTagId, name: 'VIP' }],
      },
      {
        id: aliceOptedOutId,
        userId: alice.userId,
        fullName: 'Alice OptOut',
        phoneE164: '+919876543212',
        validationStatus: 'VALID',
        validationError: null,
        consentStatus: 'OPTED_OUT',
        isActive: true,
        lastInboundMessageAt: null,
        tags: [],
      },
      {
        id: bobContactId,
        userId: bob.userId,
        fullName: 'Bob Private',
        phoneE164: '+919876543299',
        validationStatus: 'VALID',
        validationError: null,
        consentStatus: 'OPTED_IN',
        isActive: true,
        lastInboundMessageAt: null,
        tags: [],
      },
    );

    const aliceAuth = await loginAgent(app, 'alice@example.com');
    const bobAuth = await loginAgent(app, 'bob@example.com');

    // Sync approved Meta templates
    const syncRes = await aliceAuth.agent
      .post('/api/v1/messages/templates/sync')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(syncRes.status).toBe(200);
    const approvedTpl = syncRes.body.data.templates.find(
      (t: { status: string }) => t.status === 'APPROVED',
    );
    const pendingTpl = syncRes.body.data.templates.find(
      (t: { status: string }) => t.status === 'PENDING',
    );

    // 1. Eligibility check exposes separate eligible & ineligible counts + blocks Bob's contact
    const eligRes = await aliceAuth.agent.get(
      `/api/v1/messages/eligibility?contactIds=${aliceOptedInId},${aliceUnknownId},${aliceOptedOutId},${bobContactId}&messageType=TEMPLATE&templateId=${approvedTpl.id}`,
    );
    expect(eligRes.status).toBe(200);
    expect(eligRes.body.data.summary).toEqual({
      requestedCount: 4,
      eligibleCount: 1,
      ineligibleCount: 3,
    });

    // 2. Reject SESSION_TEXT when recipient has no inbound 24h Meta customer service window
    const future = futureDateInKolkata(3);
    const windowBlockedRes = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        messageType: 'SESSION_TEXT',
        messageBody: 'Free-form broadcast attempt',
        contactIds: [aliceOptedInId],
        scheduleMode: 'LATER',
        scheduledDate: future.date,
        scheduledTime: future.time,
        timezone: 'Asia/Kolkata',
      });
    expect(windowBlockedRes.status).toBe(400);
    expect(windowBlockedRes.body.error.code).toBe('RECIPIENTS_INELIGIBLE');

    // 3. Reject PENDING template
    const pendingTplRes = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        messageType: 'TEMPLATE',
        templateId: pendingTpl.id,
        templateVariables: [],
        contactIds: [aliceOptedInId],
        scheduleMode: 'LATER',
        scheduledDate: future.date,
        scheduledTime: future.time,
        timezone: 'Asia/Kolkata',
      });
    expect(pendingTplRes.status).toBe(400);

    // 4. Reject past schedule time
    const pastRes = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        messageType: 'TEMPLATE',
        templateId: approvedTpl.id,
        templateVariables: ['Alice', '#104'],
        contactIds: [aliceOptedInId],
        scheduleMode: 'LATER',
        scheduledDate: '2025-01-01',
        scheduledTime: '09:00',
        timezone: 'Asia/Kolkata',
      });
    expect(pastRes.status).toBe(400);

    // 5. Tag-based schedule succeeds for eligible OPTED_IN contact while strictly excluding UNKNOWN
    const tagSchedRes = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        title: 'VIP Order Confirmations 👋',
        messageType: 'TEMPLATE',
        templateId: approvedTpl.id,
        templateVariables: ['Priya', 'ORD-901'],
        tagIds: [vipTagId],
        scheduleMode: 'LATER',
        scheduledDate: future.date,
        scheduledTime: future.time,
        timezone: 'Asia/Kolkata',
      });
    expect(tagSchedRes.status).toBe(201);
    expect(tagSchedRes.body.data.scheduledMessages).toHaveLength(1);
    expect(tagSchedRes.body.data.scheduledMessages[0].renderedBody).toBe(
      'Hi Priya, your order ORD-901 is confirmed.',
    );
    expect(tagSchedRes.body.data.excludedIneligibleRecipients).toHaveLength(1);
    const aliceMsgId = tagSchedRes.body.data.scheduledMessages[0].id as string;

    // 6. Cross-tenant isolation: Bob cannot read, edit, or cancel Alice's scheduled message
    expect((await bobAuth.agent.get(`/api/v1/messages/${aliceMsgId}`)).status).toBe(404);
    expect(
      (
        await bobAuth.agent
          .post(`/api/v1/messages/${aliceMsgId}/cancel`)
          .set('X-CSRF-Token', bobAuth.csrfToken)
      ).status,
    ).toBe(404);

    // 7. Alice can edit schedule time then cancel cleanly
    const later = futureDateInKolkata(6);
    const editRes = await aliceAuth.agent
      .patch(`/api/v1/messages/${aliceMsgId}`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        scheduledDate: later.date,
        scheduledTime: later.time,
        timezone: 'Asia/Kolkata',
      });
    expect(editRes.status).toBe(200);

    const cancelRes = await aliceAuth.agent
      .post(`/api/v1/messages/${aliceMsgId}/cancel`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.message.status).toBe('CANCELLED');

    // Editing or cancelling after CANCELLED returns 409 Conflict
    const cancelAgain = await aliceAuth.agent
      .post(`/api/v1/messages/${aliceMsgId}/cancel`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(cancelAgain.status).toBe(409);
  });

  it('supports draft lifecycle, atomic n8n execution, idempotency, retry limits, Meta error backoff, and webhook status progression', async () => {
    const envCfg = buildTestEnvConfig();
    const cipher = new WhatsAppTokenCipher(envCfg);
    const metaClient = new MockSchedulingMetaClient();
    const store = new InMemoryMessagingPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const messagesService = new MessagesService(store, store, metaClient, cipher);
    const app = createApp({ authService, messagesService, envConfig: envCfg });

    const alice = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'alice2@example.com',
      '+91 98765 00003',
    );
    const contactId = crypto.randomUUID();
    store.contacts.push({
      id: contactId,
      userId: alice.userId,
      fullName: 'Kiran Patel',
      phoneE164: '+919876500099',
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'OPTED_IN',
      isActive: true,
      lastInboundMessageAt: new Date(),
      tags: [],
    });

    const aliceAuth = await loginAgent(app, 'alice2@example.com');
    await aliceAuth.agent
      .post('/api/v1/messages/templates/sync')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    const tplId = store.templates.find((t) => t.status === 'APPROVED')!.id;

    // 1. Save draft, archive second draft (non-destructive), list active drafts cleanly
    const draft1 = await aliceAuth.agent
      .post('/api/v1/messages')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        title: 'Appointment Draft',
        messageType: 'TEMPLATE',
        templateId: tplId,
        templateVariables: ['Kiran', '#42'],
        contactIds: [contactId],
        timezone: 'Asia/Kolkata',
      });
    expect(draft1.status).toBe(201);
    const draftId = draft1.body.data.draft.id as string;

    const draft2 = await aliceAuth.agent
      .post('/api/v1/messages')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        title: 'Obsolete Draft',
        messageType: 'TEMPLATE',
        templateId: tplId,
        templateVariables: ['Kiran', '#99'],
        contactIds: [contactId],
        timezone: 'Asia/Kolkata',
      });
    expect(draft2.status).toBe(201);
    const draft2Id = draft2.body.data.draft.id as string;

    // Legacy DELETE route on drafts/messages is removed (404)
    expect(
      (
        await aliceAuth.agent
          .delete(`/api/v1/messages/${draft2Id}`)
          .set('X-CSRF-Token', aliceAuth.csrfToken)
      ).status,
    ).toBe(404);

    // Reversibly archive draft2 -> disappears from active draft list, row kept with archivedAt
    const archiveDraftRes = await aliceAuth.agent
      .post(`/api/v1/messages/${draft2Id}/archive`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(archiveDraftRes.status).toBe(200);
    expect(store.campaigns.find((c) => c.id === draft2Id)?.archivedAt).toBeInstanceOf(Date);

    const listDrafts = await aliceAuth.agent.get('/api/v1/messages?view=DRAFTS');
    expect(listDrafts.status).toBe(200);
    expect(listDrafts.body.data.items).toHaveLength(1);
    expect(listDrafts.body.data.items[0].id).toBe(draftId);

    // Schedule NOW promoting draft
    const schedNow = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        draftId,
        messageType: 'TEMPLATE',
        templateId: tplId,
        templateVariables: ['Kiran', '#42'],
        contactIds: [contactId],
        scheduleMode: 'NOW',
        timezone: 'Asia/Kolkata',
      });
    expect(schedNow.status).toBe(201);
    const msgId = schedNow.body.data.scheduledMessages[0].id as string;

    // 2. Unauthenticated n8n endpoint call rejected (401)
    const unauthN8n = await request(app).post('/api/v1/automation/messages/claim-due').send({});
    expect(unauthN8n.status).toBe(401);

    // 3. Signed n8n claim-due succeeds and never exposes tokens
    const claimBody = JSON.stringify({ workerId: 'n8n-prod-1', limit: 10 });
    const ts1 = String(Math.floor(Date.now() / 1000));
    const sig1 = signN8nPayload({ timestamp: ts1, rawBody: claimBody, secret: TEST_N8N_SECRET });
    const claimRes = await request(app)
      .post('/api/v1/automation/messages/claim-due')
      .set('Content-Type', 'application/json')
      .set('X-N8N-API-Key', TEST_N8N_API_KEY)
      .set('X-N8N-Timestamp', ts1)
      .set('X-N8N-Signature', sig1)
      .send(claimBody);
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.data.jobs).toHaveLength(1);
    expect(JSON.stringify(claimRes.body)).not.toContain('EAAG_SECRET_TOKEN');

    // 4. Execute fails with 429 retryable -> schedules automatic retry cleanly
    metaClient.nextError = new AppError({
      statusCode: 429,
      code: 'META_RATE_LIMITED',
      message: 'Rate limited',
    });
    const execBody = JSON.stringify({ workerId: 'n8n-prod-1' });
    const execSig = signN8nPayload({ timestamp: ts1, rawBody: execBody, secret: TEST_N8N_SECRET });
    const retryRes = await request(app)
      .post(`/api/v1/automation/messages/${msgId}/execute`)
      .set('Content-Type', 'application/json')
      .set('X-N8N-API-Key', TEST_N8N_API_KEY)
      .set('X-N8N-Timestamp', ts1)
      .set('X-N8N-Signature', execSig)
      .send(execBody);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.outcome).toBe('RETRY_SCHEDULED');
    expect(metaClient.sentRequests).toHaveLength(0);

    // 5. Simulate permanent Meta 400 error -> marks FAILED, user retries cleanly -> succeeds SENT (NOT DELIVERED)
    metaClient.nextError = new AppError({
      statusCode: 400,
      code: 'META_API_ERR_131026',
      message: 'Recipient temporarily unreachable',
    });
    const failRes = await messagesService.executeScheduledJob(msgId, 'worker-2');
    expect(failRes.outcome).toBe('FAILED');
    expect(failRes.status).toBe('FAILED');

    const manualRetry = await aliceAuth.agent
      .post(`/api/v1/messages/${msgId}/retry`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(manualRetry.status).toBe(200);
    expect(manualRetry.body.data.message.status).toBe('SCHEDULED');

    metaClient.nextError = null;
    const sentRes = await messagesService.executeScheduledJob(msgId, 'worker-2');
    expect(sentRes.outcome).toBe('SENT');
    expect(sentRes.status).toBe('SENT'); // Never marks DELIVERED synchronously
    expect(sentRes.metaMessageId).toBeTruthy();
    expect(metaClient.sentRequests).toHaveLength(1);

    // 6. Idempotency check: re-executing same job does NOT call Meta again
    const dupRes = await messagesService.executeScheduledJob(msgId, 'worker-2');
    expect(dupRes.outcome).toBe('ALREADY_HANDLED');
    expect(metaClient.sentRequests).toHaveLength(1);

    // 7. Verified Meta webhook transitions SENT -> DELIVERED -> READ
    const webhookBody = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: sentRes.metaMessageId,
                    status: 'delivered',
                    timestamp: Math.floor(Date.now() / 1000),
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const whSig = `sha256=${crypto
      .createHmac('sha256', TEST_META_APP_SECRET)
      .update(webhookBody)
      .digest('hex')}`;
    const whRes = await request(app)
      .post('/api/v1/webhooks/meta')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', whSig)
      .send(webhookBody);
    expect(whRes.status).toBe(200);
    expect(whRes.body.data.updatedCount).toBe(1);
    expect(store.messages[0]?.status).toBe('DELIVERED');

    // Monotonic READ progression after DELIVERED must advance, and late SENT/FAILED cannot downgrade READ
    await messagesService.processMetaWebhookStatuses([
      {
        metaMessageId: sentRes.metaMessageId!,
        status: 'read',
        timestampEpochSec: Math.floor(Date.now() / 1000) + 5,
      },
      {
        metaMessageId: sentRes.metaMessageId!,
        status: 'delivered',
        timestampEpochSec: Math.floor(Date.now() / 1000) + 6,
      },
      {
        metaMessageId: sentRes.metaMessageId!,
        status: 'failed',
        timestampEpochSec: Math.floor(Date.now() / 1000) + 7,
        errorCode: '131026',
        errorMessage: 'Out of order noise',
      },
    ]);
    expect(store.messages[0]?.status).toBe('READ');
    expect(store.messages[0]?.readAt).toBeInstanceOf(Date);
    expect(store.messages[0]?.deliveredAt).toBeInstanceOf(Date);
  }, 15000);

  it('blocks dispatch precheck cleanly if contact opted out after scheduling and verifies 0007 migration RLS structure', async () => {
    const envCfg = buildTestEnvConfig();
    const cipher = new WhatsAppTokenCipher(envCfg);
    const metaClient = new MockSchedulingMetaClient();
    const store = new InMemoryMessagingPlatformStore();
    const messagesService = new MessagesService(store, store, metaClient, cipher);

    const alice = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'alice3@example.com',
      '+91 98765 00004',
    );
    const contactId = crypto.randomUUID();
    store.contacts.push({
      id: contactId,
      userId: alice.userId,
      fullName: 'OptOut Later',
      phoneE164: '+919876500123',
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'OPTED_IN',
      isActive: true,
      lastInboundMessageAt: new Date(),
      tags: [],
    });

    const scheduled = await messagesService.scheduleMessage(
      alice.userId,
      {
        messageType: 'SESSION_TEXT',
        messageBody: 'Follow up',
        templateVariables: [],
        contactIds: [contactId],
        tagIds: [],
        selectAllEligible: false,
        scheduleMode: 'NOW',
        timezone: 'Asia/Kolkata',
      },
      { ipAddress: null, userAgent: null, requestId: null },
    );

    // Recipient opts out BEFORE worker executes job -> worker blocks Meta API call
    store.contacts[0]!.consentStatus = 'OPTED_OUT';
    const execOutcome = await messagesService.executeScheduledJob(
      scheduled.scheduledMessages[0]!.id,
      'worker-guard',
    );
    expect(execOutcome.outcome).toBe('FAILED');
    expect(execOutcome.failureReason).toContain('opted out');
    expect(metaClient.sentRequests).toHaveLength(0);

    // Structural verification of Migration 0007 RLS & security protections
    const repoRoot = path.resolve(process.cwd(), '..');
    const sql0007 = fs.readFileSync(
      path.join(repoRoot, 'database', 'migrations', '0007_message_scheduling.sql'),
      'utf8',
    );
    for (const tbl of [
      'whatsapp_message_templates',
      'message_campaigns',
      'scheduled_messages',
      'message_delivery_attempts',
    ]) {
      expect(sql0007).toContain(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`);
      expect(sql0007).toContain(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY;`);
    }
    expect(sql0007).toContain(
      'CREATE POLICY message_delivery_attempts_deny_client ON message_delivery_attempts',
    );
    expect(sql0007).toContain('FOR ALL USING (FALSE)');
    expect(sql0007).not.toMatch(/\bn8n\./i);
  });

  it('handles Meta inbound messages (opening 24h window & STOP opt-out), preserves DELIVERED against late FAILED webhooks, and dispatches deduplicated email alerts cleanly', async () => {
    const envCfg = buildTestEnvConfig();
    const cipher = new WhatsAppTokenCipher(envCfg);
    const metaClient = new MockSchedulingMetaClient();
    const store = new InMemoryMessagingPlatformStore();
    const sentMailLog: Array<{ category: string; toEmail: string; subject: string }> = [];
    const seenDedupeKeys = new Set<string>();
    let failEmailNext = false;

    const spyBrevo: BrevoEmailSender = {
      sendEmail: async (reqPayload) => {
        if (failEmailNext) {
          failEmailNext = false;
          throw new Error('Transient Brevo email outage');
        }
        sentMailLog.push({
          category: reqPayload.category,
          toEmail: reqPayload.toEmail,
          subject: reqPayload.subject,
        });
        return { status: 'SENT', messageId: `<brevo-${sentMailLog.length}@example>` };
      },
    };

    const messagesService = new MessagesService(store, store, metaClient, cipher, spyBrevo, {
      recordEmailDelivery: async (entry) => {
        store.emailLogs.push(entry);
        if (entry.dedupeKey) seenDedupeKeys.add(entry.dedupeKey);
      },
      hasEmailDeliveryByDedupeKey: async (key) => seenDedupeKeys.has(key),
      createInAppNotifications: async (items) => {
        for (const item of items) {
          store.inAppNotifications.push({
            userId: item.userId,
            category: item.category,
            title: item.title,
          });
        }
      },
    });

    const brevoEvents: Array<{ providerMessageId: string; eventStatus: string }> = [];
    const authService = new AuthService({ repository: store, emailSender: spyBrevo });
    const app = createApp({
      authService,
      messagesService,
      envConfig: envCfg,
      userDashboardRepository: {
        recordBrevoWebhookEvents: async (events) => {
          brevoEvents.push(
            ...events.map((e) => ({
              providerMessageId: e.providerMessageId,
              eventStatus: e.eventStatus,
            })),
          );
          return events.length;
        },
      },
    });

    const alice = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'alice.notify@example.com',
      '+91 98765 00008',
    );
    const contactId = crypto.randomUUID();
    store.contacts.push({
      id: contactId,
      userId: alice.userId,
      fullName: 'Window Customer',
      phoneE164: '+14155553333',
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'OPTED_IN',
      isActive: true,
      lastInboundMessageAt: null, // No active 24h window yet
      tags: [],
    });

    // Before inbound customer message, SESSION_TEXT is ineligible due to missing 24h window
    const beforeEligibility = await messagesService.checkEligibility(alice.userId, {
      messageType: 'SESSION_TEXT',
      contactIds: [contactId],
      tagIds: [],
      selectAllEligible: false,
    });
    expect(beforeEligibility.summary.eligibleCount).toBe(0);
    expect(beforeEligibility.ineligibleRecipients[0]?.code).toBe('META_24H_WINDOW_REQUIRED');

    // 1. Signed Meta inbound webhook arrives from customer -> opens 24h window cleanly
    const inboundPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: {
                  phone_number_id: store.connections[0]!.connection.phoneNumberId,
                },
                messages: [
                  {
                    id: 'wamid.inbound.001',
                    from: '14155553333',
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'text',
                    text: { body: 'Hi, checking my order status' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const inboundRaw = JSON.stringify(inboundPayload);
    const inboundSig = `sha256=${crypto
      .createHmac('sha256', TEST_META_APP_SECRET)
      .update(inboundRaw)
      .digest('hex')}`;

    const inboundRes = await request(app)
      .post('/api/v1/webhooks/meta')
      .set('X-Hub-Signature-256', inboundSig)
      .set('Content-Type', 'application/json')
      .send(inboundRaw);
    expect(inboundRes.status).toBe(200);
    expect(inboundRes.body.data.inboundRecordedCount).toBe(1);

    // Now 24h SESSION_TEXT window is open and eligible
    const afterEligibility = await messagesService.checkEligibility(alice.userId, {
      messageType: 'SESSION_TEXT',
      contactIds: [contactId],
      tagIds: [],
      selectAllEligible: false,
    });
    expect(afterEligibility.summary.eligibleCount).toBe(1);

    // Schedule and execute job -> sends Meta WhatsApp + deduplicated SCHEDULE_CONFIRMATION email
    const scheduled = await messagesService.scheduleMessage(
      alice.userId,
      {
        messageType: 'SESSION_TEXT',
        messageBody: 'Thanks for reaching out!',
        templateVariables: [],
        contactIds: [contactId],
        tagIds: [],
        selectAllEligible: false,
        scheduleMode: 'NOW',
        timezone: 'UTC',
      },
      { ipAddress: null, userAgent: null, requestId: null },
    );
    const msgId = scheduled.scheduledMessages[0]!.id;

    // Even if Brevo throws transiently, Meta WhatsApp executes once cleanly and never retries Meta
    failEmailNext = true;
    const execOutcome = await messagesService.executeScheduledJob(msgId, 'worker-email-test');
    expect(execOutcome.outcome).toBe('SENT');
    expect(metaClient.sentRequests).toHaveLength(1);

    // Next normal job sends confirmation email cleanly
    const secondScheduled = await messagesService.scheduleMessage(
      alice.userId,
      {
        messageType: 'SESSION_TEXT',
        messageBody: 'Second message notice',
        templateVariables: [],
        contactIds: [contactId],
        tagIds: [],
        selectAllEligible: false,
        scheduleMode: 'NOW',
        timezone: 'UTC',
      },
      { ipAddress: null, userAgent: null, requestId: null },
    );
    const secondExec = await messagesService.executeScheduledJob(
      secondScheduled.scheduledMessages[0]!.id,
      'worker-email-test',
    );
    expect(secondExec.outcome).toBe('SENT');
    expect(
      sentMailLog.filter(
        (m) => m.category === 'SCHEDULE_CONFIRMATION' && m.toEmail === 'alice.notify@example.com',
      ),
    ).toHaveLength(1);

    // Late FAILED webhook after DELIVERED does NOT downgrade status or emit failure email
    const wamid2 = secondExec.metaMessageId!;
    await messagesService.processMetaWebhookStatuses([
      { metaMessageId: wamid2, status: 'delivered', timestampEpochSec: 1796630100 },
      {
        metaMessageId: wamid2,
        status: 'failed',
        timestampEpochSec: 1796630200,
        errorCode: '131026',
        errorMessage: 'Late noise',
      },
    ]);
    expect(
      store.messages.find((m) => m.id === secondScheduled.scheduledMessages[0]!.id)?.status,
    ).toBe('DELIVERED');
    expect(sentMailLog.some((m) => m.category === 'MESSAGE_FAILURE_ALERT')).toBe(false);

    // 2. Inbound "STOP" keyword automatically revokes consent to OPTED_OUT
    const stopPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: store.connections[0]!.connection.phoneNumberId },
                messages: [
                  {
                    id: 'wamid.inbound.stop.002',
                    from: '14155553333',
                    timestamp: String(Math.floor(Date.now() / 1000) + 10),
                    type: 'text',
                    text: { body: 'STOP' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const stopRaw = JSON.stringify(stopPayload);
    const stopSig = `sha256=${crypto
      .createHmac('sha256', TEST_META_APP_SECRET)
      .update(stopRaw)
      .digest('hex')}`;
    const stopRes = await request(app)
      .post('/api/v1/webhooks/meta')
      .set('X-Hub-Signature-256', stopSig)
      .set('Content-Type', 'application/json')
      .send(stopRaw);
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.data.optOutCount).toBe(1);
    expect(store.contacts.find((c) => c.id === contactId)?.consentStatus).toBe('OPTED_OUT');

    // 3. Brevo delivery webhook enforces authentication and updates telemetry cleanly with Bearer secret
    const brevoUnauthRes = await request(app)
      .post('/api/v1/webhooks/brevo')
      .send({
        event: 'delivered',
        'message-id': '<brevo-1@example>',
        ts_epoch: Math.floor(Date.now() / 1000),
      });
    expect(brevoUnauthRes.status).toBe(401);

    const brevoWhRes = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', `Bearer ${TEST_BREVO_WEBHOOK_SECRET}`)
      .send({
        event: 'delivered',
        'message-id': '<brevo-1@example>',
        ts_epoch: Math.floor(Date.now() / 1000),
      });
    expect(brevoWhRes.status).toBe(200);
  });

  it('preserves recipient snapshots when contact is archived, blocks retries until contact restore, and executes cleanly after restore', async () => {
    const envCfg = buildTestEnvConfig();
    const cipher = new WhatsAppTokenCipher(envCfg);
    const metaClient = new MockSchedulingMetaClient();
    const store = new InMemoryMessagingPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const messagesService = new MessagesService(store, store, metaClient, cipher);
    const app = createApp({ authService, messagesService, envConfig: envCfg });

    const alice = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'alice.archive.retry@example.com',
      '+91 98765 00044',
    );
    const contactId = crypto.randomUUID();
    store.contacts.push({
      id: contactId,
      userId: alice.userId,
      fullName: 'Archived Contact Snapshot',
      phoneE164: '+919876500045',
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'OPTED_IN',
      isActive: true,
      archivedAt: null,
      lastInboundMessageAt: new Date(),
      tags: [],
    });

    const aliceAuth = await loginAgent(app, 'alice.archive.retry@example.com');
    const schedRes = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        messageType: 'SESSION_TEXT',
        messageBody: 'Appointment update',
        contactIds: [contactId],
        scheduleMode: 'NOW',
        timezone: 'UTC',
      });
    expect(schedRes.status).toBe(201);
    const msgId = schedRes.body.data.scheduledMessages[0].id as string;

    // Permanent Meta failure puts message in FAILED state without metaMessageId
    metaClient.nextError = new AppError({
      statusCode: 400,
      code: 'META_RECIPIENT_INVALID',
      message: 'Temporary issue',
    });
    await messagesService.executeScheduledJob(msgId, 'worker-archive-test');
    expect(store.messages[0]?.status).toBe('FAILED');

    // Archive contact -> scheduled message preserves recipientName & phoneE164 snapshot
    const contactRef = store.contacts[0]!;
    contactRef.isActive = false;
    contactRef.archivedAt = new Date();

    const listFailed = await aliceAuth.agent.get('/api/v1/messages?view=FAILED');
    expect(listFailed.status).toBe(200);
    expect(listFailed.body.data.items[0]).toMatchObject({
      id: msgId,
      recipientName: 'Archived Contact Snapshot',
      recipientPhoneE164: '+919876500045',
    });

    // Retry must be blocked while recipient contact is archived
    const blockedRetry = await aliceAuth.agent
      .post(`/api/v1/messages/${msgId}/retry`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(blockedRetry.status).toBeGreaterThanOrEqual(400);
    expect(blockedRetry.status).toBeLessThan(500);

    // Restore contact -> retry succeeds cleanly
    contactRef.isActive = true;
    contactRef.archivedAt = null;
    const restoredRetry = await aliceAuth.agent
      .post(`/api/v1/messages/${msgId}/retry`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(restoredRetry.status).toBe(200);
    expect(restoredRetry.body.data.message.status).toBe('SCHEDULED');
  });

  it('exposes deliveryAttempts in message details, emits DELIVERED notifications, and supports user archive/restore', async () => {
    const envCfg = buildTestEnvConfig();
    const cipher = new WhatsAppTokenCipher(envCfg);
    const metaClient = new MockSchedulingMetaClient();
    const store = new InMemoryMessagingPlatformStore();
    const sentEmails: Array<{ category: string; toEmail: string }> = [];
    const seenDedupe = new Set<string>();
    const emailSender: BrevoEmailSender = {
      sendEmail: async (req) => {
        sentEmails.push({ category: req.category, toEmail: req.toEmail });
        return { status: 'SENT', messageId: `<brevo-${sentEmails.length}@test>` };
      },
    };
    const authService = new AuthService({ repository: store, emailSender });
    const messagesService = new MessagesService(store, store, metaClient, cipher, emailSender, {
      recordEmailDelivery: async (entry) => {
        if (entry.dedupeKey) seenDedupe.add(entry.dedupeKey);
        store.emailLogs.push(entry);
      },
      hasEmailDeliveryByDedupeKey: async (k) => seenDedupe.has(k),
      createInAppNotifications: async (items) => {
        store.inAppNotifications.push(
          ...items.map((i) => ({ userId: i.userId, category: i.category, title: i.title })),
        );
      },
    });
    const app = createApp({ authService, messagesService, envConfig: envCfg });

    const alice = await seedApprovedUserWithWhatsAppAndContacts(
      store,
      cipher,
      'alice.history.archive@example.com',
      '+91 98765 00077',
    );
    const contactId = crypto.randomUUID();
    store.contacts.push({
      id: contactId,
      userId: alice.userId,
      fullName: 'Audit Recipient',
      phoneE164: '+919876500078',
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'OPTED_IN',
      isActive: true,
      archivedAt: null,
      lastInboundMessageAt: new Date(),
      tags: [],
    });

    const aliceAuth = await loginAgent(app, 'alice.history.archive@example.com');
    const draftRes = await aliceAuth.agent
      .post('/api/v1/messages')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        title: 'Restorable Draft',
        messageType: 'SESSION_TEXT',
        messageBody: 'Draft body',
        contactIds: [contactId],
        scheduleMode: 'NOW',
        timezone: 'UTC',
      });
    expect(draftRes.status).toBe(201);
    const draftId = (draftRes.body.data.draft?.id ??
      draftRes.body.data.campaign?.id ??
      draftRes.body.data.id) as string;
    expect(draftId).toBeTruthy();

    const schedRes = await aliceAuth.agent
      .post('/api/v1/messages/schedule')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        messageType: 'SESSION_TEXT',
        messageBody: 'Permanent history check',
        contactIds: [contactId],
        scheduleMode: 'NOW',
        timezone: 'UTC',
      });
    expect(schedRes.status).toBe(201);
    const msgId = schedRes.body.data.scheduledMessages[0].id as string;

    const exec = await messagesService.executeScheduledJob(msgId, 'worker-phase-c');
    expect(exec.outcome).toBe('SENT');

    // Delivered webhook emits in-app + email delivery notification
    await messagesService.processMetaWebhookStatuses([
      { metaMessageId: exec.metaMessageId!, status: 'delivered', timestampEpochSec: 1796630500 },
    ]);
    expect(store.inAppNotifications.some((n) => n.category === 'MESSAGE_DELIVERED')).toBe(true);
    expect(sentEmails.some((e) => e.category === 'MESSAGE_DELIVERED_ALERT')).toBe(true);

    // GET /messages/:id includes worker deliveryAttempts alongside statusHistory
    const detailsRes = await aliceAuth.agent.get(`/api/v1/messages/${msgId}`);
    expect(detailsRes.status).toBe(200);
    expect(detailsRes.body.data.item.deliveryAttempts).toHaveLength(1);
    expect(detailsRes.body.data.item.deliveryAttempts[0]).toMatchObject({
      attemptNumber: 1,
      workerId: 'worker-phase-c',
      outcome: 'ACCEPTED_BY_META',
    });

    // Archive both scheduled message & draft -> visible on /messages/archived -> restore both cleanly
    const archMsgRes = await aliceAuth.agent
      .post(`/api/v1/messages/${msgId}/archive`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(archMsgRes.status).toBe(200);

    const archDraftRes = await aliceAuth.agent
      .post(`/api/v1/messages/${draftId}/archive`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(archDraftRes.status).toBe(200);

    // Details remain readable while archived
    const archivedDetailsRes = await aliceAuth.agent.get(`/api/v1/messages/${msgId}`);
    expect(archivedDetailsRes.status).toBe(200);

    const archivedListRes = await aliceAuth.agent.get('/api/v1/messages/archived');
    expect(archivedListRes.status).toBe(200);
    expect(archivedListRes.body.data.messages).toHaveLength(1);
    expect(archivedListRes.body.data.drafts).toHaveLength(1);

    const restoreMsgRes = await aliceAuth.agent
      .post(`/api/v1/messages/${msgId}/restore`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(restoreMsgRes.status).toBe(200);

    const restoreDraftRes = await aliceAuth.agent
      .post(`/api/v1/messages/${draftId}/restore`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(restoreDraftRes.status).toBe(200);

    // Restoring already-active item conflicts cleanly
    const doubleRestore = await aliceAuth.agent
      .post(`/api/v1/messages/${msgId}/restore`)
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    expect(doubleRestore.status).toBe(409);
  });
});
