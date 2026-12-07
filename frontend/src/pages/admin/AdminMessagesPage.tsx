import { MessageSquareText, Search, Trash2 } from 'lucide-react';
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
  useDeleteAdminMessageMutation,
  usePurgeAdminMessagesMutation,
} from '../../hooks/useAdmin';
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
    description: 'Inspect scheduled message queue across accounts and remove unneeded records.',
  });

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [confirmDelete, setConfirmDelete] = useState<
    | { mode: 'single'; item: AdminScheduledMessageItem }
    | { mode: 'purge'; status: string; olderThanDays?: number; title: string; description: string }
    | null
  >(null);

  const messagesQuery = useAdminMessages({
    status: statusFilter,
    search: searchInput.trim() || undefined,
    page,
    pageSize,
  });

  const deleteMutation = useDeleteAdminMessageMutation();
  const purgeMutation = usePurgeAdminMessagesMutation();

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    if (confirmDelete.mode === 'single') {
      await deleteMutation.mutateAsync(confirmDelete.item.id);
    } else {
      await purgeMutation.mutateAsync({
        status: confirmDelete.status,
        olderThanDays: confirmDelete.olderThanDays,
      });
    }
    setConfirmDelete(null);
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
          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
          onClick={() => setConfirmDelete({ mode: 'single', item: row })}
        >
          Delete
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
                Scheduled Messages Storage Control
              </h2>
              <p className="text-xs text-slate-500">
                Review stored messages across all accounts and delete individual records or stale
                batches to reclaim database storage.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={() =>
                setConfirmDelete({
                  mode: 'purge',
                  status: statusFilter,
                  title:
                    statusFilter === 'ALL'
                      ? 'Delete All Stored Scheduled Messages'
                      : `Delete ${statusFilter} Messages`,
                  description:
                    statusFilter === 'ALL'
                      ? 'Deletes all non-processing scheduled messages from the database permanently.'
                      : `Deletes all ${statusFilter} messages matching this status from the database permanently.`,
                })
              }
            >
              {statusFilter === 'ALL' ? 'Clear All Stored' : `Clear ${statusFilter}`}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setConfirmDelete({
                  mode: 'purge',
                  status: 'ALL',
                  olderThanDays: 30,
                  title: 'Purge Messages Older Than 30 Days',
                  description:
                    'Permanently deletes all non-processing message records created more than 30 days ago.',
                })
              }
            >
              Clear Older Than 30d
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

      {confirmDelete && (
        <Modal
          isOpen
          onClose={() => {
            if (!deleteMutation.isPending && !purgeMutation.isPending) {
              setConfirmDelete(null);
            }
          }}
          title={confirmDelete.mode === 'single' ? 'Delete Scheduled Message' : confirmDelete.title}
          description={
            confirmDelete.mode === 'single'
              ? `Permanently delete message to ${confirmDelete.item.recipientName} (${confirmDelete.item.recipientPhoneE164}) from database?`
              : confirmDelete.description
          }
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={deleteMutation.isPending || purgeMutation.isPending}
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={deleteMutation.isPending || purgeMutation.isPending}
                onClick={() => void handleConfirmDelete()}
              >
                Confirm Delete
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            This action removes the database record permanently and frees storage space. It cannot
            be undone.
          </p>
        </Modal>
      )}
    </div>
  );
}
