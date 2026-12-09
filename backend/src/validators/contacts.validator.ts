import { z } from 'zod';
import { hasDangerousCsvFormula, MAX_CSV_BYTES } from '../utils/csv';

const safeText = (label: string, maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters`)
    .refine(
      (val) => !hasDangerousCsvFormula(val),
      `${label} cannot start with spreadsheet formula control characters (=, @, +, - formula)`,
    );

const optionalSafeNullableText = (label: string, maxLength: number) =>
  z
    .union([
      z.null(),
      z
        .string()
        .trim()
        .max(maxLength, `${label} must be at most ${maxLength} characters`)
        .refine(
          (val) => val.length === 0 || !hasDangerousCsvFormula(val),
          `${label} cannot start with spreadsheet formula control characters`,
        )
        .transform((val) => (val.length === 0 ? null : val)),
    ])
    .optional();

export const contactIdParamSchema = z.object({
  contactId: z.string().uuid('Contact ID must be a valid UUID'),
});

export const tagIdParamSchema = z.object({
  tagId: z.string().uuid('Tag ID must be a valid UUID'),
});

export const contactAndTagParamSchema = z.object({
  contactId: z.string().uuid('Contact ID must be a valid UUID'),
  tagId: z.string().uuid('Tag ID must be a valid UUID'),
});

export const importJobIdParamSchema = z.object({
  jobId: z.string().uuid('Import job ID must be a valid UUID'),
});

export const listContactsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  tagId: z.string().uuid().optional(),
  consentStatus: z.enum(['ALL', 'UNKNOWN', 'OPTED_IN', 'OPTED_OUT']).default('ALL'),
  validationStatus: z.enum(['ALL', 'VALID', 'INVALID']).default('ALL'),
});

export const createContactBodySchema = z
  .object({
    fullName: safeText('Contact name', 150).refine(
      (val) => val.length >= 2,
      'Contact name must be at least 2 characters',
    ),
    phoneNumber: z
      .string()
      .trim()
      .min(5, 'WhatsApp phone number is required')
      .max(35, 'Phone number is too long'),
    defaultCountryCode: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{0,3}$/, 'Invalid default country calling code')
      .optional(),
    email: z
      .union([
        z.null(),
        z
          .string()
          .trim()
          .max(254, 'Email address is too long')
          .transform((val) => (val.length === 0 ? null : val.toLowerCase()))
          .refine(
            (val) => val === null || z.string().email().safeParse(val).success,
            'Enter a valid email address',
          ),
      ])
      .optional(),
    company: optionalSafeNullableText('Company', 150),
    notes: optionalSafeNullableText('Notes', 2000),
    tagIds: z.array(z.string().uuid('Tag ID must be a valid UUID')).max(25).optional(),
  })
  .strict();

export const updateContactBodySchema = z
  .object({
    fullName: safeText('Contact name', 150).refine(
      (val) => val.length >= 2,
      'Contact name must be at least 2 characters',
    ),
    phoneNumber: z
      .string()
      .trim()
      .min(5, 'WhatsApp phone number is required')
      .max(35, 'Phone number is too long'),
    defaultCountryCode: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{0,3}$/, 'Invalid default country calling code')
      .optional(),
    email: z
      .union([
        z.null(),
        z
          .string()
          .trim()
          .max(254, 'Email address is too long')
          .transform((val) => (val.length === 0 ? null : val.toLowerCase()))
          .refine(
            (val) => val === null || z.string().email().safeParse(val).success,
            'Enter a valid email address',
          ),
      ])
      .optional(),
    company: optionalSafeNullableText('Company', 150),
    notes: optionalSafeNullableText('Notes', 2000),
    tagIds: z.array(z.string().uuid('Tag ID must be a valid UUID')).max(25).optional(),
  })
  .strict();

export const importContactsBodySchema = z
  .object({
    fileName: z
      .string()
      .trim()
      .min(1, 'File name is required')
      .max(255)
      .refine((name) => name.toLowerCase().endsWith('.csv'), 'Only .csv files are supported'),
    fileSizeBytes: z
      .number()
      .int()
      .min(1)
      .max(MAX_CSV_BYTES, 'CSV file exceeds maximum 2 MB limit'),
    csvContent: z
      .string()
      .min(1, 'CSV content cannot be empty')
      .refine(
        (content) => Buffer.byteLength(content, 'utf8') <= MAX_CSV_BYTES,
        'CSV payload exceeds maximum 2 MB size limit',
      ),
    columnMapping: z
      .object({
        fullNameColumn: z.string().trim().min(1, 'Select the Name column'),
        phoneColumn: z.string().trim().min(1, 'Select the Phone column'),
        defaultCountryCode: z
          .string()
          .trim()
          .regex(/^\+?[1-9]\d{0,3}$/, 'Invalid default country calling code')
          .optional(),
        emailColumn: z.string().trim().optional(),
        companyColumn: z.string().trim().optional(),
        notesColumn: z.string().trim().optional(),
        tagsColumn: z.string().trim().optional(),
      })
      .strict(),
  })
  .strict();

export const tagBodySchema = z
  .object({
    name: safeText('Tag name', 60).refine((val) => val.length >= 1, 'Tag name is required'),
  })
  .strict();

export const assignContactTagsBodySchema = z
  .object({
    tagIds: z.array(z.string().uuid('Tag ID must be a valid UUID')).min(1).max(25),
  })
  .strict();

export const optInConsentBodySchema = z
  .object({
    consentSource: safeText('Consent source', 100).refine(
      (val) => val.length >= 2,
      'Consent source is required (e.g., Web Form, WhatsApp Chat, Paper Consent)',
    ),
    consentNote: optionalSafeNullableText('Consent note or reference', 1000),
  })
  .strict();

export const optOutConsentBodySchema = z
  .object({
    consentSource: safeText('Opt-out source', 100)
      .refine((val) => val.length >= 2, 'Opt-out source is required')
      .default('Manual Dashboard Update'),
    optOutReason: optionalSafeNullableText('Opt-out reason', 500),
  })
  .strict();

export const checkRecipientEligibilityBodySchema = z
  .object({
    contactIds: z.array(z.string().uuid()).min(1).max(200),
    requireExplicitOptIn: z.boolean().default(true),
  })
  .strict();

export const listConsentEventsQuerySchema = z.object({
  contactId: z.string().uuid('Contact ID must be a valid UUID').optional(),
  phoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{6,14}$/, 'Phone must be a valid E.164 number (e.g. +14155552671)')
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const listArchivedContactsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export const archiveContactBodySchema = z
  .object({
    reason: optionalSafeNullableText('Archive reason', 500),
  })
  .default({});

export type ListContactsQuery = z.infer<typeof listContactsQuerySchema>;
export type ListArchivedContactsQuery = z.infer<typeof listArchivedContactsQuerySchema>;
export type ArchiveContactBody = z.infer<typeof archiveContactBodySchema>;
export type CreateContactBody = z.infer<typeof createContactBodySchema>;
export type UpdateContactBody = z.infer<typeof updateContactBodySchema>;
export type ImportContactsBody = z.infer<typeof importContactsBodySchema>;
export type TagBody = z.infer<typeof tagBodySchema>;
export type AssignContactTagsBody = z.infer<typeof assignContactTagsBodySchema>;
export type OptInConsentBody = z.infer<typeof optInConsentBodySchema>;
export type OptOutConsentBody = z.infer<typeof optOutConsentBodySchema>;
export type CheckRecipientEligibilityBody = z.infer<typeof checkRecipientEligibilityBodySchema>;
export type ListConsentEventsQuery = z.infer<typeof listConsentEventsQuerySchema>;
