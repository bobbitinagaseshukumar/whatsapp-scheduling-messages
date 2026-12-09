import { AlertTriangle, Archive } from 'lucide-react';
import { useState } from 'react';
import { Button, Input, Modal } from '../common';
import { useArchiveContact } from '../../hooks/useContacts';
import type { ContactItem } from '../../types/contacts';

export function ArchiveContactDialog({
  contact,
  onClose,
}: {
  contact: ContactItem | null;
  onClose: () => void;
}) {
  const archiveContact = useArchiveContact();
  const [reason, setReason] = useState('');

  const handleClose = () => {
    if (archiveContact.isPending) return;
    setReason('');
    onClose();
  };

  const handleArchive = async () => {
    if (!contact) return;
    await archiveContact.mutateAsync({
      contactId: contact.id,
      reason: reason.trim() || undefined,
    });
    setReason('');
    onClose();
  };

  return (
    <Modal
      isOpen={Boolean(contact)}
      onClose={handleClose}
      title="Archive Contact"
      description="This reversibly archives the contact out of your active directory without deleting permanent data."
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={handleClose} disabled={archiveContact.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            leftIcon={<Archive className="h-4 w-4" />}
            isLoading={archiveContact.isPending}
            onClick={() => void handleArchive()}
          >
            Confirm Archive
          </Button>
        </div>
      }
    >
      {contact && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
            <p className="font-semibold text-navy-900">{contact.fullName}</p>
            <p className="mt-0.5 font-mono text-xs text-slate-600">{contact.phoneE164}</p>
          </div>
          <Input
            label="Archive reason (optional)"
            placeholder="e.g. Inactive recipient or duplicate listing..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              Archiving hides this contact from new scheduling and blocks retries against this
              contact <strong>until you restore it from Archived Contacts</strong>. Historical
              scheduled messages, recipient phone snapshots, delivery attempts, and consent logs
              remain permanently preserved.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}

export const DeleteContactDialog = ArchiveContactDialog;
