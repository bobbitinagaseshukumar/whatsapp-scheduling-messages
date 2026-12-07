import { Badge } from '../common';
import type { ScheduledMessageStatus } from '../../types/messages';

const STATUS_BADGE_MAP: Record<
  ScheduledMessageStatus,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }
> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  SCHEDULED: { label: 'Scheduled', tone: 'info' },
  PROCESSING: { label: 'Processing', tone: 'warning' },
  SENT: { label: 'Sent to Meta', tone: 'info' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  READ: { label: 'Read', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export function MessageStatusBadge({ status }: { status: string }) {
  const normalized = (status in STATUS_BADGE_MAP ? status : 'DRAFT') as ScheduledMessageStatus;
  const entry = STATUS_BADGE_MAP[normalized];
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}
