export type ContactValidationStatus = 'VALID' | 'INVALID';
export type ContactConsentStatus = 'UNKNOWN' | 'OPTED_IN' | 'OPTED_OUT';

export interface ContactTagSummary {
  id: string;
  name: string;
  contactCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ContactItem {
  id: string;
  fullName: string;
  countryCode: string;
  phoneNumber: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  notes: string | null;
  validationStatus: ContactValidationStatus;
  validationError: string | null;
  consentStatus: ContactConsentStatus;
  consentSource: string | null;
  consentNote: string | null;
  consentRecordedAt: string | null;
  optOutAt: string | null;
  optOutReason: string | null;
  isActive: boolean;
  archivedAt?: string | null;
  archivedBy?: string | null;
  archivedByName?: string | null;
  archiveReason?: string | null;
  tags: Array<{ id: string; name: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedArchivedContactsResponse {
  items: ContactItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ContactStats {
  totalContacts: number;
  validContacts: number;
  invalidContacts: number;
  optedInContacts: number;
  optedOutContacts: number;
  unknownConsentContacts: number;
}

export interface PaginatedContactsResponse {
  items: ContactItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stats: ContactStats;
}

export interface ContactConsentEvent {
  id: string;
  contactId: string;
  contactPhoneE164: string;
  contactNameSnapshot?: string | null;
  previousStatus: ContactConsentStatus | null;
  newStatus: ContactConsentStatus;
  consentSource: string;
  noteOrReason: string | null;
  createdAt: string;
}

export interface ContactDetailsResponse {
  contact: ContactItem;
  consentHistory: ContactConsentEvent[];
}

export interface CreateOrUpdateContactPayload {
  fullName: string;
  phoneNumber: string;
  defaultCountryCode?: string;
  email?: string | null;
  company?: string | null;
  notes?: string | null;
  tagIds?: string[];
}

export interface CsvImportRowError {
  rowNumber: number;
  rawName: string;
  rawPhone: string;
  reason: string;
}

export interface ContactImportJob {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  status: 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
  totalRows: number;
  createdCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  errorRows: CsvImportRowError[];
  createdAt: string;
  completedAt: string | null;
}

export interface ImportContactsPayload {
  fileName: string;
  fileSizeBytes: number;
  csvContent: string;
  columnMapping: {
    fullNameColumn: string;
    phoneColumn: string;
    defaultCountryCode?: string;
    emailColumn?: string;
    companyColumn?: string;
    notesColumn?: string;
    tagsColumn?: string;
  };
}
