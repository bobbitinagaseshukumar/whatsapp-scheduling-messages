import { z } from 'zod';
import {
  defaultContactsRepository,
  type ContactConsentEventRecord,
  type ContactImportJobRecord,
  type ContactRecord,
  type ContactsRepository,
  type ContactStatsSummary,
  type ContactTagItem,
  type CsvImportRowError,
  type PersistImportBatchRow,
} from '../repositories/contacts.repository';
import type { PaginatedResult } from '../repositories/base.repository';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/appError';
import { buildCsvDocument, hasDangerousCsvFormula, parseCsvContentStrict } from '../utils/csv';
import { normalizePhoneToE164 } from '../utils/phone';
import type {
  ArchiveContactBody,
  AssignContactTagsBody,
  CreateContactBody,
  ImportContactsBody,
  ListArchivedContactsQuery,
  ListConsentEventsQuery,
  ListContactsQuery,
  OptInConsentBody,
  OptOutConsentBody,
  UpdateContactBody,
} from '../validators/contacts.validator';
import type { RequestMetadata } from './userDashboard.service';

export interface SafeContactDto {
  id: string;
  fullName: string;
  countryCode: string;
  phoneNumber: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  notes: string | null;
  validationStatus: 'VALID' | 'INVALID';
  validationError: string | null;
  consentStatus: 'UNKNOWN' | 'OPTED_IN' | 'OPTED_OUT';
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

export interface SafeTagDto {
  id: string;
  name: string;
  contactCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SafeConsentEventDto {
  id: string;
  contactId: string;
  contactPhoneE164: string;
  contactNameSnapshot: string | null;
  previousStatus: 'UNKNOWN' | 'OPTED_IN' | 'OPTED_OUT' | null;
  newStatus: 'UNKNOWN' | 'OPTED_IN' | 'OPTED_OUT';
  consentSource: string;
  noteOrReason: string | null;
  createdAt: string;
}

export interface SafeImportJobDto {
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

export interface RecipientEligibilityDecision {
  contactId: string;
  eligible: boolean;
  code:
    | 'ELIGIBLE'
    | 'CONTACT_NOT_FOUND'
    | 'CONTACT_INACTIVE'
    | 'INVALID_PHONE_NUMBER'
    | 'OPTED_OUT'
    | 'CONSENT_REQUIRED';
  reason: string;
  phoneE164?: string;
  fullName?: string;
}

function serializeContact(record: ContactRecord): SafeContactDto {
  return {
    id: record.id,
    fullName: record.fullName,
    countryCode: record.countryCode,
    phoneNumber: record.phoneNumber,
    phoneE164: record.phoneE164,
    email: record.email,
    company: record.company,
    notes: record.notes,
    validationStatus: record.validationStatus,
    validationError: record.validationError,
    consentStatus: record.consentStatus,
    consentSource: record.consentSource,
    consentNote: record.consentNote,
    consentRecordedAt: record.consentRecordedAt ? record.consentRecordedAt.toISOString() : null,
    optOutAt: record.optOutAt ? record.optOutAt.toISOString() : null,
    optOutReason: record.optOutReason,
    isActive: record.isActive,
    archivedAt: record.archivedAt ? record.archivedAt.toISOString() : null,
    archivedBy: record.archivedBy ?? null,
    archivedByName: record.archivedByName ?? null,
    archiveReason: record.archiveReason ?? null,
    tags: record.tags,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function serializeTag(tag: ContactTagItem): SafeTagDto {
  return {
    id: tag.id,
    name: tag.name,
    ...(tag.contactCount !== undefined ? { contactCount: tag.contactCount } : {}),
    createdAt: tag.createdAt.toISOString(),
    updatedAt: tag.updatedAt.toISOString(),
  };
}

function serializeConsentEvent(event: ContactConsentEventRecord): SafeConsentEventDto {
  return {
    id: event.id,
    contactId: event.contactId,
    contactPhoneE164: event.contactPhoneE164,
    contactNameSnapshot: event.contactNameSnapshot,
    previousStatus: event.previousStatus,
    newStatus: event.newStatus,
    consentSource: event.consentSource,
    noteOrReason: event.noteOrReason,
    createdAt: event.createdAt.toISOString(),
  };
}

function serializeImportJob(job: ContactImportJobRecord): SafeImportJobDto {
  return {
    id: job.id,
    fileName: job.fileName,
    fileSizeBytes: job.fileSizeBytes,
    status: job.status,
    totalRows: job.totalRows,
    createdCount: job.createdCount,
    skippedDuplicateCount: job.skippedDuplicateCount,
    failedCount: job.failedCount,
    errorRows: job.errorRows,
    createdAt: job.createdAt.toISOString(),
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
  };
}

function isUniqueConstraintError(error: unknown, expectedConstraint?: string): boolean {
  const pgErr = error as { code?: string; constraint?: string };
  if (pgErr?.code !== '23505') return false;
  if (!expectedConstraint) return true;
  return pgErr.constraint === expectedConstraint;
}

export class ContactsService {
  constructor(private readonly repo: ContactsRepository = defaultContactsRepository) {}

  async listContacts(
    userId: string,
    query: ListContactsQuery,
  ): Promise<PaginatedResult<SafeContactDto> & { totalPages: number; stats: ContactStatsSummary }> {
    const result = await this.repo.listContacts({
      userId,
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      tagId: query.tagId,
      consentStatus: query.consentStatus,
      validationStatus: query.validationStatus,
    });

    return {
      items: result.items.map(serializeContact),
      totalCount: result.totalCount,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      stats: result.stats,
    };
  }

  async listArchivedContacts(
    userId: string,
    query: ListArchivedContactsQuery,
  ): Promise<{
    items: SafeContactDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    if (!this.repo.listArchivedContacts) {
      return {
        items: [],
        totalCount: 0,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: 1,
      };
    }
    const result = await this.repo.listArchivedContacts({
      userId,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
    return {
      items: result.items.map(serializeContact),
      totalCount: result.totalCount,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
    };
  }

  async getContactDetails(
    userId: string,
    contactId: string,
  ): Promise<{ contact: SafeContactDto; consentHistory: SafeConsentEventDto[] }> {
    const contact = await this.repo.getContactById(userId, contactId);
    if (!contact) {
      throw new NotFoundError('Contact not found.');
    }
    const events = await this.repo.listConsentHistory(userId, contactId);
    return {
      contact: serializeContact(contact),
      consentHistory: events.map(serializeConsentEvent),
    };
  }

  async createContact(
    userId: string,
    input: CreateContactBody,
    meta: RequestMetadata,
  ): Promise<SafeContactDto> {
    const normalizedPhone = normalizePhoneToE164(input.phoneNumber, input.defaultCountryCode);
    if (!normalizedPhone.valid) {
      throw new BadRequestError(normalizedPhone.error, [
        { field: 'phoneNumber', message: normalizedPhone.error },
      ]);
    }

    const tagIds = input.tagIds ?? [];
    if (tagIds.length > 0) {
      const allOwned = await this.repo.validateOwnedTagIds(userId, tagIds);
      if (!allOwned) {
        throw new BadRequestError('One or more selected tags do not belong to your account.');
      }
    }

    if (this.repo.findPhoneConflictsByUser) {
      const conflicts = await this.repo.findPhoneConflictsByUser(userId, [normalizedPhone.e164]);
      const match = conflicts.get(normalizedPhone.e164);
      if (match) {
        throw new ConflictError(
          match.archived
            ? `An archived contact with normalized phone number ${normalizedPhone.e164} already exists. Restore it from Archived Contacts to preserve consent history.`
            : `A contact with normalized phone number ${normalizedPhone.e164} already exists in your directory.`,
        );
      }
    } else {
      const existing = await this.repo.findExistingPhonesByUser(userId, [normalizedPhone.e164]);
      if (existing.has(normalizedPhone.e164)) {
        throw new ConflictError(
          `A contact with normalized phone number ${normalizedPhone.e164} already exists in your directory.`,
        );
      }
    }

    try {
      const created = await this.repo.createContact({
        userId,
        fullName: input.fullName,
        countryCode: normalizedPhone.countryCode,
        phoneNumber: normalizedPhone.nationalNumber,
        phoneE164: normalizedPhone.e164,
        email: input.email ?? null,
        company: input.company ?? null,
        notes: input.notes ?? null,
        tagIds,
        auditLog: {
          actorUserId: userId,
          targetUserId: userId,
          action: 'CONTACT_CREATED',
          entityType: 'CONTACT',
          entityId: null,
          metadata: {
            phoneE164: normalizedPhone.e164,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
      });
      return serializeContact(created);
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_contacts_user_phone_e164')) {
        throw new ConflictError(
          `A contact or archived record with normalized phone number ${normalizedPhone.e164} already exists. Restore the archived contact instead of recreating it.`,
        );
      }
      throw error;
    }
  }

  async updateContact(
    userId: string,
    contactId: string,
    input: UpdateContactBody,
    meta: RequestMetadata,
  ): Promise<SafeContactDto> {
    const existingContact = await this.repo.getContactById(userId, contactId);
    if (!existingContact) {
      throw new NotFoundError('Contact not found.');
    }

    const normalizedPhone = normalizePhoneToE164(input.phoneNumber, input.defaultCountryCode);
    if (!normalizedPhone.valid) {
      throw new BadRequestError(normalizedPhone.error, [
        { field: 'phoneNumber', message: normalizedPhone.error },
      ]);
    }

    if (input.tagIds && input.tagIds.length > 0) {
      const allOwned = await this.repo.validateOwnedTagIds(userId, input.tagIds);
      if (!allOwned) {
        throw new BadRequestError('One or more selected tags do not belong to your account.');
      }
    }

    if (normalizedPhone.e164 !== existingContact.phoneE164) {
      if (this.repo.findPhoneConflictsByUser) {
        const conflicts = await this.repo.findPhoneConflictsByUser(userId, [normalizedPhone.e164]);
        const match = conflicts.get(normalizedPhone.e164);
        if (match && match.id !== contactId) {
          throw new ConflictError(
            match.archived
              ? `An archived contact already uses normalized phone number ${normalizedPhone.e164}. Restore or manage the archived record instead.`
              : `Another contact already uses normalized phone number ${normalizedPhone.e164}.`,
          );
        }
      } else {
        const duplicates = await this.repo.findExistingPhonesByUser(userId, [normalizedPhone.e164]);
        if (duplicates.has(normalizedPhone.e164)) {
          throw new ConflictError(
            `Another contact already uses normalized phone number ${normalizedPhone.e164}.`,
          );
        }
      }
    }

    try {
      const updated = await this.repo.updateContact({
        userId,
        contactId,
        fullName: input.fullName,
        countryCode: normalizedPhone.countryCode,
        phoneNumber: normalizedPhone.nationalNumber,
        phoneE164: normalizedPhone.e164,
        email: input.email !== undefined ? input.email : existingContact.email,
        company: input.company !== undefined ? input.company : existingContact.company,
        notes: input.notes !== undefined ? input.notes : existingContact.notes,
        tagIds: input.tagIds,
        auditLog: {
          actorUserId: userId,
          targetUserId: userId,
          action: 'CONTACT_UPDATED',
          entityType: 'CONTACT',
          entityId: contactId,
          metadata: {
            phoneE164: normalizedPhone.e164,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
      });

      if (!updated) {
        throw new NotFoundError('Contact not found.');
      }
      return serializeContact(updated);
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_contacts_user_phone_e164')) {
        throw new ConflictError(
          `Another contact already uses normalized phone number ${normalizedPhone.e164}.`,
        );
      }
      throw error;
    }
  }

  async archiveContact(
    userId: string,
    contactId: string,
    input: ArchiveContactBody,
    meta: RequestMetadata,
  ): Promise<{ archived: true; contactId: string; contact: SafeContactDto }> {
    const existing = await this.repo.getContactById(userId, contactId);
    if (!existing) {
      throw new NotFoundError('Contact not found or already archived.');
    }

    const reason = input.reason ?? null;
    const archived = await this.repo.archiveContact(userId, contactId, reason, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'CONTACT_ARCHIVED',
      entityType: 'CONTACT',
      entityId: contactId,
      metadata: {
        phoneE164: existing.phoneE164,
        reason,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (!archived) {
      throw new NotFoundError('Contact not found or already archived.');
    }

    return { archived: true, contactId, contact: serializeContact(archived) };
  }

  async restoreContact(
    userId: string,
    contactId: string,
    meta: RequestMetadata,
  ): Promise<{ restored: true; contactId: string; contact: SafeContactDto }> {
    if (!this.repo.restoreContact) {
      throw new NotFoundError('Archived contact not found.');
    }

    const restored = await this.repo.restoreContact(userId, contactId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'CONTACT_RESTORED',
      entityType: 'CONTACT',
      entityId: contactId,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (!restored) {
      throw new NotFoundError('Archived contact not found.');
    }

    return { restored: true, contactId, contact: serializeContact(restored) };
  }

  async recordOptInConsent(
    userId: string,
    contactId: string,
    input: OptInConsentBody,
    meta: RequestMetadata,
  ): Promise<SafeContactDto> {
    const updated = await this.repo.updateContactConsent({
      userId,
      contactId,
      newStatus: 'OPTED_IN',
      consentSource: input.consentSource,
      noteOrReason: input.consentNote ?? null,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'CONTACT_OPTED_IN',
        entityType: 'CONTACT',
        entityId: contactId,
        metadata: {
          consentSource: input.consentSource,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    if (!updated) {
      throw new NotFoundError('Contact not found.');
    }
    return serializeContact(updated);
  }

  async recordOptOutConsent(
    userId: string,
    contactId: string,
    input: OptOutConsentBody,
    meta: RequestMetadata,
  ): Promise<SafeContactDto> {
    const updated = await this.repo.updateContactConsent({
      userId,
      contactId,
      newStatus: 'OPTED_OUT',
      consentSource: input.consentSource,
      noteOrReason: input.optOutReason ?? null,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'CONTACT_OPTED_OUT',
        entityType: 'CONTACT',
        entityId: contactId,
        metadata: {
          consentSource: input.consentSource,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    if (!updated) {
      throw new NotFoundError('Contact not found.');
    }
    return serializeContact(updated);
  }

  async getConsentHistory(userId: string, contactId: string): Promise<SafeConsentEventDto[]> {
    const [contact, events] = await Promise.all([
      this.repo.getContactById(userId, contactId),
      this.repo.listConsentHistory(userId, contactId),
    ]);

    if (!contact && events.length === 0) {
      throw new NotFoundError('Contact not found.');
    }

    return events.map(serializeConsentEvent);
  }

  async listUserConsentEvents(
    userId: string,
    query: ListConsentEventsQuery,
  ): Promise<SafeConsentEventDto[]> {
    const events = await this.repo.listUserConsentEvents({
      userId,
      contactId: query.contactId,
      phoneE164: query.phoneE164,
      limit: query.limit,
    });
    return events.map(serializeConsentEvent);
  }

  async listTags(userId: string): Promise<SafeTagDto[]> {
    const tags = await this.repo.listTags(userId);
    return tags.map(serializeTag);
  }

  async createTag(userId: string, name: string, meta: RequestMetadata): Promise<SafeTagDto> {
    try {
      const created = await this.repo.createTag(userId, name, {
        actorUserId: userId,
        targetUserId: userId,
        action: 'CONTACT_TAG_CREATED',
        entityType: 'CONTACT_TAG',
        entityId: null,
        metadata: { name: name.trim() },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      return serializeTag(created);
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_contact_tags_user_normalized')) {
        throw new ConflictError(`Tag "${name.trim()}" already exists.`);
      }
      throw error;
    }
  }

  async renameTag(
    userId: string,
    tagId: string,
    newName: string,
    meta: RequestMetadata,
  ): Promise<SafeTagDto> {
    try {
      const updated = await this.repo.renameTag(userId, tagId, newName, {
        actorUserId: userId,
        targetUserId: userId,
        action: 'CONTACT_TAG_RENAMED',
        entityType: 'CONTACT_TAG',
        entityId: tagId,
        metadata: { name: newName.trim() },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      if (!updated) {
        throw new NotFoundError('Tag not found.');
      }
      return serializeTag(updated);
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_contact_tags_user_normalized')) {
        throw new ConflictError(`Tag "${newName.trim()}" already exists.`);
      }
      throw error;
    }
  }

  async deleteTag(
    userId: string,
    tagId: string,
    meta: RequestMetadata,
  ): Promise<{ deleted: true; tagId: string }> {
    const deleted = await this.repo.deleteTag(userId, tagId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'CONTACT_TAG_DELETED',
      entityType: 'CONTACT_TAG',
      entityId: tagId,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    if (!deleted) {
      throw new NotFoundError('Tag not found.');
    }
    return { deleted: true, tagId };
  }

  async assignTags(
    userId: string,
    contactId: string,
    input: AssignContactTagsBody,
    meta: RequestMetadata,
  ): Promise<SafeContactDto> {
    const validTags = await this.repo.validateOwnedTagIds(userId, input.tagIds);
    if (!validTags) {
      throw new BadRequestError('One or more selected tags do not belong to your account.');
    }

    const updated = await this.repo.assignTagsToContact(userId, contactId, input.tagIds, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'CONTACT_TAGS_ASSIGNED',
      entityType: 'CONTACT',
      entityId: contactId,
      metadata: { tagCount: input.tagIds.length },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (!updated) {
      throw new NotFoundError('Contact not found.');
    }
    return serializeContact(updated);
  }

  async removeTag(
    userId: string,
    contactId: string,
    tagId: string,
    meta: RequestMetadata,
  ): Promise<SafeContactDto> {
    const updated = await this.repo.removeTagFromContact(userId, contactId, tagId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'CONTACT_TAG_REMOVED',
      entityType: 'CONTACT',
      entityId: contactId,
      metadata: { tagId },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (!updated) {
      throw new NotFoundError('Contact not found.');
    }
    return serializeContact(updated);
  }

  async importCsvContacts(
    userId: string,
    input: ImportContactsBody,
    meta: RequestMetadata,
  ): Promise<SafeImportJobDto> {
    let parsedDoc: ReturnType<typeof parseCsvContentStrict>;
    try {
      parsedDoc = parseCsvContentStrict(input.csvContent);
    } catch (error) {
      throw new BadRequestError(
        error instanceof Error ? error.message : 'Unable to parse CSV file.',
      );
    }

    const headerIndexMap = new Map<string, number>();
    parsedDoc.headers.forEach((h, index) => {
      if (!headerIndexMap.has(h)) {
        headerIndexMap.set(h, index);
      }
    });

    const map = input.columnMapping;
    const nameColIdx = headerIndexMap.get(map.fullNameColumn);
    const phoneColIdx = headerIndexMap.get(map.phoneColumn);
    if (nameColIdx === undefined || phoneColIdx === undefined) {
      throw new BadRequestError('Mapped Name or Phone column does not exist in CSV headers.');
    }

    const getColumnIndex = (col?: string) => (col ? headerIndexMap.get(col) : undefined);
    const emailColIdx = getColumnIndex(map.emailColumn);
    const companyColIdx = getColumnIndex(map.companyColumn);
    const notesColIdx = getColumnIndex(map.notesColumn);
    const tagsColIdx = getColumnIndex(map.tagsColumn);

    const errorRows: CsvImportRowError[] = [];
    const candidateRows: PersistImportBatchRow[] = [];
    const seenPhonesInCsv = new Set<string>();
    let skippedInCsvDuplicates = 0;

    parsedDoc.rows.forEach((cells, idx) => {
      const rowNumber = idx + 2; // 1-indexed including header row
      const rawName = (cells[nameColIdx] ?? '').trim();
      const rawPhone = (cells[phoneColIdx] ?? '').trim();

      if (!rawName || rawName.length < 2 || rawName.length > 150) {
        errorRows.push({
          rowNumber,
          rawName,
          rawPhone,
          reason: 'Contact name must be between 2 and 150 characters.',
        });
        return;
      }

      if (hasDangerousCsvFormula(rawName)) {
        errorRows.push({
          rowNumber,
          rawName: '[UNSAFE_FORMULA_BLOCKED]',
          rawPhone,
          reason: 'Contact name contains blocked spreadsheet formula characters.',
        });
        return;
      }

      if (hasDangerousCsvFormula(rawPhone)) {
        errorRows.push({
          rowNumber,
          rawName,
          rawPhone: '[UNSAFE_FORMULA_BLOCKED]',
          reason: 'Phone number contains blocked formula characters.',
        });
        return;
      }

      const phoneResult = normalizePhoneToE164(rawPhone, map.defaultCountryCode);
      if (!phoneResult.valid) {
        errorRows.push({
          rowNumber,
          rawName,
          rawPhone,
          reason: phoneResult.error,
        });
        return;
      }

      const rawEmail = emailColIdx !== undefined ? (cells[emailColIdx] ?? '').trim() : '';
      let email: string | null = null;
      if (rawEmail.length > 0) {
        const emailCheck = z.string().max(254).email().safeParse(rawEmail.toLowerCase());
        if (!emailCheck.success || hasDangerousCsvFormula(rawEmail)) {
          errorRows.push({
            rowNumber,
            rawName,
            rawPhone,
            reason: 'Invalid or unsafe email address format.',
          });
          return;
        }
        email = emailCheck.data;
      }

      const rawCompany = companyColIdx !== undefined ? (cells[companyColIdx] ?? '').trim() : '';
      if (rawCompany && (rawCompany.length > 150 || hasDangerousCsvFormula(rawCompany))) {
        errorRows.push({
          rowNumber,
          rawName,
          rawPhone,
          reason: 'Company contains blocked formula syntax or exceeds 150 characters.',
        });
        return;
      }

      const rawNotes = notesColIdx !== undefined ? (cells[notesColIdx] ?? '').trim() : '';
      if (rawNotes && (rawNotes.length > 2000 || hasDangerousCsvFormula(rawNotes))) {
        errorRows.push({
          rowNumber,
          rawName,
          rawPhone,
          reason: 'Notes contain blocked formula syntax or exceed 2000 characters.',
        });
        return;
      }

      const rawTags = tagsColIdx !== undefined ? (cells[tagsColIdx] ?? '').trim() : '';
      const parsedTags = rawTags
        ? rawTags
            .split(/[;|,]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [];
      if (parsedTags.some((tag) => tag.length > 60 || hasDangerousCsvFormula(tag))) {
        errorRows.push({
          rowNumber,
          rawName,
          rawPhone,
          reason: 'One or more tags contain blocked formula syntax or exceed 60 characters.',
        });
        return;
      }

      if (seenPhonesInCsv.has(phoneResult.e164)) {
        skippedInCsvDuplicates++;
        return;
      }
      seenPhonesInCsv.add(phoneResult.e164);

      candidateRows.push({
        fullName: rawName,
        countryCode: phoneResult.countryCode,
        phoneNumber: phoneResult.nationalNumber,
        phoneE164: phoneResult.e164,
        email,
        company: rawCompany || null,
        notes: rawNotes || null,
        tagNames: Array.from(new Set(parsedTags)).slice(0, 10),
      });
    });

    let rowsToCreate = candidateRows;
    if (candidateRows.length > 0 && this.repo.findPhoneConflictsByUser) {
      const conflicts = await this.repo.findPhoneConflictsByUser(
        userId,
        candidateRows.map((r) => r.phoneE164),
      );
      const filteredRows: PersistImportBatchRow[] = [];
      for (const row of candidateRows) {
        const conflict = conflicts.get(row.phoneE164);
        if (conflict?.archived) {
          errorRows.push({
            rowNumber: 0,
            rawName: row.fullName,
            rawPhone: row.phoneE164,
            reason: `Archived contact exists for ${row.phoneE164} — restore it from Archived Contacts to preserve consent history.`,
          });
        } else {
          filteredRows.push(row);
        }
      }
      rowsToCreate = filteredRows;
    }

    const job = await this.repo.persistImportBatch({
      userId,
      fileName: input.fileName,
      fileSizeBytes: input.fileSizeBytes,
      totalRows: parsedDoc.rows.length,
      rowsToCreate,
      skippedDuplicateCount: skippedInCsvDuplicates,
      errorRows,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'CONTACT_CSV_IMPORTED',
        entityType: 'CONTACT_IMPORT_JOB',
        entityId: null,
        metadata: {
          fileName: input.fileName,
          totalRows: parsedDoc.rows.length,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    return serializeImportJob(job);
  }

  async getImportJob(userId: string, jobId: string): Promise<SafeImportJobDto> {
    const job = await this.repo.getImportJobById(userId, jobId);
    if (!job) {
      throw new NotFoundError('Import job not found.');
    }
    return serializeImportJob(job);
  }

  async buildImportErrorCsvReport(
    userId: string,
    jobId: string,
  ): Promise<{ fileName: string; csvText: string }> {
    const job = await this.repo.getImportJobById(userId, jobId);
    if (!job) {
      throw new NotFoundError('Import job not found.');
    }

    const csvText = buildCsvDocument(
      ['Row Number', 'Raw Name', 'Raw Phone', 'Error Reason'],
      job.errorRows.map((err) => [err.rowNumber, err.rawName, err.rawPhone, err.reason]),
    );

    const safeBaseName = job.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.csv$/i, '');
    return {
      fileName: `${safeBaseName || 'contacts'}-import-errors.csv`,
      csvText,
    };
  }

  /**
   * Reusable multi-tenant recipient eligibility validator designed for Prompt 08+ scheduling.
   * Enforces ownership, active status, valid E.164 normalization, and WhatsApp consent policy.
   */
  async validateRecipientsForScheduling(
    userId: string,
    contactIds: string[],
    options: { requireExplicitOptIn?: boolean } = {},
  ): Promise<{
    eligibleContacts: RecipientEligibilityDecision[];
    ineligibleContacts: RecipientEligibilityDecision[];
    allEligible: boolean;
  }> {
    const requireExplicitOptIn = options.requireExplicitOptIn ?? true;
    const uniqueIds = Array.from(new Set(contactIds));
    const ownedContacts = await this.repo.getContactsByIds(userId, uniqueIds);
    const byId = new Map(ownedContacts.map((c) => [c.id, c]));

    const eligibleContacts: RecipientEligibilityDecision[] = [];
    const ineligibleContacts: RecipientEligibilityDecision[] = [];

    for (const contactId of uniqueIds) {
      const contact = byId.get(contactId);
      if (!contact) {
        ineligibleContacts.push({
          contactId,
          eligible: false,
          code: 'CONTACT_NOT_FOUND',
          reason: 'Contact does not exist or does not belong to your account.',
        });
        continue;
      }

      if (!contact.isActive) {
        ineligibleContacts.push({
          contactId,
          eligible: false,
          code: 'CONTACT_INACTIVE',
          reason: 'Contact is marked inactive.',
        });
        continue;
      }

      if (contact.validationStatus !== 'VALID' || !normalizePhoneToE164(contact.phoneE164).valid) {
        ineligibleContacts.push({
          contactId,
          eligible: false,
          code: 'INVALID_PHONE_NUMBER',
          reason: contact.validationError ?? 'Contact does not have a valid E.164 phone number.',
        });
        continue;
      }

      if (contact.consentStatus === 'OPTED_OUT') {
        ineligibleContacts.push({
          contactId,
          eligible: false,
          code: 'OPTED_OUT',
          reason: 'Contact has explicitly opted out of WhatsApp messaging.',
        });
        continue;
      }

      if (requireExplicitOptIn && contact.consentStatus !== 'OPTED_IN') {
        ineligibleContacts.push({
          contactId,
          eligible: false,
          code: 'CONSENT_REQUIRED',
          reason:
            'WhatsApp opt-in consent is UNKNOWN. Record explicit opt-in consent before scheduling messaging.',
        });
        continue;
      }

      eligibleContacts.push({
        contactId,
        eligible: true,
        code: 'ELIGIBLE',
        reason: 'Contact is eligible for WhatsApp scheduling.',
        phoneE164: contact.phoneE164,
        fullName: contact.fullName,
      });
    }

    return {
      eligibleContacts,
      ineligibleContacts,
      allEligible: ineligibleContacts.length === 0,
    };
  }
}

export const defaultContactsService = new ContactsService();
