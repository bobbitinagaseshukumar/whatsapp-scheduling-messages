import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Modal } from '../common';
import { useCreateContact } from '../../hooks/useContacts';
import { contactFormSchema, type ContactFormValues } from '../../schemas/contactSchemas';
import type { ContactTagSummary } from '../../types/contacts';
import { ContactFormFields } from './ContactFormFields';

export function AddContactDialog({
  isOpen,
  onClose,
  availableTags,
}: {
  isOpen: boolean;
  onClose: () => void;
  availableTags: ContactTagSummary[];
}) {
  const createContact = useCreateContact();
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
    if (!isOpen) {
      reset();
      setSelectedTagIds([]);
    }
  }, [isOpen, reset]);

  const handleToggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  };

  const onSubmit = async (values: ContactFormValues) => {
    await createContact.mutateAsync({
      fullName: values.fullName.trim(),
      phoneNumber: values.phoneNumber.trim(),
      ...(values.defaultCountryCode ? { defaultCountryCode: values.defaultCountryCode } : {}),
      email: values.email.trim() === '' ? null : values.email.trim().toLowerCase(),
      company: values.company.trim() === '' ? null : values.company.trim(),
      notes: values.notes.trim() === '' ? null : values.notes.trim(),
      tagIds: selectedTagIds,
    });
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add New Contact"
      description="New contacts default to UNKNOWN WhatsApp consent until explicit opt-in is recorded."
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
            disabled={createContact.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" isLoading={createContact.isPending}>
            Save Contact
          </Button>
        </div>
      </form>
    </Modal>
  );
}
