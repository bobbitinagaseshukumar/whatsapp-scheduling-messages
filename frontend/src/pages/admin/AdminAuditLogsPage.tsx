import { PauseCircle, PlayCircle, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PaginationBar } from '../../components/admin';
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
import {
  useAdminAuditLogs,
  useAuditLoggingSetting,
  useDeleteAuditLogMutation,
  usePurgeAuditLogsMutation,
  useSetAuditLoggingMutation,
} from '../../hooks/useAdmin';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { AdminAuditLogItem } from '../../types/admin';

export function AdminAuditLogsPage() {
  usePageMeta({
    title: 'Audit Logs — Admin Portal',
    description: 'Audit trail and storage controls for administrator and security actions.',
  });

  const [actionFilter, setActionFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [confirmDelete, setConfirmDelete] = useState<
    | { mode: 'single'; row: AdminAuditLogItem }
    | { mode: 'purge'; olderThanDays?: number; title: string; description: string }
    | null
  >(null);

  const logsQuery = useAdminAuditLogs({
    action: actionFilter || undefined,
    search: searchInput.trim() || undefined,
    page,
    pageSize,
  });

  const settingQuery = useAuditLoggingSetting();
  const toggleAuditLoggingMutation = useSetAuditLoggingMutation();
  const deleteLogMutation = useDeleteAuditLogMutation();
  const purgeLogsMutation = usePurgeAuditLogsMutation();

  const auditLoggingEnabled = settingQuery.data?.enabled !== false;

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    if (confirmDelete.mode === 'single') {
      await deleteLogMutation.mutateAsync(confirmDelete.row.id);
    } else {
      await purgeLogsMutation.mutateAsync({
        action: actionFilter || undefined,
        olderThanDays: confirmDelete.olderThanDays,
      });
    }
    setConfirmDelete(null);
  };

  const columns: Array<TableColumn<AdminAuditLogItem>> = [
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (row) => (
        <span className="text-xs text-slate-600 whitespace-nowrap">
          {new Date(row.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => <Badge tone="neutral">{row.action}</Badge>,
    },
    {
      key: 'actor',
      header: 'Administrator / Actor',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium text-navy-900">{row.actorName || 'System'}</p>
          <p className="text-slate-500">{row.actorEmail || row.actorUserId || '—'}</p>
        </div>
      ),
    },
    {
      key: 'target',
      header: 'Target User',
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium text-navy-900">{row.targetName || '—'}</p>
          <p className="text-slate-500">{row.targetEmail || row.targetUserId || '—'}</p>
        </div>
      ),
    },
    {
      key: 'requestId',
      header: 'Correlation ID',
      render: (row) => (
        <span className="font-mono text-[11px] text-slate-500">
          {row.requestId ? `${row.requestId.slice(0, 8)}...` : '—'}
        </span>
      ),
    },
    {
      key: 'metadata',
      header: 'Safe Metadata',
      render: (row) => (
        <code className="block max-w-xs truncate rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-700">
          {JSON.stringify(row.metadata)}
        </code>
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
          onClick={() => setConfirmDelete({ mode: 'single', row })}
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
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-navy-900">
                Audit Capture &amp; Storage Control
              </h2>
              <Badge tone={auditLoggingEnabled ? 'success' : 'warning'}>
                {auditLoggingEnabled ? 'Recording Active' : 'Audit Logging Blocked'}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Block routine audit logging to save database storage, or delete individual / older
              audit entries.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={auditLoggingEnabled ? 'secondary' : 'primary'}
              size="sm"
              leftIcon={
                auditLoggingEnabled ? (
                  <PauseCircle className="h-4 w-4" />
                ) : (
                  <PlayCircle className="h-4 w-4" />
                )
              }
              isLoading={toggleAuditLoggingMutation.isPending}
              onClick={() => void toggleAuditLoggingMutation.mutateAsync(!auditLoggingEnabled)}
            >
              {auditLoggingEnabled ? 'Block Audit Logging' : 'Resume Audit Logging'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setConfirmDelete({
                  mode: 'purge',
                  olderThanDays: 30,
                  title: 'Clear Audit Logs Older Than 30 Days',
                  description:
                    'Removes audit log entries older than 30 days matching the current action filter from the database.',
                })
              }
            >
              Clear Older Than 30d
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={() =>
                setConfirmDelete({
                  mode: 'purge',
                  title: actionFilter
                    ? `Delete All "${actionFilter}" Logs`
                    : 'Clear All Audit Logs',
                  description: actionFilter
                    ? `Permanently deletes all stored "${actionFilter}" audit log entries from the database.`
                    : 'Permanently deletes all stored audit log entries from the database to free storage.',
                })
              }
            >
              Clear Audit Logs
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-7">
            <div className="relative">
              <Search className="pointer-events-none absolute top-8.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                label="Search audit trail"
                placeholder="Search action, actor, target user, or request ID..."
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
              label="Filter by action"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Actions' },
                { value: 'ADMIN_LOGIN_SUCCEEDED', label: 'Admin Login Succeeded' },
                { value: 'ADMIN_LOGIN_DENIED_ROLE', label: 'Admin Login Denied' },
                { value: 'ADMIN_LOGOUT', label: 'Admin Logout' },
                { value: 'USER_APPROVED', label: 'User Approved' },
                { value: 'USER_REJECTED', label: 'User Rejected' },
                { value: 'USER_SUSPENDED', label: 'User Suspended' },
                { value: 'USER_REACTIVATED', label: 'User Reactivated' },
                { value: 'USER_REGISTERED', label: 'User Registered' },
                { value: 'EMAIL_VERIFIED_AWAITING_APPROVAL', label: 'Email Verified' },
              ]}
            />
          </div>
        </div>
      </Card>

      {logsQuery.isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      )}

      {logsQuery.isError && (
        <Card>
          <EmptyState
            title="Unable to load audit logs"
            description="Could not retrieve administrator audit events."
            action={
              <Button type="button" variant="outline" onClick={() => void logsQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Card>
      )}

      {logsQuery.data && (
        <>
          <Table
            columns={columns}
            data={logsQuery.data.items}
            rowKey={(row) => row.id}
            emptyState={
              <EmptyState
                title="No matching audit events"
                description="Audit records appear automatically as authentication and administrative actions occur."
              />
            }
          />

          <PaginationBar
            page={logsQuery.data.page}
            pageSize={logsQuery.data.pageSize}
            totalCount={logsQuery.data.totalCount}
            totalPages={logsQuery.data.totalPages}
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
            if (!deleteLogMutation.isPending && !purgeLogsMutation.isPending) {
              setConfirmDelete(null);
            }
          }}
          title={confirmDelete.mode === 'single' ? 'Delete Audit Log Entry' : confirmDelete.title}
          description={
            confirmDelete.mode === 'single'
              ? `Remove "${confirmDelete.row.action}" event (${new Date(confirmDelete.row.createdAt).toLocaleString()}) from database?`
              : confirmDelete.description
          }
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={deleteLogMutation.isPending || purgeLogsMutation.isPending}
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={deleteLogMutation.isPending || purgeLogsMutation.isPending}
                onClick={() => void handleConfirmDelete()}
              >
                Confirm Delete
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            This action permanently deletes the selected audit log data from PostgreSQL and cannot
            be undone.
          </p>
        </Modal>
      )}
    </div>
  );
}
