import { CalendarClock, History, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Select,
  Skeleton,
} from '../../components/common';
import { MessageHistoryModal, MessageStatusBadge } from '../../components/messages';
import { USER_ROUTES } from '../../constants/routes';
import { useMessagesList } from '../../hooks/useMessages';
import type { SafeScheduledMessageItem } from '../../types/messages';

type CalendarFilter = 'ALL' | 'SCHEDULED' | 'SENT' | 'FAILED';

function formatDayHeading(isoUtc: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(isoUtc));
  } catch {
    return new Date(isoUtc).toDateString();
  }
}

function formatDayKey(isoUtc: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(isoUtc));
  } catch {
    return isoUtc.slice(0, 10);
  }
}

function formatLocalTime(isoUtc: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(isoUtc));
  } catch {
    return new Date(isoUtc).toLocaleTimeString();
  }
}

export function UserCalendarPage() {
  const [filter, setFilter] = useState<CalendarFilter>('ALL');
  const [page, setPage] = useState(1);
  const [historyMsg, setHistoryMsg] = useState<SafeScheduledMessageItem | null>(null);

  const apiView = filter === 'ALL' ? 'ALL' : filter;
  const { data, isLoading, isError, refetch } = useMessagesList({
    view: apiView,
    page,
    pageSize: 50,
  });

  const groupedDays = useMemo(() => {
    const items = ((data?.items ?? []) as SafeScheduledMessageItem[]).filter(
      (item): item is SafeScheduledMessageItem => item.kind === 'MESSAGE',
    );
    const groups = new Map<
      string,
      { dayKey: string; heading: string; messages: SafeScheduledMessageItem[] }
    >();

    const sorted = [...items].sort(
      (a, b) => new Date(a.scheduledForUtc).getTime() - new Date(b.scheduledForUtc).getTime(),
    );

    for (const msg of sorted) {
      const key = formatDayKey(msg.scheduledForUtc, msg.timezone);
      const existing = groups.get(key);
      if (existing) {
        existing.messages.push(msg);
      } else {
        groups.set(key, {
          dayKey: key,
          heading: formatDayHeading(msg.scheduledForUtc, msg.timezone),
          messages: [msg],
        });
      }
    }

    return Array.from(groups.values());
  }, [data?.items]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Schedule Calendar & Dispatch Agenda"
          description="Chronological schedule view across queued, delivered, and failed WhatsApp dispatches."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-44">
                <Select
                  aria-label="Filter calendar by status"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value as CalendarFilter);
                    setPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: 'All Scheduled & Sent' },
                    { value: 'SCHEDULED', label: 'Scheduled Queue' },
                    { value: 'SENT', label: 'Sent & Delivered' },
                    { value: 'FAILED', label: 'Failed & Cancelled' },
                  ]}
                />
              </div>
              <Link to={USER_ROUTES.MESSAGES_COMPOSE}>
                <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  Schedule Message
                </Button>
              </Link>
            </div>
          }
        />

        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        ) : isError || !data ? (
          <EmptyState
            title="Could not load schedule calendar"
            description="Unable to load your scheduled WhatsApp dispatches right now."
            action={<Button onClick={() => void refetch()}>Retry</Button>}
          />
        ) : groupedDays.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="h-6 w-6 text-slate-400" />}
            title="No scheduled events in this view"
            description="Scheduled WhatsApp messages appear chronologically by local dispatch date."
            action={
              <Link to={USER_ROUTES.MESSAGES_COMPOSE}>
                <Button>Compose Scheduled Message</Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-5">
            {groupedDays.map((group) => (
              <div key={group.dayKey} className="space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h3 className="text-sm font-semibold text-navy-900">{group.heading}</h3>
                  <Badge tone="neutral">{group.messages.length} dispatch(es)</Badge>
                </div>

                <div className="space-y-2.5">
                  {group.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-brand-700">
                            {formatLocalTime(msg.scheduledForUtc, msg.timezone)} ({msg.timezone})
                          </span>
                          <MessageStatusBadge status={msg.status} />
                          <span className="text-xs font-medium text-navy-900">
                            {msg.recipientName}
                          </span>
                          <span className="font-mono text-xs text-slate-500">
                            {msg.recipientPhoneE164}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-xs text-slate-600">{msg.renderedBody}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          title={`View permanent history for ${msg.recipientName}`}
                          onClick={() => setHistoryMsg(msg)}
                        >
                          <History className="mr-1 h-3.5 w-3.5 text-slate-600" />
                          History
                        </Button>
                        <Link
                          to={
                            msg.status === 'FAILED' || msg.status === 'CANCELLED'
                              ? USER_ROUTES.MESSAGES_FAILED
                              : msg.status === 'SENT' ||
                                  msg.status === 'DELIVERED' ||
                                  msg.status === 'READ'
                                ? USER_ROUTES.MESSAGES_SENT
                                : USER_ROUTES.MESSAGES_SCHEDULED
                          }
                          className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-navy-900 hover:bg-slate-50"
                        >
                          Manage &rarr;
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {data.totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                <span>
                  Page {data.page} of {data.totalPages} ({data.totalCount} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
      <MessageHistoryModal message={historyMsg} onClose={() => setHistoryMsg(null)} />
    </div>
  );
}
