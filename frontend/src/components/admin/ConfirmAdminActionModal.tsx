import { useState } from 'react';
import { Button, Modal } from '../common';
import { adminInternalNoteSchema, adminReasonSchema } from '../../schemas/adminSchemas';

export type AdminActionMode = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'archive_user';

const ACTION_COPY: Record<
  AdminActionMode,
  {
    title: string;
    description: string;
    confirmLabel: string;
    buttonVariant: 'primary' | 'danger';
    requireReason: boolean;
    allowOptionalReason?: boolean;
    reasonLabel?: string;
    reasonPlaceholder?: string;
  }
> = {
  approve: {
    title: 'Approve Registration',
    description:
      'Approving this account grants access to the user dashboard and sends a Brevo notification email.',
    confirmLabel: 'Confirm Approval',
    buttonVariant: 'primary',
    requireReason: false,
  },
  reject: {
    title: 'Reject Registration',
    description:
      'Provide a clear reason for rejecting this application. The applicant will receive an email notice.',
    confirmLabel: 'Confirm Rejection',
    buttonVariant: 'danger',
    requireReason: true,
    reasonLabel: 'Rejection reason (required)',
    reasonPlaceholder: 'Explain why this registration could not be approved...',
  },
  suspend: {
    title: 'Suspend / Block Approved Account',
    description:
      'Suspending this account immediately blocks login, stops message sending, cancels queued dispatches, and revokes all active sessions.',
    confirmLabel: 'Confirm Suspension',
    buttonVariant: 'danger',
    requireReason: true,
    reasonLabel: 'Suspension reason (required)',
    reasonPlaceholder: 'Specify why this account is being suspended or blocked...',
  },
  reactivate: {
    title: 'Reactivate Suspended Account',
    description: 'Restores an eligible previously approved account back to APPROVED status.',
    confirmLabel: 'Confirm Reactivation',
    buttonVariant: 'primary',
    requireReason: false,
  },
  archive_user: {
    title: 'Archive User Account',
    description:
      'Reversibly archives this blocked/unapproved account, revokes sessions, halts queued dispatches, and preserves all message history, recipients, contacts, consent logs, and audit history. You can restore the user from Archived Records.',
    confirmLabel: 'Confirm Archive',
    buttonVariant: 'danger',
    requireReason: false,
    allowOptionalReason: true,
    reasonLabel: 'Archive reason (optional)',
    reasonPlaceholder: 'Explain why this account is being archived...',
  },
};

export function ConfirmAdminActionModal({
  isOpen,
  mode,
  targetName,
  targetEmail,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  mode: AdminActionMode;
  targetName: string;
  targetEmail: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: { reason?: string; internalNote?: string }) => Promise<void> | void;
}) {
  const [reason, setReason] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const copy = ACTION_COPY[mode];

  const handleClose = () => {
    if (isSubmitting) return;
    setReason('');
    setInternalNote('');
    setError(null);
    onClose();
  };

  const handleConfirm = async () => {
    setError(null);

    if (copy.requireReason) {
      const parsedReason = adminReasonSchema.safeParse(reason);
      if (!parsedReason.success) {
        setError(parsedReason.error.issues[0]?.message ?? 'Reason is required');
        return;
      }
    }

    if (internalNote.trim()) {
      const parsedNote = adminInternalNoteSchema.safeParse(internalNote);
      if (!parsedNote.success) {
        setError(parsedNote.error.issues[0]?.message ?? 'Invalid internal note');
        return;
      }
    }

    await onConfirm({
      reason:
        copy.requireReason || copy.allowOptionalReason ? reason.trim() || undefined : undefined,
      internalNote: internalNote.trim() || undefined,
    });
    setReason('');
    setInternalNote('');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={copy.title}
      description={copy.description}
      footer={
        <>
          <Button type="button" variant="outline" onClick={handleClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={copy.buttonVariant}
            isLoading={isSubmitting}
            onClick={() => void handleConfirm()}
          >
            {copy.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
          <p className="font-semibold text-navy-900">{targetName}</p>
          <p className="text-xs text-slate-600">{targetEmail}</p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
          >
            {error}
          </div>
        )}

        {(copy.requireReason || copy.allowOptionalReason) && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="admin-action-reason" className="text-sm font-medium text-navy-900">
              {copy.reasonLabel}
            </label>
            <textarea
              id="admin-action-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={copy.reasonPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-navy-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-internal-note" className="text-sm font-medium text-navy-900">
            Internal admin note (optional, never visible to user)
          </label>
          <textarea
            id="admin-internal-note"
            rows={2}
            value={internalNote}
            onChange={(e) => setInternalNote(e.target.value)}
            placeholder="Optional note for administrator audit context..."
            className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-navy-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>
    </Modal>
  );
}
