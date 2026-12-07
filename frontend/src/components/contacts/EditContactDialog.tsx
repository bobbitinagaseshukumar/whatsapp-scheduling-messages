import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Modal } from '../common';
import { useUpdateContact } from '../../hooks/useContacts';
import { contactFormSchema, type ContactFormValues } from '../../schemas/contactSchemas';
import type { ContactItem, ContactTagSummary } from '../../types/contacts';
import { ContactFormFields } from './ContactFormFields';

export function EditContactDialog({
  contact,
  onClose,
  availableTags,
}: {
  contact: ContactItem | null;
  onClose: () => void;
  availableTags: ContactTagSummary[];
}) {
  const updateContact = useUpdateContact();
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ContactFormValues>({
    resolver: zodResolver(contactFormSchema),
    defaultValues: {
      fullName: '',
      defaultCountryCode: '',
      phoneNumber: '',
      email: '',
      company: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (contact) {
      reset({
        fullName: contact.fullName,
        defaultCountryCode: '',
        phoneNumber: contact.phoneE164,
        email: contact.email ?? '',
        company: contact.company ?? '',
        notes: contact.notes ?? '',
      });
      setSelectedTagIds(contact.tags.map((t) => t.id));
    }
  }, [contact, reset]);

  const handleToggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  };

  const onSubmit = async (values: ContactFormValues) => {
    if (!contact) return;
    await updateContact.mutateAsync({
      contactId: contact.id,
      payload: {
        fullName: values.fullName.trim(),
        phoneNumber: values.phoneNumber.trim(),
        ...(values.defaultCountryCode ? { defaultCountryCode: values.defaultCountryCode } : {}),
        email: values.email.trim() === '' ? null : values.email.trim().toLowerCase(),
        company: values.company.trim() === '' ? null : values.company.trim(),
        notes: values.notes.trim() === '' ? null : values.notes.trim(),
        tagIds: selectedTagIds,
      },
    });
    onClose();
  };

  return (
    <Modal
      isOpen={Boolean(contact)}
      onClose={onClose}
      title="Edit Contact"
      description="Update contact profile fields, E.164 phone number, notes, or assigned tags."
      size="lg"
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-5" noValidate>
        <ContactFormFields
          register={register}
          errors={errors}
          availableTags={availableTags}
          selectedTagIds={selectedTagIds}
          onToggleTag={handleToggleTag}
        />

        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={updateContact.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" isLoading={updateContact.isPending}>
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}
