import { Badge, type BadgeTone } from '../common';
import type { AccountStatus } from '../../types/common';

const STATUS_CONFIG: Record<AccountStatus, { label: string; tone: BadgeTone }> = {
  EMAIL_VERIFICATION_PENDING: { label: 'Email Unverified', tone: 'neutral' },
  PENDING_APPROVAL: { label: 'Pending Approval', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
};

export function AccountStatusBadge({ status }: { status: AccountStatus }) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, tone: 'neutral' as BadgeTone };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
