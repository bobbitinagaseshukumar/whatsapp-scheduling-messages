import { z } from 'zod';

export const adminReasonSchema = z
  .string()
  .trim()
  .min(3, 'Please provide a reason (minimum 3 characters)')
  .max(500, 'Reason must be at most 500 characters');

export const adminInternalNoteSchema = z
  .string()
  .trim()
  .max(500, 'Internal note must be at most 500 characters')
  .optional();

export const adminApproveFormSchema = z.object({
  internalNote: adminInternalNoteSchema,
});

export const adminRejectOrSuspendFormSchema = z.object({
  reason: adminReasonSchema,
  internalNote: adminInternalNoteSchema,
});
