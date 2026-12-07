import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, History, ShieldOff, Tag as TagIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge, Button, Input, Modal, Skeleton } from '../common';
import {
  useAssignOrRemoveContactTag,
  useContactDetails,
  useRecordOptInConsent,
  useRecordOptOutConsent,
} from '../../hooks/useContacts';
import {
  optInConsentSchema,
  optOutConsentSchema,
  type OptInConsentFormValues,
  type OptOutConsentFormValues,
} from '../../schemas/contactSchemas';
import type { ContactTagSummary } from '../../types/contacts';
import { ConsentStatusBadge } from './ConsentStatusBadge';

export function ContactDetailsDialog({
  contactId,
  onClose,
  availableTags,
}: {
  contactId: string | null;
  onClose: () => void;
  availableTags: ContactTagSummary[];
}) {
  const { data, isLoading, isError, refetch } = useContactDetails(contactId);
  const { assign, remove } = useAssignOrRemoveContactTag();
  const optInMutation = useRecordOptInConsent();
  const optOutMutation = useRecordOptOutConsent();

  const [consentMode, setConsentMode] = useState<'NONE' | 'OPT_IN' | 'OPT_OUT'>('NONE');

  const optInForm = useForm<OptInConsentFormValues>({
    resolver: zodResolver(optInConsentSchema),
    defaultValues: { consentSource: '', consentNote: '' },
  });

  const optOutForm = useForm<OptOutConsentFormValues>({
    resolver: zodResolver(optOutConsentSchema),
    defaultValues: { consentSource: 'Customer Request', optOutReason: '' },
  });

  const contact = data?.contact;
  const consentHistory = data?.consentHistory ?? [];

  const handleToggleTag = async (tagId: string, currentlyAssigned: boolean) => {
    if (!contact) return;
    if (currentlyAssigned) {
      await remove.mutateAsync({ contactId: contact.id, tagId });
    } else {
      await assign.mutateAsync({ contactId: contact.id, tagIds: [tagId] });
    }
  };

  const handleOptInSubmit = async (values: OptInConsentFormValues) => {
    if (!contact) return;
    await optInMutation.mutateAsync({
      contactId: contact.id,
      consentSource: values.consentSource.trim(),
      consentNote: values.consentNote.trim() || null,
    });
    optInForm.reset();
    setConsentMode('NONE');
  };

  const handleOptOutSubmit = async (values: OptOutConsentFormValues) => {
    if (!contact) return;
    await optOutMutation.mutateAsync({
      contactId: contact.id,
      consentSource: values.consentSource.trim(),
      optOutReason: values.optOutReason.trim() || null,
    });
    optOutForm.reset({ consentSource: 'Customer Request', optOutReason: '' });
    setConsentMode('NONE');
  };

  return (
    <Modal
      isOpen={Boolean(contactId)}
      onClose={onClose}
      title={contact ? contact.fullName : 'Contact Details'}
      description="Inspect normalized E.164 validation, assigned tags, messaging consent controls, and consent audit history."
      size="lg"
      footer={
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {isLoading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : isError || !contact ? (
        <div className="text-center text-sm text-slate-600">
          <p>Unable to load contact details.</p>
          <Button className="mt-3" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Core Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Normalized WhatsApp Number (E.164)</p>
              <p className="mt-1 font-mono text-sm font-semibold text-navy-900">
                {contact.phoneE164}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <Badge tone={contact.validationStatus === 'VALID' ? 'success' : 'danger'}>
                  {contact.validationStatus === 'VALID' ? 'Valid E.164' : 'Invalid Phone'}
                </Badge>
                <ConsentStatusBadge status={contact.consentStatus} />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <p>
                <strong>Email:</strong> {contact.email || '—'}
              </p>
              <p className="mt-1">
                <strong>Company:</strong> {contact.company || '—'}
              </p>
              <p className="mt-1">
                <strong>Notes:</strong> {contact.notes || '—'}
              </p>
            </div>
          </div>

          {/* Tag Quick Assignment */}
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-2 flex items-center gap-2">
              <TagIcon className="h-4 w-4 text-brand-600" />
              <h4 className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                Assigned Tags
              </h4>
            </div>
            {availableTags.length === 0 ? (
              <p className="text-xs text-slate-500">
                Create tags via Manage Tags to label this contact.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {availableTags.map((tag) => {
                  const assigned = contact.tags.some((t) => t.id === tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={assign.isPending || remove.isPending}
                      onClick={() => void handleToggleTag(tag.id, assigned)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        assigned
                          ? 'border-brand-600 bg-brand-50 text-brand-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* WhatsApp Messaging Consent Controls */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-navy-900">WhatsApp Messaging Consent</h4>
                <p className="text-xs text-slate-500">
                  {contact.consentStatus === 'OPTED_IN'
                    ? `Opted in via ${contact.consentSource ?? 'Recorded source'}.`
                    : contact.consentStatus === 'OPTED_OUT'
                      ? `Opted out (${contact.optOutReason ?? 'No reason given'}). Blocked from future marketing schedules.`
                      : 'Consent is UNKNOWN. Explicit opt-in is required before marketing or non-essential scheduling.'}
                </p>
              </div>
              <div className="flex gap-2">
                {contact.consentStatus !== 'OPTED_IN' && (
                  <Button
                    size="sm"
                    leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    onClick={() => setConsentMode('OPT_IN')}
                  >
                    Record Opt-In
                  </Button>
                )}
                {contact.consentStatus !== 'OPTED_OUT' && (
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<ShieldOff className="h-3.5 w-3.5 text-rose-600" />}
                    onClick={() => setConsentMode('OPT_OUT')}
                  >
                    Record Opt-Out
                  </Button>
                )}
              </div>
            </div>

            {consentMode === 'OPT_IN' && (
              <form
                onSubmit={(e) => void optInForm.handleSubmit(handleOptInSubmit)(e)}
                className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/40 p-3.5"
              >
                <Input
                  label="Consent source *"
                  placeholder="e.g., Website Checkout Checkbox, Support Ticket #412"
                  error={optInForm.formState.errors.consentSource?.message}
                  {...optInForm.register('consentSource')}
                />
                <Input
                  label="Consent evidence / reference note"
                  placeholder="Optional reference or timestamp context"
                  error={optInForm.formState.errors.consentNote?.message}
                  {...optInForm.register('consentNote')}
                />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConsentMode('NONE')}>
                    Cancel
                  </Button>
                  <Button size="sm" type="submit" isLoading={optInMutation.isPending}>
                    Confirm Opt-In Consent
                  </Button>
                </div>
              </form>
            )}

            {consentMode === 'OPT_OUT' && (
              <form
                onSubmit={(e) => void optOutForm.handleSubmit(handleOptOutSubmit)(e)}
                className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/40 p-3.5"
              >
                <Input
                  label="Opt-out source *"
                  placeholder="e.g., Customer Replied STOP"
                  error={optOutForm.formState.errors.consentSource?.message}
                  {...optOutForm.register('consentSource')}
                />
                <Input
                  label="Opt-out reason"
                  placeholder="Optional reason noted by recipient"
                  error={optOutForm.formState.errors.optOutReason?.message}
                  {...optOutForm.register('optOutReason')}
                />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConsentMode('NONE')}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    type="submit"
                    isLoading={optOutMutation.isPending}
                  >
                    Confirm Opt-Out
                  </Button>
                </div>
              </form>
            )}
          </div>

          {/* Consent Audit History */}
          <div>
            <div className="mb-2 flex items-center gap-2">
              <History className="h-4 w-4 text-slate-500" />
              <h4 className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                Consent Audit History
              </h4>
            </div>
            {consentHistory.length === 0 ? (
              <p className="text-xs text-slate-500">No consent events recorded.</p>
            ) : (
              <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {consentHistory.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-navy-900">{ev.newStatus}</span>
                      {' · '}
                      <span className="text-slate-600">{ev.consentSource}</span>
                      {ev.noteOrReason && (
                        <p className="mt-0.5 text-[11px] text-slate-500">{ev.noteOrReason}</p>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
