import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge, Button, Input, Modal } from '../common';
import { useCreateTag, useDeleteTag, useRenameTag } from '../../hooks/useContacts';
import { tagFormSchema, type TagFormValues } from '../../schemas/contactSchemas';
import type { ContactTagSummary } from '../../types/contacts';

export function ContactTagManager({
  isOpen,
  onClose,
  tags,
}: {
  isOpen: boolean;
  onClose: () => void;
  tags: ContactTagSummary[];
}) {
  const createTag = useCreateTag();
  const renameTag = useRenameTag();
  const deleteTag = useDeleteTag();

  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TagFormValues>({
    resolver: zodResolver(tagFormSchema),
    defaultValues: { name: '' },
  });

  const handleCreateSubmit = async (values: TagFormValues) => {
    await createTag.mutateAsync(values.name.trim());
    reset();
  };

  const handleSaveRename = async (tagId: string) => {
    const parsed = tagFormSchema.safeParse({ name: editingName });
    if (!parsed.success) return;
    await renameTag.mutateAsync({ tagId, name: parsed.data.name });
    setEditingTagId(null);
    setEditingName('');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Manage Contact Tags"
      description="Organize your contacts into reusable segments. Deleting a tag removes only the label, never your contacts."
      size="md"
      footer={
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <form onSubmit={(e) => void handleSubmit(handleCreateSubmit)(e)} className="flex gap-2">
          <div className="flex-1">
            <Input
              aria-label="New tag name"
              placeholder="e.g., Customers, VIP, Event"
              error={errors.name?.message}
              {...register('name')}
            />
          </div>
          <Button
            type="submit"
            isLoading={createTag.isPending}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Add Tag
          </Button>
        </form>

        {tags.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No tags created yet. Create a tag above to organize contacts.
          </p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {tags.map((tag) => (
              <li
                key={tag.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                {editingTagId === tag.id ? (
                  <div className="flex flex-1 items-center gap-2">
                    <Input
                      aria-label={`Rename tag ${tag.name}`}
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="h-8 text-xs"
                    />
                    <Button
                      size="sm"
                      isLoading={renameTag.isPending}
                      onClick={() => void handleSaveRename(tag.id)}
                    >
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingTagId(null);
                        setEditingName('');
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <TagIcon className="h-3.5 w-3.5 text-brand-600" />
                      <span className="text-sm font-medium text-navy-900">{tag.name}</span>
                      <Badge tone="neutral">{tag.contactCount ?? 0}</Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit tag ${tag.name}`}
                        onClick={() => {
                          setEditingTagId(tag.id);
                          setEditingName(tag.name);
                        }}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete tag ${tag.name}`}
                        isLoading={deleteTag.isPending}
                        onClick={() => void deleteTag.mutateAsync(tag.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
