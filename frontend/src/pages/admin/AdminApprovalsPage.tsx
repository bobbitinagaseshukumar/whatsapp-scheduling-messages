import { Archive, CheckCircle2, Eye, Search, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AccountStatusBadge,
  ConfirmAdminActionModal,
  PaginationBar,
  type AdminActionMode,
} from '../../components/admin';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  Table,
  type TableColumn,
} from '../../components/common';
import { ADMIN_ROUTES } from '../../constants/routes';
import {
  useAdminApprovals,
  useApproveRegistrationMutation,
  useArchiveApprovalMutation,
  useBulkArchiveApprovalsMutation,
  useRejectRegistrationMutation,
} from '../../hooks/useAdmin';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { AdminApprovalItem } from '../../types/admin';
import { cn } from '../../utils/cn';

type ApprovalFilterStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

export function AdminApprovalsPage() {
  usePageMeta({
    title: 'Registration Approvals — Admin Portal',
    description: 'Review, approve, reject, or archive verified registration requests.',
  });

  const [statusFilter, setStatusFilter] = useState<ApprovalFilterStatus>('PENDING');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalTarget, setModalTarget] = useState<{
    mode: Extract<AdminActionMode, 'approve' | 'reject'>;
    item: AdminApprovalItem;
  } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<
    | { mode: 'single'; item: AdminApprovalItem }
    | { mode: 'bulk'; status: 'REVIEWED' | 'ALL'; title: string; description: string }
    | null
  >(null);
  const [archiveReason, setArchiveReason] = useState('');

  const approvalsQuery = useAdminApprovals({
    status: statusFilter,
    search: debouncedSearch.trim() || undefined,
    page,
    pageSize,
  });

  const approveMutation = useApproveRegistrationMutation();
  const rejectMutation = useRejectRegistrationMutation();
  const archiveApprovalMutation = useArchiveApprovalMutation();
  const bulkArchiveApprovalsMutation = useBulkArchiveApprovalsMutation();

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    const reason = archiveReason.trim() || undefined;
    if (archiveTarget.mode === 'single') {
      await archiveApprovalMutation.mutateAsync({
        approvalId: archiveTarget.item.approvalId,
        reason,
      });
    } else {
      await bulkArchiveApprovalsMutation.mutateAsync({
        status: archiveTarget.status,
        reason,
      });
    }
    setArchiveReason('');
    setArchiveTarget(null);
  };

  const handleConfirm = async (payload: { reason?: string; internalNote?: string }) => {
    if (!modalTarget) return;

    if (modalTarget.mode === 'approve') {
      await approveMutation.mutateAsync({
        approvalId: modalTarget.item.approvalId,
        internalNote: payload.internalNote,
      });
    } else {
      await rejectMutation.mutateAsync({
        approvalId: modalTarget.item.approvalId,
        reason: payload.reason ?? '',
        internalNote: payload.internalNote,
      });
    }
    setModalTarget(null);
  };

  const columns: Array<TableColumn<AdminApprovalItem>> = [
    {
      key: 'user',
      header: 'User Name',
      render: (row) => (
        <div>
          <p className="font-semibold text-navy-900">{row.fullName}</p>
          <p className="text-xs text-slate-500">{row.userId.slice(0, 8)}...</p>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Email Address',
      render: (row) => <span className="text-sm text-navy-800">{row.email}</span>,
    },
    {
      key: 'registeredAt',
      header: 'Registration Date',
      render: (row) => (
        <span className="text-xs text-slate-600">
          {new Date(row.registeredAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'verified',
      header: 'Email Verification',
      render: (row) => (
        <Badge tone={row.emailVerified ? 'success' : 'warning'}>
          {row.emailVerified ? 'Verified' : 'Unverified'}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Account Status',
      render: (row) => <AccountStatusBadge status={row.accountStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={ADMIN_ROUTES.userDetail(row.userId)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-navy-900 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Details</span>
          </Link>
          {row.approvalStatus === 'PENDING' && row.accountStatus === 'PENDING_APPROVAL' && (
            <>
              <Button
                type="button"
                size="sm"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => setModalTarget({ mode: 'approve', item: row })}
              >
                Approve
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                onClick={() => setModalTarget({ mode: 'reject', item: row })}
              >
                Reject
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Archive className="h-3.5 w-3.5 text-rose-600" />}
            onClick={() => setArchiveTarget({ mode: 'single', item: row })}
          >
            Archive
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Approval status filter">
            {(
              [
                { key: 'PENDING', label: 'Pending Review' },
                { key: 'APPROVED', label: 'Approved' },
                { key: 'REJECTED', label: 'Rejected' },
                { key: 'ALL', label: 'All Requests' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.key}
                onClick={() => {
                  setStatusFilter(tab.key);
                  setPage(1);
                }}
                className={cn(
                  'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer',
                  statusFilter === tab.key
                    ? 'bg-navy-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Archive className="h-3.5 w-3.5" />}
              onClick={() =>
                setArchiveTarget({
                  mode: 'bulk',
                  status: 'REVIEWED',
                  title: 'Archive Reviewed Applications',
                  description:
                    'Reversibly archives all APPROVED and REJECTED approval records out of the active queue. You can restore any record later from Archived Records.',
                })
              }
            >
              Archive Reviewed
            </Button>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
              <Input
                aria-label="Search approval requests"
                placeholder="Search name, email, or ID..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                className="pl-9"
              />
            </div>
          </div>
        </div>
      </Card>

      {approvalsQuery.isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {approvalsQuery.isError && (
        <Card>
          <EmptyState
            title="Unable to load approval requests"
            description="An error occurred while loading the approval queue."
            action={
              <Button type="button" variant="outline" onClick={() => void approvalsQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Card>
      )}

      {approvalsQuery.data && (
        <>
          <Table
            columns={columns}
            data={approvalsQuery.data.items}
            rowKey={(row) => row.approvalId}
            emptyState={
              <EmptyState
                title="No registration requests found"
                description={
                  statusFilter === 'PENDING'
                    ? 'All verified registration requests have been reviewed.'
                    : 'No approval requests matched your current filter.'
                }
              />
            }
          />

          <PaginationBar
            page={approvalsQuery.data.page}
            pageSize={approvalsQuery.data.pageSize}
            totalCount={approvalsQuery.data.totalCount}
            totalPages={approvalsQuery.data.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      )}

      {modalTarget && (
        <ConfirmAdminActionModal
          isOpen
          mode={modalTarget.mode}
          targetName={modalTarget.item.fullName}
          targetEmail={modalTarget.item.email}
          isSubmitting={approveMutation.isPending || rejectMutation.isPending}
          onClose={() => setModalTarget(null)}
          onConfirm={handleConfirm}
        />
      )}

      {archiveTarget && (
        <Modal
          isOpen
          onClose={() => {
            if (!archiveApprovalMutation.isPending && !bulkArchiveApprovalsMutation.isPending) {
              setArchiveReason('');
              setArchiveTarget(null);
            }
          }}
          title={
            archiveTarget.mode === 'single' ? 'Archive Approval Application' : archiveTarget.title
          }
          description={
            archiveTarget.mode === 'single'
              ? `Reversibly archive the ${archiveTarget.item.approvalStatus} approval record for ${archiveTarget.item.fullName} (${archiveTarget.item.email})?`
              : archiveTarget.description
          }
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={
                  archiveApprovalMutation.isPending || bulkArchiveApprovalsMutation.isPending
                }
                onClick={() => {
                  setArchiveReason('');
                  setArchiveTarget(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={
                  archiveApprovalMutation.isPending || bulkArchiveApprovalsMutation.isPending
                }
                onClick={() => void handleConfirmArchive()}
              >
                Confirm Archive
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Archived approval applications are preserved in PostgreSQL and excluded from active
              review queues. You can restore them anytime from the Archived Records tab.
            </p>
            <Input
              label="Archive reason (optional)"
              placeholder="e.g. Completed historical application cleanup"
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
