import { PauseCircle, PlayCircle, Search } from 'lucide-react';
import { useState } from 'react';
import { PaginationBar } from '../../components/admin';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Table,
  type TableColumn,
} from '../../components/common';
import {
  useAdminAuditLogs,
  useAuditLoggingSetting,
  useSetAuditLoggingMutation,
} from '../../hooks/useAdmin';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { AdminAuditLogItem } from '../../types/admin';

export function AdminAuditLogsPage() {
  usePageMeta({
    title: 'Audit Logs — Admin Portal',
    description: 'Immutable append-only audit trail for administrator and security actions.',
  });

  const [actionFilter, setActionFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const logsQuery = useAdminAuditLogs({
    action: actionFilter || undefined,
    search: debouncedSearch.trim() || undefined,
    page,
    pageSize,
  });

  const settingQuery = useAuditLoggingSetting();
  const toggleAuditLoggingMutation = useSetAuditLoggingMutation();

  const auditLoggingEnabled = settingQuery.data?.enabled !== false;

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
  ];

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-navy-900">
                Immutable Append-Only Audit Trail
              </h2>
              <Badge tone={auditLoggingEnabled ? 'success' : 'warning'}>
                {auditLoggingEnabled ? 'Recording Active' : 'Audit Logging Paused'}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              All administrator, security, and lifecycle events are permanently retained as
              append-only audit history and cannot be edited or deleted.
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
              {auditLoggingEnabled ? 'Pause Audit Capture' : 'Resume Audit Capture'}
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
    </div>
  );
}
