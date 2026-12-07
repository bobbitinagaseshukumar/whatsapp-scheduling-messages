import { Bell, Lock, Save, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/common';
import {
  useUpdateNotificationPreferences,
  useUserNotificationPreferences,
} from '../../hooks/useUserDashboard';

export function UserNotificationsPage() {
  const { data: preferences, isLoading, isError, refetch } = useUserNotificationPreferences();
  const updatePreferences = useUpdateNotificationPreferences();

  const [emailAccountActivity, setEmailAccountActivity] = useState(true);

  useEffect(() => {
    if (preferences) {
      setEmailAccountActivity(preferences.emailAccountActivity);
    }
  }, [preferences]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-6" aria-busy="true">
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !preferences) {
    return (
      <Card>
        <EmptyState
          title="Could not load notification preferences"
          description="Unable to load your notification settings right now."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      </Card>
    );
  }

  const isDirty = emailAccountActivity !== preferences.emailAccountActivity;

  const handleSave = async () => {
    await updatePreferences.mutateAsync({
      emailAccountActivity,
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card>
        <CardHeader
          title="Email Notification Preferences"
          description="Control optional account emails while keeping mandatory security alerts active."
        />

        <div className="space-y-4">
          {/* Mandatory Security Alerts — Locked */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 rounded-lg bg-brand-50 p-2 text-brand-700">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="pref-security-alerts"
                    className="text-sm font-semibold text-navy-900"
                  >
                    Security alerts
                  </label>
                  <Badge tone="success">Required</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Sent for password updates, password resets, and critical account security notices.
                  Cannot be disabled.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              <input
                id="pref-security-alerts"
                type="checkbox"
                checked={preferences.emailSecurityAlerts}
                disabled
                aria-label="Security alerts (required)"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          {/* Account Activity Emails — Editable & Persisted */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 rounded-lg bg-slate-100 p-2 text-navy-900">
                <Bell className="h-4 w-4" />
              </span>
              <div>
                <label
                  htmlFor="pref-account-activity"
                  className="text-sm font-semibold text-navy-900"
                >
                  Account activity notifications
                </label>
                <p className="mt-1 text-xs text-slate-600">
                  Receive summaries when profile settings or session configurations change.
                </p>
              </div>
            </div>

            <input
              id="pref-account-activity"
              type="checkbox"
              checked={emailAccountActivity}
              onChange={(e) => setEmailAccountActivity(e.target.checked)}
              aria-label="Account activity notifications"
              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
            />
          </div>

          {/* Upcoming WhatsApp Notification Categories — Coming Soon */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="pref-delivery-notifications"
                  className="text-sm font-semibold text-slate-500"
                >
                  Message delivery notifications
                </label>
                <Badge tone="neutral">Coming Soon</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Email digests for failed or completed WhatsApp message dispatches. Available once
                WhatsApp scheduling launches.
              </p>
            </div>
            <input
              id="pref-delivery-notifications"
              type="checkbox"
              checked={preferences.emailDeliveryNotifications}
              disabled
              aria-label="Message delivery notifications (coming soon)"
              className="h-4 w-4 rounded border-slate-300 disabled:cursor-not-allowed"
            />
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="pref-schedule-reminders"
                  className="text-sm font-semibold text-slate-500"
                >
                  Schedule reminders
                </label>
                <Badge tone="neutral">Coming Soon</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Advance reminders prior to upcoming automated WhatsApp broadcasts.
              </p>
            </div>
            <input
              id="pref-schedule-reminders"
              type="checkbox"
              checked={preferences.emailScheduleReminders}
              disabled
              aria-label="Schedule reminders (coming soon)"
              className="h-4 w-4 rounded border-slate-300 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
          <p className="text-xs text-slate-500">
            Last updated: {new Date(preferences.updatedAt).toLocaleString()}
          </p>
          <Button
            type="button"
            isLoading={updatePreferences.isPending}
            disabled={!isDirty}
            onClick={() => void handleSave()}
            leftIcon={<Save className="h-4 w-4" />}
          >
            Save Notification Preferences
          </Button>
        </div>
      </Card>
    </div>
  );
}
