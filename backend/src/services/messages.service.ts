import crypto from 'node:crypto';
import { defaultBrevoSender, type BrevoEmailSender } from '../integrations/brevo/brevoClient';
import {
  buildScheduledMessageDeliveredEmail,
  buildScheduledMessageFailedEmail,
  buildScheduledMessageSentEmail,
} from '../integrations/brevo/brevoTemplates';
import { defaultMetaGraphClient, type MetaGraphClient } from '../integrations/meta/metaClient';
import {
  defaultMessagesRepository,
  type ActiveConnectionContext,
  type DraftCampaignRecord,
  type EligibilityCandidateContact,
  type MessagesRepository,
  type MessageSummaryCounts,
  type MessageTemplateRecord,
  type MessageType,
  type ScheduledMessageRecord,
} from '../repositories/messages.repository';
import {
  defaultUserDashboardRepository,
  type UserDashboardRepository,
} from '../repositories/userDashboard.repository';
import {
  defaultWhatsAppRepository,
  type WhatsAppRepository,
} from '../repositories/whatsapp.repository';
import {
  classifyMetaSendFailure,
  evaluateDispatchPrechecks,
  isWithin24hCustomerServiceWindow,
} from '../shared/messaging/complianceEngine';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../utils/appError';
import { logger } from '../utils/logger';
import { normalizePhoneToE164 } from '../utils/phone';
import { convertLocalDateTimeToUtc, resolveAuthoritativeScheduleUtc } from '../utils/timezone';
import { defaultWhatsAppTokenCipher, type WhatsAppTokenCipher } from '../utils/tokenCrypto';
import type {
  CheckEligibilityQuery,
  CreateDraftBody,
  EditMessageBody,
  ListMessagesQuery,
  ScheduleMessageBody,
} from '../validators/messages.validator';
import type { RequestMetadata } from './userDashboard.service';

export type EligibilityFailureCode =
  | 'CONTACT_NOT_FOUND'
  | 'CONTACT_INACTIVE'
  | 'INVALID_PHONE_NUMBER'
  | 'OPTED_OUT'
  | 'CONSENT_REQUIRED'
  | 'META_24H_WINDOW_REQUIRED';

export interface SafeMessageTemplateDto {
  id: string;
  metaTemplateId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  bodyText: string;
  variableCount: number;
  lastSyncedAt: string;
}

export interface SafeDraftCampaignDto {
  kind: 'DRAFT';
  id: string;
  title: string | null;
  messageType: MessageType;
  messageBody: string | null;
  templateId: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string[];
  selectedTagIds: string[];
  targetContactIds: string[];
  scheduleMode: 'DRAFT' | 'NOW' | 'LATER';
  scheduledForUtc: string | null;
  timezone: string;
  totalRecipients: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeScheduledMessageDto {
  kind: 'MESSAGE';
  id: string;
  campaignId: string;
  campaignTitle: string | null;
  contactId: string | null;
  recipientName: string;
  recipientPhoneE164: string;
  messageType: MessageType;
  renderedBody: string;
  templateId: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string[];
  status: string;
  scheduledForUtc: string;
  timezone: string;
  retryCount: number;
  maxRetries: number;
  canRetry: boolean;
  canEdit: boolean;
  canCancel: boolean;
  metaMessageId: string | null;
  failureCode: string | null;
  failureReason: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeMessageStatusHistoryDto {
  id: string;
  previousStatus: string | null;
  newStatus: string;
  changeSource: string;
  metaMessageId: string | null;
  failureCode: string | null;
  failureReason: string | null;
  previousBody: string | null;
  newBody: string | null;
  previousScheduledForUtc: string | null;
  newScheduledForUtc: string | null;
  createdAt: string;
}

export interface SafeMessageDeliveryAttemptDto {
  id: string;
  attemptNumber: number;
  workerId: string;
  outcome: string;
  httpStatus: number | null;
  metaMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attemptedAt: string;
}

export interface SafeScheduledMessageDetailsDto extends SafeScheduledMessageDto {
  statusHistory: SafeMessageStatusHistoryDto[];
  deliveryAttempts: SafeMessageDeliveryAttemptDto[];
}

export interface EligibleRecipientItem {
  contactId: string;
  fullName: string;
  phoneE164: string;
  tags: Array<{ id: string; name: string }>;
  consentStatus: 'OPTED_IN';
  within24hWindow: boolean;
}

export interface IneligibleRecipientItem {
  contactId: string;
  fullName: string | null;
  phoneE164: string | null;
  code: EligibilityFailureCode;
  reason: string;
}

export interface EligibilityCheckResponse {
  connectionReady: boolean;
  connectionSummary: {
    status: string;
    displayPhoneNumber: string;
    businessDisplayName: string;
  } | null;
  connectionIssue: string | null;
  templateReady: boolean;
  templateIssue: string | null;
  messageType: MessageType;
  eligibleRecipients: EligibleRecipientItem[];
  ineligibleRecipients: IneligibleRecipientItem[];
  summary: {
    requestedCount: number;
    eligibleCount: number;
    ineligibleCount: number;
  };
}

export interface MetaWebhookStatusInput {
  metaMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestampEpochSec?: string | number;
  errorCode?: string | null;
  errorMessage?: string | null;
}

function extractTemplateBodyText(template: MessageTemplateRecord): string {
  const bodyComp = template.components.find((c) => c.type.toUpperCase() === 'BODY');
  return bodyComp?.text?.trim() || `[Template: ${template.name}]`;
}

function countTemplatePlaceholders(bodyText: string): number {
  const matches = bodyText.match(/\{\{\s*(\d+)\s*\}\}/g);
  if (!matches) return 0;
  let maxIndex = 0;
  for (const m of matches) {
    const num = Number(m.replace(/[^\d]/g, ''));
    if (num > maxIndex) maxIndex = num;
  }
  return maxIndex;
}

function renderTemplateBody(bodyText: string, variables: string[]): string {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_full, rawIdx: string) => {
    const idx = Number(rawIdx) - 1;
    const val = variables[idx];
    return val !== undefined && val.length > 0 ? val : `{{${rawIdx}}}`;
  });
}

function serializeTemplate(tpl: MessageTemplateRecord): SafeMessageTemplateDto {
  const bodyText = extractTemplateBodyText(tpl);
  return {
    id: tpl.id,
    metaTemplateId: tpl.metaTemplateId,
    name: tpl.name,
    language: tpl.language,
    category: tpl.category,
    status: tpl.status,
    bodyText,
    variableCount: countTemplatePlaceholders(bodyText),
    lastSyncedAt: tpl.lastSyncedAt.toISOString(),
  };
}

function serializeDraft(draft: DraftCampaignRecord): SafeDraftCampaignDto {
  return {
    kind: 'DRAFT',
    id: draft.id,
    title: draft.title,
    messageType: draft.messageType,
    messageBody: draft.messageBody,
    templateId: draft.templateId,
    templateName: draft.templateName,
    templateLanguage: draft.templateLanguage,
    templateVariables: draft.templateVariables,
    selectedTagIds: draft.selectedTagIds,
    targetContactIds: draft.targetContactIds,
    scheduleMode: draft.scheduleMode,
    scheduledForUtc: draft.scheduledForUtc ? draft.scheduledForUtc.toISOString() : null,
    timezone: draft.timezone,
    totalRecipients: draft.totalRecipients,
    status: draft.status,
    createdAt: draft.createdAt.toISOString(),
    updatedAt: draft.updatedAt.toISOString(),
  };
}

