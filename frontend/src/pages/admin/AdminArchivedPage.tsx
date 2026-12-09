import { ArchiveRestore, RotateCcw, Search } from 'lucide-react';
import { useState } from 'react';
import { AccountStatusBadge, PaginationBar } from '../../components/admin';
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
import {
  useArchivedAdminContacts,
  useArchivedAdminMessages,
  useArchivedApprovals,
  useArchivedUsers,
  useRestoreAdminContactMutation,
  useRestoreAdminMessageMutation,
  useRestoreApprovalMutation,
  useRestoreUserMutation,
} from '../../hooks/useAdmin';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { usePageMeta } from '../../hooks/usePageMeta';
import type {
  AdminArchivedApprovalItem,
  AdminArchivedContactItem,
  AdminArchivedMessageItem,
  AdminArchivedUserItem,
} from '../../types/admin';
import { cn } from '../../utils/cn';

type ArchiveCategoryTab = 'users' | 'approvals' | 'messages' | 'contacts';

type RestoreModalState =
  | { kind: 'user'; item: AdminArchivedUserItem }
  | { kind: 'approval'; item: AdminArchivedApprovalItem }
  | { kind: 'message'; item: AdminArchivedMessageItem }
  | { kind: 'contact'; item: AdminArchivedContactItem }
  | null;

