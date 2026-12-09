import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type {
  BrevoEmailSender,
  TransactionalEmailDeliveryResult,
} from '../src/integrations/brevo/brevoClient';
import type {
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  OtpVerificationConsumeOutcome,
  SessionWithUserRecord,
  UserSessionRecord,
} from '../src/repositories/auth.repository';
import type { PaginatedResult } from '../src/repositories/base.repository';
import type {
  ContactConsentEventRecord,
  ContactImportJobRecord,
  ContactRecord,
  ContactsRepository,
  ContactStatsSummary,
  ContactTagItem,
  CreateContactRepoInput,
  ListContactsParams,
  PersistImportBatchInput,
  UpdateConsentRepoInput,
  UpdateContactRepoInput,
} from '../src/repositories/contacts.repository';
import { AuthService } from '../src/services/auth.service';
import { ContactsService } from '../src/services/contacts.service';
import { ACCOUNT_STATUSES, type AccountStatus } from '../src/types/accountStatus';
import { hashPassword } from '../src/utils/crypto';
import { MAX_CSV_IMPORT_ROWS, neutralizeCsvCellForExport } from '../src/utils/csv';

class InMemoryContactsPlatformStore implements AuthRepository, ContactsRepository {
  public users: AuthUserRecord[] = [];
  public sessions: UserSessionRecord[] = [];
  public contacts: Array<ContactRecord & { archivedAt?: Date | null }> = [];
  public tags: Array<ContactTagItem & { userId: string; normalizedName: string }> = [];
  public assignments: Array<{ userId: string; contactId: string; tagId: string }> = [];
  public consentEvents: ContactConsentEventRecord[] = [];
  public importJobs: ContactImportJobRecord[] = [];
  public auditLogs: AuditLogInput[] = [];
  public emailLogs: EmailDeliveryLogInput[] = [];

  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return (
      this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && !u.deletedAt) ?? null
    );
  }

  async findActiveUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.id === userId && !u.deletedAt) ?? null;
  }

  async createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    fullName: string;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    const user: AuthUserRecord = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      fullName: params.fullName,
      role: 'USER',
      accountStatus: ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
      emailVerified: false,
      emailVerifiedAt: null,
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    };
    this.users.push(user);
    return { user, verificationId: crypto.randomUUID() };
  }

  async getLatestEmailVerification() {
    return null;
  }
  async countRecentEmailVerifications() {
    return 0;
  }
  async issueEmailVerificationOtp() {
    return crypto.randomUUID();
  }
  async invalidateEmailVerificationById() {}
  async verifyEmailOtpAndTransitionToPendingApproval(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }

  async createSession(params: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
  }): Promise<UserSessionRecord> {
    const session: UserSessionRecord = {
      id: params.id ?? crypto.randomUUID(),
      userId: params.userId,
      tokenHash: params.tokenHash,
      csrfTokenHash: params.csrfTokenHash,
      idleExpiresAt: params.idleExpiresAt,
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastSeenAt: new Date(),
    };
    this.sessions.push(session);
    return session;
  }

  async findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null> {
    const session = this.sessions.find(
      (s) =>
        s.tokenHash === tokenHash &&
        !s.revokedAt &&
        s.expiresAt.getTime() > Date.now() &&
        s.idleExpiresAt.getTime() > Date.now(),
    );
    if (!session) return null;
    const user = await this.findActiveUserById(session.userId);
    if (!user) return null;
    return { session, user };
  }

  async touchSessionIdleExpiry(sessionId: string, newIdleExpiresAt: Date): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (session) session.idleExpiresAt = newIdleExpiresAt;
  }

  async revokeSessionById(sessionId: string, actorUserId: string): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId && s.userId === actorUserId);
    if (session) session.revokedAt = new Date();
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    for (const s of this.sessions) {
      if (s.userId === userId && !s.revokedAt) s.revokedAt = new Date();
    }
  }

  async getLatestPasswordResetOtp() {
    return null;
  }
  async countRecentPasswordResetOtps() {
    return 0;
  }
  async issuePasswordResetOtp() {
    return crypto.randomUUID();
  }
  async invalidatePasswordResetById() {}
  async verifyPasswordResetOtpAndChangePassword(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }
  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    this.emailLogs.push(input);
  }
  async recordAuditLog(input: AuditLogInput): Promise<void> {
    this.auditLogs.push(input);
  }

  private hydrateTags(userId: string, contactId: string): Array<{ id: string; name: string }> {
    const tagIds = this.assignments
      .filter((a) => a.userId === userId && a.contactId === contactId)
      .map((a) => a.tagId);
    return this.tags
      .filter((t) => t.userId === userId && tagIds.includes(t.id))
      .map((t) => ({ id: t.id, name: t.name }));
  }

  async listContacts(
    params: ListContactsParams,
  ): Promise<PaginatedResult<ContactRecord> & { totalPages: number; stats: ContactStatsSummary }> {
    const owned = this.contacts
      .filter((c) => c.userId === params.userId && c.isActive && !c.archivedAt)
      .map((c) => ({ ...c, tags: this.hydrateTags(params.userId, c.id) }));

    const stats: ContactStatsSummary = {
      totalContacts: owned.length,
      validContacts: owned.filter((c) => c.validationStatus === 'VALID').length,
      invalidContacts: owned.filter((c) => c.validationStatus === 'INVALID').length,
      optedInContacts: owned.filter((c) => c.consentStatus === 'OPTED_IN').length,
      optedOutContacts: owned.filter((c) => c.consentStatus === 'OPTED_OUT').length,
      unknownConsentContacts: owned.filter((c) => c.consentStatus === 'UNKNOWN').length,
    };

    const filtered = owned
      .filter((c) => {
        if (params.search?.trim()) {
          const q = params.search.trim().toLowerCase();
          const match =
            c.fullName.toLowerCase().includes(q) ||
            c.phoneE164.toLowerCase().includes(q) ||
            (c.email ?? '').toLowerCase().includes(q) ||
            (c.company ?? '').toLowerCase().includes(q);
          if (!match) return false;
        }
        if (
          params.consentStatus &&
          params.consentStatus !== 'ALL' &&
          c.consentStatus !== params.consentStatus
        ) {
          return false;
        }
        if (
          params.validationStatus &&
          params.validationStatus !== 'ALL' &&
          c.validationStatus !== params.validationStatus
        ) {
          return false;
        }
        if (params.tagId && !c.tags.some((t) => t.id === params.tagId)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const offset = (params.page - 1) * params.pageSize;

    return {
      items: filtered.slice(offset, offset + params.pageSize),
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
      stats,
    };
  }

  async getContactById(userId: string, contactId: string): Promise<ContactRecord | null> {
    const found = this.contacts.find(
      (c) => c.id === contactId && c.userId === userId && c.isActive && !c.archivedAt,
    );
    if (!found) return null;
    return { ...found, tags: this.hydrateTags(userId, found.id) };
  }

  async getContactsByIds(userId: string, contactIds: string[]): Promise<ContactRecord[]> {
    return this.contacts
      .filter(
        (c) => c.userId === userId && c.isActive && !c.archivedAt && contactIds.includes(c.id),
      )
      .map((c) => ({ ...c, tags: this.hydrateTags(userId, c.id) }));
  }

  async findExistingPhonesByUser(userId: string, phonesE164: string[]): Promise<Set<string>> {
    const targetSet = new Set(phonesE164);
    return new Set(
      this.contacts
        .filter((c) => c.userId === userId && targetSet.has(c.phoneE164))
        .map((c) => c.phoneE164),
    );
  }

  async findPhoneConflictsByUser(
    userId: string,
    phonesE164: string[],
  ): Promise<Map<string, { id: string; archived: boolean }>> {
    const targetSet = new Set(phonesE164);
    const conflicts = new Map<string, { id: string; archived: boolean }>();
    for (const c of this.contacts) {
      if (c.userId === userId && targetSet.has(c.phoneE164)) {
        conflicts.set(c.phoneE164, {
          id: c.id,
          archived: !c.isActive || Boolean(c.archivedAt),
        });
      }
    }
    return conflicts;
  }

  async listArchivedContacts(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<ContactRecord> & { totalPages: number }> {
    const filtered = this.contacts
      .filter((c) => c.userId === params.userId && (!c.isActive || Boolean(c.archivedAt)))
      .filter((c) => {
        if (!params.search?.trim()) return true;
        const q = params.search.trim().toLowerCase();
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.phoneE164.toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q) ||
          (c.company ?? '').toLowerCase().includes(q)
        );
      })
      .map((c) => ({ ...c, tags: this.hydrateTags(params.userId, c.id) }));
    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const offset = (params.page - 1) * params.pageSize;
    return {
      items: filtered.slice(offset, offset + params.pageSize),
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
    };
  }

  async validateOwnedTagIds(userId: string, tagIds: string[]): Promise<boolean> {
    const unique = Array.from(new Set(tagIds));
    const ownedSet = new Set(this.tags.filter((t) => t.userId === userId).map((t) => t.id));
    return unique.every((id) => ownedSet.has(id));
  }

  async createContact(input: CreateContactRepoInput): Promise<ContactRecord> {
    if (
      this.contacts.some(
        (c) =>
          c.userId === input.userId &&
          c.phoneE164 === input.phoneE164 &&
          c.isActive &&
          !c.archivedAt,
      )
    ) {
      throw Object.assign(new Error('Duplicate'), {
        code: '23505',
        constraint: 'uq_contacts_user_phone_e164',
      });
    }
    const now = new Date();
    const record: ContactRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      fullName: input.fullName,
      countryCode: input.countryCode,
      phoneNumber: input.phoneNumber,
      phoneE164: input.phoneE164,
      email: input.email,
      company: input.company,
      notes: input.notes,
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'UNKNOWN',
      consentSource: null,
      consentNote: null,
      consentRecordedAt: null,
      optOutAt: null,
      optOutReason: null,
      isActive: true,
      tags: [],
      createdAt: now,
      updatedAt: now,
    };
    this.contacts.push(record);
    for (const tagId of Array.from(new Set(input.tagIds))) {
      this.assignments.push({ userId: input.userId, contactId: record.id, tagId });
    }
    this.consentEvents.unshift({
      id: crypto.randomUUID(),
      userId: input.userId,
      contactId: record.id,
      contactPhoneE164: record.phoneE164,
      contactNameSnapshot: record.fullName,
      previousStatus: null,
      newStatus: 'UNKNOWN',
      consentSource: 'Manual Creation',
      noteOrReason: 'Initial contact record created without automatic opt-in',
      recordedByUserId: input.userId,
      createdAt: now,
    });
    await this.recordAuditLog({ ...input.auditLog, entityId: record.id });
    return { ...record, tags: this.hydrateTags(input.userId, record.id) };
  }

  async updateContact(input: UpdateContactRepoInput): Promise<ContactRecord | null> {
    const contact = this.contacts.find(
      (c) => c.id === input.contactId && c.userId === input.userId && c.isActive && !c.archivedAt,
    );
    if (!contact) return null;

    if (
      this.contacts.some(
        (c) =>
          c.userId === input.userId && c.id !== input.contactId && c.phoneE164 === input.phoneE164,
      )
    ) {
      throw Object.assign(new Error('Duplicate'), {
        code: '23505',
        constraint: 'uq_contacts_user_phone_e164',
      });
    }

    contact.fullName = input.fullName;
    contact.countryCode = input.countryCode;
    contact.phoneNumber = input.phoneNumber;
    contact.phoneE164 = input.phoneE164;
    contact.email = input.email;
    contact.company = input.company;
    contact.notes = input.notes;
    contact.validationStatus = 'VALID';
    contact.validationError = null;
    contact.updatedAt = new Date();

    if (input.tagIds !== undefined) {
      this.assignments = this.assignments.filter(
        (a) => !(a.userId === input.userId && a.contactId === input.contactId),
      );
      for (const tagId of Array.from(new Set(input.tagIds))) {
        this.assignments.push({ userId: input.userId, contactId: input.contactId, tagId });
      }
    }

    await this.recordAuditLog(input.auditLog);
    return { ...contact, tags: this.hydrateTags(input.userId, contact.id) };
  }

  async archiveContact(
    userId: string,
    contactId: string,
    reason: string | null,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    const target = this.contacts.find(
      (c) => c.id === contactId && c.userId === userId && c.isActive && !c.archivedAt,
    );
    if (!target) return null;
    target.isActive = false;
    target.archivedAt = new Date();
    target.archivedBy = userId;
    target.archiveReason = reason ?? 'Archived from active directory by workspace owner';
    target.updatedAt = new Date();
    // Archiving never deletes permanent contact, tag assignments, or consent history records
    await this.recordAuditLog(auditLog);
    return { ...target, tags: this.hydrateTags(userId, contactId) };
  }

  async restoreContact(
    userId: string,
    contactId: string,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    const target = this.contacts.find(
      (c) => c.id === contactId && c.userId === userId && (!c.isActive || Boolean(c.archivedAt)),
    );
    if (!target) return null;
    target.isActive = true;
    target.archivedAt = null;
    target.archivedBy = null;
    target.archiveReason = null;
    target.updatedAt = new Date();
    await this.recordAuditLog(auditLog);
    return { ...target, tags: this.hydrateTags(userId, contactId) };
  }

  async updateContactConsent(input: UpdateConsentRepoInput): Promise<ContactRecord | null> {
    const contact = this.contacts.find(
      (c) => c.id === input.contactId && c.userId === input.userId && c.isActive && !c.archivedAt,
    );
    if (!contact) return null;

    const prev = contact.consentStatus;
    const now = new Date();
    contact.consentStatus = input.newStatus;
    contact.consentSource = input.consentSource;
    if (input.newStatus === 'OPTED_IN') {
      contact.consentNote = input.noteOrReason;
      contact.consentRecordedAt = now;
      contact.optOutAt = null;
      contact.optOutReason = null;
    } else {
      contact.optOutAt = now;
      contact.optOutReason = input.noteOrReason;
    }
    contact.updatedAt = now;

    this.consentEvents.unshift({
      id: crypto.randomUUID(),
      userId: input.userId,
      contactId: contact.id,
      contactPhoneE164: contact.phoneE164,
      contactNameSnapshot: contact.fullName,
      previousStatus: prev,
      newStatus: input.newStatus,
      consentSource: input.consentSource,
      noteOrReason: input.noteOrReason,
      recordedByUserId: input.userId,
      createdAt: now,
    });

    await this.recordAuditLog(input.auditLog);
    return { ...contact, tags: this.hydrateTags(input.userId, contact.id) };
  }

  async listConsentHistory(
    userId: string,
    contactId: string,
  ): Promise<ContactConsentEventRecord[]> {
    return this.consentEvents.filter((e) => e.userId === userId && e.contactId === contactId);
  }

  async listUserConsentEvents(params: {
    userId: string;
    contactId?: string;
    phoneE164?: string;
    limit?: number;
  }): Promise<ContactConsentEventRecord[]> {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    return this.consentEvents
      .filter((e) => {
        if (e.userId !== params.userId) return false;
        if (params.contactId && e.contactId !== params.contactId) return false;
        if (params.phoneE164 && e.contactPhoneE164 !== params.phoneE164) return false;
        return true;
      })
      .slice(0, limit);
  }

  async listTags(userId: string): Promise<ContactTagItem[]> {
    return this.tags
      .filter((t) => t.userId === userId)
      .map((t) => ({
        id: t.id,
        name: t.name,
        contactCount: this.assignments.filter((a) => a.userId === userId && a.tagId === t.id)
          .length,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }));
  }

  async createTag(userId: string, name: string, auditLog: AuditLogInput): Promise<ContactTagItem> {
    const normalizedName = name.trim().toLowerCase();
    if (this.tags.some((t) => t.userId === userId && t.normalizedName === normalizedName)) {
      throw Object.assign(new Error('Duplicate tag'), {
        code: '23505',
        constraint: 'uq_contact_tags_user_normalized',
      });
    }
    const now = new Date();
    const tag = {
      id: crypto.randomUUID(),
      userId,
      name: name.trim(),
      normalizedName,
      createdAt: now,
      updatedAt: now,
    };
    this.tags.push(tag);
    await this.recordAuditLog({ ...auditLog, entityId: tag.id });
    return { id: tag.id, name: tag.name, contactCount: 0, createdAt: now, updatedAt: now };
  }

  async renameTag(
    userId: string,
    tagId: string,
    newName: string,
    auditLog: AuditLogInput,
  ): Promise<ContactTagItem | null> {
    const tag = this.tags.find((t) => t.id === tagId && t.userId === userId);
    if (!tag) return null;
    const normalized = newName.trim().toLowerCase();
    if (
      this.tags.some(
        (t) => t.userId === userId && t.id !== tagId && t.normalizedName === normalized,
      )
    ) {
      throw Object.assign(new Error('Duplicate tag'), {
        code: '23505',
        constraint: 'uq_contact_tags_user_normalized',
      });
    }
    tag.name = newName.trim();
    tag.normalizedName = normalized;
    tag.updatedAt = new Date();
    await this.recordAuditLog(auditLog);
    return { id: tag.id, name: tag.name, createdAt: tag.createdAt, updatedAt: tag.updatedAt };
  }

  async deleteTag(userId: string, tagId: string, auditLog: AuditLogInput): Promise<boolean> {
    const idx = this.tags.findIndex((t) => t.id === tagId && t.userId === userId);
    if (idx === -1) return false;
    this.tags.splice(idx, 1);
    this.assignments = this.assignments.filter((a) => !(a.userId === userId && a.tagId === tagId));
    await this.recordAuditLog(auditLog);
    return true;
  }

  async assignTagsToContact(
    userId: string,
    contactId: string,
    tagIds: string[],
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    const contact = this.contacts.find((c) => c.id === contactId && c.userId === userId);
    if (!contact) return null;
    for (const tagId of Array.from(new Set(tagIds))) {
      if (
        !this.assignments.some(
          (a) => a.userId === userId && a.contactId === contactId && a.tagId === tagId,
        )
      ) {
        this.assignments.push({ userId, contactId, tagId });
      }
    }
    await this.recordAuditLog(auditLog);
    return { ...contact, tags: this.hydrateTags(userId, contactId) };
  }

  async removeTagFromContact(
    userId: string,
    contactId: string,
    tagId: string,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    const contact = this.contacts.find((c) => c.id === contactId && c.userId === userId);
    if (!contact) return null;
    this.assignments = this.assignments.filter(
      (a) => !(a.userId === userId && a.contactId === contactId && a.tagId === tagId),
    );
    await this.recordAuditLog(auditLog);
    return { ...contact, tags: this.hydrateTags(userId, contactId) };
  }

  async persistImportBatch(input: PersistImportBatchInput): Promise<ContactImportJobRecord> {
    let createdCount = 0;
    let dbDuplicates = 0;
    const now = new Date();

    for (const row of input.rowsToCreate) {
      if (this.contacts.some((c) => c.userId === input.userId && c.phoneE164 === row.phoneE164)) {
        dbDuplicates++;
        continue;
      }

      const contactId = crypto.randomUUID();
      const contact: ContactRecord = {
        id: contactId,
        userId: input.userId,
        fullName: row.fullName,
        countryCode: row.countryCode,
        phoneNumber: row.phoneNumber,
        phoneE164: row.phoneE164,
        email: row.email,
        company: row.company,
        notes: row.notes,
        validationStatus: 'VALID',
        validationError: null,
        consentStatus: 'UNKNOWN',
        consentSource: null,
        consentNote: null,
        consentRecordedAt: null,
        optOutAt: null,
        optOutReason: null,
        isActive: true,
        tags: [],
        createdAt: now,
        updatedAt: now,
      };
      this.contacts.push(contact);
      createdCount++;

      this.consentEvents.unshift({
        id: crypto.randomUUID(),
        userId: input.userId,
        contactId,
        contactPhoneE164: row.phoneE164,
        contactNameSnapshot: row.fullName,
        previousStatus: null,
        newStatus: 'UNKNOWN',
        consentSource: `CSV Import (${input.fileName})`,
        noteOrReason: 'Imported via CSV with default UNKNOWN consent',
        recordedByUserId: input.userId,
        createdAt: now,
      });

      for (const rawTagName of row.tagNames) {
        const clean = rawTagName.trim();
        const normalized = clean.toLowerCase();
        let tag = this.tags.find(
          (t) => t.userId === input.userId && t.normalizedName === normalized,
        );
        if (!tag) {
          tag = {
            id: crypto.randomUUID(),
            userId: input.userId,
            name: clean,
            normalizedName: normalized,
            createdAt: now,
            updatedAt: now,
          };
          this.tags.push(tag);
        }
        this.assignments.push({ userId: input.userId, contactId, tagId: tag.id });
      }
    }

    const totalSkipped = input.skippedDuplicateCount + dbDuplicates;
    const failedCount = input.errorRows.length;
    const job: ContactImportJobRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      fileName: input.fileName,
      fileSizeBytes: input.fileSizeBytes,
      status:
        failedCount === 0
          ? 'COMPLETED'
          : createdCount + totalSkipped > 0
            ? 'COMPLETED_WITH_ERRORS'
            : 'FAILED',
      totalRows: input.totalRows,
      createdCount,
      skippedDuplicateCount: totalSkipped,
      failedCount,
      errorRows: input.errorRows,
      createdAt: now,
      completedAt: now,
    };
    this.importJobs.push(job);
    await this.recordAuditLog({ ...input.auditLog, entityId: job.id });
    return job;
  }

  async getImportJobById(userId: string, jobId: string): Promise<ContactImportJobRecord | null> {
    return this.importJobs.find((j) => j.id === jobId && j.userId === userId) ?? null;
  }
}

