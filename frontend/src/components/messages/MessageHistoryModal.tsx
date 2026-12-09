import { Badge, Button, EmptyState, Modal, Skeleton } from '../common';
import { useMessageDetails } from '../../hooks/useMessages';
import type {
  SafeScheduledMessageDetailsItem,
  SafeScheduledMessageItem,
} from '../../types/messages';
import { MessageStatusBadge } from './MessageStatusBadge';

function formatTimestamp(isoUtc: string | null | undefined, timeZone?: string): string {
  if (!isoUtc) return 'Not recorded';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(isoUtc));
  } catch {
    return new Date(isoUtc).toLocaleString();
  }
}

function attemptOutcomeTone(
  outcome: string,
): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (outcome) {
    case 'ACCEPTED_BY_META':
      return 'success';
    case 'FAILED_RETRYABLE':
      return 'warning';
    case 'FAILED_PERMANENT':
    case 'BLOCKED_PRECHECK':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function MessageHistoryModal({
  message,
  onClose,
}: {
  message: SafeScheduledMessageItem | null;
  onClose: () => void;
}) {
  const { data, isLoading, isError, refetch } = useMessageDetails(message?.id ?? null);
  const detailed =
    data?.item && data.item.kind === 'MESSAGE'
      ? (data.item as SafeScheduledMessageDetailsItem)
      : null;
  const displayMsg = detailed ?? message;
  const history = detailed?.statusHistory ?? [];
  const deliveryAttempts = detailed?.deliveryAttempts ?? [];

  const getRetryEligibilityLabel = (msg: SafeScheduledMessageItem) => {
    if (msg.metaMessageId) {
      return {
        tone: 'neutral' as const,
        text: 'Locked (Meta ID assigned — duplicate send prevented)',
      };
    }
    if (msg.canRetry) {
      return {
        tone: 'warning' as const,
        text: `Eligible (${msg.retryCount} / ${msg.maxRetries} attempts used)`,
      };
    }
    return {
      tone: 'neutral' as const,
      text:
        msg.status === 'CANCELLED'
          ? 'Not eligible (Cancelled)'
          : msg.retryCount >= msg.maxRetries
            ? `Max attempts reached (${msg.retryCount} / ${msg.maxRetries})`
            : `Not applicable (${msg.status})`,
    };
  };

  return (
    <Modal
      isOpen={Boolean(message)}
      onClose={onClose}
      title="Message Delivery & Permanent History"
      description={
        displayMsg ? `${displayMsg.recipientName} (${displayMsg.recipientPhoneE164})` : undefined
      }
      size="lg"
      footer={
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {displayMsg && (
        <div className="space-y-5 text-sm">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
            <div>
              <span className="font-medium text-slate-500">Original Recipient Number</span>
              <p className="mt-1 font-mono font-semibold text-navy-900">
                {displayMsg.recipientPhoneE164}
              </p>
              <p className="text-[11px] text-slate-500">{displayMsg.recipientName}</p>
            </div>
            <div>
              <span className="font-medium text-slate-500">Current Delivery Status</span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <MessageStatusBadge status={displayMsg.status} />
                {displayMsg.templateName && <Badge tone="neutral">{displayMsg.templateName}</Badge>}
              </div>
            </div>
            <div>
              <span className="font-medium text-slate-500">Creation Date</span>
              <p className="mt-1 font-medium text-navy-900">
                {formatTimestamp(displayMsg.createdAt, displayMsg.timezone)}
              </p>
            </div>
            <div>
              <span className="font-medium text-slate-500">
                Scheduled For ({displayMsg.timezone})
              </span>
              <p className="mt-1 font-medium text-navy-900">
                {formatTimestamp(displayMsg.scheduledForUtc, displayMsg.timezone)}
              </p>
            </div>
            <div>
              <span className="font-medium text-slate-500">Meta Message ID</span>
              <p className="mt-1 font-mono text-navy-900 break-all">
                {displayMsg.metaMessageId || 'Not assigned'}
              </p>
            </div>
            <div>
              <span className="font-medium text-slate-500">Retry Eligibility</span>
              <div className="mt-1">
                <Badge tone={getRetryEligibilityLabel(displayMsg).tone}>
                  {getRetryEligibilityLabel(displayMsg).text}
                </Badge>
              </div>
            </div>
            <div className="sm:col-span-2">
              <span className="font-medium text-slate-500">Delivery Timestamps</span>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                <span>
                  Sent:{' '}
                  {displayMsg.sentAt
                    ? formatTimestamp(displayMsg.sentAt, displayMsg.timezone)
                    : 'Not sent'}
                </span>
                {displayMsg.deliveredAt && (
                  <span className="text-emerald-700">
                    Delivered: {formatTimestamp(displayMsg.deliveredAt, displayMsg.timezone)}
                  </span>
                )}
                {displayMsg.readAt && (
                  <span className="text-brand-700">
                    Read: {formatTimestamp(displayMsg.readAt, displayMsg.timezone)}
                  </span>
                )}
                {displayMsg.failedAt && (
                  <span className="text-rose-700">
                    Failed: {formatTimestamp(displayMsg.failedAt, displayMsg.timezone)}
                  </span>
                )}
                {displayMsg.cancelledAt && (
                  <span className="text-slate-600">
                    Cancelled: {formatTimestamp(displayMsg.cancelledAt, displayMsg.timezone)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
            <p className="font-semibold text-navy-900">Original Message Content Snapshot</p>
            <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{displayMsg.renderedBody}</p>
            {displayMsg.failureReason && (
              <p className="mt-2 rounded bg-rose-50 px-2.5 py-1.5 text-rose-700">
                Failure: {displayMsg.failureReason}
                {displayMsg.failureCode ? ` (${displayMsg.failureCode})` : ''}
              </p>
            )}
          </div>

          {/* Worker Delivery Attempts Ledger */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Delivery Attempts ({deliveryAttempts.length})
            </p>
            {isLoading ? (
              <Skeleton className="h-16 w-full rounded-xl" />
            ) : deliveryAttempts.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                No Cloud API dispatch attempts executed yet for this message.
              </p>
            ) : (
              <ul className="space-y-2">
                {deliveryAttempts.map((attempt) => (
                  <li
                    key={attempt.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-navy-900">
                          Attempt #{attempt.attemptNumber}
                        </span>
                        <Badge tone={attemptOutcomeTone(attempt.outcome)}>{attempt.outcome}</Badge>
                        {attempt.httpStatus !== null && (
                          <span className="font-mono text-[11px] text-slate-500">
                            HTTP {attempt.httpStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">Worker: {attempt.workerId}</p>
                      {attempt.metaMessageId && (
                        <p className="font-mono text-[11px] text-emerald-700">
                          Meta ID: {attempt.metaMessageId}
                        </p>
                      )}
                      {attempt.errorMessage && (
                        <p className="text-rose-700">
                          {attempt.errorCode ? `${attempt.errorCode}: ` : ''}
                          {attempt.errorMessage}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {formatTimestamp(attempt.attemptedAt, displayMsg.timezone)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Immutable Status Transition Timeline */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Status Transition History
            </p>
            {isLoading ? (
              <Skeleton className="h-24 w-full rounded-xl" />
            ) : isError ? (
              <EmptyState
                title="Could not load permanent history entries"
                description="Unable to load message audit timeline right now."
                action={
                  <Button size="sm" variant="outline" onClick={() => void refetch()}>
                    Retry
                  </Button>
                }
              />
            ) : history.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                Created on {formatTimestamp(displayMsg.createdAt, displayMsg.timezone)} with status{' '}
                {displayMsg.status}. Detailed webhook/edit events appear as transitions occur.
              </p>
            ) : (
              <ul className="space-y-2">
                {history.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="font-semibold text-navy-900">
                        {entry.previousStatus
                          ? `${entry.previousStatus} → ${entry.newStatus}`
                          : entry.newStatus}{' '}
                        <span className="font-normal text-slate-500">({entry.changeSource})</span>
                      </p>
                      {entry.failureReason && (
                        <p className="mt-0.5 text-rose-700">{entry.failureReason}</p>
                      )}
                      {entry.newBody && entry.newBody !== entry.previousBody && (
                        <p className="mt-0.5 text-slate-600">Updated body saved</p>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {formatTimestamp(entry.createdAt, displayMsg.timezone)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
