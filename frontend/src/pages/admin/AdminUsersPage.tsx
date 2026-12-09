import { Archive, Eye, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AccountStatusBadge, ConfirmAdminActionModal, PaginationBar } from '../../components/admin';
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
import { ADMIN_ROUTES } from '../../constants/routes';
import { useAdminUsers, useArchiveUserMutation } from '../../hooks/useAdmin';
import { useAuth } from '../../hooks/useAuth';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { AdminUserListItem } from '../../types/admin';
import type { AccountStatus } from '../../types/common';

type StatusFilter = 'ALL' | AccountStatus;
type SortOption = 'newest' | 'oldest' | 'name' | 'lastLogin' | 'status';

export function AdminUsersPage() {
  usePageMeta({
    title: 'User Management — Admin Portal',
    description: 'Search, filter, sort, and inspect all registered user accounts.',
  });

  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = (searchParams.get('status') as StatusFilter | null) ?? 'ALL';

  const { user: currentAdmin } = useAuth();
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [archiveTarget, setArchiveTarget] = useState<AdminUserListItem | null>(null);

  const archiveUserMutation = useArchiveUserMutation();

  const usersQuery = useAdminUsers({
    status: initialStatus,
    search: debouncedSearch.trim() || undefined,
    sortBy,
    page,
    pageSize,
  });

  const handleStatusChange = (nextStatus: StatusFilter) => {
    setPage(1);
    if (nextStatus === 'ALL') {
      searchParams.delete('status');
    } else {
      searchParams.set('status', nextStatus);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const columns: Array<TableColumn<AdminUserListItem>> = [
    {
      key: 'id',
      header: 'User ID',
      render: (row) => (
        <span className="font-mono text-xs text-slate-600" title={row.id}>
          {row.id.slice(0, 8)}...
        </span>
      ),
    },
    {
      key: 'fullName',
      header: 'Full Name',
      render: (row) => (
        <div>
          <p className="font-semibold text-navy-900">{row.fullName}</p>
          <span className="text-[11px] font-medium text-slate-500">{row.role}</span>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Email',
      render: (row) => <span className="text-sm text-navy-800">{row.email}</span>,
    },
    {
      key: 'createdAt',
      header: 'Registration Date',
      render: (row) => (
        <span className="text-xs text-slate-600">
          {new Date(row.createdAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'emailVerified',
      header: 'Email Verification',
      render: (row) => (
        <Badge tone={row.emailVerified ? 'success' : 'warning'}>
          {row.emailVerified ? 'Verified' : 'Pending'}
        </Badge>
      ),
    },
    {
      key: 'accountStatus',
      header: 'Account Status',
      render: (row) => <AccountStatusBadge status={row.accountStatus} />,
    },
    {
      key: 'lastLoginAt',
      header: 'Last Login',
      render: (row) => (
        <span className="text-xs text-slate-600">
          {row.lastLoginAt ? new Date(row.lastLoginAt).toLocaleString() : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => {
        const canArchive =
          row.id !== currentAdmin?.id &&
          row.accountStatus !== 'APPROVED' &&
          row.role !== 'SUPER_ADMIN';
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={ADMIN_ROUTES.userDetail(row.id)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-navy-900 hover:bg-slate-50"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>View</span>
            </Link>
            {canArchive && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                leftIcon={<Archive className="h-3.5 w-3.5" />}
                onClick={() => setArchiveTarget(row)}
              >
                Archive
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-8.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                label="Search users"
                placeholder="Search full name, email, or UUID..."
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
              label="Account status"
              value={initialStatus}
              onChange={(e) => handleStatusChange(e.target.value as StatusFilter)}
              options={[
                { value: 'ALL', label: 'All Users' },
                { value: 'EMAIL_VERIFICATION_PENDING', label: 'Email Verification Pending' },
                { value: 'PENDING_APPROVAL', label: 'Pending Approval' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
            />
          </div>

          <div className="md:col-span-3">
            <Select
              label="Sort order"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortOption);
                setPage(1);
              }}
              options={[
                { value: 'newest', label: 'Newest Registration' },
                { value: 'oldest', label: 'Oldest Registration' },
                { value: 'name', label: 'Name (A–Z)' },
                { value: 'lastLogin', label: 'Last Login' },
                { value: 'status', label: 'Account Status' },
              ]}
            />
          </div>
        </div>
      </Card>

      {usersQuery.isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      )}

      {usersQuery.isError && (
        <Card>
          <EmptyState
            title="Unable to load users"
            description="Failed to fetch paginated users from the server."
            action={
              <Button type="button" variant="outline" onClick={() => void usersQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Card>
      )}

      {usersQuery.data && (
        <>
          <Table
            columns={columns}
            data={usersQuery.data.items}
            rowKey={(row) => row.id}
            emptyState={
              <EmptyState
                title="No users match your filters"
                description="Try clearing the search query or switching to All Users."
              />
            }
          />

          <PaginationBar
            page={usersQuery.data.page}
            pageSize={usersQuery.data.pageSize}
            totalCount={usersQuery.data.totalCount}
            totalPages={usersQuery.data.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      )}

      {archiveTarget && (
        <ConfirmAdminActionModal
          isOpen
          mode="archive_user"
          targetName={archiveTarget.fullName}
          targetEmail={archiveTarget.email}
          isSubmitting={archiveUserMutation.isPending}
          onClose={() => setArchiveTarget(null)}
          onConfirm={async (payload) => {
            await archiveUserMutation.mutateAsync({
              userId: archiveTarget.id,
              reason: payload.reason,
              internalNote: payload.internalNote,
            });
            setArchiveTarget(null);
          }}
        />
      )}
    </div>
  );
}
