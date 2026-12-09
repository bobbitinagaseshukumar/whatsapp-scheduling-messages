import { Bell, CheckCircle2, Mail, Search, XCircle } from 'lucide-react';
import { useState } from 'react';
import { PaginationBar } from '../../components/admin';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Table,
  type TableColumn,
} from '../../components/common';
import { useAdminNotifications } from '../../hooks/useAdmin';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { AdminNotificationLogItem } from '../../types/admin';

function deliveryStatusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status.toUpperCase()) {
    case 'SENT':
      return 'success';
    case 'FAILED':
      return 'danger';
    case 'NOT_CONFIGURED':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function AdminNotificationsPage() {
  usePageMeta({
    title: 'Notification Delivery History — Admin Portal',
    description:
      'Audit transactional email outbox dispatches, webhook statuses, and delivery errors.',
  });

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED'>(
    'ALL',
  );
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const notificationsQuery = useAdminNotifications({
    status: statusFilter,
    search: debouncedSearch.trim() || undefined,
    page,
    pageSize,
  });

  const columns: Array<TableColumn<AdminNotificationLogItem>> = [
    {
      key: 'recipient',
      header: 'Recipient',
      render: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">{row.recipientName || 'Account Holder'}</p>
          <p className="text-slate-600">{row.recipientEmail}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Event Category',
      render: (row) => <Badge tone="info">{row.category}</Badge>,
    },
    {
      key: 'status',
      header: 'Delivery Status',
      render: (row) => (
        <div className="space-y-1 text-xs">
          <Badge tone={deliveryStatusTone(row.status)}>{row.status}</Badge>
          {row.providerEventStatus && (
            <p className="text-[11px] text-slate-600">Brevo: {row.providerEventStatus}</p>
          )}
          {row.errorMessage && (
            <p className="max-w-xs truncate text-[11px] text-rose-700" title={row.errorMessage}>
              {row.errorMessage}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'providerId',
      header: 'Provider Message ID',
      render: (row) => (
        <span className="font-mono text-[11px] text-slate-500">{row.providerMessageId || '—'}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (row) => (
        <div className="text-xs text-slate-600 whitespace-nowrap">
          <p>{new Date(row.createdAt).toLocaleString()}</p>
          {row.deliveredAt && (
            <p className="text-[11px] text-emerald-700">
              Delivered {new Date(row.deliveredAt).toLocaleString()}
            </p>
          )}
        </div>
      ),
    },
  ];

  const summary = notificationsQuery.data?.summary;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card padding="sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Brevo Accepted</span>
            <Mail className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-navy-900">{summary?.sentCount ?? 0}</p>
        </Card>
        <Card padding="sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Webhook Delivered</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">
            {summary?.deliveredCount ?? 0}
          </p>
        </Card>
        <Card padding="sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Send Failures</span>
            <XCircle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-rose-700">{summary?.failedCount ?? 0}</p>
        </Card>
        <Card padding="sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Bounced</span>
            <Bell className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-amber-700">{summary?.bouncedCount ?? 0}</p>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Platform Notification & Email Outbox History"
          description="Permanent log of verification OTPs, approval emails, password alerts, and message failure notifications."
        />

        <div className="grid gap-4 pb-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-8">
            <div className="relative">
              <Search className="pointer-events-none absolute top-8.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                label="Search notification logs"
                placeholder="Search email, category, or Brevo message ID..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                className="pl-9"
              />
            </div>
          </div>
          <div className="md:col-span-4">
            <Select
              label="Delivery status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED');
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: 'All Statuses' },
                { value: 'SENT', label: 'Sent' },
                { value: 'FAILED', label: 'Failed' },
                { value: 'NOT_CONFIGURED', label: 'Not Configured' },
              ]}
            />
          </div>
        </div>

        {notificationsQuery.isLoading ? (
          <Skeleton className="h-48 w-full rounded-xl" />
        ) : notificationsQuery.isError ? (
          <EmptyState
            title="Unable to load notification logs"
            description="Failed to fetch email delivery logs from the server."
            action={
              <Button variant="outline" onClick={() => void notificationsQuery.refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          notificationsQuery.data && (
            <>
              <Table
                columns={columns}
                data={notificationsQuery.data.items}
                rowKey={(row) => row.id}
                emptyState={
                  <EmptyState
                    icon={<Bell className="h-6 w-6 text-slate-400" />}
                    title="No notification delivery records"
                    description="Transactional OTP, approval, and delivery alerts will appear here."
                  />
                }
              />
              <PaginationBar
                page={notificationsQuery.data.page}
                pageSize={notificationsQuery.data.pageSize}
                totalCount={notificationsQuery.data.totalCount}
                totalPages={notificationsQuery.data.totalPages}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
              />
            </>
          )
        )}
      </Card>
    </div>
  );
}
