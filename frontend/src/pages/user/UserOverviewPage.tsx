import {
  Activity,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lock,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/common';
import { USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { useUserOverview } from '../../hooks/useUserDashboard';

function formatTimestamp(isoString: string | null, timezone?: string): string {
  if (!isoString) return 'First sign-in recorded';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || undefined,
    }).format(new Date(isoString));
  } catch {
    return new Date(isoString).toLocaleString();
  }
}

export function UserOverviewPage() {
  const { user } = useAuth();
  const { data: overview, isLoading, isError, refetch } = useUserOverview();

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-32 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-80 w-full rounded-xl lg:col-span-2" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <Card>
        <EmptyState
          title="Could not load dashboard overview"
          description="We could not retrieve your latest workspace status. Please try refreshing."
          action={<Button onClick={() => void refetch()}>Retry loading</Button>}
        />
      </Card>
    );
  }

  const displayTitle = overview.profile.displayName || overview.profile.fullName || user?.fullName;

  return (
    <div className="space-y-6">
      {/* Personalized Welcome Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="success">Approved Workspace</Badge>
              <Badge tone="info">Timezone: {overview.profile.timezone}</Badge>
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-navy-900">
              Welcome back, {displayTitle}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Signed in as{' '}
              <span className="font-medium text-navy-900">{overview.profile.email}</span>. Your
              workspace is active for WhatsApp Business connectivity, contact consent, and automated
              scheduling.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to={USER_ROUTES.MESSAGES_COMPOSE}>
              <Button size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>
                Compose Message
              </Button>
            </Link>
            <Link to={USER_ROUTES.ACCOUNT}>
              <Button variant="outline" size="sm">
                Account Settings
              </Button>
            </Link>
            <Link to={USER_ROUTES.SECURITY}>
              <Button variant="outline" size="sm">
                Security &amp; Sessions
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Honest KPI Summary Cards */}
      <section
        aria-label="Workspace summary metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Sent / Failed Delivery</p>
              <p className="mt-2 text-lg font-bold text-navy-900">
                <span className="text-brand-700">
                  {overview.workspaceMetrics.sentMessagesCount}
                </span>{' '}
                sent
                {' · '}
                <span className="text-rose-700">
                  {overview.workspaceMetrics.failedMessagesCount}
                </span>{' '}
                failed
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <Link
                  to={USER_ROUTES.MESSAGES_SENT}
                  className="font-medium text-brand-700 hover:underline"
                >
                  View permanent history &rarr;
                </Link>
              </p>
            </div>
            <span className="rounded-lg bg-brand-50 p-2 text-brand-600">
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </div>
        </Card>

        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">WhatsApp Connection</p>
              <p className="mt-2 text-lg font-bold text-navy-900">
                {overview.workspaceMetrics.whatsappConnectionStatus === 'CONNECTED'
                  ? 'Connected'
                  : overview.workspaceMetrics.whatsappConnectionStatus === 'EXPIRED'
                    ? 'Expired'
                    : overview.workspaceMetrics.whatsappConnectionStatus === 'ERROR'
                      ? 'Needs Attention'
                      : 'Not Connected'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {overview.workspaceMetrics.connectedPhoneNumber ? (
                  <Link
                    to={USER_ROUTES.WHATSAPP}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {overview.workspaceMetrics.connectedPhoneNumber}
                  </Link>
                ) : (
                  <Link
                    to={USER_ROUTES.WHATSAPP}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    Connect WhatsApp Business &rarr;
                  </Link>
                )}
              </p>
            </div>
            <span className="rounded-lg bg-slate-100 p-2 text-slate-600">
              <Smartphone className="h-5 w-5" />
            </span>
          </div>
        </Card>

        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Contacts</p>
              <p className="mt-2 text-lg font-bold text-navy-900">
                {overview.workspaceMetrics.totalContacts}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <Link
                  to={USER_ROUTES.CONTACTS}
                  className="font-medium text-brand-700 hover:underline"
                >
                  Manage contacts &rarr;
                </Link>
              </p>
            </div>
            <span className="rounded-lg bg-slate-100 p-2 text-slate-600">
              <Users className="h-5 w-5" />
            </span>
          </div>
        </Card>

        <Card padding="sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Scheduled Messages</p>
              <p className="mt-2 text-lg font-bold text-navy-900">
                {overview.workspaceMetrics.scheduledMessagesCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <Link
                  to={USER_ROUTES.MESSAGES_SCHEDULED}
                  className="font-medium text-brand-700 hover:underline"
                >
                  Open Messages &rarr;
                </Link>
              </p>
            </div>
            <span className="rounded-lg bg-slate-100 p-2 text-slate-600">
              <CalendarClock className="h-5 w-5" />
            </span>
          </div>
        </Card>
      </section>

      {/* Main Content Split: Setup Checklist & Quick Actions + Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Account Setup &amp; Workspace Checklist"
              description="Live readiness across your approved workspace, WhatsApp Business connection, contacts, and scheduler."
            />
            <div className="space-y-3">
              {overview.setupChecklist.map((step) => (
                <div
                  key={step.key}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0">
                      {step.completed ? (
                        <CheckCircle2 className="h-5 w-5 text-brand-600" />
                      ) : step.status === 'COMING_SOON' ? (
                        <Lock className="h-5 w-5 text-slate-400" />
                      ) : (
                        <Clock className="h-5 w-5 text-amber-600" />
                      )}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-navy-900">{step.label}</p>
                        {step.completed ? (
                          <Badge tone="success">Complete</Badge>
                        ) : step.status === 'COMING_SOON' ? (
                          <Badge tone="neutral">Restricted</Badge>
                        ) : (
                          <Badge tone="warning">Recommended</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{step.description}</p>
                    </div>
                  </div>
                  {step.href && (
                    <Link
                      to={step.href}
                      className="shrink-0 text-xs font-semibold text-brand-700 hover:text-brand-800"
                    >
                      Configure &rarr;
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Workspace Modules &amp; Feature Availability"
              description="Current availability across account tools, WhatsApp connectivity, contacts, and scheduling."
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {overview.moduleReadiness.map((mod) => (
                <div
                  key={mod.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-navy-900">{mod.title}</h4>
                      <Badge tone={mod.status === 'AVAILABLE' ? 'success' : 'neutral'}>
                        {mod.status === 'AVAILABLE' ? 'Available' : 'Restricted'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600">{mod.description}</p>
                  </div>
                  {mod.href && (
                    <Link
                      to={mod.href}
                      className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                    >
                      Open module <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Quick Actions"
              description="Manage your profile, security, and preferences."
            />
            <div className="space-y-2">
              <Link
                to={USER_ROUTES.ACCOUNT}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50"
              >
                <span>Update Profile &amp; Timezone</span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </Link>
              <Link
                to={USER_ROUTES.SECURITY}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50"
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-brand-600" />
                  <span>
                    Password &amp; Sessions ({overview.workspaceMetrics.activeSessionCount})
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </Link>
              <Link
                to={USER_ROUTES.NOTIFICATIONS}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50"
              >
                <span className="inline-flex items-center gap-2">
                  <Bell className="h-4 w-4 text-slate-600" />
                  <span>Email Notifications</span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </Link>
              <Link
                to={USER_ROUTES.HELP}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50"
              >
                <span className="inline-flex items-center gap-2">
                  <HelpCircle className="h-4 w-4 text-slate-600" />
                  <span>Help &amp; WhatsApp Guide</span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </Link>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Recent Activity"
              actions={
                <Link
                  to={USER_ROUTES.ACTIVITY}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  View all
                </Link>
              }
            />
            {overview.recentActivity.length === 0 ? (
              <p className="text-sm text-slate-500">No recent account activity recorded yet.</p>
            ) : (
              <ul className="space-y-3">
                {overview.recentActivity.map((event) => (
                  <li
                    key={event.id}
                    className="flex items-start gap-3 rounded-lg border border-slate-100 bg-slate-50/60 p-3"
                  >
                    <Activity className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-navy-900">{event.summary}</p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {formatTimestamp(event.createdAt, overview.profile.timezone)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
