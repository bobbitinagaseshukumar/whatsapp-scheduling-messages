import { Bell, CheckCheck, Lock, Save, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PaginationBar } from '../../components/admin/PaginationBar';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from '../../components/common';
import {
  useInAppNotifications,
  useMarkInAppNotificationsRead,
  useUpdateNotificationPreferences,
  useUserNotificationPreferences,
} from '../../hooks/useUserDashboard';

export function UserNotificationsPage() {
  const { data: preferences, isLoading, isError, refetch } = useUserNotificationPreferences();
  const updatePreferences = useUpdateNotificationPreferences();
  const [notifPage, setNotifPage] = useState(1);
  const [notifPageSize, setNotifPageSize] = useState(10);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const {
    data: notificationsData,
    isLoading: notificationsLoading,
    isError: notificationsError,
    refetch: refetchNotifications,
  } = useInAppNotifications({ page: notifPage, pageSize: notifPageSize });
  const markRead = useMarkInAppNotificationsRead();

  const [emailAccountActivity, setEmailAccountActivity] = useState(true);
  const [emailDeliveryNotifications, setEmailDeliveryNotifications] = useState(true);
  const [emailScheduleReminders, setEmailScheduleReminders] = useState(false);

  useEffect(() => {
    if (preferences) {
      setEmailAccountActivity(preferences.emailAccountActivity);
      setEmailDeliveryNotifications(preferences.emailDeliveryNotifications);
      setEmailScheduleReminders(preferences.emailScheduleReminders);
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

  const isDirty =
    emailAccountActivity !== preferences.emailAccountActivity ||
    emailDeliveryNotifications !== preferences.emailDeliveryNotifications ||
    emailScheduleReminders !== preferences.emailScheduleReminders;

  const handleSave = async () => {
    await updatePreferences.mutateAsync({
      emailAccountActivity,
      emailDeliveryNotifications,
      emailScheduleReminders,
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

          {/* WhatsApp Message Delivery & Schedule Reminders — Active & Persisted */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="pref-delivery-notifications"
                  className="text-sm font-semibold text-navy-900"
                >
                  Message delivery notifications
                </label>
                <Badge tone="success">Active</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Receive Brevo email alerts when scheduled WhatsApp messages succeed or permanently
                fail delivery.
              </p>
            </div>
            <input
              id="pref-delivery-notifications"
              type="checkbox"
              checked={emailDeliveryNotifications}
              onChange={(e) => setEmailDeliveryNotifications(e.target.checked)}
              aria-label="Message delivery notifications"
              className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="pref-schedule-reminders"
                  className="text-sm font-semibold text-navy-900"
                >
                  Schedule reminders
                </label>
                <Badge tone="success">Active</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Email confirmations and reminders for upcoming automated WhatsApp dispatches.
              </p>
            </div>
            <input
              id="pref-schedule-reminders"
              type="checkbox"
              checked={emailScheduleReminders}
              onChange={(e) => setEmailScheduleReminders(e.target.checked)}
              aria-label="Schedule reminders"
              className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand-600 focus:ring-brand-500"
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

      <Card>
        <CardHeader
          title="Recent In-App Notifications"
          description="Live workspace alerts for scheduled message outcomes and verified profile updates."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={unreadOnly ? 'primary' : 'outline'}
                size="sm"
                onClick={() => {
                  setUnreadOnly((prev) => !prev);
                  setNotifPage(1);
                }}
              >
                {unreadOnly ? 'Showing Unread' : 'Unread Only'}
              </Button>
              {notificationsData && notificationsData.unreadCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={markRead.isPending && markingId === 'ALL'}
                  onClick={async () => {
                    setMarkingId('ALL');
                    try {
                      await markRead.mutateAsync({ markAll: true });
                    } finally {
                      setMarkingId(null);
                    }
                  }}
                  leftIcon={<CheckCheck className="h-4 w-4" />}
                >
                  Mark all read ({notificationsData.unreadCount})
                </Button>
              )}
            </div>
          }
        />

        {notificationsLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : notificationsError || !notificationsData ? (
          <EmptyState
            title="Could not load notification history"
            description="Unable to load your workspace notifications right now."
            action={<Button onClick={() => void refetchNotifications()}>Retry</Button>}
          />
        ) : (
          (() => {
            const visibleItems = unreadOnly
              ? notificationsData.items.filter((item) => !item.isRead)
              : notificationsData.items;
            if (visibleItems.length === 0) {
              return (
                <p className="text-sm text-slate-500">
                  {unreadOnly
                    ? 'No unread notifications. All workspace alerts have been read.'
                    : 'No workspace notifications yet. Delivery alerts and security notices appear here automatically.'}
                </p>
              );
            }
            return (
              <div className="space-y-4">
                <div className="space-y-3">
                  {visibleItems.map((item) => (
                    <div
                      key={item.id}
                      className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 sm:flex-row sm:items-center ${
                        item.isRead
                          ? 'border-slate-200 bg-slate-50/60'
                          : 'border-brand-200 bg-brand-50/40'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-navy-900">{item.title}</span>
                          {!item.isRead && <Badge tone="success">New</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{item.message}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {new Date(item.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {!item.isRead && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          isLoading={markRead.isPending && markingId === item.id}
                          onClick={async () => {
                            setMarkingId(item.id);
                            try {
                              await markRead.mutateAsync({ notificationId: item.id });
                            } finally {
                              setMarkingId(null);
                            }
                          }}
                        >
                          Mark read
                        </Button>
                      )}
                    </div>
                  ))}
                </div>

                {notificationsData.totalCount > 0 && (
                  <PaginationBar
                    page={notificationsData.page}
                    pageSize={notificationsData.pageSize}
                    totalCount={notificationsData.totalCount}
                    totalPages={notificationsData.totalPages}
                    onPageChange={setNotifPage}
                    onPageSizeChange={(nextSize) => {
                      setNotifPageSize(nextSize);
                      setNotifPage(1);
                    }}
                  />
                )}
              </div>
            );
          })()
        )}
      </Card>
    </div>
  );
}
