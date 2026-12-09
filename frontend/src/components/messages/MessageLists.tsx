import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Edit2,
  FileText,
  History,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, EmptyState, Modal, Select, Skeleton, Table } from '../common';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  useArchiveDraft,
  useCancelMessage,
  useMessagesList,
  useRetryMessage,
} from '../../hooks/useMessages';
import type {
  ApiMessageListView,
  SafeDraftCampaignItem,
  SafeScheduledMessageItem,
} from '../../types/messages';
import { EditScheduledMessageModal } from './EditScheduledMessageModal';
import { MessageHistoryModal } from './MessageHistoryModal';
import { MessageStatusBadge } from './MessageStatusBadge';

function formatScheduledTime(isoUtc: string | null, timeZone?: string): string {
  if (!isoUtc) return 'Not scheduled yet';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(isoUtc));
  } catch {
    return new Date(isoUtc).toLocaleString();
  }
}

interface FilterToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter?: string;
  onStatusFilterChange?: (value: string) => void;
  statusOptions?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

function ListFilterToolbar({
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  statusOptions,
  placeholder = 'Search by recipient name, phone, or message preview...',
}: FilterToolbarProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          type="search"
          aria-label="Filter messages"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={placeholder}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-sm text-navy-900 focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none"
        />
      </div>
      {statusOptions && onStatusFilterChange && statusFilter !== undefined && (
        <div className="w-full sm:w-52">
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            options={statusOptions}
          />
        </div>
      )}
    </div>
  );
}

function ListPagination({
  page,
  totalPages,
  totalCount,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalCount === 0) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
      <span>
        Page {page} of {totalPages} ({totalCount} total)
      </span>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

function useViewQueryState(view: ApiMessageListView) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const query = useMessagesList({
    view,
    status: statusFilter,
    search: debouncedSearch,
    page,
    pageSize: 20,
  });
  return {
    page,
    setPage,
    search,
    setSearch: (v: string) => {
      setSearch(v);
      setPage(1);
    },
    statusFilter,
    setStatusFilter: (v: string) => {
      setStatusFilter(v);
      setPage(1);
    },
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}

function ArchiveMessageConfirmModal({
  message,
  onClose,
}: {
  message: SafeScheduledMessageItem | null;
  onClose: () => void;
}) {
  const archiveMutation = useArchiveDraft();

  return (
    <Modal
      isOpen={Boolean(message)}
      onClose={onClose}
      title="Archive Message Record"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Keep Active
          </Button>
          <Button
            type="button"
            variant="danger"
            isLoading={archiveMutation.isPending}
            onClick={async () => {
              if (!message) return;
              await archiveMutation.mutateAsync(message.id);
              onClose();
            }}
          >
            Confirm Archive
          </Button>
        </div>
      }
    >
      <p className="text-sm text-slate-600">
        Move the message for{' '}
        <strong>{message?.recipientName || message?.recipientPhoneE164}</strong> to your Archived
        Records? You can restore it anytime, and permanent delivery logs remain preserved.
      </p>
    </Modal>
  );
}

