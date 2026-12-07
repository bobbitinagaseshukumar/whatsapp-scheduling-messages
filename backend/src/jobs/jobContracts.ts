import type { DispatchJobStatus } from '../integrations/n8n/n8nContract';

export interface ScheduledJobTransitionRule {
  from: DispatchJobStatus;
  to: readonly DispatchJobStatus[];
}

export const JOB_STATE_TRANSITIONS: readonly ScheduledJobTransitionRule[] = [
  { from: 'SCHEDULED', to: ['CLAIMED', 'CANCELLED'] },
  { from: 'CLAIMED', to: ['PROCESSING', 'FAILED', 'SCHEDULED'] },
  { from: 'PROCESSING', to: ['SUBMITTED', 'FAILED'] },
  { from: 'SUBMITTED', to: ['SENT', 'DELIVERED', 'READ', 'FAILED'] },
  { from: 'SENT', to: ['DELIVERED', 'READ', 'FAILED'] },
  { from: 'DELIVERED', to: ['READ'] },
  { from: 'FAILED', to: ['SCHEDULED'] },
  { from: 'READ', to: [] },
  { from: 'CANCELLED', to: [] },
];

export function canTransitionJobStatus(from: DispatchJobStatus, to: DispatchJobStatus): boolean {
  const rule = JOB_STATE_TRANSITIONS.find((item) => item.from === from);
  return rule ? rule.to.includes(to) : false;
}
