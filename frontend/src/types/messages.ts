export type MessageType = 'TEMPLATE' | 'SESSION_TEXT';
export type ScheduleMode = 'DRAFT' | 'NOW' | 'LATER';
export type MessageTabView = 'compose' | 'scheduled' | 'drafts' | 'sent' | 'failed' | 'history';
export type ApiMessageListView = 'SCHEDULED' | 'DRAFTS' | 'SENT' | 'FAILED' | 'ALL';

export type ScheduledMessageStatus =
  'DRAFT' | 'SCHEDULED' | 'PROCESSING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'CANCELLED';

export interface SafeMessageTemplateItem {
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

export interface SafeDraftCampaignItem {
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
  scheduleMode: ScheduleMode;
  scheduledForUtc: string | null;
  timezone: string;
  totalRecipients: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeScheduledMessageItem {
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
  status: ScheduledMessageStatus;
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

export interface EligibleRecipient {
  contactId: string;
  fullName: string;
  phoneE164: string;
  tags: Array<{ id: string; name: string }>;
  consentStatus: 'OPTED_IN';
  within24hWindow: boolean;
}

export interface IneligibleRecipient {
  contactId: string;
  fullName: string | null;
  phoneE164: string | null;
  code: string;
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
  eligibleRecipients: EligibleRecipient[];
  ineligibleRecipients: IneligibleRecipient[];
  summary: {
    requestedCount: number;
    eligibleCount: number;
    ineligibleCount: number;
  };
}

export interface MessageSummaryCounts {
  draftsCount: number;
  scheduledCount: number;
  sentCount: number;
  failedCount: number;
}

export interface ListMessagesResponse {
  items: Array<SafeScheduledMessageItem | SafeDraftCampaignItem>;
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: MessageSummaryCounts;
}

export interface CreateDraftPayload {
  draftId?: string;
  title?: string | null;
  messageType: MessageType;
  messageBody?: string | null;
  templateId?: string | null;
  templateVariables?: string[];
  contactIds: string[];
  tagIds: string[];
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  timezone: string;
}

export interface ScheduleMessagePayload {
  draftId?: string;
  title?: string | null;
  messageType: MessageType;
  messageBody?: string;
  templateId?: string | null;
  templateVariables?: string[];
  contactIds: string[];
  tagIds: string[];
  selectAllEligible?: boolean;
  scheduleMode: 'NOW' | 'LATER';
  scheduledDate?: string;
  scheduledTime?: string;
  timezone: string;
}

export interface EditMessagePayload {
  title?: string | null;
  messageBody?: string | null;
  scheduledDate?: string;
  scheduledTime?: string;
  timezone?: string;
}

export interface MessageStatusHistoryItem {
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

export interface MessageDeliveryAttemptItem {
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

export interface SafeScheduledMessageDetailsItem extends SafeScheduledMessageItem {
  statusHistory: MessageStatusHistoryItem[];
  deliveryAttempts?: MessageDeliveryAttemptItem[];
}

export interface ListArchivedUserMessagesResponse {
  messages: SafeScheduledMessageItem[];
  drafts: SafeDraftCampaignItem[];
  totalMessagesCount: number;
  totalDraftsCount: number;
}