export function ScheduledMessagesTab({ onGoCompose }: { onGoCompose: () => void }) {
  const {
    page,
    setPage,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    data,
    isLoading,
    isError,
    refetch,
  } = useViewQueryState('SCHEDULED');
  const [editingMsg, setEditingMsg] = useState<SafeScheduledMessageItem | null>(null);
  const [cancellingMsg, setCancellingMsg] = useState<SafeScheduledMessageItem | null>(null);
  const [historyMsg, setHistoryMsg] = useState<SafeScheduledMessageItem | null>(null);
  const cancelMutation = useCancelMessage();

  const items = (data?.items ?? []) as SafeScheduledMessageItem[];

  return (
    <Card className="space-y-4">
      <ListFilterToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusOptions={[
          { value: 'ALL', label: 'All Scheduled & Active' },
          { value: 'SCHEDULED', label: 'Scheduled' },
          { value: 'PROCESSING', label: 'Processing' },
        ]}
      />

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : isError ? (
        <EmptyState
          title="Could not load scheduled messages"
          description="Verify your connection and retry loading your schedule queue."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-6 w-6 text-slate-400" />}
          title="No scheduled WhatsApp messages"
          description="Schedule a template or customer-service reply to track upcoming deliveries here."
          action={<Button onClick={onGoCompose}>Compose Message</Button>}
        />
      ) : (
        <Table<SafeScheduledMessageItem>
          rowKey={(row) => row.id}
          data={items}
          columns={[
            {
              key: 'recipient',
              header: 'Recipient',
              render: (msg) => (
                <div>
                  <p className="font-medium text-navy-900">{msg.recipientName}</p>
                  <p className="font-mono text-xs text-slate-500">{msg.recipientPhoneE164}</p>
                </div>
              ),
            },
            {
              key: 'preview',
              header: 'Message Preview',
              className: 'max-w-xs',
              render: (msg) => (
                <div>
                  <p className="line-clamp-2 text-xs text-slate-700">{msg.renderedBody}</p>
                  {msg.templateName && (
                    <span className="mt-1 inline-block text-[11px] text-slate-400">
                      Template: {msg.templateName}
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: 'schedule',
              header: 'Scheduled Time',
              render: (msg) => (
                <div className="text-xs text-slate-700">
                  <p className="font-medium text-navy-900">
                    {formatScheduledTime(msg.scheduledForUtc, msg.timezone)}
                  </p>
                  <p className="text-[11px] text-slate-500">{msg.timezone}</p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (msg) => <MessageStatusBadge status={msg.status} />,
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (msg) => (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!msg.canEdit}
                    onClick={() => setEditingMsg(msg)}
                  >
                    <Edit2 className="mr-1 h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={!msg.canCancel}
                    onClick={() => setCancellingMsg(msg)}
                  >
                    <XCircle className="mr-1 h-3.5 w-3.5 text-rose-600" />
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={`View permanent history for ${msg.recipientName}`}
                    onClick={() => setHistoryMsg(msg)}
                  >
                    <History className="mr-1 h-3.5 w-3.5 text-slate-600" />
                    History
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <ListPagination
        page={page}
        totalPages={data?.totalPages ?? 1}
        totalCount={data?.totalCount ?? 0}
        onPageChange={setPage}
      />

      <EditScheduledMessageModal message={editingMsg} onClose={() => setEditingMsg(null)} />
      <MessageHistoryModal message={historyMsg} onClose={() => setHistoryMsg(null)} />

      <Modal
        isOpen={Boolean(cancellingMsg)}
        onClose={() => setCancellingMsg(null)}
        title="Cancel Scheduled Message"
        description="This action prevents the scheduled message from being dispatched to the recipient."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCancellingMsg(null)}>
              Keep Scheduled
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={cancelMutation.isPending}
              onClick={async () => {
                if (!cancellingMsg) return;
                await cancelMutation.mutateAsync(cancellingMsg.id);
                setCancellingMsg(null);
              }}
            >
              Confirm Cancel
            </Button>
          </div>
        }
      >
        {cancellingMsg && (
          <p className="text-sm text-slate-600">
            Cancel delivery to <strong>{cancellingMsg.recipientName}</strong> (
            {cancellingMsg.recipientPhoneE164}) scheduled for{' '}
            <strong>
              {formatScheduledTime(cancellingMsg.scheduledForUtc, cancellingMsg.timezone)}
            </strong>
            ?
          </p>
        )}
      </Modal>
    </Card>
  );
}

export function DraftsTab({
  onContinueDraft,
  onGoCompose,
}: {
  onContinueDraft: (draft: SafeDraftCampaignItem) => void;
  onGoCompose: () => void;
}) {
  const { page, setPage, search, setSearch, data, isLoading, isError, refetch } =
    useViewQueryState('DRAFTS');
  const [archivingDraft, setArchivingDraft] = useState<SafeDraftCampaignItem | null>(null);
  const archiveMutation = useArchiveDraft();

  const drafts = (data?.items ?? []) as SafeDraftCampaignItem[];

  return (
    <Card className="space-y-4">
      <ListFilterToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search saved drafts by title, template, or message body..."
      />

      {isLoading ? (
        <Skeleton className="h-44 w-full rounded-xl" />
      ) : isError ? (
        <EmptyState
          title="Could not load saved drafts"
          description="Please retry loading your drafts."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      ) : drafts.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6 text-slate-400" />}
          title="No saved drafts"
          description="Save a work-in-progress campaign from Compose Message to resume editing later."
          action={<Button onClick={onGoCompose}>Compose Message</Button>}
        />
      ) : (
        <Table<SafeDraftCampaignItem>
          rowKey={(row) => row.id}
          data={drafts}
          columns={[
            {
              key: 'title',
              header: 'Draft Title',
              render: (draft) => (
                <span className="font-medium text-navy-900">{draft.title || 'Untitled Draft'}</span>
              ),
            },
            {
              key: 'preview',
              header: 'Preview',
              className: 'max-w-xs',
              render: (draft) => (
                <p className="line-clamp-2 text-xs text-slate-600">
                  {draft.messageBody || draft.templateName || 'No content added yet'}
                </p>
              ),
            },
            {
              key: 'targets',
              header: 'Targets & Type',
              render: (draft) => (
                <div className="text-xs text-slate-600">
                  <Badge tone="neutral">{draft.messageType}</Badge>
                  <p className="mt-1">{draft.targetContactIds.length} recipient(s)</p>
                </div>
              ),
            },
            {
              key: 'updated',
              header: 'Last Saved',
              render: (draft) => (
                <span className="text-xs text-slate-500">
                  {formatScheduledTime(draft.updatedAt, draft.timezone)}
                </span>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (draft) => (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => onContinueDraft(draft)}>
                    Continue Composing
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setArchivingDraft(draft)}
                  >
                    <Archive className="mr-1 h-3.5 w-3.5 text-rose-600" />
                    Archive
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <ListPagination
        page={page}
        totalPages={data?.totalPages ?? 1}
        totalCount={data?.totalCount ?? 0}
        onPageChange={setPage}
      />

      <Modal
        isOpen={Boolean(archivingDraft)}
        onClose={() => setArchivingDraft(null)}
        title="Archive Saved Draft"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setArchivingDraft(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={archiveMutation.isPending}
              onClick={async () => {
                if (!archivingDraft) return;
                await archiveMutation.mutateAsync(archivingDraft.id);
                setArchivingDraft(null);
              }}
            >
              Confirm Archive
            </Button>
          </div>
        }
      >
        <p className="text-sm text-slate-600">
          Archive draft <strong>{archivingDraft?.title || 'Untitled Draft'}</strong> out of active
          drafts while retaining campaign history in the database?
        </p>
      </Modal>
    </Card>
  );
}

export function SentMessagesTab() {
  const {
    page,
    setPage,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    data,
    isLoading,
    isError,
    refetch,
  } = useViewQueryState('SENT');
  const [historyMsg, setHistoryMsg] = useState<SafeScheduledMessageItem | null>(null);
  const [archivingMsg, setArchivingMsg] = useState<SafeScheduledMessageItem | null>(null);
  const items = (data?.items ?? []) as SafeScheduledMessageItem[];

  return (
    <Card className="space-y-4">
      <ListFilterToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusOptions={[
          { value: 'ALL', label: 'All Sent & Delivered' },
          { value: 'SENT', label: 'Sent to Meta' },
          { value: 'DELIVERED', label: 'Delivered' },
          { value: 'READ', label: 'Read' },
        ]}
      />

      {isLoading ? (
        <Skeleton className="h-44 w-full rounded-xl" />
      ) : isError ? (
        <EmptyState
          title="Could not load sent messages"
          description="Try refreshing delivery history."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Send className="h-6 w-6 text-slate-400" />}
          title="No sent messages yet"
          description="Messages accepted by Official Meta Cloud API appear here with real Sent, Delivered, and Read webhook timestamps."
        />
      ) : (
        <Table<SafeScheduledMessageItem>
          rowKey={(row) => row.id}
          data={items}
          columns={[
            {
              key: 'recipient',
              header: 'Recipient',
              render: (msg) => (
                <div>
                  <p className="font-medium text-navy-900">{msg.recipientName}</p>
                  <p className="font-mono text-xs text-slate-500">{msg.recipientPhoneE164}</p>
                </div>
              ),
            },
            {
              key: 'preview',
              header: 'Message Preview',
              className: 'max-w-xs',
              render: (msg) => (
                <p className="line-clamp-2 text-xs text-slate-700">{msg.renderedBody}</p>
              ),
            },
            {
              key: 'sentAt',
              header: 'Sent Timestamp',
              render: (msg) => (
                <div className="text-xs text-slate-600">
                  <p>{formatScheduledTime(msg.sentAt || msg.scheduledForUtc, msg.timezone)}</p>
                  {msg.deliveredAt && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      Delivered {formatScheduledTime(msg.deliveredAt, msg.timezone)}
                    </p>
                  )}
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Delivery Status',
              render: (msg) => <MessageStatusBadge status={msg.status} />,
            },
            {
              key: 'history',
              header: 'Actions',
              render: (msg) => (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={`View permanent history for ${msg.recipientName}`}
                    onClick={() => setHistoryMsg(msg)}
                  >
                    <History className="mr-1 h-3.5 w-3.5 text-slate-600" />
                    History
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={`Archive message for ${msg.recipientName}`}
                    onClick={() => setArchivingMsg(msg)}
                  >
                    <Archive className="mr-1 h-3.5 w-3.5 text-slate-600" />
                    Archive
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <ListPagination
        page={page}
        totalPages={data?.totalPages ?? 1}
        totalCount={data?.totalCount ?? 0}
        onPageChange={setPage}
      />
      <MessageHistoryModal message={historyMsg} onClose={() => setHistoryMsg(null)} />
      <ArchiveMessageConfirmModal message={archivingMsg} onClose={() => setArchivingMsg(null)} />
    </Card>
  );
}

export function FailedMessagesTab() {
  const {
    page,
    setPage,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    data,
    isLoading,
    isError,
    refetch,
  } = useViewQueryState('FAILED');
  const retryMutation = useRetryMessage();
  const [historyMsg, setHistoryMsg] = useState<SafeScheduledMessageItem | null>(null);
  const [archivingMsg, setArchivingMsg] = useState<SafeScheduledMessageItem | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const items = (data?.items ?? []) as SafeScheduledMessageItem[];

  return (
    <Card className="space-y-4">
      <ListFilterToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusOptions={[
          { value: 'ALL', label: 'Failed & Cancelled' },
          { value: 'FAILED', label: 'Failed Only' },
          { value: 'CANCELLED', label: 'Cancelled Only' },
        ]}
      />

      {retryError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {retryError}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-44 w-full rounded-xl" />
      ) : isError ? (
        <EmptyState
          title="Could not load failed messages"
          description="Retry fetching failed delivery items."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<AlertTriangle className="h-6 w-6 text-slate-400" />}
          title="No failed or cancelled messages"
          description="Any delivery blocked by consent rules, Meta policy, or upstream errors will appear here with retry eligibility."
        />
      ) : (
        <Table<SafeScheduledMessageItem>
          rowKey={(row) => row.id}
          data={items}
          columns={[
            {
              key: 'recipient',
              header: 'Recipient & Preview',
              className: 'max-w-xs',
              render: (msg) => (
                <div>
                  <p className="font-medium text-navy-900">{msg.recipientName}</p>
                  <p className="font-mono text-xs text-slate-500">{msg.recipientPhoneE164}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{msg.renderedBody}</p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (msg) => <MessageStatusBadge status={msg.status} />,
            },
            {
              key: 'failure',
              header: 'Failure Reason',
              className: 'max-w-xs',
              render: (msg) => (
                <div className="text-xs text-rose-700">
                  <p>
                    {msg.failureReason ||
                      (msg.status === 'CANCELLED' ? 'Cancelled by user' : 'Delivery failed')}
                  </p>
                  {msg.failureCode && (
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">{msg.failureCode}</p>
                  )}
                </div>
              ),
            },
            {
              key: 'attempts',
              header: 'Attempts',
              render: (msg) => (
                <span className="text-xs text-slate-600">
                  {msg.retryCount} / {msg.maxRetries}
                </span>
              ),
            },
            {
              key: 'action',
              header: 'Action',
              render: (msg) => (
                <div className="flex flex-wrap items-center gap-2">
                  {msg.canRetry ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isLoading={retryMutation.isPending && retryingId === msg.id}
                      onClick={async () => {
                        setRetryError(null);
                        setRetryingId(msg.id);
                        try {
                          await retryMutation.mutateAsync(msg.id);
                        } catch (error) {
                          setRetryError(
                            error instanceof Error
                              ? error.message
                              : 'Unable to schedule retry safely.',
                          );
                        } finally {
                          setRetryingId(null);
                        }
                      }}
                    >
                      <RefreshCw className="mr-1 h-3.5 w-3.5" />
                      Retry Safely
                    </Button>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {msg.status === 'CANCELLED' ? 'Cancelled' : 'Not eligible'}
                    </span>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={`View permanent history for ${msg.recipientName}`}
                    onClick={() => setHistoryMsg(msg)}
                  >
                    <History className="mr-1 h-3.5 w-3.5 text-slate-600" />
                    History
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={`Archive message for ${msg.recipientName}`}
                    onClick={() => setArchivingMsg(msg)}
                  >
                    <Archive className="mr-1 h-3.5 w-3.5 text-slate-600" />
                    Archive
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <ListPagination
        page={page}
        totalPages={data?.totalPages ?? 1}
        totalCount={data?.totalCount ?? 0}
        onPageChange={setPage}
      />
      <MessageHistoryModal message={historyMsg} onClose={() => setHistoryMsg(null)} />
      <ArchiveMessageConfirmModal message={archivingMsg} onClose={() => setArchivingMsg(null)} />
    </Card>
  );
}

export function MessageHistoryTab() {
  const {
    page,
    setPage,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    data,
    isLoading,
    isError,
    refetch,
  } = useViewQueryState('ALL');
  const [historyMsg, setHistoryMsg] = useState<SafeScheduledMessageItem | null>(null);
  const items = (data?.items ?? []) as SafeScheduledMessageItem[];

  return (
    <Card className="space-y-4">
      <ListFilterToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusOptions={[
          { value: 'ALL', label: 'All Message States' },
          { value: 'SCHEDULED', label: 'Scheduled' },
          { value: 'QUEUED', label: 'Queued' },
          { value: 'PROCESSING', label: 'Processing' },
          { value: 'SENT', label: 'Sent' },
          { value: 'DELIVERED', label: 'Delivered' },
          { value: 'READ', label: 'Read' },
          { value: 'FAILED', label: 'Failed' },
          { value: 'CANCELLED', label: 'Cancelled' },
        ]}
      />

      {isLoading ? (
        <Skeleton className="h-44 w-full rounded-xl" />
      ) : isError ? (
        <EmptyState
          title="Could not load permanent history"
          description="Retry fetching message audit records."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6 text-slate-400" />}
          title="No recorded messages yet"
          description="Every scheduled, sent, failed, and cancelled message stays recorded here with immutable audit history."
        />
      ) : (
        <Table<SafeScheduledMessageItem>
          rowKey={(row) => row.id}
          data={items}
          columns={[
            {
              key: 'recipient',
              header: 'Recipient & Message Snapshot',
              className: 'max-w-xs',
              render: (msg) => (
                <div>
                  <p className="font-medium text-navy-900">{msg.recipientName}</p>
                  <p className="font-mono text-xs text-slate-500">{msg.recipientPhoneE164}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{msg.renderedBody}</p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (msg) => <MessageStatusBadge status={msg.status} />,
            },
            {
              key: 'timestamp',
              header: 'Scheduled / Last Update',
              render: (msg) => (
                <div className="text-xs text-slate-600">
                  <p>
                    {new Date(msg.sentAt || msg.scheduledForUtc || msg.createdAt).toLocaleString()}
                  </p>
                  <p className="font-mono text-[11px] text-slate-400">
                    {msg.metaMessageId || msg.timezone}
                  </p>
                </div>
              ),
            },
            {
              key: 'history',
              header: 'Audit Trail',
              render: (msg) => (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  title={`View permanent history for ${msg.recipientName}`}
                  onClick={() => setHistoryMsg(msg)}
                >
                  <History className="mr-1 h-3.5 w-3.5 text-slate-600" />
                  History
                </Button>
              ),
            },
          ]}
        />
      )}

      <ListPagination
        page={page}
        totalPages={data?.totalPages ?? 1}
        totalCount={data?.totalCount ?? 0}
        onPageChange={setPage}
      />
      <MessageHistoryModal message={historyMsg} onClose={() => setHistoryMsg(null)} />
    </Card>
  );
}
