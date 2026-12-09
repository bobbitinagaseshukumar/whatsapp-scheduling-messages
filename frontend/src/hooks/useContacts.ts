import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/client';
import { contactsService } from '../services/contactsService';
import type {
  ContactConsentStatus,
  ContactValidationStatus,
  CreateOrUpdateContactPayload,
  ImportContactsPayload,
} from '../types/contacts';
import { useAuth } from './useAuth';
import { useToast } from './useToast';

export function useContactsList(params: {
  page: number;
  pageSize: number;
  search?: string;
  tagId?: string;
  consentStatus?: 'ALL' | ContactConsentStatus;
  validationStatus?: 'ALL' | ContactValidationStatus;
}) {
  return useQuery({
    queryKey: ['contacts', 'list', params],
    queryFn: () => contactsService.listContacts(params),
    placeholderData: keepPreviousData,
  });
}

export function useContactDetails(contactId: string | null) {
  return useQuery({
    queryKey: ['contacts', 'detail', contactId],
    queryFn: () => contactsService.getContactDetails(contactId!),
    enabled: Boolean(contactId),
  });
}

export function useContactTags() {
  return useQuery({
    queryKey: ['contacts', 'tags'],
    queryFn: () => contactsService.listTags(),
  });
}

export function useCreateContact() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateOrUpdateContactPayload) =>
      contactsService.createContact(payload, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contacts'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Contact added',
        description: 'Contact saved with normalized E.164 phone number.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not add contact',
        description:
          error instanceof ApiClientError ? error.message : 'Check contact fields and try again.',
        tone: 'error',
      });
    },
  });
}

export function useUpdateContact() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      contactId,
      payload,
    }: {
      contactId: string;
      payload: CreateOrUpdateContactPayload;
    }) => contactsService.updateContact(contactId, payload, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      showToast({
        title: 'Contact updated',
        description: 'Contact information has been saved.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Update failed',
        description:
          error instanceof ApiClientError ? error.message : 'Could not save contact changes.',
        tone: 'error',
      });
    },
  });
}

export function useArchivedContactsList(params: {
  page: number;
  pageSize: number;
  search?: string;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['contacts', 'archived', params],
    queryFn: () =>
      contactsService.listArchivedContacts({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
      }),
    enabled: params.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

export function useArchiveContact() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ contactId, reason }: { contactId: string; reason?: string | null }) =>
      contactsService.archiveContact(contactId, reason, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contacts'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Contact archived',
        description:
          'The contact was moved to Archived Contacts and can be restored anytime with consent history preserved.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Archive failed',
        description:
          error instanceof ApiClientError ? error.message : 'Unable to archive this contact.',
        tone: 'error',
      });
    },
  });
}

export function useRestoreContact() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (contactId: string) => contactsService.restoreContact(contactId, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contacts'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Contact restored',
        description:
          'The contact is active again with its previous consent state and history intact.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Restore failed',
        description:
          error instanceof ApiClientError ? error.message : 'Unable to restore this contact.',
        tone: 'error',
      });
    },
  });
}

export function useImportCsvContacts() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ImportContactsPayload) =>
      contactsService.importCsv(payload, csrfToken ?? ''),
    onSuccess: async ({ importJob }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contacts'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'CSV import finished',
        description: `Created ${importJob.createdCount}, skipped ${importJob.skippedDuplicateCount} duplicates, failed ${importJob.failedCount}.`,
        tone: importJob.failedCount > 0 ? 'warning' : 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'CSV import failed',
        description:
          error instanceof ApiClientError ? error.message : 'Check CSV format and limits.',
        tone: 'error',
      });
    },
  });
}

export function useCreateTag() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => contactsService.createTag(name, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contacts', 'tags'] });
      showToast({ title: 'Tag created', tone: 'success' });
    },
    onError: (error) => {
      showToast({
        title: 'Could not create tag',
        description: error instanceof ApiClientError ? error.message : 'Try a unique tag name.',
        tone: 'error',
      });
    },
  });
}

export function useRenameTag() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ tagId, name }: { tagId: string; name: string }) =>
      contactsService.renameTag(tagId, name, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      showToast({ title: 'Tag renamed', tone: 'success' });
    },
    onError: (error) => {
      showToast({
        title: 'Rename failed',
        description: error instanceof ApiClientError ? error.message : 'Could not rename tag.',
        tone: 'error',
      });
    },
  });
}

export function useDeleteTag() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (tagId: string) => contactsService.deleteTag(tagId, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      showToast({
        title: 'Tag deleted',
        description: 'Tag removed without deleting associated contacts.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Delete failed',
        description: error instanceof ApiClientError ? error.message : 'Could not delete tag.',
        tone: 'error',
      });
    },
  });
}

export function useAssignOrRemoveContactTag() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return {
    assign: useMutation({
      mutationFn: ({ contactId, tagIds }: { contactId: string; tagIds: string[] }) =>
        contactsService.assignTags(contactId, tagIds, csrfToken ?? ''),
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      },
      onError: (error) => {
        showToast({
          title: 'Could not assign tag',
          description: error instanceof ApiClientError ? error.message : 'Failed updating tags.',
          tone: 'error',
        });
      },
    }),
    remove: useMutation({
      mutationFn: ({ contactId, tagId }: { contactId: string; tagId: string }) =>
        contactsService.removeTag(contactId, tagId, csrfToken ?? ''),
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      },
    }),
  };
}

export function useRecordOptInConsent() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      contactId,
      consentSource,
      consentNote,
    }: {
      contactId: string;
      consentSource: string;
      consentNote?: string | null;
    }) => contactsService.recordOptIn(contactId, { consentSource, consentNote }, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      showToast({
        title: 'Opt-in consent recorded',
        description: 'Contact is marked as OPTED_IN for future scheduling.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not record consent',
        description: error instanceof ApiClientError ? error.message : 'Validation failed.',
        tone: 'error',
      });
    },
  });
}

export function useRecordOptOutConsent() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      contactId,
      consentSource,
      optOutReason,
    }: {
      contactId: string;
      consentSource: string;
      optOutReason?: string | null;
    }) => contactsService.recordOptOut(contactId, { consentSource, optOutReason }, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contacts'] });
      showToast({
        title: 'Opt-out recorded',
        description: 'Recipient is excluded from future WhatsApp messaging.',
        tone: 'warning',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not record opt-out',
        description: error instanceof ApiClientError ? error.message : 'Action failed.',
        tone: 'error',
      });
    },
  });
}
