export const ACCOUNT_STATUSES = {
  EMAIL_VERIFICATION_PENDING: 'EMAIL_VERIFICATION_PENDING',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
} as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[keyof typeof ACCOUNT_STATUSES];

export function canAccessSchedulingFeatures(status: AccountStatus): boolean {
  return status === ACCOUNT_STATUSES.APPROVED;
}
