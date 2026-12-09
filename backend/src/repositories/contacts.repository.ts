import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { queryDbAsUser, withUserTransaction } from '../database/pgPool';
import type { AuditLogInput } from './auth.repository';
import type { PaginatedResult } from './base.repository';

export type ContactValidationStatus = 'VALID' | 'INVALID';
export type ContactConsentStatus = 'UNKNOWN' | 'OPTED_IN' | 'OPTED_OUT';

export interface ContactTagItem {
  id: string;
  name: string;
  contactCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContactRecord {
  id: string;
  userId: string;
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
  consentRecordedAt: Date | null;
  optOutAt: Date | null;
  optOutReason: string | null;
  isActive: boolean;
  archivedAt?: Date | null;
  archivedBy?: string | null;
  archivedByName?: string | null;
  archiveReason?: string | null;
  tags: Array<{ id: string; name: string }>;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContactStatsSummary {
  totalContacts: number;
  validContacts: number;
  invalidContacts: number;
  optedInContacts: number;
  optedOutContacts: number;
  unknownConsentContacts: number;
}

export interface ContactConsentEventRecord {
  id: string;
  userId: string;
  contactId: string;
  contactPhoneE164: string;
  contactNameSnapshot: string | null;
  previousStatus: ContactConsentStatus | null;
  newStatus: ContactConsentStatus;
  consentSource: string;
  noteOrReason: string | null;
  recordedByUserId: string | null;
  createdAt: Date;
}

export interface CsvImportRowError {
  rowNumber: number;
  rawName: string;
  rawPhone: string;
  reason: string;
}

export interface ContactImportJobRecord {
  id: string;
  userId: string;
  fileName: string;
  fileSizeBytes: number;
  status: 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
  totalRows: number;
  createdCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  errorRows: CsvImportRowError[];
  createdAt: Date;
  completedAt: Date | null;
}

export interface ListContactsParams {
  userId: string;
  page: number;
  pageSize: number;
  search?: string;
  tagId?: string;
  consentStatus?: 'ALL' | ContactConsentStatus;
  validationStatus?: 'ALL' | ContactValidationStatus;
}

export interface CreateContactRepoInput {
  userId: string;
  fullName: string;
  countryCode: string;
  phoneNumber: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  notes: string | null;
  tagIds: string[];
  auditLog: AuditLogInput;
}

export interface UpdateContactRepoInput {
  userId: string;
  contactId: string;
  fullName: string;
  countryCode: string;
  phoneNumber: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  notes: string | null;
  tagIds?: string[];
  auditLog: AuditLogInput;
}

export interface UpdateConsentRepoInput {
  userId: string;
  contactId: string;
  newStatus: ContactConsentStatus;
  consentSource: string;
  noteOrReason: string | null;
  auditLog: AuditLogInput;
}

export interface PersistImportBatchRow {
  fullName: string;
  countryCode: string;
  phoneNumber: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  notes: string | null;
  tagNames: string[];
}

export interface PersistImportBatchInput {
  userId: string;
  fileName: string;
  fileSizeBytes: number;
  totalRows: number;
  rowsToCreate: PersistImportBatchRow[];
  skippedDuplicateCount: number;
  errorRows: CsvImportRowError[];
  auditLog: AuditLogInput;
}

export interface ContactsRepository {
  listContacts(
    params: ListContactsParams,
  ): Promise<PaginatedResult<ContactRecord> & { totalPages: number; stats: ContactStatsSummary }>;
  listArchivedContacts?(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<ContactRecord> & { totalPages: number }>;
  getContactById(userId: string, contactId: string): Promise<ContactRecord | null>;
  getContactsByIds(userId: string, contactIds: string[]): Promise<ContactRecord[]>;
  findExistingPhonesByUser(userId: string, phonesE164: string[]): Promise<Set<string>>;
  findPhoneConflictsByUser?(
    userId: string,
    phonesE164: string[],
  ): Promise<Map<string, { id: string; archived: boolean }>>;
  createContact(input: CreateContactRepoInput): Promise<ContactRecord>;
  updateContact(input: UpdateContactRepoInput): Promise<ContactRecord | null>;
  archiveContact(
    userId: string,
    contactId: string,
    reason: string | null,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null>;
  restoreContact?(
    userId: string,
    contactId: string,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null>;
  updateContactConsent(input: UpdateConsentRepoInput): Promise<ContactRecord | null>;
  listConsentHistory(userId: string, contactId: string): Promise<ContactConsentEventRecord[]>;
  listUserConsentEvents(params: {
    userId: string;
    contactId?: string;
    phoneE164?: string;
    limit?: number;
  }): Promise<ContactConsentEventRecord[]>;
  listTags(userId: string): Promise<ContactTagItem[]>;
  createTag(userId: string, name: string, auditLog: AuditLogInput): Promise<ContactTagItem>;
  renameTag(
    userId: string,
    tagId: string,
    newName: string,
    auditLog: AuditLogInput,
  ): Promise<ContactTagItem | null>;
  deleteTag(userId: string, tagId: string, auditLog: AuditLogInput): Promise<boolean>;
  assignTagsToContact(
    userId: string,
    contactId: string,
    tagIds: string[],
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null>;
  removeTagFromContact(
    userId: string,
    contactId: string,
    tagId: string,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null>;
  validateOwnedTagIds(userId: string, tagIds: string[]): Promise<boolean>;
  persistImportBatch(input: PersistImportBatchInput): Promise<ContactImportJobRecord>;
  getImportJobById(userId: string, jobId: string): Promise<ContactImportJobRecord | null>;
}

interface ContactRow {
  id: string;
  user_id: string;
  full_name: string;
  country_code: string;
  phone_number: string;
  phone_e164: string;
  email: string | null;
  company: string | null;
  notes: string | null;
  validation_status: ContactValidationStatus;
  validation_error: string | null;
  consent_status: ContactConsentStatus;
  consent_source: string | null;
  consent_note: string | null;
  consent_recorded_at: Date | null;
  opt_out_at: Date | null;
  opt_out_reason: string | null;
  is_active: boolean;
  archived_at?: Date | null;
  archived_by?: string | null;
  archived_by_name?: string | null;
  archive_reason?: string | null;
  created_at: Date;
  updated_at: Date;
  tags_json?: Array<{ id: string; name: string }> | null;
}

interface ConsentEventRow {
  id: string;
  user_id: string;
  contact_id: string;
  contact_phone_e164: string;
  contact_name_snapshot: string | null;
  previous_status: ContactConsentStatus | null;
  new_status: ContactConsentStatus;
  consent_source: string;
  note_or_reason: string | null;
  recorded_by_user_id: string | null;
  created_at: Date;
}

interface TagRow {
  id: string;
  name: string;
  contact_count?: string;
  created_at: Date;
  updated_at: Date;
}

interface ImportJobRow {
  id: string;
  user_id: string;
  file_name: string;
  file_size_bytes: number;
  status: 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
  total_rows: number;
  created_count: number;
  skipped_duplicate_count: number;
  failed_count: number;
  error_rows_json: CsvImportRowError[];
  created_at: Date;
  completed_at: Date | null;
}

function mapContactRow(row: ContactRow): ContactRecord {
  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    countryCode: row.country_code,
    phoneNumber: row.phone_number,
    phoneE164: row.phone_e164,
    email: row.email,
    company: row.company,
    notes: row.notes,
    validationStatus: row.validation_status,
    validationError: row.validation_error,
    consentStatus: row.consent_status,
    consentSource: row.consent_source,
    consentNote: row.consent_note,
    consentRecordedAt: row.consent_recorded_at,
    optOutAt: row.opt_out_at,
    optOutReason: row.opt_out_reason,
    isActive: row.is_active,
    archivedAt: row.archived_at ?? null,
    archivedBy: row.archived_by ?? null,
    archivedByName: row.archived_by_name ?? null,
    archiveReason: row.archive_reason ?? null,
    tags: Array.isArray(row.tags_json) ? row.tags_json : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapConsentEventRow(row: ConsentEventRow): ContactConsentEventRecord {
  return {
    id: row.id,
    userId: row.user_id,
    contactId: row.contact_id,
    contactPhoneE164: row.contact_phone_e164,
    contactNameSnapshot: row.contact_name_snapshot,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    consentSource: row.consent_source,
    noteOrReason: row.note_or_reason,
    recordedByUserId: row.recorded_by_user_id,
    createdAt: row.created_at,
  };
}

function mapImportJobRow(row: ImportJobRow): ContactImportJobRecord {
  return {
    id: row.id,
    userId: row.user_id,
    fileName: row.file_name,
    fileSizeBytes: row.file_size_bytes,
    status: row.status,
    totalRows: row.total_rows,
    createdCount: row.created_count,
    skippedDuplicateCount: row.skipped_duplicate_count,
    failedCount: row.failed_count,
    errorRows: Array.isArray(row.error_rows_json) ? row.error_rows_json : [],
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

async function insertAuditRow(client: PoolClient, input: AuditLogInput): Promise<void> {
  await client.query(
    `
    INSERT INTO admin_audit_logs (
      actor_user_id,
      target_user_id,
      action,
      entity_type,
      entity_id,
      metadata,
      ip_address,
      user_agent,
      request_id
    )
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::inet, $8, $9)
    `,
    [
      input.actorUserId ?? null,
      input.targetUserId ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.ipAddress ?? null,
      input.userAgent ?? null,
      input.requestId ?? null,
    ],
  );
}

const CONTACT_WITH_TAGS_SELECT = `
  SELECT
    c.id,
    c.user_id,
    c.full_name,
    c.country_code,
    c.phone_number,
    c.phone_e164,
    c.email::text AS email,
    c.company,
    c.notes,
    c.validation_status,
    c.validation_error,
    c.consent_status,
    c.consent_source,
    c.consent_note,
    c.consent_recorded_at,
    c.opt_out_at,
    c.opt_out_reason,
    c.is_active,
    c.archived_at,
    c.archived_by,
    arch_up.full_name AS archived_by_name,
    c.archive_reason,
    c.created_at,
    c.updated_at,
    COALESCE(
      (
        SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY LOWER(t.name))
        FROM contact_tag_assignments a
        JOIN contact_tags t ON t.id = a.tag_id AND t.user_id = c.user_id
        WHERE a.contact_id = c.id AND a.user_id = c.user_id
      ),
      '[]'::json
    ) AS tags_json
  FROM contacts c
  LEFT JOIN user_profiles arch_up ON arch_up.user_id = c.archived_by
`;

export class PgContactsRepository implements ContactsRepository {
  async listContacts(
    params: ListContactsParams,
  ): Promise<PaginatedResult<ContactRecord> & { totalPages: number; stats: ContactStatsSummary }> {
    const conditions: string[] = ['c.user_id = $1', 'c.archived_at IS NULL', 'c.is_active = TRUE'];
    const values: unknown[] = [params.userId];
    let idx = 2;

    if (params.search && params.search.trim().length > 0) {
      const pattern = `%${params.search.trim()}%`;
      conditions.push(
        `(c.full_name ILIKE $${idx} OR c.phone_e164 ILIKE $${idx} OR COALESCE(c.email::text, '') ILIKE $${idx} OR COALESCE(c.company, '') ILIKE $${idx})`,
      );
      values.push(pattern);
      idx++;
    }

    if (params.consentStatus && params.consentStatus !== 'ALL') {
      conditions.push(`c.consent_status = $${idx}`);
      values.push(params.consentStatus);
      idx++;
    }

    if (params.validationStatus && params.validationStatus !== 'ALL') {
      conditions.push(`c.validation_status = $${idx}`);
      values.push(params.validationStatus);
      idx++;
    }

    if (params.tagId) {
      conditions.push(
        `EXISTS (SELECT 1 FROM contact_tag_assignments ta WHERE ta.contact_id = c.id AND ta.user_id = c.user_id AND ta.tag_id = $${idx})`,
      );
      values.push(params.tagId);
      idx++;
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const offset = (params.page - 1) * params.pageSize;

    const { statsRes, countRes, rowsRes } = await withUserTransaction(
      params.userId,
      async (client) => {
        const sRes = await client.query<{
          total_contacts: string;
          valid_contacts: string;
          invalid_contacts: string;
          opted_in_contacts: string;
          opted_out_contacts: string;
          unknown_consent_contacts: string;
        }>(
          `
          SELECT
            COUNT(*)::text AS total_contacts,
            COUNT(*) FILTER (WHERE validation_status = 'VALID')::text AS valid_contacts,
            COUNT(*) FILTER (WHERE validation_status = 'INVALID')::text AS invalid_contacts,
            COUNT(*) FILTER (WHERE consent_status = 'OPTED_IN')::text AS opted_in_contacts,
            COUNT(*) FILTER (WHERE consent_status = 'OPTED_OUT')::text AS opted_out_contacts,
            COUNT(*) FILTER (WHERE consent_status = 'UNKNOWN')::text AS unknown_consent_contacts
          FROM contacts
          WHERE user_id = $1 AND archived_at IS NULL AND is_active = TRUE
          `,
          [params.userId],
        );

        const cRes = await client.query<{ total_count: string }>(
          `SELECT COUNT(*)::text AS total_count FROM contacts c ${whereClause}`,
          values,
        );

        const rRes = await client.query<ContactRow>(
          `
          ${CONTACT_WITH_TAGS_SELECT}
          ${whereClause}
          ORDER BY c.created_at DESC
          LIMIT $${idx} OFFSET $${idx + 1}
          `,
          [...values, params.pageSize, offset],
        );

        return { statsRes: sRes, countRes: cRes, rowsRes: rRes };
      },
    );

    const s = statsRes.rows[0];
    const totalCount = Number(countRes.rows[0]?.total_count ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));

    return {
      items: rowsRes.rows.map(mapContactRow),
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
      stats: {
        totalContacts: Number(s?.total_contacts ?? 0),
        validContacts: Number(s?.valid_contacts ?? 0),
        invalidContacts: Number(s?.invalid_contacts ?? 0),
        optedInContacts: Number(s?.opted_in_contacts ?? 0),
        optedOutContacts: Number(s?.opted_out_contacts ?? 0),
        unknownConsentContacts: Number(s?.unknown_consent_contacts ?? 0),
      },
    };
  }

  async listArchivedContacts(params: {
    userId: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<ContactRecord> & { totalPages: number }> {
    const conditions: string[] = ['c.user_id = $1', 'c.archived_at IS NOT NULL'];
    const values: unknown[] = [params.userId];
    let idx = 2;

    if (params.search && params.search.trim().length > 0) {
      const pattern = `%${params.search.trim()}%`;
      conditions.push(
        `(c.full_name ILIKE $${idx} OR c.phone_e164 ILIKE $${idx} OR COALESCE(c.email::text, '') ILIKE $${idx} OR COALESCE(c.archive_reason, '') ILIKE $${idx})`,
      );
      values.push(pattern);
      idx++;
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const offset = (params.page - 1) * params.pageSize;

    const { countRes, rowsRes } = await withUserTransaction(params.userId, async (client) => {
      const cRes = await client.query<{ total_count: string }>(
        `SELECT COUNT(*)::text AS total_count FROM contacts c ${whereClause}`,
        values,
      );
      const rRes = await client.query<ContactRow>(
        `
        ${CONTACT_WITH_TAGS_SELECT}
        ${whereClause}
        ORDER BY c.archived_at DESC
        LIMIT $${idx} OFFSET $${idx + 1}
        `,
        [...values, params.pageSize, offset],
      );
      return { countRes: cRes, rowsRes: rRes };
    });

    const totalCount = Number(countRes.rows[0]?.total_count ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    return {
      items: rowsRes.rows.map(mapContactRow),
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
    };
  }

  async getContactById(userId: string, contactId: string): Promise<ContactRecord | null> {
    const result = await queryDbAsUser<ContactRow>(
      userId,
      `
      ${CONTACT_WITH_TAGS_SELECT}
      WHERE c.id = $1 AND c.user_id = $2 AND c.archived_at IS NULL AND c.is_active = TRUE
      LIMIT 1
      `,
      [contactId, userId],
    );
    const row = result.rows[0];
    return row ? mapContactRow(row) : null;
  }

  async getContactsByIds(userId: string, contactIds: string[]): Promise<ContactRecord[]> {
    if (contactIds.length === 0) return [];
    const result = await queryDbAsUser<ContactRow>(
      userId,
      `
      ${CONTACT_WITH_TAGS_SELECT}
      WHERE c.user_id = $1 AND c.id = ANY($2::uuid[]) AND c.archived_at IS NULL AND c.is_active = TRUE
      `,
      [userId, contactIds],
    );
    return result.rows.map(mapContactRow);
  }

  async findExistingPhonesByUser(userId: string, phonesE164: string[]): Promise<Set<string>> {
    if (phonesE164.length === 0) return new Set();
    const result = await queryDbAsUser<{ phone_e164: string }>(
      userId,
      `
      SELECT phone_e164
      FROM contacts
      WHERE user_id = $1 AND phone_e164 = ANY($2::text[]) AND archived_at IS NULL AND is_active = TRUE
      `,
      [userId, phonesE164],
    );
    return new Set(result.rows.map((r) => r.phone_e164));
  }

  async findPhoneConflictsByUser(
    userId: string,
    phonesE164: string[],
  ): Promise<Map<string, { id: string; archived: boolean }>> {
    if (phonesE164.length === 0) return new Map();
    const result = await queryDbAsUser<{ id: string; phone_e164: string; is_archived: boolean }>(
      userId,
      `
      SELECT id, phone_e164, (archived_at IS NOT NULL OR is_active = FALSE) AS is_archived
      FROM contacts
      WHERE user_id = $1 AND phone_e164 = ANY($2::text[])
      `,
      [userId, phonesE164],
    );
    const map = new Map<string, { id: string; archived: boolean }>();
    for (const row of result.rows) {
      map.set(row.phone_e164, { id: row.id, archived: row.is_archived });
    }
    return map;
  }

  async validateOwnedTagIds(userId: string, tagIds: string[]): Promise<boolean> {
    if (tagIds.length === 0) return true;
    const unique = Array.from(new Set(tagIds));
    const result = await queryDbAsUser<{ count_owned: string }>(
      userId,
      `
      SELECT COUNT(*)::text AS count_owned
      FROM contact_tags
      WHERE user_id = $1 AND id = ANY($2::uuid[])
      `,
      [userId, unique],
    );
    return Number(result.rows[0]?.count_owned ?? 0) === unique.length;
  }

  private async fetchContactWithClient(
    client: PoolClient,
    userId: string,
    contactId: string,
  ): Promise<ContactRecord> {
    const result = await client.query<ContactRow>(
      `
      ${CONTACT_WITH_TAGS_SELECT}
      WHERE c.id = $1 AND c.user_id = $2
      LIMIT 1
      `,
      [contactId, userId],
    );
    return mapContactRow(result.rows[0]!);
  }

  async createContact(input: CreateContactRepoInput): Promise<ContactRecord> {
    return withUserTransaction(input.userId, async (client) => {
      const generatedId = crypto.randomUUID();
      const upsertRes = await client.query<{ id: string }>(
        `
        INSERT INTO contacts (
          id,
          user_id,
          full_name,
          country_code,
          phone_number,
          phone_e164,
          email,
          company,
          notes,
          validation_status,
          consent_status,
          is_active,
          archived_at,
          archived_by,
          archive_reason
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'VALID', 'UNKNOWN', TRUE, NULL, NULL, NULL)
        RETURNING id
        `,
        [
          generatedId,
          input.userId,
          input.fullName,
          input.countryCode,
          input.phoneNumber,
          input.phoneE164,
          input.email,
          input.company,
          input.notes,
        ],
      );
      const contactId = upsertRes.rows[0]!.id;

      await client.query(
        `DELETE FROM contact_tag_assignments WHERE contact_id = $1 AND user_id = $2`,
        [contactId, input.userId],
      );

      for (const tagId of Array.from(new Set(input.tagIds))) {
        await client.query(
          `
          INSERT INTO contact_tag_assignments (user_id, contact_id, tag_id)
          VALUES ($1, $2, $3)
          ON CONFLICT (contact_id, tag_id) DO NOTHING
          `,
          [input.userId, contactId, tagId],
        );
      }

      await client.query(
        `
        INSERT INTO contact_consent_events (
          user_id,
          contact_id,
          contact_phone_e164,
          contact_name_snapshot,
          previous_status,
          new_status,
          consent_source,
          note_or_reason,
          recorded_by_user_id
        )
        VALUES ($1, $2, $3, $4, NULL, 'UNKNOWN', 'Manual Creation', 'Initial contact record created without automatic opt-in', $1)
        `,
        [input.userId, contactId, input.phoneE164, input.fullName],
      );

      await insertAuditRow(client, {
        ...input.auditLog,
        entityId: contactId,
      });

      return this.fetchContactWithClient(client, input.userId, contactId);
    });
  }

  async updateContact(input: UpdateContactRepoInput): Promise<ContactRecord | null> {
    return withUserTransaction(input.userId, async (client) => {
      const result = await client.query<{ id: string }>(
        `
        UPDATE contacts
        SET full_name = $3,
            country_code = $4,
            phone_number = $5,
            phone_e164 = $6,
            email = $7,
            company = $8,
            notes = $9,
            validation_status = 'VALID',
            validation_error = NULL
        WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
        RETURNING id
        `,
        [
          input.contactId,
          input.userId,
          input.fullName,
          input.countryCode,
          input.phoneNumber,
          input.phoneE164,
          input.email,
          input.company,
          input.notes,
        ],
      );

      if ((result.rowCount ?? 0) === 0) {
        return null;
      }

      if (input.tagIds !== undefined) {
        await client.query(
          `DELETE FROM contact_tag_assignments WHERE contact_id = $1 AND user_id = $2`,
          [input.contactId, input.userId],
        );
        for (const tagId of Array.from(new Set(input.tagIds))) {
          await client.query(
            `
            INSERT INTO contact_tag_assignments (user_id, contact_id, tag_id)
            VALUES ($1, $2, $3)
            ON CONFLICT (contact_id, tag_id) DO NOTHING
            `,
            [input.userId, input.contactId, tagId],
          );
        }
      }

      await insertAuditRow(client, input.auditLog);
      return this.fetchContactWithClient(client, input.userId, input.contactId);
    });
  }

  async archiveContact(
    userId: string,
    contactId: string,
    reason: string | null,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    return withUserTransaction(userId, async (client) => {
      // Soft-archive contact so scheduled_messages & consent audit history are preserved permanently
      const archived = await client.query<{ id: string }>(
        `
        UPDATE contacts
        SET is_active = FALSE,
            archived_at = NOW(),
            archived_by = $2,
            archive_reason = COALESCE($3, 'Archived from active directory by workspace owner')
        WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
        RETURNING id
        `,
        [contactId, userId, reason],
      );

      if ((archived.rowCount ?? 0) === 0) {
        return null;
      }

      await insertAuditRow(client, auditLog);
      return this.fetchContactWithClient(client, userId, contactId);
    });
  }

  async restoreContact(
    userId: string,
    contactId: string,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    return withUserTransaction(userId, async (client) => {
      // Restores contact back to active directory while preserving consent state & audit history
      const restored = await client.query<{ id: string }>(
        `
        UPDATE contacts
        SET is_active = TRUE,
            archived_at = NULL,
            archived_by = NULL,
            archive_reason = NULL
        WHERE id = $1 AND user_id = $2 AND archived_at IS NOT NULL
        RETURNING id
        `,
        [contactId, userId],
      );

      if ((restored.rowCount ?? 0) === 0) {
        return null;
      }

      await insertAuditRow(client, auditLog);
      return this.fetchContactWithClient(client, userId, contactId);
    });
  }

  async updateContactConsent(input: UpdateConsentRepoInput): Promise<ContactRecord | null> {
    return withUserTransaction(input.userId, async (client) => {
      const existing = await client.query<{
        id: string;
        full_name: string;
        phone_e164: string;
        consent_status: ContactConsentStatus;
      }>(
        `
        SELECT id, full_name, phone_e164, consent_status
        FROM contacts
        WHERE id = $1 AND user_id = $2
        FOR UPDATE
        `,
        [input.contactId, input.userId],
      );

      const row = existing.rows[0];
      if (!row) {
        return null;
      }

      const now = new Date();
      if (input.newStatus === 'OPTED_IN') {
        await client.query(
          `
          UPDATE contacts
          SET consent_status = 'OPTED_IN',
              consent_source = $3,
              consent_note = $4,
              consent_recorded_at = $5,
              opt_out_at = NULL,
              opt_out_reason = NULL
          WHERE id = $1 AND user_id = $2
          `,
          [input.contactId, input.userId, input.consentSource, input.noteOrReason, now],
        );
      } else {
        await client.query(
          `
          UPDATE contacts
          SET consent_status = 'OPTED_OUT',
              consent_source = $3,
              opt_out_at = $5,
              opt_out_reason = $4
          WHERE id = $1 AND user_id = $2
          `,
          [input.contactId, input.userId, input.consentSource, input.noteOrReason, now],
        );
      }

      await client.query(
        `
        INSERT INTO contact_consent_events (
          user_id,
          contact_id,
          contact_phone_e164,
          contact_name_snapshot,
          previous_status,
          new_status,
          consent_source,
          note_or_reason,
          recorded_by_user_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $1)
        `,
        [
          input.userId,
          input.contactId,
          row.phone_e164,
          row.full_name,
          row.consent_status,
          input.newStatus,
          input.consentSource,
          input.noteOrReason,
        ],
      );

      await insertAuditRow(client, input.auditLog);
      return this.fetchContactWithClient(client, input.userId, input.contactId);
    });
  }

  async listConsentHistory(
    userId: string,
    contactId: string,
  ): Promise<ContactConsentEventRecord[]> {
    const result = await queryDbAsUser<ConsentEventRow>(
      userId,
      `
      SELECT
        id,
        user_id,
        contact_id,
        contact_phone_e164,
        contact_name_snapshot,
        previous_status,
        new_status,
        consent_source,
        note_or_reason,
        recorded_by_user_id,
        created_at
      FROM contact_consent_events
      WHERE user_id = $1 AND contact_id = $2
      ORDER BY created_at DESC
      `,
      [userId, contactId],
    );

    return result.rows.map(mapConsentEventRow);
  }

  async listUserConsentEvents(params: {
    userId: string;
    contactId?: string;
    phoneE164?: string;
    limit?: number;
  }): Promise<ContactConsentEventRecord[]> {
    const conditions = ['user_id = $1'];
    const values: unknown[] = [params.userId];
    let idx = 2;

    if (params.contactId) {
      conditions.push(`contact_id = $${idx}`);
      values.push(params.contactId);
      idx++;
    }

    if (params.phoneE164) {
      conditions.push(`contact_phone_e164 = $${idx}`);
      values.push(params.phoneE164);
      idx++;
    }

    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    values.push(limit);

    const result = await queryDbAsUser<ConsentEventRow>(
      params.userId,
      `
      SELECT
        id,
        user_id,
        contact_id,
        contact_phone_e164,
        contact_name_snapshot,
        previous_status,
        new_status,
        consent_source,
        note_or_reason,
        recorded_by_user_id,
        created_at
      FROM contact_consent_events
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT $${idx}
      `,
      values,
    );

    return result.rows.map(mapConsentEventRow);
  }

  async listTags(userId: string): Promise<ContactTagItem[]> {
    const result = await queryDbAsUser<TagRow>(
      userId,
      `
      SELECT
        t.id,
        t.name,
        t.created_at,
        t.updated_at,
        COUNT(a.contact_id)::text AS contact_count
      FROM contact_tags t
      LEFT JOIN contact_tag_assignments a
        ON a.tag_id = t.id AND a.user_id = t.user_id
      WHERE t.user_id = $1
      GROUP BY t.id
      ORDER BY LOWER(t.name) ASC
      `,
      [userId],
    );

    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      contactCount: Number(row.contact_count ?? 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async createTag(userId: string, name: string, auditLog: AuditLogInput): Promise<ContactTagItem> {
    return withUserTransaction(userId, async (client) => {
      const normalized = name.trim().toLowerCase();
      const result = await client.query<TagRow>(
        `
        INSERT INTO contact_tags (user_id, name, normalized_name)
        VALUES ($1, $2, $3)
        RETURNING id, name, created_at, updated_at
        `,
        [userId, name.trim(), normalized],
      );
      const row = result.rows[0]!;
      await insertAuditRow(client, { ...auditLog, entityId: row.id });
      return {
        id: row.id,
        name: row.name,
        contactCount: 0,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  async renameTag(
    userId: string,
    tagId: string,
    newName: string,
    auditLog: AuditLogInput,
  ): Promise<ContactTagItem | null> {
    return withUserTransaction(userId, async (client) => {
      const normalized = newName.trim().toLowerCase();
      const result = await client.query<TagRow>(
        `
        UPDATE contact_tags
        SET name = $3,
            normalized_name = $4
        WHERE id = $1 AND user_id = $2
        RETURNING id, name, created_at, updated_at
        `,
        [tagId, userId, newName.trim(), normalized],
      );
      const row = result.rows[0];
      if (!row) return null;

      await insertAuditRow(client, auditLog);
      return {
        id: row.id,
        name: row.name,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  async deleteTag(userId: string, tagId: string, auditLog: AuditLogInput): Promise<boolean> {
    return withUserTransaction(userId, async (client) => {
      const result = await client.query<{ id: string }>(
        `
        DELETE FROM contact_tags
        WHERE id = $1 AND user_id = $2
        RETURNING id
        `,
        [tagId, userId],
      );
      if ((result.rowCount ?? 0) === 0) return false;
      await insertAuditRow(client, auditLog);
      return true;
    });
  }

  async assignTagsToContact(
    userId: string,
    contactId: string,
    tagIds: string[],
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    return withUserTransaction(userId, async (client) => {
      const contactCheck = await client.query<{ id: string }>(
        `SELECT id FROM contacts WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [contactId, userId],
      );
      if ((contactCheck.rowCount ?? 0) === 0) {
        return null;
      }

      for (const tagId of Array.from(new Set(tagIds))) {
        await client.query(
          `
          INSERT INTO contact_tag_assignments (user_id, contact_id, tag_id)
          VALUES ($1, $2, $3)
          ON CONFLICT (contact_id, tag_id) DO NOTHING
          `,
          [userId, contactId, tagId],
        );
      }

      await insertAuditRow(client, auditLog);
      return this.fetchContactWithClient(client, userId, contactId);
    });
  }

  async removeTagFromContact(
    userId: string,
    contactId: string,
    tagId: string,
    auditLog: AuditLogInput,
  ): Promise<ContactRecord | null> {
    return withUserTransaction(userId, async (client) => {
      const contactCheck = await client.query<{ id: string }>(
        `SELECT id FROM contacts WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [contactId, userId],
      );
      if ((contactCheck.rowCount ?? 0) === 0) {
        return null;
      }

      await client.query(
        `
        DELETE FROM contact_tag_assignments
        WHERE user_id = $1 AND contact_id = $2 AND tag_id = $3
        `,
        [userId, contactId, tagId],
      );

      await insertAuditRow(client, auditLog);
      return this.fetchContactWithClient(client, userId, contactId);
    });
  }

  async persistImportBatch(input: PersistImportBatchInput): Promise<ContactImportJobRecord> {
    return withUserTransaction(input.userId, async (client) => {
      const tagCache = new Map<string, string>();
      const existingTags = await client.query<{ id: string; normalized_name: string }>(
        `SELECT id, normalized_name FROM contact_tags WHERE user_id = $1`,
        [input.userId],
      );
      for (const t of existingTags.rows) {
        tagCache.set(t.normalized_name, t.id);
      }

      let createdCount = 0;
      let dbSkippedDuplicates = 0;

      for (const row of input.rowsToCreate) {
        const contactId = crypto.randomUUID();
        const insertResult = await client.query<{ id: string }>(
          `
          INSERT INTO contacts (
            id,
            user_id,
            full_name,
            country_code,
            phone_number,
            phone_e164,
            email,
            company,
            notes,
            validation_status,
            consent_status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'VALID', 'UNKNOWN')
          ON CONFLICT (user_id, phone_e164) DO NOTHING
          RETURNING id
          `,
          [
            contactId,
            input.userId,
            row.fullName,
            row.countryCode,
            row.phoneNumber,
            row.phoneE164,
            row.email,
            row.company,
            row.notes,
          ],
        );

        if ((insertResult.rowCount ?? 0) === 0) {
          dbSkippedDuplicates++;
          continue;
        }

        createdCount++;

        await client.query(
          `
          INSERT INTO contact_consent_events (
            user_id,
            contact_id,
            contact_phone_e164,
            contact_name_snapshot,
            previous_status,
            new_status,
            consent_source,
            note_or_reason,
            recorded_by_user_id
          )
          VALUES ($1, $2, $3, $4, NULL, 'UNKNOWN', $5, 'Imported via CSV with default UNKNOWN consent', $1)
          `,
          [input.userId, contactId, row.phoneE164, row.fullName, `CSV Import (${input.fileName})`],
        );

        for (const tagName of row.tagNames) {
          const cleanName = tagName.trim().slice(0, 60);
          if (!cleanName) continue;
          const normalized = cleanName.toLowerCase();
          let tagId = tagCache.get(normalized);
          if (!tagId) {
            const tagRes = await client.query<{ id: string }>(
              `
              INSERT INTO contact_tags (user_id, name, normalized_name)
              VALUES ($1, $2, $3)
              ON CONFLICT (user_id, normalized_name)
              DO UPDATE SET name = contact_tags.name
              RETURNING id
              `,
              [input.userId, cleanName, normalized],
            );
            tagId = tagRes.rows[0]!.id;
            tagCache.set(normalized, tagId);
          }

          await client.query(
            `
            INSERT INTO contact_tag_assignments (user_id, contact_id, tag_id)
            VALUES ($1, $2, $3)
            ON CONFLICT (contact_id, tag_id) DO NOTHING
            `,
            [input.userId, contactId, tagId],
          );
        }
      }

      const totalSkipped = input.skippedDuplicateCount + dbSkippedDuplicates;
      const failedCount = input.errorRows.length;
      const status =
        failedCount === 0
          ? 'COMPLETED'
          : createdCount + totalSkipped > 0
            ? 'COMPLETED_WITH_ERRORS'
            : 'FAILED';

      const jobId = crypto.randomUUID();
      const jobRes = await client.query<ImportJobRow>(
        `
        INSERT INTO contact_import_jobs (
          id,
          user_id,
          file_name,
          file_size_bytes,
          status,
          total_rows,
          created_count,
          skipped_duplicate_count,
          failed_count,
          error_rows_json,
          completed_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NOW())
        RETURNING *
        `,
        [
          jobId,
          input.userId,
          input.fileName,
          input.fileSizeBytes,
          status,
          input.totalRows,
          createdCount,
          totalSkipped,
          failedCount,
          JSON.stringify(input.errorRows),
        ],
      );

      await insertAuditRow(client, {
        ...input.auditLog,
        entityId: jobId,
        metadata: {
          ...(input.auditLog.metadata ?? {}),
          createdCount,
          skippedDuplicateCount: totalSkipped,
          failedCount,
        },
      });

      return mapImportJobRow(jobRes.rows[0]!);
    });
  }

  async getImportJobById(userId: string, jobId: string): Promise<ContactImportJobRecord | null> {
    const result = await queryDbAsUser<ImportJobRow>(
      userId,
      `
      SELECT *
      FROM contact_import_jobs
      WHERE id = $1 AND user_id = $2
      LIMIT 1
      `,
      [jobId, userId],
    );
    const row = result.rows[0];
    return row ? mapImportJobRow(row) : null;
  }
}

export const defaultContactsRepository = new PgContactsRepository();
