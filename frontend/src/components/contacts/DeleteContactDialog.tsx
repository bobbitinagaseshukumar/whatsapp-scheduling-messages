import { AlertTriangle } from 'lucide-react';
import { Button, Modal } from '../common';
import { useDeleteContact } from '../../hooks/useContacts';
import type { ContactItem } from '../../types/contacts';

export function DeleteContactDialog({
  contact,
  onClose,
}: {
  contact: ContactItem | null;
  onClose: () => void;
}) {
  const deleteContact = useDeleteContact();

  const handleDelete = async () => {
    if (!contact) return;
    await deleteContact.mutateAsync(contact.id);
    onClose();
  };

  return (
    <Modal
      isOpen={Boolean(contact)}
      onClose={onClose}
      title="Delete Contact?"
      description="Please review the impact before deleting this contact from your directory."
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={deleteContact.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isLoading={deleteContact.isPending}
            onClick={() => void handleDelete()}
          >
            Confirm Delete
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
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              Deleting this contact permanently removes them from your directory and tag lists, and{' '}
              <strong>may affect future scheduled messages referencing this contact</strong>.
              Historical consent audit events are preserved for compliance traceability.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
