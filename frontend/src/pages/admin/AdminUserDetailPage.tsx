import { Archive, ArrowLeft, Ban, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AccountStatusBadge,
  ConfirmAdminActionModal,
  type AdminActionMode,
} from '../../components/admin';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/common';
import { ADMIN_ROUTES } from '../../constants/routes';
import {
  useAdminUserDetails,
  useApproveRegistrationMutation,
  useArchiveUserMutation,
  useReactivateUserMutation,
  useRejectRegistrationMutation,
  useSuspendUserMutation,
} from '../../hooks/useAdmin';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AdminUserDetailPage() {
  const { userId = '' } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const { user: currentAdmin } = useAuth();
  const detailsQuery = useAdminUserDetails(userId);
  const [modalMode, setModalMode] = useState<AdminActionMode | null>(null);

  const approveMutation = useApproveRegistrationMutation();
  const rejectMutation = useRejectRegistrationMutation();
  const suspendMutation = useSuspendUserMutation();
  const reactivateMutation = useReactivateUserMutation();
  const archiveMutation = useArchiveUserMutation();

  usePageMeta({
    title: 'User Account Details — Admin Portal',
    description: 'Inspect user profile, approval history, status changes, and audit events.',
  });

  if (detailsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-44" />
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-52 w-full" />
      </div>
    );
  }

  if (detailsQuery.isError || !detailsQuery.data) {
    return (
      <Card>
        <EmptyState
          title="Unable to load user details"
          description="The user record may not exist or your session could not verify permissions."
          action={
            <Link
              to={ADMIN_ROUTES.USERS}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Users</span>
            </Link>
          }
        />
      </Card>
    );
  }

  const { user, approvalHistory, statusHistory, recentActivity } = detailsQuery.data;
  const isSelf = currentAdmin?.id === user.id;
  const canApproveOrReject =
    !isSelf && user.accountStatus === 'PENDING_APPROVAL' && Boolean(user.activePendingApprovalId);
  const canSuspend = !isSelf && user.accountStatus === 'APPROVED' && user.role !== 'SUPER_ADMIN';
  const canReactivate = !isSelf && user.accountStatus === 'SUSPENDED';
  const canArchive = !isSelf && user.accountStatus !== 'APPROVED' && user.role !== 'SUPER_ADMIN';

  const handleConfirmAction = async (payload: { reason?: string; internalNote?: string }) => {
    if (!modalMode) return;

    if (modalMode === 'approve' && user.activePendingApprovalId) {
      await approveMutation.mutateAsync({
        approvalId: user.activePendingApprovalId,
        internalNote: payload.internalNote,
      });
    } else if (modalMode === 'reject' && user.activePendingApprovalId) {
      await rejectMutation.mutateAsync({
        approvalId: user.activePendingApprovalId,
        reason: payload.reason ?? '',
        internalNote: payload.internalNote,
      });
    } else if (modalMode === 'suspend') {
      await suspendMutation.mutateAsync({
        userId: user.id,
        reason: payload.reason ?? '',
        internalNote: payload.internalNote,
      });
    } else if (modalMode === 'reactivate') {
      await reactivateMutation.mutateAsync({
        userId: user.id,
        internalNote: payload.internalNote,
      });
    } else if (modalMode === 'archive_user') {
      await archiveMutation.mutateAsync({
        userId: user.id,
        reason: payload.reason,
        internalNote: payload.internalNote,
      });
      setModalMode(null);
      navigate(ADMIN_ROUTES.ARCHIVED, { replace: true });
      return;
    }

    setModalMode(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={ADMIN_ROUTES.USERS}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to All Users</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {canApproveOrReject && (
            <>
              <Button
                type="button"
                size="sm"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={() => setModalMode('approve')}
              >
                Approve Account
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                leftIcon={<XCircle className="h-4 w-4" />}
                onClick={() => setModalMode('reject')}
              >
                Reject Account
              </Button>
            </>
          )}
          {canSuspend && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<Ban className="h-4 w-4" />}
              onClick={() => setModalMode('suspend')}
            >
              Suspend Account
            </Button>
          )}
          {canReactivate && (
            <Button
              type="button"
              size="sm"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setModalMode('reactivate')}
            >
              Reactivate Account
            </Button>
          )}
          {canArchive && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<Archive className="h-4 w-4" />}
              onClick={() => setModalMode('archive_user')}
            >
              Archive User
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Profile & Identity"
            description="Safe account identity fields (credentials and hashes are never displayed)"
            actions={<AccountStatusBadge status={user.accountStatus} />}
          />
          <dl className="divide-y divide-slate-100 text-sm">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Full Name</dt>
              <dd className="font-semibold text-navy-900">{user.fullName}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Email Address</dt>
              <dd className="font-medium text-navy-900">{user.email}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">User ID</dt>
              <dd className="font-mono text-xs text-slate-700">{user.id}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Email Verified</dt>
              <dd>
                <Badge tone={user.emailVerified ? 'success' : 'warning'}>
                  {user.emailVerified ? 'Verified' : 'Pending'}
                </Badge>
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Auth Provider</dt>
              <dd className="text-navy-900">
                <Badge tone="neutral">{user.authProvider ?? 'LOCAL'}</Badge>
                {user.firebaseUid && (
                  <span className="ml-2 font-mono text-xs text-slate-500">
                    FB:{user.firebaseUid.slice(0, 10)}...
                  </span>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Phone Number</dt>
              <dd className="font-mono text-xs text-slate-700">
                {user.phoneE164 ?? 'Not set'}
                {user.phoneE164 && (
                  <span className="ml-2 font-sans">
                    <Badge tone={user.phoneVerified ? 'success' : 'warning'}>
                      {user.phoneVerified ? 'Verified' : 'Unverified'}
                    </Badge>
                  </span>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">WhatsApp Connection</dt>
              <dd className="text-slate-700">
                {user.whatsappConnectionStatus ? (
                  <span>
                    <Badge
                      tone={user.whatsappConnectionStatus === 'CONNECTED' ? 'success' : 'warning'}
                    >
                      {user.whatsappConnectionStatus}
                    </Badge>
                    {user.whatsappPhoneNumber && (
                      <span className="ml-2 font-mono text-xs text-slate-600">
                        {user.whatsappPhoneNumber}
                      </span>
                    )}
                  </span>
                ) : (
                  'Not connected'
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Registered At</dt>
              <dd className="text-slate-700">{new Date(user.createdAt).toLocaleString()}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Last Login</dt>
              <dd className="text-slate-700">
                {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'Never'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Last Updated</dt>
              <dd className="text-slate-700">{new Date(user.updatedAt).toLocaleString()}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Assigned Roles</dt>
              <dd className="flex flex-wrap gap-1.5">
                {user.roles.map((r) => (
                  <Badge key={r} tone="info">
                    {r}
                  </Badge>
                ))}
              </dd>
            </div>
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Approval & Status Transition History"
            description="Recorded registration reviews and lifecycle status updates"
          />

          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
                Approval Requests
              </h4>
              {approvalHistory.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No approval requests recorded yet.</p>
              ) : (
                <ul className="mt-2 space-y-2.5">
                  {approvalHistory.map((item) => (
                    <li
                      key={item.approvalId}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          tone={
                            item.approvalStatus === 'APPROVED'
                              ? 'success'
                              : item.approvalStatus === 'REJECTED'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {item.approvalStatus}
                        </Badge>
                        <span className="text-slate-500">
                          {new Date(item.submittedAt).toLocaleString()}
                        </span>
                      </div>
                      {item.reviewedByName && (
                        <p className="mt-1.5 text-slate-600">Reviewed by: {item.reviewedByName}</p>
                      )}
                      {item.decisionReason && (
                        <p className="mt-1 text-rose-700">Reason: {item.decisionReason}</p>
                      )}
                      {item.internalNote && (
                        <p className="mt-1 text-slate-600">Internal note: {item.internalNote}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
                Status Change History
              </h4>
              {statusHistory.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No status changes recorded yet.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {statusHistory.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-navy-900">
                          {entry.previousStatus} → {entry.newStatus}
                        </span>
                        <span className="text-slate-500">
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {entry.changedByName && (
                        <p className="mt-1 text-slate-600">By: {entry.changedByName}</p>
                      )}
                      {entry.reason && (
                        <p className="mt-0.5 text-slate-700">Reason: {entry.reason}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Recent Account Audit Activity"
          description="Security and administrative events targeting this account"
        />
        {recentActivity.length === 0 ? (
          <p className="text-sm text-slate-500">No recorded audit events for this user.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {recentActivity.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <span className="font-semibold text-navy-900">{event.action}</span>
                  <p className="text-xs text-slate-500">
                    Actor: {event.actorName || event.actorEmail || 'System'}
                    {event.requestId ? ` • Correlation ID: ${event.requestId}` : ''}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(event.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {modalMode && (
        <ConfirmAdminActionModal
          isOpen
          mode={modalMode}
          targetName={user.fullName}
          targetEmail={user.email}
          isSubmitting={
            approveMutation.isPending ||
            rejectMutation.isPending ||
            suspendMutation.isPending ||
            reactivateMutation.isPending ||
            archiveMutation.isPending
          }
          onClose={() => setModalMode(null)}
          onConfirm={handleConfirmAction}
        />
      )}
    </div>
  );
}
