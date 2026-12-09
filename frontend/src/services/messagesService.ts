import { apiRequest } from '../api/client';
import type {
  ApiMessageListView,
  CreateDraftPayload,
  EditMessagePayload,
  EligibilityCheckResponse,
  IneligibleRecipient,
  ListArchivedUserMessagesResponse,
  ListMessagesResponse,
  MessageType,
  SafeDraftCampaignItem,
  SafeMessageTemplateItem,
  SafeScheduledMessageDetailsItem,
  SafeScheduledMessageItem,
  ScheduleMessagePayload,
} from '../types/messages';

export const messagesService = {
  async listTemplates(): Promise<{
    templates: SafeMessageTemplateItem[];
    connectionReady: boolean;
    connectionIssue: string | null;
  }> {
    const res = await apiRequest<{
      templates: SafeMessageTemplateItem[];
      connectionReady: boolean;
      connectionIssue: string | null;
    }>('/messages/templates');
    return res.data;
  },

  async syncTemplates(csrfToken: string): Promise<{
    templates: SafeMessageTemplateItem[];
    syncedCount: number;
  }> {
    const res = await apiRequest<{
      templates: SafeMessageTemplateItem[];
      syncedCount: number;
    }>('/messages/templates/sync', {
      method: 'POST',
      csrfToken,
    });
    return res.data;
  },

  async checkEligibility(params: {
    contactIds: string[];
    tagIds: string[];
    selectAllEligible?: boolean;
    messageType: MessageType;
    templateId?: string;
  }): Promise<EligibilityCheckResponse> {
    const qs = new URLSearchParams();
    if (params.contactIds.length > 0) qs.set('contactIds', params.contactIds.join(','));
    if (params.tagIds.length > 0) qs.set('tagIds', params.tagIds.join(','));
    if (params.selectAllEligible) qs.set('selectAllEligible', 'true');
    qs.set('messageType', params.messageType);
    if (params.templateId) qs.set('templateId', params.templateId);

    const res = await apiRequest<EligibilityCheckResponse>(
      `/messages/eligibility?${qs.toString()}`,
    );
    return res.data;
  },

  async saveDraft(
    payload: CreateDraftPayload,
    csrfToken: string,
  ): Promise<{ draft: SafeDraftCampaignItem }> {
    const res = await apiRequest<{ draft: SafeDraftCampaignItem }>('/messages', {
      method: 'POST',
      body: payload,
      csrfToken,
    });
    return res.data;
  },

  async scheduleMessage(
    payload: ScheduleMessagePayload,
    csrfToken: string,
  ): Promise<{
    campaign: SafeDraftCampaignItem;
    scheduledMessages: SafeScheduledMessageItem[];
    excludedIneligibleRecipients: IneligibleRecipient[];
  }> {
    const res = await apiRequest<{
      campaign: SafeDraftCampaignItem;
      scheduledMessages: SafeScheduledMessageItem[];
      excludedIneligibleRecipients: IneligibleRecipient[];
    }>('/messages/schedule', {
      method: 'POST',
      body: payload,
      csrfToken,
    });
    return res.data;
  },

  async listMessages(params: {
    view: ApiMessageListView;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<ListMessagesResponse> {
    const qs = new URLSearchParams({
      view: params.view,
      page: String(params.page ?? 1),
      pageSize: String(params.pageSize ?? 20),
    });
    if (params.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params.search && params.search.trim()) qs.set('search', params.search.trim());
    const res = await apiRequest<ListMessagesResponse>(`/messages?${qs.toString()}`);
    return res.data;
  },

  async getMessageDetails(
    id: string,
  ): Promise<{ item: SafeScheduledMessageDetailsItem | SafeDraftCampaignItem }> {
    const res = await apiRequest<{ item: SafeScheduledMessageDetailsItem | SafeDraftCampaignItem }>(
      `/messages/${encodeURIComponent(id)}`,
    );
    return res.data;
  },

  async editMessage(
    id: string,
    payload: EditMessagePayload,
    csrfToken: string,
  ): Promise<{ item: SafeScheduledMessageItem | SafeDraftCampaignItem }> {
    const res = await apiRequest<{ item: SafeScheduledMessageItem | SafeDraftCampaignItem }>(
      `/messages/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: payload,
        csrfToken,
      },
    );
    return res.data;
  },

  async archiveDraft(id: string, csrfToken: string): Promise<{ archived: true; id: string }> {
    const res = await apiRequest<{ archived: true; id: string }>(
      `/messages/${encodeURIComponent(id)}/archive`,
      {
        method: 'POST',
        csrfToken,
      },
    );
    return res.data;
  },

  async cancelMessage(
    id: string,
    csrfToken: string,
  ): Promise<{ message: SafeScheduledMessageItem }> {
    const res = await apiRequest<{ message: SafeScheduledMessageItem }>(
      `/messages/${encodeURIComponent(id)}/cancel`,
      {
        method: 'POST',
        csrfToken,
      },
    );
    return res.data;
  },

  async retryMessage(
    id: string,
    csrfToken: string,
  ): Promise<{ message: SafeScheduledMessageItem }> {
    const res = await apiRequest<{ message: SafeScheduledMessageItem }>(
      `/messages/${encodeURIComponent(id)}/retry`,
      {
        method: 'POST',
        csrfToken,
      },
    );
    return res.data;
  },

  async listArchived(params?: {
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<ListArchivedUserMessagesResponse> {
    const qs = new URLSearchParams({
      page: String(params?.page ?? 1),
      pageSize: String(params?.pageSize ?? 20),
    });
    if (params?.search && params.search.trim()) {
      qs.set('search', params.search.trim());
    }
    const res = await apiRequest<ListArchivedUserMessagesResponse>(
      `/messages/archived?${qs.toString()}`,
    );
    return res.data;
  },

  async restoreArchived(id: string, csrfToken: string): Promise<{ restored: true; id: string }> {
    const res = await apiRequest<{ restored: true; id: string }>(
      `/messages/${encodeURIComponent(id)}/restore`,
      {
        method: 'POST',
        csrfToken,
      },
    );
    return res.data;
  },
};
