import {
  Activity,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  MailWarning,
  RefreshCw,
  Users,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/common';
import { ADMIN_ROUTES } from '../../constants/routes';
import { useAdminDashboardStats, useAdminRecentActivity } from '../../hooks/useAdmin';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AdminDashboardPage() {
  usePageMeta({
    title: 'Admin Dashboard — WhatsApp Scheduler',
    description: 'Platform-wide user statistics, pending approvals, and recent audit activity.',
  });

  const statsQuery = useAdminDashboardStats();
  const activityQuery = useAdminRecentActivity();

  const stats = statsQuery.data;
  const statCards = stats
    ? [
        {
          label: 'Total Registered Users',
          value: stats.totalUsers,
          icon: <Users className="h-5 w-5 text-navy-900" />,
          to: ADMIN_ROUTES.USERS,
          tone: 'neutral' as const,
        },
        {
          label: 'Pending Email Verification',
          value: stats.emailVerificationPending,
          icon: <MailWarning className="h-5 w-5 text-slate-600" />,
          to: `${ADMIN_ROUTES.USERS}?status=EMAIL_VERIFICATION_PENDING`,
          tone: 'neutral' as const,
        },
        {
          label: 'Awaiting Admin Approval',
          value: stats.pendingApproval,
          icon: <Clock className="h-5 w-5 text-amber-600" />,
          to: ADMIN_ROUTES.APPROVALS,
          tone: 'warning' as const,
        },
        {
          label: 'Approved Users',
          value: stats.approvedUsers,
          icon: <CheckCircle2 className="h-5 w-5 text-brand-600" />,
          to: `${ADMIN_ROUTES.USERS}?status=APPROVED`,
          tone: 'success' as const,
        },
        {
          label: 'Rejected Users',
          value: stats.rejectedUsers,
          icon: <XCircle className="h-5 w-5 text-rose-600" />,
          to: `${ADMIN_ROUTES.USERS}?status=REJECTED`,
          tone: 'danger' as const,
        },
        {
          label: 'Suspended Users',
          value: stats.suspendedUsers,
          icon: <Ban className="h-5 w-5 text-rose-700" />,
          to: `${ADMIN_ROUTES.USERS}?status=SUSPENDED`,
          tone: 'danger' as const,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {statsQuery.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </div>
      )}

      {statsQuery.isError && (
        <Card>
          <EmptyState
            title="Could not load administrator statistics"
            description="Verify your administrator session and backend database connection, then retry."
            action={
              <Button
                type="button"
                variant="outline"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => void statsQuery.refetch()}
              >
                Retry
              </Button>
            }
          />
        </Card>
      )}

      {stats && (
        <>
          <section
            aria-label="User status statistics"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            {statCards.map((item) => (
              <Link key={item.label} to={item.to} className="block group">
                <Card className="h-full transition-all group-hover:border-brand-300 group-hover:shadow-md">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                        {item.label}
                      </p>
                      <p className="mt-2 text-3xl font-bold text-navy-900">{item.value}</p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100">
                      {item.icon}
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                    <Badge tone={item.tone}>Live Count</Badge>
                    <span className="inline-flex items-center gap-1 font-medium text-brand-700">
                      View <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Card>
              </Link>
            ))}
          </section>

          {/* Visual Distribution Summary */}
          <Card>
            <CardHeader
              title="Account Lifecycle Distribution"
              description="Proportional breakdown across active registration and approval stages"
              actions={
                stats.pendingApproval > 0 ? (
                  <Link
                    to={ADMIN_ROUTES.APPROVALS}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-white hover:bg-brand-700"
                  >
                    Review {stats.pendingApproval} Pending
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                ) : null
              }
            />
            {stats.totalUsers === 0 ? (
              <p className="text-sm text-slate-500">No registered user records yet.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  {[
                    { count: stats.approvedUsers, color: 'bg-brand-600', label: 'Approved' },
                    {
                      count: stats.pendingApproval,
                      color: 'bg-amber-500',
                      label: 'Pending Approval',
                    },
                    {
                      count: stats.emailVerificationPending,
                      color: 'bg-slate-400',
                      label: 'Unverified Email',
                    },
                    { count: stats.rejectedUsers, color: 'bg-rose-400', label: 'Rejected' },
                    { count: stats.suspendedUsers, color: 'bg-rose-700', label: 'Suspended' },
                  ].map((segment) => {
                    const widthPercent = (segment.count / stats.totalUsers) * 100;
                    if (widthPercent <= 0) return null;
                    return (
                      <div
                        key={segment.label}
                        title={`${segment.label}: ${segment.count}`}
                        style={{ width: `${widthPercent}%` }}
                        className={segment.color}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-brand-600" /> Approved (
                    {stats.approvedUsers})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Pending Approval (
                    {stats.pendingApproval})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Unverified (
                    {stats.emailVerificationPending})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Rejected (
                    {stats.rejectedUsers})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-700" /> Suspended (
                    {stats.suspendedUsers})
                  </span>
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Recent Audit Activity */}
      <Card>
        <CardHeader
          title="Recent Administrator & Security Activity"
          description="Latest append-only events recorded across registrations, logins, and reviews"
          actions={
            <Link
              to={ADMIN_ROUTES.AUDIT_LOGS}
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              View All Audit Logs
            </Link>
          }
        />

        {activityQuery.isLoading && (
          <div className="space-y-2.5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        )}

        {activityQuery.isError && (
          <p className="text-sm text-rose-600">Unable to load recent administrator activity.</p>
        )}

        {activityQuery.data && activityQuery.data.length === 0 && (
          <EmptyState
            icon={<Activity className="h-5 w-5" />}
            title="No audit events yet"
            description="Security and administrative actions will appear here automatically as activity occurs."
          />
        )}

        {activityQuery.data && activityQuery.data.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {activityQuery.data.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div>
                  <span className="font-semibold text-navy-900">{item.action}</span>
                  <p className="text-xs text-slate-500">
                    Actor: {item.actorName || item.actorEmail || 'System'}
                    {item.targetName || item.targetEmail
                      ? ` • Target: ${item.targetName || item.targetEmail}`
                      : ''}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(item.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-navy-900">
            Administrator Email, Password &amp; Session Security
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Update your login email or password with 6-digit OTP verification and manage active
            sessions.
          </p>
        </div>
        <Link to={ADMIN_ROUTES.SETTINGS}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
          >
            Open Security Settings
          </Button>
        </Link>
      </Card>
    </div>
  );
}
