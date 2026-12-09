import { apiRequest } from '../api/client';
import type {
  ContactConsentEvent,
  ContactConsentStatus,
  ContactDetailsResponse,
  ContactImportJob,
  ContactItem,
  ContactTagSummary,
  ContactValidationStatus,
  CreateOrUpdateContactPayload,
  ImportContactsPayload,
  PaginatedArchivedContactsResponse,
  PaginatedContactsResponse,
} from '../types/contacts';

export const contactsService = {
  async listContacts(params: {
    page: number;
    pageSize: number;
    search?: string;
    tagId?: string;
    consentStatus?: 'ALL' | ContactConsentStatus;
    validationStatus?: 'ALL' | ContactValidationStatus;
  }): Promise<PaginatedContactsResponse> {
    const query = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
      consentStatus: params.consentStatus ?? 'ALL',
      validationStatus: params.validationStatus ?? 'ALL',
    });
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.tagId) query.set('tagId', params.tagId);

    const res = await apiRequest<PaginatedContactsResponse>(`/contacts?${query.toString()}`);
    return res.data;
  },

  async getContactDetails(contactId: string): Promise<ContactDetailsResponse> {
    const res = await apiRequest<ContactDetailsResponse>(
      `/contacts/${encodeURIComponent(contactId)}`,
    );
    return res.data;
  },

  async createContact(
    payload: CreateOrUpdateContactPayload,
    csrfToken: string,
  ): Promise<{ contact: ContactItem }> {
    const res = await apiRequest<{ contact: ContactItem }>('/contacts', {
      method: 'POST',
      body: payload,
      csrfToken,
    });
    return res.data;
  },

  async updateContact(
    contactId: string,
    payload: CreateOrUpdateContactPayload,
    csrfToken: string,
  ): Promise<{ contact: ContactItem }> {
    const res = await apiRequest<{ contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}`,
      {
        method: 'PATCH',
        body: payload,
        csrfToken,
      },
    );
    return res.data;
  },

  async listArchivedContacts(params: {
    page: number;
    pageSize: number;
    search?: string;
  }): Promise<PaginatedArchivedContactsResponse> {
    const query = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (params.search?.trim()) query.set('search', params.search.trim());
    const res = await apiRequest<PaginatedArchivedContactsResponse>(
      `/contacts/archived?${query.toString()}`,
    );
    return res.data;
  },

  async archiveContact(
    contactId: string,
    reason: string | null | undefined,
    csrfToken: string,
  ): Promise<{ archived: true; contactId: string; contact: ContactItem }> {
    const res = await apiRequest<{ archived: true; contactId: string; contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}/archive`,
      {
        method: 'POST',
        body: reason?.trim() ? { reason: reason.trim() } : {},
        csrfToken,
      },
    );
    return res.data;
  },

  async restoreContact(
    contactId: string,
    csrfToken: string,
  ): Promise<{ restored: true; contactId: string; contact: ContactItem }> {
    const res = await apiRequest<{ restored: true; contactId: string; contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}/restore`,
      {
        method: 'POST',
        csrfToken,
      },
    );
    return res.data;
  },

  async importCsv(
    payload: ImportContactsPayload,
    csrfToken: string,
  ): Promise<{ importJob: ContactImportJob }> {
    const res = await apiRequest<{ importJob: ContactImportJob }>('/contacts/import', {
      method: 'POST',
      body: payload,
      csrfToken,
    });
    return res.data;
  },

  async listTags(): Promise<{ tags: ContactTagSummary[] }> {
    const res = await apiRequest<{ tags: ContactTagSummary[] }>('/contacts/tags');
    return res.data;
  },

  async createTag(name: string, csrfToken: string): Promise<{ tag: ContactTagSummary }> {
    const res = await apiRequest<{ tag: ContactTagSummary }>('/contacts/tags', {
      method: 'POST',
      body: { name },
      csrfToken,
    });
    return res.data;
  },

  async renameTag(
    tagId: string,
    name: string,
    csrfToken: string,
  ): Promise<{ tag: ContactTagSummary }> {
    const res = await apiRequest<{ tag: ContactTagSummary }>(
      `/contacts/tags/${encodeURIComponent(tagId)}`,
      {
        method: 'PATCH',
        body: { name },
        csrfToken,
      },
    );
    return res.data;
  },

  async deleteTag(tagId: string, csrfToken: string): Promise<{ deleted: true; tagId: string }> {
    const res = await apiRequest<{ deleted: true; tagId: string }>(
      `/contacts/tags/${encodeURIComponent(tagId)}`,
      {
        method: 'DELETE',
        csrfToken,
      },
    );
    return res.data;
  },

  async assignTags(
    contactId: string,
    tagIds: string[],
    csrfToken: string,
  ): Promise<{ contact: ContactItem }> {
    const res = await apiRequest<{ contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}/tags`,
      {
        method: 'POST',
        body: { tagIds },
        csrfToken,
      },
    );
    return res.data;
  },

  async removeTag(
    contactId: string,
    tagId: string,
    csrfToken: string,
  ): Promise<{ contact: ContactItem }> {
    const res = await apiRequest<{ contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}/tags/${encodeURIComponent(tagId)}`,
      {
        method: 'DELETE',
        csrfToken,
      },
    );
    return res.data;
  },

  async recordOptIn(
    contactId: string,
    payload: { consentSource: string; consentNote?: string | null },
    csrfToken: string,
  ): Promise<{ contact: ContactItem }> {
    const res = await apiRequest<{ contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}/consent/opt-in`,
      {
        method: 'POST',
        body: payload,
        csrfToken,
      },
    );
    return res.data;
  },

  async recordOptOut(
    contactId: string,
    payload: { consentSource: string; optOutReason?: string | null },
    csrfToken: string,
  ): Promise<{ contact: ContactItem }> {
    const res = await apiRequest<{ contact: ContactItem }>(
      `/contacts/${encodeURIComponent(contactId)}/consent/opt-out`,
      {
        method: 'POST',
        body: payload,
        csrfToken,
      },
    );
    return res.data;
  },

  async getConsentHistory(contactId: string): Promise<{ events: ContactConsentEvent[] }> {
    const res = await apiRequest<{ events: ContactConsentEvent[] }>(
      `/contacts/${encodeURIComponent(contactId)}/consent-history`,
    );
    return res.data;
  },
};
