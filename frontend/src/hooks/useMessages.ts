import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/client';
import { messagesService } from '../services/messagesService';
import type {
  ApiMessageListView,
  CreateDraftPayload,
  EditMessagePayload,
  MessageType,
  ScheduleMessagePayload,
} from '../types/messages';
import { useAuth } from './useAuth';
import { useToast } from './useToast';

export function useMessageTemplates() {
  return useQuery({
    queryKey: ['messages', 'templates'],
    queryFn: () => messagesService.listTemplates(),
  });
}

export function useMessagesList(params: {
  view: ApiMessageListView;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  return useQuery({
    queryKey: ['messages', 'list', params],
    queryFn: () => messagesService.listMessages(params),
    placeholderData: keepPreviousData,
  });
}

export function useMessageDetails(messageId: string | null) {
  return useQuery({
    queryKey: ['messages', 'detail', messageId],
    queryFn: () => messagesService.getMessageDetails(messageId!),
    enabled: Boolean(messageId) && typeof messagesService.getMessageDetails === 'function',
  });
}

export function useEligibilityCheck(params: {
  contactIds: string[];
  tagIds: string[];
  selectAllEligible?: boolean;
  messageType: MessageType;
  templateId?: string;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: [
      'messages',
      'eligibility',
      params.contactIds,
      params.tagIds,
      params.selectAllEligible,
      params.messageType,
      params.templateId,
    ],
    queryFn: () => messagesService.checkEligibility(params),
    enabled: params.enabled ?? true,
  });
}

export function useSyncTemplates() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => messagesService.syncTemplates(csrfToken ?? ''),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ['messages', 'templates'] });
      showToast({
        title: 'Templates synced',
        description: `Synced ${res.syncedCount} WhatsApp template(s) from Meta.`,
        tone: 'success',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Template sync failed',
        description:
          err instanceof ApiClientError
            ? err.message
            : 'Verify your active WhatsApp Business connection.',
        tone: 'error',
      });
    },
  });
}

export function useSaveDraft() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateDraftPayload) =>
      messagesService.saveDraft(payload, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['messages'] });
      showToast({
        title: 'Draft saved',
        description: 'Your message draft has been saved cleanly.',
        tone: 'success',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Could not save draft',
        description: err instanceof ApiClientError ? err.message : 'Try again shortly.',
        tone: 'error',
      });
    },
  });
}

export function useScheduleMessage() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ScheduleMessagePayload) =>
      messagesService.scheduleMessage(payload, csrfToken ?? ''),
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      const excluded = res.excludedIneligibleRecipients.length;
      showToast({
        title: 'Message scheduled',
        description:
          excluded > 0
            ? `Scheduled for ${res.scheduledMessages.length} eligible contact(s). ${excluded} ineligible contact(s) excluded.`
            : `Scheduled for ${res.scheduledMessages.length} eligible recipient(s).`,
        tone: 'success',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Could not schedule message',
        description:
          err instanceof ApiClientError
            ? err.message
            : 'Verify recipient opt-in consent, schedule time, and WhatsApp connection.',
        tone: 'error',
      });
    },
  });
}

export function useEditMessage() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: EditMessagePayload }) =>
      messagesService.editMessage(id, payload, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Message updated',
        description: 'Scheduled message details updated cleanly.',
        tone: 'success',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Update failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to update message.',
        tone: 'error',
      });
    },
  });
}

export function useCancelMessage() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => messagesService.cancelMessage(id, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Scheduled message cancelled',
        description: 'This message will not be sent.',
        tone: 'info',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Cancellation failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to cancel message.',
        tone: 'error',
      });
    },
  });
}

export function useRetryMessage() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => messagesService.retryMessage(id, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Retry queued',
        description: 'Eligible message re-queued cleanly for delivery.',
        tone: 'success',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Retry blocked',
        description: err instanceof ApiClientError ? err.message : 'Message cannot be retried.',
        tone: 'error',
      });
    },
  });
}

export function useArchiveDraft() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => messagesService.archiveDraft(id, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Record archived',
        description: 'Moved out of active list while retaining permanent audit history.',
        tone: 'info',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Could not archive record',
        description: err instanceof ApiClientError ? err.message : 'Unable to archive record.',
        tone: 'error',
      });
    },
  });
}

export function useArchivedUserMessages(params: {
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  return useQuery({
    queryKey: ['messages', 'archived', params],
    queryFn: () => messagesService.listArchived(params),
    placeholderData: keepPreviousData,
  });
}

export function useRestoreUserMessage() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => messagesService.restoreArchived(id, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Record restored',
        description: 'Restored cleanly back into your active messages workspace.',
        tone: 'success',
      });
    },
    onError: (err) => {
      showToast({
        title: 'Restore failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to restore record.',
        tone: 'error',
      });
    },
  });
}