export function AdminArchivedPage() {
  usePageMeta({
    title: 'Archived Records & Restore — Admin Portal',
    description:
      'Inspect archived users, approvals, messages, and contacts, view archive metadata, and restore records safely.',
  });

  const [activeTab, setActiveTab] = useState<ArchiveCategoryTab>('users');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [restoreTarget, setRestoreTarget] = useState<RestoreModalState>(null);
  const [internalNote, setInternalNote] = useState('');

  const archivedUsersQuery = useArchivedUsers({
    search: activeTab === 'users' ? debouncedSearch.trim() || undefined : undefined,
    page: activeTab === 'users' ? page : 1,
    pageSize,
  });
  const archivedApprovalsQuery = useArchivedApprovals({
    search: activeTab === 'approvals' ? debouncedSearch.trim() || undefined : undefined,
    page: activeTab === 'approvals' ? page : 1,
    pageSize,
  });
  const archivedMessagesQuery = useArchivedAdminMessages({
    search: activeTab === 'messages' ? debouncedSearch.trim() || undefined : undefined,
    page: activeTab === 'messages' ? page : 1,
    pageSize,
  });
  const archivedContactsQuery = useArchivedAdminContacts({
    search: activeTab === 'contacts' ? debouncedSearch.trim() || undefined : undefined,
    page: activeTab === 'contacts' ? page : 1,
    pageSize,
  });

  const restoreUserMutation = useRestoreUserMutation();
  const restoreApprovalMutation = useRestoreApprovalMutation();
  const restoreMessageMutation = useRestoreAdminMessageMutation();
  const restoreContactMutation = useRestoreAdminContactMutation();

  const isRestoring =
    restoreUserMutation.isPending ||
    restoreApprovalMutation.isPending ||
    restoreMessageMutation.isPending ||
    restoreContactMutation.isPending;

  const handleTabChange = (nextTab: ArchiveCategoryTab) => {
    setActiveTab(nextTab);
    setPage(1);
    setSearchInput('');
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    const note = internalNote.trim() || undefined;
    try {
      if (restoreTarget.kind === 'user') {
        await restoreUserMutation.mutateAsync({
          userId: restoreTarget.item.id,
          internalNote: note,
        });
      } else if (restoreTarget.kind === 'approval') {
        await restoreApprovalMutation.mutateAsync({
          approvalId: restoreTarget.item.approvalId,
          internalNote: note,
        });
      } else if (restoreTarget.kind === 'message') {
        await restoreMessageMutation.mutateAsync({
          messageId: restoreTarget.item.id,
          internalNote: note,
        });
      } else {
        await restoreContactMutation.mutateAsync(restoreTarget.item.id);
      }
      setRestoreTarget(null);
      setInternalNote('');
    } catch {
      // Mutation hook displays error toast with backend explanation.
    }
  };

  const renderArchiveMetadata = (row: {
    archivedAt: string;
    archivedByName: string | null;
    archivedByEmail: string | null;
    archiveReason: string | null;
  }) => (
    <div className="text-xs space-y-0.5 max-w-xs">
      <p className="text-slate-700 font-medium">{new Date(row.archivedAt).toLocaleString()}</p>
      <p className="text-slate-500">
        By: {row.archivedByName || row.archivedByEmail || 'Administrator'}
      </p>
      <p className="text-slate-600 line-clamp-2">{row.archiveReason || 'No reason provided'}</p>
    </div>
  );

  const userColumns: Array<TableColumn<AdminArchivedUserItem>> = [
    {
      key: 'user',
      header: 'Archived User',
      render: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">{row.fullName}</p>
          <p className="text-slate-600">{row.email}</p>
          <span className="text-[11px] text-slate-400">{row.role}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Preserved Status',
      render: (row) => <AccountStatusBadge status={row.accountStatus} />,
    },
    {
      key: 'archive',
      header: 'Archive Metadata',
      render: renderArchiveMetadata,
    },
    {
      key: 'actions',
      header: 'Restore',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          onClick={() => setRestoreTarget({ kind: 'user', item: row })}
        >
          Restore
        </Button>
      ),
    },
  ];

  const approvalColumns: Array<TableColumn<AdminArchivedApprovalItem>> = [
    {
      key: 'applicant',
      header: 'Applicant',
      render: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">{row.fullName}</p>
          <p className="text-slate-600">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'approvalStatus',
      header: 'Review Status',
      render: (row) => (
        <div className="space-y-1">
          <Badge
            tone={
              row.approvalStatus === 'APPROVED'
                ? 'success'
                : row.approvalStatus === 'REJECTED'
                  ? 'danger'
                  : 'warning'
            }
          >
            {row.approvalStatus}
          </Badge>
          {row.decisionReason && (
            <p className="text-xs text-rose-700 line-clamp-2">{row.decisionReason}</p>
          )}
        </div>
      ),
    },
    {
      key: 'archive',
      header: 'Archive Metadata',
      render: renderArchiveMetadata,
    },
    {
      key: 'actions',
      header: 'Restore',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          onClick={() => setRestoreTarget({ kind: 'approval', item: row })}
        >
          Restore
        </Button>
      ),
    },
  ];

  const messageColumns: Array<TableColumn<AdminArchivedMessageItem>> = [
    {
      key: 'recipient',
      header: 'Recipient Snapshot',
      render: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">{row.recipientName}</p>
          <p className="font-mono text-slate-600">{row.recipientPhoneE164}</p>
          <p className="text-slate-500">Owner: {row.userEmail}</p>
        </div>
      ),
    },
    {
      key: 'content',
      header: 'Message & Status',
      render: (row) => (
        <div className="space-y-1 max-w-xs text-xs">
          <Badge tone={row.status === 'FAILED' || row.status === 'CANCELLED' ? 'danger' : 'info'}>
            {row.status}
          </Badge>
          <p className="line-clamp-2 text-slate-700">{row.renderedBody}</p>
        </div>
      ),
    },
    {
      key: 'archive',
      header: 'Archive Metadata',
      render: renderArchiveMetadata,
    },
    {
      key: 'actions',
      header: 'Restore',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          onClick={() => setRestoreTarget({ kind: 'message', item: row })}
        >
          Restore
        </Button>
      ),
    },
  ];

  const contactColumns: Array<TableColumn<AdminArchivedContactItem>> = [
    {
      key: 'contact',
      header: 'Contact & Owner',
      render: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-navy-900">{row.fullName}</p>
          <p className="font-mono text-slate-600">{row.phoneE164}</p>
          <p className="text-slate-500">Owner: {row.userFullName || row.userEmail}</p>
        </div>
      ),
    },
    {
      key: 'consent',
      header: 'Preserved Consent',
      render: (row) => (
        <Badge
          tone={
            row.consentStatus === 'OPTED_IN'
              ? 'success'
              : row.consentStatus === 'OPTED_OUT'
                ? 'danger'
                : 'warning'
          }
        >
          {row.consentStatus}
        </Badge>
      ),
    },
    {
      key: 'archive',
      header: 'Archive Metadata',
      render: renderArchiveMetadata,
    },
    {
      key: 'actions',
      header: 'Restore',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          onClick={() => setRestoreTarget({ kind: 'contact', item: row })}
        >
          Restore
        </Button>
      ),
    },
  ];

  const activeQuery =
    activeTab === 'users'
      ? archivedUsersQuery
      : activeTab === 'approvals'
        ? archivedApprovalsQuery
        : activeTab === 'messages'
          ? archivedMessagesQuery
          : archivedContactsQuery;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 mb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-navy-900">
              <ArchiveRestore className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-navy-900">
                Archived Records &amp; Reversible Restoration
              </h2>
              <p className="text-xs text-slate-500">
                All users, registration approvals, scheduled messages, delivery attempts, contacts,
                and consent records are permanently retained and can be restored cleanly without
                duplicating messages or dropping audit trails.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            className="flex flex-wrap gap-2"
            role="tablist"
            aria-label="Archived record categories"
          >
            {(
              [
                { key: 'users', label: 'Archived Users' },
                { key: 'approvals', label: 'Archived Approvals' },
                { key: 'messages', label: 'Archived Messages' },
                { key: 'contacts', label: 'Archived Contacts' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => handleTabChange(tab.key)}
                className={cn(
                  'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer',
                  activeTab === tab.key
                    ? 'bg-navy-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
            <Input
              aria-label="Search archived records"
              placeholder="Search name, phone, email, or reason..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>
        </div>
      </Card>

      {activeQuery.isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      )}

      {activeQuery.isError && (
        <Card>
          <EmptyState
            title="Unable to load archived records"
            description="Could not retrieve archived records from the server."
            action={
              <Button type="button" variant="outline" onClick={() => void activeQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Card>
      )}

      {!activeQuery.isLoading && !activeQuery.isError && (
        <>
          {activeTab === 'users' && archivedUsersQuery.data && (
            <Table
              columns={userColumns}
              data={archivedUsersQuery.data.items}
              rowKey={(row) => row.id}
              emptyState={
                <EmptyState
                  title="No archived users"
                  description="Archived user accounts will appear here with full restore metadata."
                />
              }
            />
          )}

          {activeTab === 'approvals' && archivedApprovalsQuery.data && (
            <Table
              columns={approvalColumns}
              data={archivedApprovalsQuery.data.items}
              rowKey={(row) => row.approvalId}
              emptyState={
                <EmptyState
                  title="No archived approvals"
                  description="Archived registration approval applications will appear here."
                />
              }
            />
          )}

          {activeTab === 'messages' && archivedMessagesQuery.data && (
            <Table
              columns={messageColumns}
              data={archivedMessagesQuery.data.items}
              rowKey={(row) => row.id}
              emptyState={
                <EmptyState
                  title="No archived messages"
                  description="Archived scheduled and sent messages will appear here cleanly."
                />
              }
            />
          )}

          {activeTab === 'contacts' && archivedContactsQuery.data && (
            <Table
              columns={contactColumns}
              data={archivedContactsQuery.data.items}
              rowKey={(row) => row.id}
              emptyState={
                <EmptyState
                  title="No archived contacts"
                  description="Contacts archived by users or administrators will appear here."
                />
              }
            />
          )}

          {activeQuery.data && (
            <PaginationBar
              page={activeQuery.data.page}
              pageSize={activeQuery.data.pageSize}
              totalCount={activeQuery.data.totalCount}
              totalPages={activeQuery.data.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
            />
          )}
        </>
      )}

      {restoreTarget && (
        <Modal
          isOpen
          onClose={() => {
            if (!isRestoring) {
              setRestoreTarget(null);
              setInternalNote('');
            }
          }}
          title={
            restoreTarget.kind === 'user'
              ? 'Restore Archived User'
              : restoreTarget.kind === 'approval'
                ? 'Restore Archived Approval'
                : restoreTarget.kind === 'message'
                  ? 'Restore Archived Message'
                  : 'Restore Archived Contact'
          }
          description={
            restoreTarget.kind === 'user'
              ? `Restoring ${restoreTarget.item.fullName} (${restoreTarget.item.email}) preserves their prior account status (${restoreTarget.item.accountStatus}) and never auto-approves rejected or suspended accounts.`
              : restoreTarget.kind === 'approval'
                ? `Restores the ${restoreTarget.item.approvalStatus} approval record for ${restoreTarget.item.fullName}.`
                : restoreTarget.kind === 'message'
                  ? `Restores historical message record for ${restoreTarget.item.recipientName} (${restoreTarget.item.recipientPhoneE164}) without triggering duplicate dispatch.`
                  : `Restores ${restoreTarget.item.fullName} (${restoreTarget.item.phoneE164}) back to active directory while preserving ${restoreTarget.item.consentStatus} consent state.`
          }
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isRestoring}
                onClick={() => {
                  setRestoreTarget(null);
                  setInternalNote('');
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                isLoading={isRestoring}
                onClick={() => void handleConfirmRestore()}
              >
                Confirm Restore
              </Button>
            </>
          }
        >
          {restoreTarget.kind !== 'contact' && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="restore-internal-note" className="text-sm font-medium text-navy-900">
                Internal restore note (optional)
              </label>
              <textarea
                id="restore-internal-note"
                rows={2}
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
                placeholder="Optional note for audit logs..."
                className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-navy-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
