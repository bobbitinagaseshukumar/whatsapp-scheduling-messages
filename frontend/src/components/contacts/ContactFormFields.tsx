import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { Input, Select } from '../common';
import { COUNTRY_CODE_OPTIONS, type ContactFormValues } from '../../schemas/contactSchemas';
import type { ContactTagSummary } from '../../types/contacts';

export function ContactFormFields({
  register,
  errors,
  availableTags,
  selectedTagIds,
  onToggleTag,
}: {
  register: UseFormRegister<ContactFormValues>;
  errors: FieldErrors<ContactFormValues>;
  availableTags: ContactTagSummary[];
  selectedTagIds: string[];
  onToggleTag: (tagId: string) => void;
}) {
  return (
    <div className="space-y-4">
      <Input
        label="Full name *"
        placeholder="e.g., Priya Nair"
        error={errors.fullName?.message}
        {...register('fullName')}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select
          label="Country code"
          options={COUNTRY_CODE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          {...register('defaultCountryCode')}
        />
        <div className="sm:col-span-2">
          <Input
            label="WhatsApp phone number *"
            placeholder="+14155552671 or 9876543210"
            helperText="Normalized strictly to international E.164 format."
            error={errors.phoneNumber?.message}
            {...register('phoneNumber')}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Email address"
          type="email"
          placeholder="contact@company.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Company / Organization"
          placeholder="Acme Retail Ltd."
          error={errors.company?.message}
          {...register('company')}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-navy-900">Notes</label>
        <textarea
          rows={3}
          placeholder="Optional context about this recipient..."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-slate-400 focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none"
          {...register('notes')}
        />
        {errors.notes?.message && (
          <p className="text-xs font-medium text-rose-600">{errors.notes.message}</p>
        )}
      </div>

      {availableTags.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium text-navy-900">Tags</p>
          <div className="flex flex-wrap gap-2">
            {availableTags.map((tag) => {
              const checked = selectedTagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => onToggleTag(tag.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    checked
                      ? 'border-brand-600 bg-brand-50 text-brand-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
