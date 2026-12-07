import { Search } from 'lucide-react';
import { Input, Select } from '../common';
import type {
  ContactConsentStatus,
  ContactTagSummary,
  ContactValidationStatus,
} from '../../types/contacts';

export function ContactSearch({
  search,
  onSearchChange,
  tagId,
  onTagChange,
  tags,
  consentStatus,
  onConsentStatusChange,
  validationStatus,
  onValidationStatusChange,
}: {
  search: string;
  onSearchChange: (val: string) => void;
  tagId: string;
  onTagChange: (val: string) => void;
  tags: ContactTagSummary[];
  consentStatus: 'ALL' | ContactConsentStatus;
  onConsentStatusChange: (val: 'ALL' | ContactConsentStatus) => void;
  validationStatus: 'ALL' | ContactValidationStatus;
  onValidationStatusChange: (val: 'ALL' | ContactValidationStatus) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
        <Input
          aria-label="Search contacts"
          placeholder="Search name, phone, email, company..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-9"
        />
      </div>

      <Select
        aria-label="Filter by tag"
        value={tagId}
        onChange={(e) => onTagChange(e.target.value)}
        options={[
          { value: '', label: 'All Tags' },
          ...tags.map((t) => ({
            value: t.id,
            label: `${t.name}${t.contactCount !== undefined ? ` (${t.contactCount})` : ''}`,
          })),
        ]}
      />

      <Select
        aria-label="Filter by consent status"
        value={consentStatus}
        onChange={(e) => onConsentStatusChange(e.target.value as 'ALL' | ContactConsentStatus)}
        options={[
          { value: 'ALL', label: 'All Consent States' },
          { value: 'OPTED_IN', label: 'Opted In' },
          { value: 'UNKNOWN', label: 'Unknown Consent' },
          { value: 'OPTED_OUT', label: 'Opted Out' },
        ]}
      />

      <Select
        aria-label="Filter by validation status"
        value={validationStatus}
        onChange={(e) =>
          onValidationStatusChange(e.target.value as 'ALL' | ContactValidationStatus)
        }
        options={[
          { value: 'ALL', label: 'All Phone States' },
          { value: 'VALID', label: 'Valid E.164' },
          { value: 'INVALID', label: 'Invalid Format' },
        ]}
      />
    </div>
  );
}
