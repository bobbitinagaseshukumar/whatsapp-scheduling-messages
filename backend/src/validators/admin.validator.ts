import { z } from 'zod';
import { paginationQuerySchema } from './common.validator';

export const approvalIdParamSchema = z.object({
  approvalId: z.string().uuid('Invalid approval request ID'),
});

export const adminUserIdParamSchema = z.object({
  userId: z.string().uuid('Invalid user ID'),
});

export const listApprovalsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'ALL']).default('PENDING'),
  search: z.string().trim().max(120).optional(),
});

export const approveRegistrationBodySchema = z.object({
  internalNote: z
    .string()
    .trim()
    .max(500, 'Internal note must be at most 500 characters')
    .optional(),
});

export const rejectRegistrationBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'A rejection reason of at least 3 characters is required')
    .max(500, 'Rejection reason must be at most 500 characters'),
  internalNote: z
    .string()
    .trim()
    .max(500, 'Internal note must be at most 500 characters')
    .optional(),
});

export const listUsersQuerySchema = paginationQuerySchema.extend({
  status: z
    .enum([
      'ALL',
      'EMAIL_VERIFICATION_PENDING',
      'PENDING_APPROVAL',
      'APPROVED',
      'REJECTED',
      'SUSPENDED',
    ])
    .default('ALL'),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(['newest', 'oldest', 'name', 'lastLogin', 'status']).default('newest'),
});

export const suspendUserBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'A suspension reason of at least 3 characters is required')
    .max(500, 'Suspension reason must be at most 500 characters'),
  internalNote: z
    .string()
    .trim()
    .max(500, 'Internal note must be at most 500 characters')
    .optional(),
});

export const reactivateUserBodySchema = z.object({
  internalNote: z
    .string()
    .trim()
    .max(500, 'Internal note must be at most 500 characters')
    .optional(),
});

export const listAuditLogsQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(80).optional(),
  actorUserId: z.string().uuid('Invalid actorUserId').optional(),
  targetUserId: z.string().uuid('Invalid targetUserId').optional(),
  search: z.string().trim().max(120).optional(),
});

export const auditLogIdParamSchema = z.object({
  logId: z.string().uuid('Invalid audit log ID'),
});

export const deleteAuditLogsQuerySchema = z.object({
  action: z.string().trim().max(80).optional(),
  olderThanDays: z.coerce.number().int().min(1).max(3650).optional(),
});

export const auditLoggingToggleBodySchema = z.object({
  enabled: z.boolean(),
});

export const deleteApprovalsQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'REVIEWED', 'ALL']).default('REVIEWED'),
});

export const adminMessageIdParamSchema = z.object({
  messageId: z.string().uuid('Invalid scheduled message ID'),
});

export const adminMessagesQuerySchema = paginationQuerySchema.extend({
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
  userId: z.string().uuid('Invalid userId').optional(),
});

export const deleteAdminMessagesQuerySchema = z.object({
  status: z
    .enum(['ALL', 'DRAFT', 'SCHEDULED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED'])
    .default('ALL'),
  userId: z.string().uuid('Invalid userId').optional(),
  olderThanDays: z.coerce.number().int().min(1).max(3650).optional(),
});

export type ListApprovalsQuery = z.infer<typeof listApprovalsQuerySchema>;
export type ApproveRegistrationInput = z.infer<typeof approveRegistrationBodySchema>;
export type RejectRegistrationInput = z.infer<typeof rejectRegistrationBodySchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type SuspendUserInput = z.infer<typeof suspendUserBodySchema>;
export type ReactivateUserInput = z.infer<typeof reactivateUserBodySchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
export type DeleteAuditLogsQuery = z.infer<typeof deleteAuditLogsQuerySchema>;
export type AuditLoggingToggleInput = z.infer<typeof auditLoggingToggleBodySchema>;
export type DeleteApprovalsQuery = z.infer<typeof deleteApprovalsQuerySchema>;
export type AdminMessagesQuery = z.infer<typeof adminMessagesQuerySchema>;
export type DeleteAdminMessagesQuery = z.infer<typeof deleteAdminMessagesQuerySchema>;