function serializeScheduledMessage(msg: ScheduledMessageRecord): SafeScheduledMessageDto {
  const isScheduled = msg.status === 'SCHEDULED' && !msg.archivedAt;
  const canRetry =
    !msg.archivedAt &&
    msg.status === 'FAILED' &&
    msg.metaMessageId === null &&
    msg.retryCount < msg.maxRetries &&
    msg.failureCode !== 'CONSENT_REVOKED';

  return {
    kind: 'MESSAGE',
    id: msg.id,
    campaignId: msg.campaignId,
    campaignTitle: msg.campaignTitle,
    contactId: msg.contactId,
    recipientName: msg.recipientName,
    recipientPhoneE164: msg.recipientPhoneE164,
    messageType: msg.messageType,
    renderedBody: msg.renderedBody,
    templateId: msg.templateId,
    templateName: msg.templateName,
    templateLanguage: msg.templateLanguage,
    templateVariables: msg.templateVariables,
    status: msg.status,
    scheduledForUtc: msg.scheduledForUtc.toISOString(),
    timezone: msg.timezone,
    retryCount: msg.retryCount,
    maxRetries: msg.maxRetries,
    canRetry,
    canEdit: isScheduled,
    canCancel: isScheduled,
    metaMessageId: msg.metaMessageId,
    failureCode: msg.failureCode,
    failureReason: msg.failureReason,
    sentAt: msg.sentAt ? msg.sentAt.toISOString() : null,
    deliveredAt: msg.deliveredAt ? msg.deliveredAt.toISOString() : null,
    readAt: msg.readAt ? msg.readAt.toISOString() : null,
    failedAt: msg.failedAt ? msg.failedAt.toISOString() : null,
    cancelledAt: msg.cancelledAt ? msg.cancelledAt.toISOString() : null,
    createdAt: msg.createdAt.toISOString(),
    updatedAt: msg.updatedAt.toISOString(),
  };
}

function evaluateCandidateContact(
  contact: EligibilityCandidateContact,
  messageType: MessageType,
  nowMs = Date.now(),
):
  | { eligible: true; recipient: EligibleRecipientItem }
  | { eligible: false; issue: IneligibleRecipientItem } {
  if (contact.archivedAt) {
    return {
      eligible: false,
      issue: {
        contactId: contact.id,
        fullName: contact.fullName,
        phoneE164: contact.phoneE164,
        code: 'CONTACT_INACTIVE',
        reason: 'Recipient contact is archived. Restore the contact before scheduling or retrying.',
      },
    };
  }

  if (!contact.isActive) {
    return {
      eligible: false,
      issue: {
        contactId: contact.id,
        fullName: contact.fullName,
        phoneE164: contact.phoneE164,
        code: 'CONTACT_INACTIVE',
        reason: 'Contact is marked inactive or blocked.',
      },
    };
  }

  if (contact.validationStatus !== 'VALID' || !normalizePhoneToE164(contact.phoneE164).valid) {
    return {
      eligible: false,
      issue: {
        contactId: contact.id,
        fullName: contact.fullName,
        phoneE164: contact.phoneE164,
        code: 'INVALID_PHONE_NUMBER',
        reason:
          contact.validationError ?? 'Contact does not have a valid E.164 WhatsApp phone number.',
      },
    };
  }

  if (contact.consentStatus === 'OPTED_OUT') {
    return {
      eligible: false,
      issue: {
        contactId: contact.id,
        fullName: contact.fullName,
        phoneE164: contact.phoneE164,
        code: 'OPTED_OUT',
        reason: 'Contact explicitly opted out of WhatsApp messaging.',
      },
    };
  }

  if (contact.consentStatus !== 'OPTED_IN') {
    return {
      eligible: false,
      issue: {
        contactId: contact.id,
        fullName: contact.fullName,
        phoneE164: contact.phoneE164,
        code: 'CONSENT_REQUIRED',
        reason: 'WhatsApp opt-in consent is UNKNOWN. Record opt-in consent before scheduling.',
      },
    };
  }

  const within24hWindow = isWithin24hCustomerServiceWindow(contact.lastInboundMessageAt, nowMs);
  if (messageType === 'SESSION_TEXT' && !within24hWindow) {
    return {
      eligible: false,
      issue: {
        contactId: contact.id,
        fullName: contact.fullName,
        phoneE164: contact.phoneE164,
        code: 'META_24H_WINDOW_REQUIRED',
        reason:
          'Meta requires an active 24-hour customer service reply window for free-form text messages. Use an approved WhatsApp template instead.',
      },
    };
  }

  return {
    eligible: true,
    recipient: {
      contactId: contact.id,
      fullName: contact.fullName,
      phoneE164: contact.phoneE164,
      tags: contact.tags,
      consentStatus: 'OPTED_IN',
      within24hWindow,
    },
  };
}

function getConnectionIssue(
  conn: ActiveConnectionContext | null,
  nowMs = Date.now(),
): string | null {
  if (!conn) {
    return 'Connect an active WhatsApp Business number before scheduling messages.';
  }
  if (conn.connectionStatus !== 'CONNECTED') {
    return `Your WhatsApp Business connection is currently ${conn.connectionStatus}. Refresh or reconnect it first.`;
  }
  if (conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() <= nowMs) {
    return 'Your WhatsApp Business OAuth authorization has expired. Refresh or reconnect it first.';
  }
  return null;
}

export class MessagesService {
  constructor(
    private readonly repo: MessagesRepository = defaultMessagesRepository,
    private readonly whatsappRepo: WhatsAppRepository = defaultWhatsAppRepository,
    private readonly metaClient: MetaGraphClient = defaultMetaGraphClient,
    private readonly tokenCipher: WhatsAppTokenCipher = defaultWhatsAppTokenCipher,
    private readonly emailSender: BrevoEmailSender = defaultBrevoSender,
    private readonly accountRepo: Pick<
      UserDashboardRepository,
      'recordEmailDelivery' | 'hasEmailDeliveryByDedupeKey' | 'createInAppNotifications'
    > = defaultUserDashboardRepository,
  ) {}

  async listTemplates(userId: string): Promise<{
    templates: SafeMessageTemplateDto[];
    connectionReady: boolean;
    connectionIssue: string | null;
  }> {
    const [conn, templates] = await Promise.all([
      this.repo.getActiveConnectionContext(userId),
      this.repo.listTemplates(userId),
    ]);
    const issue = getConnectionIssue(conn);
    return {
      templates: templates.map(serializeTemplate),
      connectionReady: issue === null,
      connectionIssue: issue,
    };
  }

