import { AlertTriangle, CheckSquare, Search, ShieldCheck, Tag, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, Button, Card } from '../common';
import { ConsentStatusBadge } from '../contacts/ConsentStatusBadge';
import type { ContactItem, ContactTagSummary } from '../../types/contacts';
import type { EligibilityCheckResponse } from '../../types/messages';

export interface RecipientSelectorProps {
  contacts: ContactItem[];
  tags: ContactTagSummary[];
  selectedContactIds: string[];
  selectedTagIds: string[];
  onChangeContactIds: (nextIds: string[]) => void;
  onChangeTagIds: (nextTagIds: string[]) => void;
  eligibility?: EligibilityCheckResponse;
  isLoadingContacts?: boolean;
}

export function RecipientSelector({
  contacts,
  tags,
  selectedContactIds,
  selectedTagIds,
  onChangeContactIds,
  onChangeTagIds,
  eligibility,
  isLoadingContacts = false,
}: RecipientSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.phoneE164.toLowerCase().includes(q) ||
        c.tags.some((t) => t.name.toLowerCase().includes(q)),
    );
  }, [contacts, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedContactIds), [selectedContactIds]);
  const selectedTagSet = useMemo(() => new Set(selectedTagIds), [selectedTagIds]);

  const toggleContact = (contactId: string) => {
    if (selectedSet.has(contactId)) {
      onChangeContactIds(selectedContactIds.filter((id) => id !== contactId));
    } else {
      onChangeContactIds([...selectedContactIds, contactId]);
    }
  };

  const toggleTag = (tagId: string) => {
    const nextTagIds = selectedTagSet.has(tagId)
      ? selectedTagIds.filter((id) => id !== tagId)
      : [...selectedTagIds, tagId];
    onChangeTagIds(nextTagIds);

    // Sync contacts carrying any active tag while retaining manual selections
    if (!selectedTagSet.has(tagId)) {
      const taggedIds = contacts
        .filter(
          (c) =>
            c.consentStatus === 'OPTED_IN' &&
            c.validationStatus === 'VALID' &&
            c.tags.some((t) => t.id === tagId),
        )
        .map((c) => c.id);
      const merged = Array.from(new Set([...selectedContactIds, ...taggedIds]));
      onChangeContactIds(merged);
    }
  };

  const selectAllEligible = () => {
    const eligibleIds = contacts
      .filter((c) => c.isActive && c.validationStatus === 'VALID' && c.consentStatus === 'OPTED_IN')
      .map((c) => c.id);
    onChangeContactIds(eligibleIds);
  };

  const clearRecipients = () => {
    onChangeContactIds([]);
    onChangeTagIds([]);
  };

  const eligibleCount = eligibility?.summary.eligibleCount ?? 0;
  const ineligibleList = eligibility?.ineligibleRecipients ?? [];

  return (
    <Card className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-navy-900">1. Recipient Selection</h3>
          <p className="text-xs text-slate-500">
            Select individual contacts or filter by tag. Only contacts with valid E.164 numbers and
            explicit WhatsApp opt-in consent are eligible.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={selectAllEligible}>
            <CheckSquare className="mr-1.5 h-3.5 w-3.5" />
            Select All Eligible
          </Button>
          {(selectedContactIds.length > 0 || selectedTagIds.length > 0) && (
            <Button type="button" size="sm" variant="ghost" onClick={clearRecipients}>
              Clear Recipients
            </Button>
          )}
        </div>
      </div>

      {/* Tag Quick Filters */}
      {tags.length > 0 && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Tag className="h-3.5 w-3.5" />
            Select contacts by tag
          </p>
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => {
              const active = selectedTagSet.has(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-brand-600 bg-brand-50 text-brand-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{tag.name}</span>
                  {tag.contactCount !== undefined && (
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                      {tag.contactCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search Contacts */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          type="search"
          aria-label="Search contacts by name or phone number"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search contacts by name, E.164 phone, or tag..."
          className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-sm text-navy-900 focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none"
        />
      </div>

      {/* Contact Selection List */}
      <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
        {isLoadingContacts ? (
          <div className="p-4 text-center text-xs text-slate-500">Loading your contacts...</div>
        ) : filteredContacts.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center">
            <Users className="h-6 w-6 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">No matching contacts found</p>
            <p className="mt-1 text-xs text-slate-500">
              Add verified opt-in contacts in the Contacts directory before scheduling.
            </p>
          </div>
        ) : (
          filteredContacts.map((contact) => {
            const checked = selectedSet.has(contact.id);
            const isConsentReady =
              contact.isActive &&
              contact.validationStatus === 'VALID' &&
              contact.consentStatus === 'OPTED_IN';
            return (
              <label
                key={contact.id}
                className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleContact(contact.id)}
                    aria-label={`Select ${contact.fullName}`}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-navy-900">{contact.fullName}</p>
                    <p className="truncate font-mono text-xs text-slate-500">{contact.phoneE164}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <ConsentStatusBadge status={contact.consentStatus} />
                  {!isConsentReady && <Badge tone="warning">Blocked</Badge>}
                </div>
              </label>
            );
          })
        )}
      </div>

      {/* Eligibility Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-slate-700">
          <ShieldCheck className="h-4 w-4 text-brand-600" />
          <span>
            Selected: <strong className="text-navy-900">{selectedContactIds.length}</strong>{' '}
            contact(s)
            {selectedTagIds.length > 0 && ` + ${selectedTagIds.length} tag filter(s)`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={eligibleCount > 0 ? 'success' : 'neutral'}>{eligibleCount} Eligible</Badge>
          {ineligibleList.length > 0 && (
            <Badge tone="danger">{ineligibleList.length} Ineligible</Badge>
          )}
        </div>
      </div>

      {/* Explicit Ineligible Contacts & Reasons Panel */}
      {ineligibleList.length > 0 && (
        <div
          role="region"
          aria-label="Ineligible recipients"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950"
        >
          <div className="flex items-center gap-2 font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>Ineligible Recipients Excluded ({ineligibleList.length})</span>
          </div>
          <p className="mt-1 text-amber-800">
            These contacts cannot receive this message and must be deselected or updated with valid
            consent before scheduling:
          </p>
          <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto">
            {ineligibleList.map((item) => (
              <li
                key={item.contactId}
                className="flex flex-col justify-between gap-1 rounded-lg bg-white/80 px-2.5 py-1.5 sm:flex-row sm:items-center"
              >
                <span className="font-medium text-navy-900">
                  {item.fullName || item.contactId}{' '}
                  {item.phoneE164 && (
                    <span className="font-mono text-[11px] text-slate-500">({item.phoneE164})</span>
                  )}
                </span>
                <span className="text-[11px] text-rose-700">{item.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