class StubBrevoSender implements BrevoEmailSender {
  async sendEmail(): Promise<TransactionalEmailDeliveryResult> {
    return { status: 'SENT', messageId: 'stub-1' };
  }
}

async function seedUser(
  store: InMemoryContactsPlatformStore,
  email: string,
  fullName: string,
  status: AccountStatus,
) {
  const user: AuthUserRecord = {
    id: crypto.randomUUID(),
    email: email.toLowerCase(),
    passwordHash: await hashPassword('StrongPass!123'),
    fullName,
    role: 'USER',
    accountStatus: status,
    emailVerified: status !== ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
    emailVerifiedAt: new Date(),
    lastLoginAt: new Date(),
    deletedAt: null,
    createdAt: new Date(),
  };
  store.users.push(user);
  return user;
}

async function loginAs(app: ReturnType<typeof createApp>, email: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({
    email,
    password: 'StrongPass!123',
  });
  expect(res.status).toBe(200);
  return {
    agent,
    csrfToken: res.body.data.csrfToken as string,
  };
}

describe('Contacts Management, Tags, Consent & CSV Import APIs (Prompt 07/10)', () => {
  it('enforces authentication, approval status, CSRF protection, E.164 normalization, and multi-tenant contact isolation', async () => {
    const store = new InMemoryContactsPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const contactsService = new ContactsService(store);
    const app = createApp({ authService, contactsService });

    const alice = await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    await seedUser(store, 'bob@example.com', 'Bob', ACCOUNT_STATUSES.APPROVED);

    expect((await request(app).get('/api/v1/contacts')).status).toBe(401);

    const aliceAuth = await loginAs(app, 'alice@example.com');
    const bobAuth = await loginAs(app, 'bob@example.com');

    // CSRF required on mutations
    expect(
      (
        await aliceAuth.agent.post('/api/v1/contacts').send({
          fullName: 'Priya Nair',
          phoneNumber: '+91 98765 43210',
        })
      ).status,
    ).toBe(403);

    // Invalid E.164 phone rejected cleanly
    const invalidPhone = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        fullName: 'Invalid User',
        phoneNumber: '+001234',
      });
    expect(invalidPhone.status).toBe(400);

    // Formula injection in name rejected
    const formulaName = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        fullName: '=CMD|calc',
        phoneNumber: '+14155552671',
      });
    expect(formulaName.status).toBe(400);

    // Valid contact created & normalized to E.164 with default UNKNOWN consent
    const createdRes = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        fullName: 'John Smith',
        phoneNumber: '+1 (415) 555-2671',
        company: 'Acme Inc',
      });
    expect(createdRes.status).toBe(201);
    const contactId = createdRes.body.data.contact.id as string;
    expect(createdRes.body.data.contact).toMatchObject({
      phoneE164: '+14155552671',
      countryCode: '+1',
      validationStatus: 'VALID',
      consentStatus: 'UNKNOWN',
    });

    // Same user cannot add duplicate normalized E.164 number
    const dupRes = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        fullName: 'John Duplicate',
        phoneNumber: '4155552671',
        defaultCountryCode: '+1',
      });
    expect(dupRes.status).toBe(409);

    // Different user CAN add the same E.164 number independently & cannot view/edit/delete Alice's contact
    const bobSamePhone = await bobAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', bobAuth.csrfToken)
      .send({
        fullName: 'Bob Contact',
        phoneNumber: '+14155552671',
      });
    expect(bobSamePhone.status).toBe(201);

    expect((await bobAuth.agent.get(`/api/v1/contacts/${contactId}`)).status).toBe(404);
    expect(
      (
        await bobAuth.agent
          .patch(`/api/v1/contacts/${contactId}`)
          .set('X-CSRF-Token', bobAuth.csrfToken)
          .send({ fullName: 'Hacked', phoneNumber: '+14155552671' })
      ).status,
    ).toBe(404);
    expect(
      (
        await bobAuth.agent
          .post(`/api/v1/contacts/${contactId}/archive`)
          .set('X-CSRF-Token', bobAuth.csrfToken)
          .send({ reason: 'Unauthorized attempt' })
      ).status,
    ).toBe(404);
    // Legacy DELETE route on contacts is permanently removed (404)
    expect(
      (
        await aliceAuth.agent
          .delete(`/api/v1/contacts/${contactId}`)
          .set('X-CSRF-Token', aliceAuth.csrfToken)
      ).status,
    ).toBe(404);

    // Suspended user blocked even with session cookie
    alice.accountStatus = ACCOUNT_STATUSES.SUSPENDED;
    expect((await aliceAuth.agent.get('/api/v1/contacts')).status).toBe(403);
  });

  it('supports tag creation, renaming, deletion without removing contacts, reversible archiving, duplicate conflict guard, and consent preservation on restore', async () => {
    const store = new InMemoryContactsPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const contactsService = new ContactsService(store);
    const app = createApp({ authService, contactsService });

    await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    const { agent, csrfToken } = await loginAs(app, 'alice@example.com');

    // Create & prevent duplicate case-insensitive tag
    const t1 = await agent
      .post('/api/v1/contacts/tags')
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Customers' });
    expect(t1.status).toBe(201);
    const tagId = t1.body.data.tag.id as string;

    const dupTag = await agent
      .post('/api/v1/contacts/tags')
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'customers' });
    expect(dupTag.status).toBe(409);

    const renameRes = await agent
      .patch(`/api/v1/contacts/tags/${tagId}`)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'VIP Customers' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.tag.name).toBe('VIP Customers');

    // Create contact & assign tag
    const cRes = await agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Priya Nair',
        phoneNumber: '+91 98765-43210',
        tagIds: [tagId],
      });
    const contactId = cRes.body.data.contact.id as string;
    expect(cRes.body.data.contact.tags).toHaveLength(1);

    // Deleting tag does NOT delete the contact
    const delTagRes = await agent
      .delete(`/api/v1/contacts/tags/${tagId}`)
      .set('X-CSRF-Token', csrfToken);
    expect(delTagRes.status).toBe(200);
    const fetchContactAfterTagDel = await agent.get(`/api/v1/contacts/${contactId}`);
    expect(fetchContactAfterTagDel.status).toBe(200);
    expect(fetchContactAfterTagDel.body.data.contact.tags).toHaveLength(0);

    // Record Opt-In & then Opt-Out, then delete contact -> consent audit preserved in store
    await agent
      .post(`/api/v1/contacts/${contactId}/consent/opt-in`)
      .set('X-CSRF-Token', csrfToken)
      .send({ consentSource: 'Web Signup Form', consentNote: 'Checkbox #2' });

    await agent
      .post(`/api/v1/contacts/${contactId}/consent/opt-out`)
      .set('X-CSRF-Token', csrfToken)
      .send({ consentSource: 'WhatsApp STOP', optOutReason: 'Unsubscribed' });

    const historyRes = await agent.get(`/api/v1/contacts/${contactId}/consent-history`);
    expect(historyRes.body.data.events).toHaveLength(3);

    const archiveContactRes = await agent
      .post(`/api/v1/contacts/${contactId}/archive`)
      .set('X-CSRF-Token', csrfToken)
      .send({ reason: 'Temporary pause' });
    expect(archiveContactRes.status).toBe(200);
    // Non-destructive archival: row remains stored with archivedAt while active views exclude it
    expect(store.contacts.find((c) => c.id === contactId)?.archivedAt).toBeInstanceOf(Date);
    expect(store.consentEvents).toHaveLength(3);
    expect(store.consentEvents[0]?.contactId).toBe(contactId);

    // Archived directory lists the archived contact
    const archivedListRes = await agent.get('/api/v1/contacts/archived');
    expect(archivedListRes.status).toBe(200);
    expect(archivedListRes.body.data.items).toHaveLength(1);
    expect(archivedListRes.body.data.items[0].id).toBe(contactId);

    // Re-creating the same E.164 phone while archived returns explicit 409 restore conflict
    const dupArchivedRes = await agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Duplicate Priya',
        phoneNumber: '+91 98765-43210',
      });
    expect(dupArchivedRes.status).toBe(409);
    expect(String(dupArchivedRes.body.error.message)).toMatch(/archived/i);

    // Restoring returns contact to active list while preserving OPTED_OUT consent state
    const restoreRes = await agent
      .post(`/api/v1/contacts/${contactId}/restore`)
      .set('X-CSRF-Token', csrfToken);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.contact.consentStatus).toBe('OPTED_OUT');
    expect((await agent.get(`/api/v1/contacts/${contactId}`)).status).toBe(200);
  });

  it('imports valid CSV rows with UNKNOWN consent, flags formula injection/invalid numbers, enforces row caps, and neutralizes error CSV exports', async () => {
    const store = new InMemoryContactsPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const contactsService = new ContactsService(store);
    const app = createApp({ authService, contactsService });

    await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    const { agent, csrfToken } = await loginAs(app, 'alice@example.com');

    // Seed an existing contact so CSV detects DB duplicate
    await agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', csrfToken)
      .send({ fullName: 'Existing Contact', phoneNumber: '+14155552671' });

    // Exceeding max import row limit rejected cleanly
    const tooManyRows = [
      'name,phone',
      ...Array.from(
        { length: MAX_CSV_IMPORT_ROWS + 1 },
        (_, i) => `User ${i},+1415555${String(i).padStart(4, '0')}`,
      ),
    ].join('\n');
    const limitRes = await agent
      .post('/api/v1/contacts/import')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fileName: 'huge.csv',
        fileSizeBytes: tooManyRows.length,
        csvContent: tooManyRows,
        columnMapping: { fullNameColumn: 'name', phoneColumn: 'phone' },
      });
    expect(limitRes.status).toBe(400);

    // Mixed valid, DB duplicate, intra-CSV duplicate, formula injection, and invalid phone
    // Even with a column called "consent=OPTED_IN", import must set consentStatus = UNKNOWN!
    const csvPayload = [
      'name,phone,email,tags,consent',
      'Alice Contact,+919876543210,a@test.com,"Customers,Important",OPTED_IN',
      'CSV Duplicate,+91 98765 43210,dup@test.com,Customers,OPTED_IN',
      'DB Duplicate,+1 415 555 2671,,Friends,OPTED_IN',
      '"=HYPERLINK(""http://evil"")",+447911123456,,Blocked,OPTED_IN',
      'Bad Phone User,not-a-phone,,,OPTED_IN',
    ].join('\n');

    const importRes = await agent
      .post('/api/v1/contacts/import')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fileName: 'leads.csv',
        fileSizeBytes: csvPayload.length,
        csvContent: csvPayload,
        columnMapping: {
          fullNameColumn: 'name',
          phoneColumn: 'phone',
          emailColumn: 'email',
          tagsColumn: 'tags',
        },
      });

    expect(importRes.status).toBe(201);
    const job = importRes.body.data.importJob;
    expect(job).toMatchObject({
      totalRows: 5,
      createdCount: 1,
      skippedDuplicateCount: 2,
      failedCount: 2,
      status: 'COMPLETED_WITH_ERRORS',
    });

    // Imported contact MUST remain UNKNOWN consent
    const listRes = await agent.get('/api/v1/contacts?search=Alice+Contact');
    expect(listRes.body.data.items[0].consentStatus).toBe('UNKNOWN');
    expect(listRes.body.data.items[0].tags.map((t: { name: string }) => t.name)).toContain(
      'Customers',
    );

    // Error report CSV neutralizes formula characters safely
    expect(neutralizeCsvCellForExport('=CMD()')).toBe("'=CMD()");
    const csvDownload = await agent.get(`/api/v1/contacts/import-jobs/${job.id}/errors.csv`);
    expect(csvDownload.status).toBe(200);
    expect(csvDownload.headers['content-type']).toContain('text/csv');
    expect(csvDownload.text).toContain('Bad Phone User');
  });

  it('validates recipient eligibility cleanly for future scheduling, blocking UNKNOWN and OPTED_OUT recipients and foreign tenant contacts', async () => {
    const store = new InMemoryContactsPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const contactsService = new ContactsService(store);
    const app = createApp({ authService, contactsService });

    const alice = await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    await seedUser(store, 'bob@example.com', 'Bob', ACCOUNT_STATUSES.APPROVED);

    const aliceAuth = await loginAs(app, 'alice@example.com');
    const bobAuth = await loginAs(app, 'bob@example.com');

    const optedInRes = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ fullName: 'Ready OptIn', phoneNumber: '+14155552671' });
    const optedInId = optedInRes.body.data.contact.id as string;
    await aliceAuth.agent
      .post(`/api/v1/contacts/${optedInId}/consent/opt-in`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ consentSource: 'Web Checkout' });

    const unknownRes = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ fullName: 'Unknown Contact', phoneNumber: '+14155552672' });
    const unknownId = unknownRes.body.data.contact.id as string;

    const optedOutRes = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ fullName: 'OptOut Contact', phoneNumber: '+14155552673' });
    const optedOutId = optedOutRes.body.data.contact.id as string;
    await aliceAuth.agent
      .post(`/api/v1/contacts/${optedOutId}/consent/opt-out`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ consentSource: 'STOP', optOutReason: 'Requested stop' });

    const bobContactRes = await bobAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', bobAuth.csrfToken)
      .send({ fullName: 'Bob Private', phoneNumber: '+14155552674' });
    const bobContactId = bobContactRes.body.data.contact.id as string;

    const checkRes = await aliceAuth.agent
      .post('/api/v1/contacts/eligibility-check')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        contactIds: [optedInId, unknownId, optedOutId, bobContactId],
        requireExplicitOptIn: true,
      });

    expect(checkRes.status).toBe(200);
    expect(checkRes.body.data.allEligible).toBe(false);
    expect(
      checkRes.body.data.eligibleContacts.map((c: { contactId: string }) => c.contactId),
    ).toEqual([optedInId]);

    const codes = Object.fromEntries(
      (checkRes.body.data.ineligibleContacts as Array<{ contactId: string; code: string }>).map(
        (c) => [c.contactId, c.code],
      ),
    );
    expect(codes[unknownId]).toBe('CONSENT_REQUIRED');
    expect(codes[optedOutId]).toBe('OPTED_OUT');
    expect(codes[bobContactId]).toBe('CONTACT_NOT_FOUND');

    // Direct service verification matches cleanly
    const direct = await contactsService.validateRecipientsForScheduling(alice.id, [optedInId]);
    expect(direct.allEligible).toBe(true);
  });

  it('archives contacts cleanly with zero or multiple consent events while preserving immutable historical audit lookup', async () => {
    const store = new InMemoryContactsPlatformStore();
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const contactsService = new ContactsService(store);
    const app = createApp({ authService, contactsService });

    const alice = await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    await seedUser(store, 'bob@example.com', 'Bob', ACCOUNT_STATUSES.APPROVED);

    const aliceAuth = await loginAs(app, 'alice@example.com');
    const bobAuth = await loginAs(app, 'bob@example.com');

    // Contact 1: multiple consent events (creation UNKNOWN -> OPTED_IN -> OPTED_OUT)
    const createRes = await aliceAuth.agent
      .post('/api/v1/contacts')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ fullName: 'Audit Retained Contact', phoneNumber: '+14155552690' });
    expect(createRes.status).toBe(201);
    const multiEventContactId = createRes.body.data.contact.id as string;

    await aliceAuth.agent
      .post(`/api/v1/contacts/${multiEventContactId}/consent/opt-in`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ consentSource: 'Web Checkout', consentNote: 'Order #992' });

    await aliceAuth.agent
      .post(`/api/v1/contacts/${multiEventContactId}/consent/opt-out`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ consentSource: 'WhatsApp STOP', optOutReason: 'Customer replied STOP' });

    // Contact 2: synthetic contact fixture with zero consent events
    const zeroEventId = crypto.randomUUID();
    const now = new Date();
    store.contacts.push({
      id: zeroEventId,
      userId: alice.id,
      fullName: 'Zero Event Contact',
      countryCode: '+1',
      phoneNumber: '4155552699',
      phoneE164: '+14155552699',
      email: null,
      company: null,
      notes: null,
      validationStatus: 'VALID',
      validationError: null,
      consentStatus: 'UNKNOWN',
      consentSource: null,
      consentNote: null,
      consentRecordedAt: null,
      optOutAt: null,
      optOutReason: null,
      isActive: true,
      tags: [],
      createdAt: now,
      updatedAt: now,
    });

    // Archive both contacts
    const archiveZeroRes = await aliceAuth.agent
      .post(`/api/v1/contacts/${zeroEventId}/archive`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ reason: 'Cleanup' });
    expect(archiveZeroRes.status).toBe(200);

    const archiveMultiRes = await aliceAuth.agent
      .post(`/api/v1/contacts/${multiEventContactId}/archive`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({ reason: 'Cleanup' });
    expect(archiveMultiRes.status).toBe(200);

    // Active contact lookup returns 404 while permanent contact + consent rows remain in DB
    const getArchivedRes = await aliceAuth.agent.get(`/api/v1/contacts/${multiEventContactId}`);
    expect(getArchivedRes.status).toBe(404);
    expect(store.contacts.find((c) => c.id === multiEventContactId)?.archivedAt).toBeInstanceOf(
      Date,
    );

    // Preserved consent history remains retrievable by original contactId after archiving
    const historyAfterArchive = await aliceAuth.agent.get(
      `/api/v1/contacts/${multiEventContactId}/consent-history`,
    );
    expect(historyAfterArchive.status).toBe(200);
    expect(historyAfterArchive.body.data.events).toHaveLength(3);
    expect(historyAfterArchive.body.data.events[0]).toMatchObject({
      contactId: multiEventContactId,
      contactPhoneE164: '+14155552690',
      contactNameSnapshot: 'Audit Retained Contact',
      previousStatus: 'OPTED_IN',
      newStatus: 'OPTED_OUT',
    });

    // Also retrievable via user-scoped /consent-events query by phoneE164 or contactId
    const byPhoneRes = await aliceAuth.agent.get(
      '/api/v1/contacts/consent-events?phoneE164=%2B14155552690',
    );
    expect(byPhoneRes.status).toBe(200);
    expect(byPhoneRes.body.data.events).toHaveLength(3);

    // Cross-user isolation remains enforced on preserved deleted-contact audit records
    const bobHistoryAttempt = await bobAuth.agent.get(
      `/api/v1/contacts/${multiEventContactId}/consent-history`,
    );
    expect(bobHistoryAttempt.status).toBe(404);

    const bobListAttempt = await bobAuth.agent.get(
      `/api/v1/contacts/consent-events?contactId=${multiEventContactId}`,
    );
    expect(bobListAttempt.status).toBe(200);
    expect(bobListAttempt.body.data.events).toHaveLength(0);
  });

  it('enforces conflict-free consent immutability and app_current_user_id RLS policies across migration 0006 and PgContactsRepository', () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const migrationSql = fs.readFileSync(
      path.join(repoRoot, 'database', 'migrations', '0006_contacts_and_consent.sql'),
      'utf8',
    );
    const repoTs = fs.readFileSync(
      path.join(repoRoot, 'backend', 'src', 'repositories', 'contacts.repository.ts'),
      'utf8',
    );

    // Consent audit must preserve contact_id without ON DELETE SET NULL or FK to contacts(id)
    const consentSectionStart = migrationSql.indexOf(
      'CREATE TABLE IF NOT EXISTS contact_consent_events',
    );
    const consentSectionEnd = migrationSql.indexOf(
      'CREATE OR REPLACE FUNCTION prevent_contact_consent_event_mutation',
    );
    const consentSection = migrationSql
      .slice(consentSectionStart, consentSectionEnd)
      .replace(/--.*$/gm, '');

    expect(migrationSql).toContain(
      'DROP CONSTRAINT IF EXISTS contact_consent_events_contact_id_fkey',
    );
    expect(consentSection).toContain('contact_id UUID NOT NULL');
    expect(consentSection).not.toMatch(/REFERENCES\s+contacts\s*\(/i);
    expect(consentSection).not.toMatch(/ON\s+DELETE\s+SET\s+NULL/i);
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON contact_consent_events');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION app_current_user_id()');
    expect(migrationSql).toContain("current_setting('app.current_user_id', true)");
    expect(migrationSql).toContain("current_setting('request.jwt.claim.sub', true)");

    // All five contact tables enable + force RLS using app_current_user_id() with full policies
    for (const tableName of [
      'contacts',
      'contact_tags',
      'contact_tag_assignments',
      'contact_consent_events',
      'contact_import_jobs',
    ]) {
      expect(migrationSql).toContain(`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY;`);
      expect(migrationSql).toContain(`ALTER TABLE ${tableName} FORCE ROW LEVEL SECURITY;`);
    }
    expect(migrationSql).toContain('FOR SELECT USING (app_current_user_id() = user_id)');
    expect(migrationSql).toContain('FOR INSERT WITH CHECK (app_current_user_id() = user_id)');
    expect(migrationSql).not.toMatch(/CREATE POLICY\s+contact_consent_events_(update|delete)/i);

    // Repository uses transaction-local RLS helpers rather than raw unscoped queryDb/withTransaction
    expect(repoTs).not.toMatch(/\bqueryDb\s*[<(]/);
    expect(repoTs).not.toMatch(/\bwithTransaction\s*[<(]/);
    expect(repoTs).toContain('queryDbAsUser');
    expect(repoTs).toContain('withUserTransaction');
  });
});