  async syncTemplatesFromMeta(
    userId: string,
    meta: RequestMetadata,
  ): Promise<{ templates: SafeMessageTemplateDto[]; syncedCount: number }> {
    const conn = await this.repo.getActiveConnectionContext(userId);
    const connIssue = getConnectionIssue(conn);
    if (!conn || connIssue) {
      throw new AppError({
        statusCode: 400,
        code: 'NO_ACTIVE_WHATSAPP_CONNECTION',
        message: connIssue ?? 'Active WhatsApp Business connection is required to sync templates.',
      });
    }

    const withCreds = await this.whatsappRepo.getConnectionWithCredentialsForOwner(conn.id, userId);
    if (!withCreds) {
      throw new BadRequestError('WhatsApp connection credentials could not be located.');
    }

    const accessToken = this.tokenCipher.decryptToken(withCreds.credentials, {
      userId,
      connectionId: conn.id,
    });

    const remoteTemplates = await this.metaClient.getWabaMessageTemplates(conn.wabaId, accessToken);
    const saved = await this.repo.upsertSyncedTemplates(
      userId,
      conn.wabaAccountId,
      remoteTemplates,
      {
        actorUserId: userId,
        targetUserId: userId,
        action: 'WHATSAPP_TEMPLATES_SYNCED',
        entityType: 'WHATSAPP_CONNECTION',
        entityId: conn.id,
        metadata: { syncedCount: remoteTemplates.length },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    );

    return {
      templates: saved.map(serializeTemplate),
      syncedCount: saved.length,
    };
  }

  async checkEligibility(
    userId: string,
    query: Pick<
      CheckEligibilityQuery,
      'contactIds' | 'tagIds' | 'selectAllEligible' | 'messageType' | 'templateId'
    >,
  ): Promise<EligibilityCheckResponse> {
    const nowMs = Date.now();
    const [conn, template, resolution] = await Promise.all([
      this.repo.getActiveConnectionContext(userId),
      query.templateId
        ? this.repo.getTemplateById(userId, query.templateId)
        : Promise.resolve(null),
      this.repo.resolveTargetContacts(userId, {
        contactIds: query.contactIds ?? [],
        tagIds: query.tagIds ?? [],
        selectAllEligible: Boolean(query.selectAllEligible),
      }),
    ]);

    const connectionIssue = getConnectionIssue(conn, nowMs);
    let templateReady = true;
    let templateIssue: string | null = null;

    if (query.messageType === 'TEMPLATE') {
      if (!query.templateId) {
        templateReady = false;
        templateIssue = 'Select a Meta-approved WhatsApp template for template messages.';
      } else if (!template) {
        templateReady = false;
        templateIssue = 'Selected template was not found in your account.';
      } else if (conn && template.wabaAccountId !== conn.wabaAccountId) {
        templateReady = false;
        templateIssue = 'Selected template belongs to a different WhatsApp Business Account.';
      } else if (template.status !== 'APPROVED') {
        templateReady = false;
        templateIssue = `Selected template "${template.name}" is ${template.status} and cannot be sent until Meta marks it APPROVED.`;
      }
    }

    const eligibleRecipients: EligibleRecipientItem[] = [];
    const ineligibleRecipients: IneligibleRecipientItem[] = [];

    for (const missingId of resolution.missingContactIds) {
      ineligibleRecipients.push({
        contactId: missingId,
        fullName: null,
        phoneE164: null,
        code: 'CONTACT_NOT_FOUND',
        reason: 'Contact does not exist or does not belong to your account.',
      });
    }

    for (const candidate of resolution.contacts) {
      const outcome = evaluateCandidateContact(candidate, query.messageType, nowMs);
      if (outcome.eligible) {
        eligibleRecipients.push(outcome.recipient);
      } else {
        ineligibleRecipients.push(outcome.issue);
      }
    }

    return {
      connectionReady: connectionIssue === null,
      connectionSummary: conn
        ? {
            status: conn.connectionStatus,
            displayPhoneNumber: conn.displayPhoneNumber,
            businessDisplayName: conn.businessDisplayName,
          }
        : null,
      connectionIssue,
      templateReady,
      templateIssue,
      messageType: query.messageType,
      eligibleRecipients,
      ineligibleRecipients,
      summary: {
        requestedCount: resolution.missingContactIds.length + resolution.contacts.length,
        eligibleCount: eligibleRecipients.length,
        ineligibleCount: ineligibleRecipients.length,
      },
    };
  }

  async createOrUpdateDraft(
    userId: string,
    input: CreateDraftBody,
    meta: RequestMetadata,
  ): Promise<SafeDraftCampaignDto> {
    const conn = await this.repo.getActiveConnectionContext(userId);
    const tpl = input.templateId ? await this.repo.getTemplateById(userId, input.templateId) : null;

    let scheduledForUtc: Date | null = null;
    if (input.scheduledDate && input.scheduledTime) {
      try {
        scheduledForUtc = convertLocalDateTimeToUtc(
          input.scheduledDate,
          input.scheduledTime,
          input.timezone,
        );
      } catch {
        scheduledForUtc = null;
      }
    }

    // Ensure targetContactIds only retains contacts owned by user
    const resolvedTargets =
      input.contactIds.length > 0
        ? await this.repo.resolveTargetContacts(userId, {
            contactIds: input.contactIds,
            tagIds: [],
            selectAllEligible: false,
          })
        : { contacts: [], missingContactIds: [] };

    if (resolvedTargets.missingContactIds.length > 0) {
      throw new BadRequestError('One or more selected contacts do not belong to your account.');
    }

    const draft = await this.repo.upsertDraftCampaign({
      userId,
      draftId: input.draftId,
      whatsappConnectionId: conn?.id ?? null,
      templateId: tpl?.id ?? null,
      title: input.title ?? null,
      messageType: input.messageType,
      messageBody: input.messageBody ?? null,
      templateName: tpl?.name ?? null,
      templateLanguage: tpl?.language ?? null,
      templateVariables: input.templateVariables ?? [],
      selectedTagIds: Array.from(new Set(input.tagIds ?? [])),
      targetContactIds: resolvedTargets.contacts.map((c) => c.id),
      scheduleMode: 'DRAFT',
      scheduledForUtc,
      timezone: input.timezone,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'MESSAGE_DRAFT_SAVED',
        entityType: 'MESSAGE_CAMPAIGN',
        entityId: input.draftId ?? null,
        metadata: {
          messageType: input.messageType,
          recipientCount: resolvedTargets.contacts.length,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    return serializeDraft(draft);
  }

  async scheduleMessage(
    userId: string,
    input: ScheduleMessageBody,
    meta: RequestMetadata,
  ): Promise<{
    campaign: SafeDraftCampaignDto;
    scheduledMessages: SafeScheduledMessageDto[];
    excludedIneligibleRecipients: IneligibleRecipientItem[];
  }> {
    const conn = await this.repo.getActiveConnectionContext(userId);
    const connIssue = getConnectionIssue(conn);
    if (!conn || connIssue) {
      throw new AppError({
        statusCode: 400,
        code: 'NO_ACTIVE_WHATSAPP_CONNECTION',
        message: connIssue ?? 'Active WhatsApp Business connection required before scheduling.',
      });
    }

    let renderedBody = (input.messageBody ?? '').trim();
    let template: MessageTemplateRecord | null = null;

    if (input.messageType === 'TEMPLATE') {
      if (!input.templateId) {
        throw new BadRequestError(
          'Select an approved Meta template to schedule template messages.',
        );
      }
      template = await this.repo.getTemplateById(userId, input.templateId);
      if (!template || template.wabaAccountId !== conn.wabaAccountId) {
        throw new BadRequestError(
          'Selected WhatsApp template was not found for your connected account.',
        );
      }
      if (template.status !== 'APPROVED') {
        throw new BadRequestError(
          `Template "${template.name}" has status ${template.status}. Only APPROVED templates can be sent via Meta Cloud API.`,
        );
      }

      const rawTemplateBody = extractTemplateBodyText(template);
      const requiredVars = countTemplatePlaceholders(rawTemplateBody);
      if ((input.templateVariables?.length ?? 0) < requiredVars) {
        throw new BadRequestError(
          `Template "${template.name}" requires ${requiredVars} parameter value(s).`,
        );
      }
      renderedBody = renderTemplateBody(rawTemplateBody, input.templateVariables ?? []);
    } else if (renderedBody.length === 0) {
      throw new BadRequestError('Message body cannot be empty.', [
        { field: 'messageBody', message: 'Enter message content.' },
      ]);
    }

    const { scheduledForUtc, timezone } = resolveAuthoritativeScheduleUtc({
      scheduleMode: input.scheduleMode,
      scheduledDate: input.scheduledDate,
      scheduledTime: input.scheduledTime,
      timezone: input.timezone,
    });

    const explicitContactIds = Array.from(new Set(input.contactIds ?? []));
    const tagIds = Array.from(new Set(input.tagIds ?? []));

    if (explicitContactIds.length === 0 && tagIds.length === 0 && !input.selectAllEligible) {
      throw new BadRequestError('Select at least one eligible contact or tag before scheduling.');
    }

    const resolution = await this.repo.resolveTargetContacts(userId, {
      contactIds: explicitContactIds,
      tagIds,
      selectAllEligible: Boolean(input.selectAllEligible),
    });

    if (resolution.missingContactIds.length > 0) {
      throw new BadRequestError(
        'One or more selected contacts were not found or do not belong to your account.',
      );
    }

    const nowMs = Date.now();
    const eligibleToSchedule: Array<{
      contactId: string;
      fullName: string;
      phoneE164: string;
      consentVerifiedAt: Date;
    }> = [];
    const ineligibleExplicit: IneligibleRecipientItem[] = [];
    const excludedIneligibleRecipients: IneligibleRecipientItem[] = [];
    const seenPhones = new Set<string>();
    const explicitSet = new Set(explicitContactIds);

    for (const candidate of resolution.contacts) {
      const outcome = evaluateCandidateContact(candidate, input.messageType, nowMs);
      if (!outcome.eligible) {
        if (explicitSet.has(candidate.id)) {
          ineligibleExplicit.push(outcome.issue);
        } else {
          excludedIneligibleRecipients.push(outcome.issue);
        }
        continue;
      }

      if (seenPhones.has(outcome.recipient.phoneE164)) {
        continue;
      }
      seenPhones.add(outcome.recipient.phoneE164);

      eligibleToSchedule.push({
        contactId: outcome.recipient.contactId,
        fullName: outcome.recipient.fullName,
        phoneE164: outcome.recipient.phoneE164,
        consentVerifiedAt: new Date(nowMs),
      });
    }

    if (ineligibleExplicit.length > 0) {
      throw new AppError({
        statusCode: 400,
        code: 'RECIPIENTS_INELIGIBLE',
        message: `${ineligibleExplicit.length} selected recipient(s) are ineligible for WhatsApp delivery: ${ineligibleExplicit
          .map((i) => `${i.fullName ?? i.contactId} (${i.code})`)
          .join(', ')}`,
      });
    }

    if (eligibleToSchedule.length === 0) {
      throw new BadRequestError(
        'No eligible contacts with valid numbers and recorded WhatsApp opt-in consent were found for this selection.',
      );
    }

    const result = await this.repo.createScheduledCampaignAndMessages({
      userId,
      draftId: input.draftId,
      whatsappConnectionId: conn.id,
      templateId: template?.id ?? null,
      title: input.title ?? null,
      messageType: input.messageType,
      messageBody: renderedBody,
      templateName: template?.name ?? null,
      templateLanguage: template?.language ?? null,
      templateVariables: input.templateVariables ?? [],
      selectedTagIds: tagIds,
      scheduleMode: input.scheduleMode,
      scheduledForUtc,
      timezone,
      recipients: eligibleToSchedule,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'MESSAGE_SCHEDULED',
        entityType: 'MESSAGE_CAMPAIGN',
        entityId: input.draftId ?? null,
        metadata: {
          messageType: input.messageType,
          scheduleMode: input.scheduleMode,
          timezone,
          scheduledForUtc: scheduledForUtc.toISOString(),
          recipientCount: eligibleToSchedule.length,
          excludedIneligibleCount: excludedIneligibleRecipients.length,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    return {
      campaign: serializeDraft(result.campaign),
      scheduledMessages: result.messages.map(serializeScheduledMessage),
      excludedIneligibleRecipients,
    };
  }

  async listMessages(
    userId: string,
    query: ListMessagesQuery,
  ): Promise<{
    items: Array<SafeScheduledMessageDto | SafeDraftCampaignDto>;
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    counts: MessageSummaryCounts;
  }> {
    if (query.view === 'DRAFTS') {
      const result = await this.repo.listDrafts({
        userId,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      });
      return {
        items: result.items.map(serializeDraft),
        totalCount: result.totalCount,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        counts: result.counts,
      };
    }

    const result = await this.repo.listScheduledMessages({
      userId,
      view: query.view,
      status: query.status,
      search: query.search,
      campaignId: query.campaignId,
      page: query.page,
      pageSize: query.pageSize,
    });

    return {
      items: result.items.map(serializeScheduledMessage),
      totalCount: result.totalCount,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      counts: result.counts,
    };
  }

  async getMessageOrDraft(
    userId: string,
    id: string,
  ): Promise<SafeScheduledMessageDetailsDto | SafeDraftCampaignDto> {
    const scheduled = await this.repo.getScheduledMessageById(userId, id, true);
    if (scheduled) {
      const [historyRows, attemptRows] = await Promise.all([
        this.repo.listMessageStatusHistory?.(userId, id) ?? Promise.resolve([]),
        this.repo.listMessageDeliveryAttempts?.(userId, id) ?? Promise.resolve([]),
      ]);
      return {
        ...serializeScheduledMessage(scheduled),
        statusHistory: historyRows.map((entry) => ({
          id: entry.id,
          previousStatus: entry.previousStatus,
          newStatus: entry.newStatus,
          changeSource: entry.changeSource,
          metaMessageId: entry.metaMessageId,
          failureCode: entry.failureCode,
          failureReason: entry.failureReason,
          previousBody: entry.previousBody,
          newBody: entry.newBody,
          previousScheduledForUtc: entry.previousScheduledForUtc
            ? entry.previousScheduledForUtc.toISOString()
            : null,
          newScheduledForUtc: entry.newScheduledForUtc
            ? entry.newScheduledForUtc.toISOString()
            : null,
          createdAt: entry.createdAt.toISOString(),
        })),
        deliveryAttempts: attemptRows.map((attempt) => ({
          id: attempt.id,
          attemptNumber: attempt.attemptNumber,
          workerId: attempt.workerId,
          outcome: attempt.outcome,
          httpStatus: attempt.httpStatus,
          metaMessageId: attempt.metaMessageId,
          errorCode: attempt.errorCode,
          errorMessage: attempt.errorMessage,
          attemptedAt: attempt.attemptedAt.toISOString(),
        })),
      };
    }

    const draft = await this.repo.getDraftCampaignById(userId, id, true);
    if (draft && draft.status === 'DRAFT') return serializeDraft(draft);

    throw new NotFoundError('Message or draft not found.');
  }

  async editMessageOrDraft(
    userId: string,
    id: string,
    input: EditMessageBody,
    meta: RequestMetadata,
  ): Promise<SafeScheduledMessageDto | SafeDraftCampaignDto> {
    const existingMsg = await this.repo.getScheduledMessageById(userId, id);
    if (existingMsg) {
      if (existingMsg.status !== 'SCHEDULED') {
        throw new ConflictError(
          `Message cannot be edited because its current status is ${existingMsg.status}.`,
        );
      }

      if (existingMsg.messageType === 'TEMPLATE' && input.messageBody !== undefined) {
        throw new BadRequestError(
          'Template-based scheduled message text cannot be modified directly outside Meta-approved templates.',
        );
      }

      let nextUtc: Date | undefined;
      let nextTz: string | undefined;
      if (input.scheduledDate && input.scheduledTime) {
        const resolved = resolveAuthoritativeScheduleUtc({
          scheduleMode: 'LATER',
          scheduledDate: input.scheduledDate,
          scheduledTime: input.scheduledTime,
          timezone: input.timezone ?? existingMsg.timezone,
        });
        nextUtc = resolved.scheduledForUtc;
        nextTz = resolved.timezone;
      } else if (input.timezone) {
        nextTz = input.timezone;
      }

      const updated = await this.repo.updateScheduledMessage({
        userId,
        messageId: id,
        renderedBody: input.messageBody ?? undefined,
        scheduledForUtc: nextUtc,
        timezone: nextTz,
        auditLog: {
          actorUserId: userId,
          targetUserId: userId,
          action: 'SCHEDULED_MESSAGE_EDITED',
          entityType: 'SCHEDULED_MESSAGE',
          entityId: id,
          metadata: {
            updatedBody: Boolean(input.messageBody),
            updatedScheduleUtc: nextUtc?.toISOString() ?? null,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
      });

      if (updated.status !== 'UPDATED') {
        if (updated.status === 'NOT_FOUND') throw new NotFoundError('Scheduled message not found.');
        throw new ConflictError('Scheduled message is already processing or finalized.');
      }
      return serializeScheduledMessage(updated.message);
    }

    const existingDraft = await this.repo.getDraftCampaignById(userId, id);
    if (!existingDraft || existingDraft.status !== 'DRAFT') {
      throw new NotFoundError('Message or draft not found.');
    }

    return this.createOrUpdateDraft(
      userId,
      {
        draftId: id,
        title: input.title !== undefined ? input.title : existingDraft.title,
        messageType: input.messageType ?? existingDraft.messageType,
        messageBody:
          input.messageBody !== undefined ? input.messageBody : existingDraft.messageBody,
        templateId: input.templateId !== undefined ? input.templateId : existingDraft.templateId,
        templateVariables: input.templateVariables ?? existingDraft.templateVariables,
        contactIds: input.contactIds ?? existingDraft.targetContactIds,
        tagIds: input.tagIds ?? existingDraft.selectedTagIds,
        scheduleMode: 'DRAFT',
        scheduledDate: input.scheduledDate ?? null,
        scheduledTime: input.scheduledTime ?? null,
        timezone: input.timezone ?? existingDraft.timezone,
      },
      meta,
    );
  }

  async archiveDraft(
    userId: string,
    draftId: string,
    meta: RequestMetadata,
  ): Promise<{ archived: true; id: string }> {
    const draftArchived = await this.repo.archiveDraftCampaign(userId, draftId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'MESSAGE_DRAFT_ARCHIVED',
      entityType: 'MESSAGE_CAMPAIGN',
      entityId: draftId,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    if (draftArchived) {
      return { archived: true, id: draftId };
    }

    const msgArchived =
      (await this.repo.archiveScheduledMessage?.(userId, draftId, {
        actorUserId: userId,
        targetUserId: userId,
        action: 'SCHEDULED_MESSAGE_ARCHIVED',
        entityType: 'SCHEDULED_MESSAGE',
        entityId: draftId,
        metadata: {},
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      })) ?? false;
    if (msgArchived) {
      return { archived: true, id: draftId };
    }

    throw new NotFoundError('Message or draft not found or currently processing.');
  }

  async restoreMessageOrDraft(
    userId: string,
    id: string,
    meta: RequestMetadata,
  ): Promise<{ restored: true; id: string }> {
    const outcome = await this.repo.restoreUserMessageOrDraft?.(userId, id, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'USER_MESSAGE_OR_DRAFT_RESTORED',
      entityType: 'SCHEDULED_MESSAGE',
      entityId: id,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    if (!outcome || outcome === 'NOT_FOUND') {
      throw new NotFoundError('Archived message or draft not found.');
    }
    if (outcome === 'CONFLICT') {
      throw new ConflictError('Record is already active and not archived.');
    }
    return { restored: true, id };
  }

  async listArchivedMessages(
    userId: string,
    query: { search?: string; page: number; pageSize: number },
  ): Promise<{
    messages: SafeScheduledMessageDto[];
    drafts: SafeDraftCampaignDto[];
    totalMessagesCount: number;
    totalDraftsCount: number;
  }> {
    if (!this.repo.listArchivedMessagesAndDrafts) {
      return { messages: [], drafts: [], totalMessagesCount: 0, totalDraftsCount: 0 };
    }
    const result = await this.repo.listArchivedMessagesAndDrafts({
      userId,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
    return {
      messages: result.messages.map(serializeScheduledMessage),
      drafts: result.drafts.map(serializeDraft),
      totalMessagesCount: result.totalMessagesCount,
      totalDraftsCount: result.totalDraftsCount,
    };
  }

  async cancelScheduledMessage(
    userId: string,
    messageId: string,
    meta: RequestMetadata,
  ): Promise<SafeScheduledMessageDto> {
    const res = await this.repo.cancelScheduledMessage(userId, messageId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'SCHEDULED_MESSAGE_CANCELLED',
      entityType: 'SCHEDULED_MESSAGE',
      entityId: messageId,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (res.status !== 'CANCELLED') {
      if (res.status === 'NOT_FOUND') {
        throw new NotFoundError('Scheduled message not found.');
      }
      throw new ConflictError('Only messages still in SCHEDULED status can be cancelled.');
    }

    return serializeScheduledMessage(res.message);
  }

  async retryFailedMessage(
    userId: string,
    messageId: string,
    meta: RequestMetadata,
  ): Promise<SafeScheduledMessageDto> {
    const existing = await this.repo.getScheduledMessageById(userId, messageId);
    if (!existing) {
      throw new NotFoundError('Message not found.');
    }
    if (existing.archivedAt) {
      throw new ConflictError('Archived messages cannot be retried until restored.');
    }
    if (existing.status !== 'FAILED') {
      throw new ConflictError('Only messages in FAILED status can be retried.');
    }
    if (existing.metaMessageId) {
      throw new ConflictError(
        'This message was already accepted by Meta Cloud API and cannot be sent again.',
      );
    }
    if (existing.retryCount >= existing.maxRetries) {
      throw new BadRequestError(
        `Maximum retry limit (${existing.maxRetries}) has been reached for this message.`,
      );
    }

    // Independently re-verify active WhatsApp connection, contact consent, and Meta rules before re-queuing
    if (!existing.contactId) {
      throw new BadRequestError(
        'Associated contact record is unavailable, so message cannot be retried.',
      );
    }
    const eligibility = await this.checkEligibility(userId, {
      contactIds: [existing.contactId],
      tagIds: [],
      selectAllEligible: false,
      messageType: existing.messageType,
      templateId: existing.templateId ?? undefined,
    });
    if (!eligibility.connectionReady) {
      throw new BadRequestError(
        eligibility.connectionIssue ?? 'Active WhatsApp Business connection required for retry.',
      );
    }
    if (existing.messageType === 'TEMPLATE' && !eligibility.templateReady) {
      throw new BadRequestError(
        eligibility.templateIssue ?? 'Required WhatsApp template is no longer approved.',
      );
    }
    if (eligibility.eligibleRecipients.length === 0) {
      const reason =
        eligibility.ineligibleRecipients[0]?.reason ?? 'Recipient is no longer eligible.';
      throw new BadRequestError(reason);
    }

    const newIdempotencyKey = crypto
      .createHash('sha256')
      .update(
        `${userId}:${existing.campaignId}:${existing.recipientPhoneE164}:retry:${existing.retryCount + 1}:${crypto.randomUUID()}`,
      )
      .digest('hex');

    const retried = await this.repo.retryFailedMessage({
      userId,
      messageId,
      newIdempotencyKey,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'FAILED_MESSAGE_RETRIED',
        entityType: 'SCHEDULED_MESSAGE',
        entityId: messageId,
        metadata: { retryAttempt: existing.retryCount + 1 },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    if (retried.status !== 'REQUEUED') {
      if (retried.status === 'NOT_FOUND') throw new NotFoundError('Message not found.');
      throw new ConflictError('Message is no longer eligible for retry.');
    }
    return serializeScheduledMessage(retried.message);
  }

  /**
   * n8n Scheduler Endpoint Helper: Atomically claims due jobs using SKIP LOCKED.
   * Never returns Meta access tokens or encrypted credential payloads.
   */
  async claimDueJobsForWorker(
    workerId: string,
    limit: number,
  ): Promise<
    Array<{
      scheduledMessageId: string;
      userId: string;
      idempotencyKey: string;
      scheduledForUtc: string;
    }>
  > {
    const claimed = await this.repo.claimDueJobsForExecution(workerId, limit);
    return claimed.map((job) => ({
      scheduledMessageId: job.id,
      userId: job.userId,
      idempotencyKey: job.idempotencyKey,
      scheduledForUtc: job.scheduledForUtc.toISOString(),
    }));
  }

  async releaseStaleWorkerLocks(): Promise<{ releasedCount: number }> {
    const releasedCount = await this.repo.releaseStaleLocks();
    return { releasedCount };
  }

  /**
   * Backend-Owned Execution Engine invoked after n8n claims due jobs.
   * Re-verifies account approval, WhatsApp connection, contact consent, and idempotency
   * inside a row-level lock before calling Official Meta Cloud API.
   */
  async executeScheduledJob(
    scheduledMessageId: string,
    workerId = 'n8n-scheduler',
  ): Promise<{
    scheduledMessageId: string;
    outcome: 'SENT' | 'RETRY_SCHEDULED' | 'FAILED' | 'ALREADY_HANDLED';
    status: string;
    metaMessageId: string | null;
    failureReason: string | null;
  }> {
    const executionResult = await this.repo.executeJobTransaction(
      scheduledMessageId,
      async (ctx, { recordAttempt, updateJobState }) => {
        const msg = ctx.message;

        const failPrecheck = async (code: string, reason: string) => {
          await recordAttempt({
            outcome: 'BLOCKED_PRECHECK',
            workerId,
            errorCode: code,
            errorMessage: reason,
          });
          const updated = await updateJobState({
            status: 'FAILED',
            failureCode: code,
            failureReason: reason,
            failedAt: new Date(),
          });
          return {
            scheduledMessageId: updated.id,
            outcome: 'FAILED' as const,
            status: updated.status,
            metaMessageId: null,
            failureReason: reason,
            failureCode: code,
            retryCount: updated.retryCount,
            recipientName: msg.recipientName,
            recipientPhoneE164: msg.recipientPhoneE164,
          };
        };

        const precheck = evaluateDispatchPrechecks({
          messageId: msg.id,
          status: msg.status,
          metaMessageId: msg.metaMessageId,
          retryCount: msg.retryCount,
          maxRetries: msg.maxRetries,
          messageType: msg.messageType,
          recipientPhoneE164: msg.recipientPhoneE164,
          messageArchivedAt: ctx.messageArchivedAt ?? msg.archivedAt ?? null,
          userAccountStatus: ctx.userAccountStatus,
          userDeletedAt: ctx.userDeletedAt,
          connectionStatus: ctx.connectionStatus,
          connectionDisconnectedAt: ctx.connectionDisconnectedAt,
          encryptedAccessToken: ctx.encryptedAccessToken,
          tokenIv: ctx.tokenIv,
          tokenAuthTag: ctx.tokenAuthTag,
          keyVersion: ctx.keyVersion,
          contactExists: ctx.contactExists,
          contactIsActive: ctx.contactIsActive,
          contactArchivedAt: ctx.contactArchivedAt ?? null,
          contactValidationStatus: ctx.contactValidationStatus,
          contactConsentStatus: ctx.contactConsentStatus,
          contactLastInboundAt: ctx.contactLastInboundAt,
          templateStatus: ctx.templateStatus,
        });

        if (precheck.kind === 'ALREADY_HANDLED') {
          return {
            scheduledMessageId: msg.id,
            outcome: 'ALREADY_HANDLED' as const,
            status: msg.status,
            metaMessageId: msg.metaMessageId,
            failureReason: msg.failureReason,
            failureCode: msg.failureCode,
            retryCount: msg.retryCount,
            recipientName: msg.recipientName,
            recipientPhoneE164: msg.recipientPhoneE164,
          };
        }

        if (precheck.kind === 'BLOCKED_PRECHECK') {
          return failPrecheck(precheck.code, precheck.reason);
        }

        let accessToken: string;
        try {
          accessToken = this.tokenCipher.decryptToken(
            {
              ciphertextBase64: ctx.encryptedAccessToken!,
              ivBase64: ctx.tokenIv!,
              authTagBase64: ctx.tokenAuthTag!,
              keyVersion: ctx.keyVersion!,
            },
            { userId: msg.userId, connectionId: msg.whatsappConnectionId },
          );
        } catch (decryptErr) {
          logger.error('Failed to decrypt WhatsApp token for job execution', {
            scheduledMessageId: msg.id,
            error: decryptErr instanceof Error ? decryptErr.message : 'decrypt error',
          });
          return failPrecheck(
            'CREDENTIALS_DECRYPT_FAILED',
            'Could not decrypt WhatsApp Business authorization token.',
          );
        }

        try {
          const sendRes = await this.metaClient.sendWhatsAppMessage({
            phoneNumberId: ctx.phoneNumberId,
            accessToken,
            recipientPhoneE164: msg.recipientPhoneE164,
            messageType: msg.messageType,
            renderedBody: msg.renderedBody,
            templateName: msg.templateName,
            templateLanguage: msg.templateLanguage,
            templateVariables: msg.templateVariables,
          });

          await recordAttempt({
            outcome: 'ACCEPTED_BY_META',
            workerId,
            httpStatus: sendRes.httpStatus,
            metaMessageId: sendRes.metaMessageId,
            rawResponseSanitized: sendRes.rawResponseSanitized,
          });

          // Official Meta Cloud API rule: submission accepted -> SENT, never DELIVERED until webhook
          const updated = await updateJobState({
            status: 'SENT',
            metaMessageId: sendRes.metaMessageId,
            sentAt: new Date(),
            failureCode: null,
            failureReason: null,
            failedAt: null,
          });

          return {
            scheduledMessageId: updated.id,
            outcome: 'SENT' as const,
            status: updated.status,
            metaMessageId: updated.metaMessageId,
            failureReason: null,
            failureCode: null,
            retryCount: updated.retryCount,
            recipientName: msg.recipientName,
            recipientPhoneE164: msg.recipientPhoneE164,
          };
        } catch (sendError) {
          const appErr = sendError instanceof AppError ? sendError : null;
          const classification = classifyMetaSendFailure({
            httpStatus: appErr?.statusCode ?? 502,
            errorCode: appErr?.code ?? 'META_SEND_FAILED',
            errorMessage:
              sendError instanceof Error ? sendError.message : 'Meta WhatsApp dispatch failed.',
            retryCount: msg.retryCount,
            maxRetries: msg.maxRetries,
          });

          if (classification.kind === 'RETRY_SCHEDULED') {
            await recordAttempt({
              outcome: classification.attemptOutcome,
              workerId,
              httpStatus: classification.httpStatus,
              errorCode: classification.errorCode,
              errorMessage: classification.errorMessage,
            });

            const updated = await updateJobState({
              status: 'SCHEDULED',
              retryCount: classification.nextRetryCount,
              nextRetryAt: classification.nextRetryAt,
              failureCode: classification.errorCode,
              failureReason: classification.errorMessage,
            });

            return {
              scheduledMessageId: updated.id,
              outcome: 'RETRY_SCHEDULED' as const,
              status: updated.status,
              metaMessageId: null,
              failureReason: classification.errorMessage,
              failureCode: classification.errorCode,
              retryCount: updated.retryCount,
              recipientName: msg.recipientName,
              recipientPhoneE164: msg.recipientPhoneE164,
            };
          }

          await recordAttempt({
            outcome: classification.attemptOutcome,
            workerId,
            httpStatus: classification.httpStatus,
            errorCode: classification.errorCode,
            errorMessage: classification.errorMessage,
          });

          const updated = await updateJobState({
            status: 'FAILED',
            failureCode: classification.errorCode,
            failureReason: classification.errorMessage,
            failedAt: new Date(),
          });

          return {
            scheduledMessageId: updated.id,
            outcome: 'FAILED' as const,
            status: updated.status,
            metaMessageId: null,
            failureReason: classification.errorMessage,
            failureCode: classification.errorCode,
            retryCount: updated.retryCount,
            recipientName: msg.recipientName,
            recipientPhoneE164: msg.recipientPhoneE164,
          };
        }
      },
    );

    if (!executionResult) {
      throw new NotFoundError('Scheduled message job not found.');
    }

    if (executionResult.outcome === 'SENT' || executionResult.outcome === 'FAILED') {
      await this.dispatchDeliveryOutcomeNotification({
        scheduledMessageId: executionResult.scheduledMessageId,
        outcome: executionResult.outcome,
        recipientName: executionResult.recipientName,
        recipientPhoneE164: executionResult.recipientPhoneE164,
        metaMessageId: executionResult.metaMessageId,
        failureCode: executionResult.failureCode,
        failureReason: executionResult.failureReason,
        dedupeKey:
          executionResult.outcome === 'SENT'
            ? `msg-sent:${executionResult.scheduledMessageId}`
            : `msg-failed-dispatch:${executionResult.scheduledMessageId}:${executionResult.retryCount}`,
      });
    }

    return {
      scheduledMessageId: executionResult.scheduledMessageId,
      outcome: executionResult.outcome,
      status: executionResult.status,
      metaMessageId: executionResult.metaMessageId,
      failureReason: executionResult.failureReason,
    };
  }

  private async dispatchDeliveryOutcomeNotification(params: {
    scheduledMessageId: string;
    outcome: 'SENT' | 'DELIVERED' | 'FAILED';
    recipientName: string;
    recipientPhoneE164: string;
    metaMessageId: string | null;
    failureCode: string | null;
    failureReason: string | null;
    dedupeKey: string;
  }): Promise<void> {
    try {
      const ctx = await this.repo.getMessageNotificationContext?.(params.scheduledMessageId);
      if (!ctx) {
        return;
      }

      if (this.accountRepo?.createInAppNotifications) {
        const category =
          params.outcome === 'SENT'
            ? 'MESSAGE_SENT'
            : params.outcome === 'DELIVERED'
              ? 'MESSAGE_DELIVERED'
              : 'MESSAGE_FAILED';
        const title =
          params.outcome === 'SENT'
            ? `WhatsApp message sent to ${params.recipientName}`
            : params.outcome === 'DELIVERED'
              ? `WhatsApp message delivered to ${params.recipientName}`
              : `WhatsApp delivery failed for ${params.recipientName}`;
        const message =
          params.outcome === 'SENT'
            ? `Submitted cleanly to Meta Cloud API (ID: ${params.metaMessageId ?? 'accepted'}).`
            : params.outcome === 'DELIVERED'
              ? `Delivery confirmed by Meta webhook (ID: ${params.metaMessageId ?? 'delivered'}).`
              : `${params.failureCode ?? 'META_FAILED'}: ${params.failureReason ?? 'Delivery failed.'}`;

        await this.accountRepo
          .createInAppNotifications([
            {
              userId: ctx.userId,
              category,
              title,
              message,
              metadata: {
                scheduledMessageId: params.scheduledMessageId,
                recipientPhoneE164: params.recipientPhoneE164,
                metaMessageId: params.metaMessageId,
                failureCode: params.failureCode,
              },
            },
          ])
          .catch(() => undefined);
      }

      if (!ctx.emailDeliveryNotifications) {
        return;
      }

      if (this.accountRepo?.hasEmailDeliveryByDedupeKey) {
        const alreadyLogged = await this.accountRepo.hasEmailDeliveryByDedupeKey(params.dedupeKey);
        if (alreadyLogged) {
          return;
        }
      }

      const category =
        params.outcome === 'SENT'
          ? 'SCHEDULE_CONFIRMATION'
          : params.outcome === 'DELIVERED'
            ? 'MESSAGE_DELIVERED_ALERT'
            : 'MESSAGE_FAILURE_ALERT';
      const template =
        params.outcome === 'SENT'
          ? buildScheduledMessageSentEmail({
              fullName: ctx.userFullName,
              recipientName: params.recipientName,
              recipientPhoneE164: params.recipientPhoneE164,
              metaMessageId: params.metaMessageId ?? 'accepted',
              sentAtIso: new Date().toISOString(),
            })
          : params.outcome === 'DELIVERED'
            ? buildScheduledMessageDeliveredEmail({
                fullName: ctx.userFullName,
                recipientName: params.recipientName,
                recipientPhoneE164: params.recipientPhoneE164,
                metaMessageId: params.metaMessageId ?? 'delivered',
                deliveredAtIso: new Date().toISOString(),
              })
            : buildScheduledMessageFailedEmail({
                fullName: ctx.userFullName,
                recipientName: params.recipientName,
                recipientPhoneE164: params.recipientPhoneE164,
                failureCode: params.failureCode ?? 'DELIVERY_FAILED',
                failureReason:
                  params.failureReason ?? 'Meta WhatsApp Cloud API reported a delivery failure.',
              });

      const delivery = await this.emailSender.sendEmail({
        toEmail: ctx.userEmail,
        toName: ctx.userFullName,
        subject: template.subject,
        htmlContent: template.htmlContent,
        textContent: template.textContent,
        category,
      });

      await this.accountRepo
        ?.recordEmailDelivery?.({
          userId: ctx.userId,
          recipientEmail: ctx.userEmail,
          category,
          providerMessageId: delivery.messageId,
          status: delivery.status,
          errorMessage: delivery.errorMessage,
          relatedEntityType: 'SCHEDULED_MESSAGE',
          relatedEntityId: params.scheduledMessageId,
          dedupeKey: params.dedupeKey,
        })
        .catch(() => undefined);
    } catch (error) {
      logger.warn('Post-commit message email notification failed cleanly without affecting job', {
        scheduledMessageId: params.scheduledMessageId,
        outcome: params.outcome,
        error: error instanceof Error ? error.message : 'Unknown email notification error',
      });
    }
  }

  async processMetaWebhookStatuses(
    events: MetaWebhookStatusInput[],
  ): Promise<{ updatedCount: number }> {
    let updatedCount = 0;
    for (const ev of events) {
      const normalizedStatus = ev.status.toUpperCase() as 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
      const tsMs =
        ev.timestampEpochSec !== undefined && Number(ev.timestampEpochSec) > 0
          ? Number(ev.timestampEpochSec) * 1000
          : Date.now();
      const updated = await this.repo.applyMetaWebhookStatus({
        metaMessageId: ev.metaMessageId,
        status: normalizedStatus,
        eventTimestamp: new Date(tsMs),
        failureCode: ev.errorCode ?? null,
        failureReason: ev.errorMessage ?? null,
      });
      if (updated) {
        updatedCount++;
        if (normalizedStatus === 'DELIVERED' && updated.status === 'DELIVERED') {
          await this.dispatchDeliveryOutcomeNotification({
            scheduledMessageId: updated.id,
            outcome: 'DELIVERED',
            recipientName: updated.recipientName,
            recipientPhoneE164: updated.recipientPhoneE164,
            metaMessageId: updated.metaMessageId,
            failureCode: null,
            failureReason: null,
            dedupeKey: `msg-delivered-webhook:${updated.id}`,
          });
        } else if (normalizedStatus === 'FAILED' && updated.status === 'FAILED') {
          await this.dispatchDeliveryOutcomeNotification({
            scheduledMessageId: updated.id,
            outcome: 'FAILED',
            recipientName: updated.recipientName,
            recipientPhoneE164: updated.recipientPhoneE164,
            metaMessageId: updated.metaMessageId,
            failureCode: ev.errorCode ?? updated.failureCode ?? 'META_WEBHOOK_FAILED',
            failureReason:
              ev.errorMessage ??
              updated.failureReason ??
              'Meta WhatsApp delivery status webhook reported FAILED.',
            dedupeKey: `msg-failed-webhook:${updated.id}`,
          });
        }
      }
    }
    return { updatedCount };
  }

  async processMetaWebhookPayload(payload: {
    statuses: MetaWebhookStatusInput[];
    inboundMessages: Array<{
      phoneNumberId: string;
      fromRaw: string;
      metaMessageId: string;
      messageType: string;
      messageBody: string | null;
      timestampEpochSec?: string | number;
    }>;
  }): Promise<{ updatedCount: number; inboundRecordedCount: number; optOutCount: number }> {
    const statusResult = await this.processMetaWebhookStatuses(payload.statuses);

    const normalizedInbound: Array<{
      phoneNumberId: string;
      fromPhoneE164: string;
      metaMessageId: string;
      messageType: string;
      messageBody: string | null;
      receivedAt: Date;
      rawPayloadSanitized: Record<string, unknown>;
    }> = [];

    for (const msg of payload.inboundMessages) {
      const candidate = msg.fromRaw.trim().startsWith('+')
        ? msg.fromRaw.trim()
        : `+${msg.fromRaw.trim()}`;
      const normalizedPhone = normalizePhoneToE164(candidate);
      if (!normalizedPhone.valid) {
        continue;
      }

      const tsSec = Number(msg.timestampEpochSec);
      const receivedAt = Number.isFinite(tsSec) && tsSec > 0 ? new Date(tsSec * 1000) : new Date();

      normalizedInbound.push({
        phoneNumberId: msg.phoneNumberId,
        fromPhoneE164: normalizedPhone.e164,
        metaMessageId: msg.metaMessageId,
        messageType: msg.messageType,
        messageBody: msg.messageBody,
        receivedAt,
        rawPayloadSanitized: {
          phoneNumberId: msg.phoneNumberId,
          fromPhoneE164: normalizedPhone.e164,
          metaMessageId: msg.metaMessageId,
          messageType: msg.messageType,
          receivedAt: receivedAt.toISOString(),
        },
      });
    }

    const inboundResult =
      normalizedInbound.length > 0 && this.repo.recordInboundWhatsAppMessages
        ? await this.repo.recordInboundWhatsAppMessages(normalizedInbound)
        : { recordedCount: 0, optOutCount: 0 };

    return {
      updatedCount: statusResult.updatedCount,
      inboundRecordedCount: inboundResult.recordedCount,
      optOutCount: inboundResult.optOutCount,
    };
  }
}

export const defaultMessagesService = new MessagesService();
