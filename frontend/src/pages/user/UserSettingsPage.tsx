import { Bell, Lock, Mail, ShieldCheck, Sliders, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/common';
import { USER_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  useUpdateNotificationPreferences,
  useUserNotificationPreferences,
  useUserOverview,
} from '../../hooks/useUserDashboard';

export function UserSettingsPage() {
  usePageMeta({
    title: 'Workspace Settings — Dashboard',
    description:
      'Configure your email notification preferences, timezone workspace defaults, and security shortcuts.',
  });

  const prefsQuery = useUserNotificationPreferences();
  const overviewQuery = useUserOverview();
  const updatePrefsMutation = useUpdateNotificationPreferences();

  const [emailAccountActivity, setEmailAccountActivity] = useState(true);
  const [emailDeliveryNotifications, setEmailDeliveryNotifications] = useState(true);
  const [emailScheduleReminders, setEmailScheduleReminders] = useState(true);

  useEffect(() => {
    if (prefsQuery.data) {
      setEmailAccountActivity(prefsQuery.data.emailAccountActivity);
      setEmailDeliveryNotifications(prefsQuery.data.emailDeliveryNotifications);
      setEmailScheduleReminders(prefsQuery.data.emailScheduleReminders);
    }
  }, [prefsQuery.data]);

  const workspaceTimezone = overviewQuery.data?.profile.timezone ?? 'UTC';

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Workspace Settings"
          description="Manage your transactional email alerts, timezone preferences, and account security links."
          actions={<Badge tone="info">Timezone: {workspaceTimezone}</Badge>}
        />
        <div className="grid gap-4 md:grid-cols-3">
          <Link
            to={USER_ROUTES.ACCOUNT}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-emerald-300 hover:bg-white"
          >
            <div className="flex items-center gap-2 font-medium text-navy-900">
              <User className="h-4 w-4 text-emerald-700" />
              Profile & Timezone
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Update display name, verified email, phone number, and scheduling timezone.
            </p>
          </Link>

          <Link
            to={USER_ROUTES.SECURITY}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-emerald-300 hover:bg-white"
          >
            <div className="flex items-center gap-2 font-medium text-navy-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Password & Active Sessions
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Change your password with OTP confirmation or revoke active browser sessions.
            </p>
          </Link>

          <Link
            to={USER_ROUTES.NOTIFICATIONS}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-emerald-300 hover:bg-white"
          >
            <div className="flex items-center gap-2 font-medium text-navy-900">
              <Bell className="h-4 w-4 text-emerald-700" />
              Notifications History
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Review all delivered, failed, and workspace event notifications.
            </p>
          </Link>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Email Alert Preferences"
          description="Choose which operational and account events dispatch email notifications via Brevo."
          actions={<Sliders className="h-4 w-4 text-slate-500" />}
        />

        {prefsQuery.isLoading ? (
          <Skeleton className="h-32 w-full rounded-xl" />
        ) : prefsQuery.isError ? (
          <EmptyState
            title="Could not load settings"
            description="Retry loading your workspace notification settings."
            action={<Button onClick={() => void prefsQuery.refetch()}>Retry</Button>}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-medium text-navy-900">
                  <Lock className="h-3.5 w-3.5 text-emerald-700" />
                  Security & Authentication Alerts
                </p>
                <p className="text-xs text-slate-600">
                  Required for OTP verification codes, password changes, email updates, and account
                  security protection.
                </p>
              </div>
              <Badge tone="success">Always Enabled</Badge>
            </div>

            <label className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 p-4">
              <div>
                <p className="text-sm font-medium text-navy-900">Account Activity Notifications</p>
                <p className="text-xs text-slate-600">
                  Notify on administrator approvals, status updates, and profile modifications.
                </p>
              </div>
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600"
                checked={emailAccountActivity}
                onChange={(e) => setEmailAccountActivity(e.target.checked)}
              />
            </label>

            <label className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 p-4">
              <div>
                <p className="text-sm font-medium text-navy-900">
                  WhatsApp Delivery Alerts (Delivered & Failed)
                </p>
                <p className="text-xs text-slate-600">
                  Notify on confirmed WhatsApp message delivery or delivery failures.
                </p>
              </div>
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600"
                checked={emailDeliveryNotifications}
                onChange={(e) => setEmailDeliveryNotifications(e.target.checked)}
              />
            </label>

            <label className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 p-4">
              <div>
                <p className="text-sm font-medium text-navy-900">Schedule Reminders</p>
                <p className="text-xs text-slate-600">
                  Receive upcoming scheduled campaign summaries and reminder alerts.
                </p>
              </div>
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600"
                checked={emailScheduleReminders}
                onChange={(e) => setEmailScheduleReminders(e.target.checked)}
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {overviewQuery.data?.supportContactEmail ? (
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Mail className="h-3.5 w-3.5" />
                  Support contact: {overviewQuery.data.supportContactEmail}
                </p>
              ) : (
                <span className="text-xs text-slate-500">
                  Changes apply immediately after save.
                </span>
              )}
              <Button
                type="button"
                isLoading={updatePrefsMutation.isPending}
                onClick={() =>
                  void updatePrefsMutation.mutateAsync({
                    emailAccountActivity,
                    emailDeliveryNotifications,
                    emailScheduleReminders,
                  })
                }
              >
                Save Preferences
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
