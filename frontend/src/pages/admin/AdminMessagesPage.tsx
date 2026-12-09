import { Archive, MessageSquareText, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AccountStatusBadge, PaginationBar } from '../../components/admin';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Table,
  type TableColumn,
} from '../../components/common';
import { ADMIN_ROUTES } from '../../constants/routes';
import {
  useAdminMessages,
  useArchiveAdminMessageMutation,
  useBulkArchiveAdminMessagesMutation,
} from '../../hooks/useAdmin';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { AdminScheduledMessageItem } from '../../types/admin';

function statusBadgeTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'SENT':
    case 'DELIVERED':
    case 'READ':
      return 'success';
    case 'SCHEDULED':
    case 'PROCESSING':
      return 'info';
    case 'FAILED':
    case 'CANCELLED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AdminMessagesPage() {
  usePageMeta({
    title: 'Scheduled Messages Storage — Admin Portal',
    description:
      'Inspect scheduled message queue across accounts and reversibly archive records while preserving history.',
  });

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [confirmArchive, setConfirmArchive] = useState<
    | { mode: 'single'; item: AdminScheduledMessageItem }
    | { mode: 'bulk'; status: string; olderThanDays?: number; title: string; description: string }
    | null
  >(null);
  const [archiveReason, setArchiveReason] = useState('');

  const messagesQuery = useAdminMessages({
    status: statusFilter,
    search: debouncedSearch.trim() || undefined,
    page,
    pageSize,
  });

  const archiveMutation = useArchiveAdminMessageMutation();
  const bulkArchiveMutation = useBulkArchiveAdminMessagesMutation();

  const handleConfirmArchive = async () => {
    if (!confirmArchive) return;
    const reason = archiveReason.trim() || undefined;
    if (confirmArchive.mode === 'single') {
      await archiveMutation.mutateAsync({ messageId: confirmArchive.item.id, reason });
    } else {
      await bulkArchiveMutation.mutateAsync({
        status: confirmArchive.status,
        olderThanDays: confirmArchive.olderThanDays,
        reason,
      });
    }
    setArchiveReason('');
    setConfirmArchive(null);
  };

  const columns: Array<TableColumn<AdminScheduledMessageItem>> = [
    {
      key: 'user',
      header: 'Account Owner',
      render: (row) => (
        <div className="space-y-1 text-xs">
          <Link
            to={ADMIN_ROUTES.userDetail(row.userId)}
            className="font-semibold text-navy-900 hover:text-brand-700 hover:underline"
          >
            {row.userFullName || row.userEmail}
          </Link>
          <p className="text-slate-500">{row.userEmail}</p>
          <AccountStatusBadge status={row.userAccountStatus} />
        </div>
      ),
    },
    {
      key: 'recipient',
      header: 'Recipient',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium text-navy-900">{row.recipientName}</p>
          <p className="font-mono text-slate-500">{row.recipientPhoneE164}</p>
        </div>
      ),
    },
    {
      key: 'message',
      header: 'Message Preview',
      render: (row) => (
        <div className="max-w-xs space-y-1">
          <p className="truncate text-xs text-slate-700" title={row.renderedBody}>
            {row.renderedBody || row.templateName || 'Template message'}
          </p>
          <span className="text-[11px] font-medium text-slate-400">{row.messageType}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="space-y-1">
          <Badge tone={statusBadgeTone(row.status)}>{row.status}</Badge>
          {row.failureReason && (
            <p
              className="max-w-[180px] truncate text-[11px] text-rose-600"
              title={row.failureReason}
            >
              {row.failureReason}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'scheduledForUtc',
      header: 'Scheduled / Sent',
      render: (row) => (
        <div className="text-xs text-slate-600 whitespace-nowrap">
          <p>{new Date(row.scheduledForUtc).toLocaleString()}</p>
          <p className="text-[11px] text-slate-400">{row.timezone}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <Button
          type="button"
          variant="danger"
          size="sm"
          leftIcon={<Archive className="h-3.5 w-3.5" />}
          onClick={() => setConfirmArchive({ mode: 'single', item: row })}
        >
          Archive
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 mb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-navy-900">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-navy-900">
                Scheduled Messages History &amp; Archive Control
              </h2>
              <p className="text-xs text-slate-500">
                Review scheduled and sent messages across all accounts or reversibly archive stale
                items out of active lists while preserving immutable delivery history.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Archive className="h-3.5 w-3.5" />}
              onClick={() =>
                setConfirmArchive({
                  mode: 'bulk',
                  status:
                    statusFilter === 'SCHEDULED' || statusFilter === 'PROCESSING'
                      ? 'SENT'
                      : statusFilter,
                  title:
                    statusFilter === 'ALL'
                      ? 'Archive Completed & Historical Messages'
                      : `Archive ${statusFilter === 'SCHEDULED' || statusFilter === 'PROCESSING' ? 'SENT' : statusFilter} Messages`,
                  description:
                    'Reversibly archives completed/failed/cancelled messages out of active lists. Scheduled queue jobs and immutable delivery history are never deleted.',
                })
              }
            >
              {statusFilter === 'ALL' ? 'Archive Historical' : `Archive ${statusFilter}`}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setConfirmArchive({
                  mode: 'bulk',
                  status: 'ALL',
                  olderThanDays: 30,
                  title: 'Archive Messages Older Than 30 Days',
                  description:
                    'Reversibly archives all non-queued message records created more than 30 days ago. They can be restored anytime from Archived Records.',
                })
              }
            >
              Archive Older Than 30d
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-7">
            <div className="relative">
              <Search className="pointer-events-none absolute top-8.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                label="Search scheduled messages"
                placeholder="Search recipient, phone, email, or message text..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                className="pl-9"
              />
            </div>
          </div>

          <div className="md:col-span-5">
            <Select
              label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: 'All Statuses' },
                { value: 'SCHEDULED', label: 'Scheduled' },
                { value: 'SENT', label: 'Sent' },
                { value: 'DELIVERED', label: 'Delivered' },
                { value: 'READ', label: 'Read' },
                { value: 'FAILED', label: 'Failed' },
                { value: 'CANCELLED', label: 'Cancelled' },
                { value: 'DRAFT', label: 'Draft' },
                { value: 'PROCESSING', label: 'Processing' },
              ]}
            />
          </div>
        </div>
      </Card>

      {messagesQuery.isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      )}

      {messagesQuery.isError && (
        <Card>
          <EmptyState
            title="Unable to load scheduled messages"
            description="Could not fetch message storage records from the server."
            action={
              <Button type="button" variant="outline" onClick={() => void messagesQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Card>
      )}

      {messagesQuery.data && (
        <>
          <Table
            columns={columns}
            data={messagesQuery.data.items}
            rowKey={(row) => row.id}
            emptyState={
              <EmptyState
                title="No scheduled messages stored"
                description="Scheduled and sent WhatsApp messages matching your filters will appear here."
              />
            }
          />

          <PaginationBar
            page={messagesQuery.data.page}
            pageSize={messagesQuery.data.pageSize}
            totalCount={messagesQuery.data.totalCount}
            totalPages={messagesQuery.data.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      )}

      {confirmArchive && (
        <Modal
          isOpen
          onClose={() => {
            if (!archiveMutation.isPending && !bulkArchiveMutation.isPending) {
              setArchiveReason('');
              setConfirmArchive(null);
            }
          }}
          title={
            confirmArchive.mode === 'single' ? 'Archive Scheduled Message' : confirmArchive.title
          }
          description={
            confirmArchive.mode === 'single'
              ? `Reversibly archive message to ${confirmArchive.item.recipientName} (${confirmArchive.item.recipientPhoneE164}) out of active lists?`
              : confirmArchive.description
          }
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={archiveMutation.isPending || bulkArchiveMutation.isPending}
                onClick={() => {
                  setArchiveReason('');
                  setConfirmArchive(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={archiveMutation.isPending || bulkArchiveMutation.isPending}
                onClick={() => void handleConfirmArchive()}
              >
                Confirm Archive
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Recipient phone snapshots, message content, and delivery/status audit logs are
              permanently preserved. You can restore archived messages anytime from Archived
              Records.
            </p>
            <Input
              label="Archive reason (optional)"
              placeholder="e.g. Clear historical queue view"
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
