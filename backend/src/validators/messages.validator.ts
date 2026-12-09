import { z } from 'zod';
import { DEFAULT_SCHEDULING_TIMEZONE, isValidIanaTimezone } from '../utils/timezone';

const uuidSchema = z.string().uuid('Identifier must be a valid UUID');

const timezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timezone is required')
  .max(64)
  .default(DEFAULT_SCHEDULING_TIMEZONE)
  .refine((tz) => isValidIanaTimezone(tz), 'Invalid IANA timezone identifier');

const messageBodySchema = z
  .string()
  .trim()
  .max(4096, 'WhatsApp message body must be at most 4096 characters');

const templateVariablesSchema = z
  .array(z.string().trim().min(1, 'Template parameter cannot be blank').max(512))
  .max(20)
  .optional()
  .default([]);

export const messageIdParamSchema = z.object({
  id: uuidSchema,
});

export const scheduledMessageIdParamSchema = z.object({
  scheduledMessageId: uuidSchema,
});

export const checkEligibilityQuerySchema = z.object({
  contactIds: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((val) => {
      if (!val) return [] as string[];
      if (Array.isArray(val)) return val.flatMap((v) => v.split(',')).filter(Boolean);
      return val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }),
  tagIds: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((val) => {
      if (!val) return [] as string[];
      if (Array.isArray(val)) return val.flatMap((v) => v.split(',')).filter(Boolean);
      return val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }),
  selectAllEligible: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  messageType: z.enum(['TEMPLATE', 'SESSION_TEXT']).default('TEMPLATE'),
  templateId: uuidSchema.optional(),
});

export const createDraftBodySchema = z
  .object({
    draftId: uuidSchema.optional(),
    title: z.string().trim().max(150).nullable().optional(),
    messageType: z.enum(['TEMPLATE', 'SESSION_TEXT']).default('TEMPLATE'),
    messageBody: messageBodySchema.nullable().optional(),
    templateId: uuidSchema.nullable().optional(),
    templateVariables: templateVariablesSchema,
    contactIds: z.array(uuidSchema).max(500).optional().default([]),
    tagIds: z.array(uuidSchema).max(50).optional().default([]),
    scheduleMode: z.enum(['DRAFT', 'NOW', 'LATER']).optional().default('DRAFT'),
    scheduledDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format (YYYY-MM-DD)')
      .nullable()
      .optional(),
    scheduledTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:mm)')
      .nullable()
      .optional(),
    timezone: timezoneSchema,
  })
  .strict();

export const scheduleMessageBodySchema = z
  .object({
    draftId: uuidSchema.optional(),
    title: z.string().trim().max(150).nullable().optional(),
    messageType: z.enum(['TEMPLATE', 'SESSION_TEXT']).default('TEMPLATE'),
    messageBody: messageBodySchema.optional().default(''),
    templateId: uuidSchema.nullable().optional(),
    templateVariables: templateVariablesSchema,
    contactIds: z.array(uuidSchema).max(500).optional().default([]),
    tagIds: z.array(uuidSchema).max(50).optional().default([]),
    selectAllEligible: z.boolean().optional().default(false),
    scheduleMode: z.enum(['NOW', 'LATER']).default('LATER'),
    scheduledDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Scheduled date must use YYYY-MM-DD format')
      .optional(),
    scheduledTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/, 'Scheduled time must use HH:mm 24-hour format')
      .optional(),
    timezone: timezoneSchema,
  })
  .strict();

export const listMessagesQuerySchema = z.object({
  view: z.enum(['SCHEDULED', 'DRAFTS', 'SENT', 'FAILED', 'ALL']).default('SCHEDULED'),
  status: z
    .enum([
      'ALL',
      'DRAFT',
      'SCHEDULED',
      'PROCESSING',
      'SENT',
      'DELIVERED',
      'READ',
      'FAILED',
      'CANCELLED',
    ])
    .default('ALL'),
  search: z.string().trim().max(120).optional(),
  campaignId: uuidSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const editMessageBodySchema = z
  .object({
    title: z.string().trim().max(150).nullable().optional(),
    messageType: z.enum(['TEMPLATE', 'SESSION_TEXT']).optional(),
    messageBody: messageBodySchema.nullable().optional(),
    templateId: uuidSchema.nullable().optional(),
    templateVariables: z.array(z.string().trim().min(1).max(512)).max(20).optional(),
    contactIds: z.array(uuidSchema).max(500).optional(),
    tagIds: z.array(uuidSchema).max(50).optional(),
    scheduledDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format (YYYY-MM-DD)')
      .optional(),
    scheduledTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:mm)')
      .optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const claimDueJobsBodySchema = z
  .object({
    workerId: z.string().trim().min(2).max(100).default('n8n-scheduler'),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const listArchivedUserMessagesQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type CheckEligibilityQuery = z.infer<typeof checkEligibilityQuerySchema>;
export type CreateDraftBody = z.infer<typeof createDraftBodySchema>;
export type ScheduleMessageBody = z.infer<typeof scheduleMessageBodySchema>;
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;
export type EditMessageBody = z.infer<typeof editMessageBodySchema>;
export type ClaimDueJobsBody = z.infer<typeof claimDueJobsBodySchema>;
export type ListArchivedUserMessagesQuery = z.infer<typeof listArchivedUserMessagesQuerySchema>;
