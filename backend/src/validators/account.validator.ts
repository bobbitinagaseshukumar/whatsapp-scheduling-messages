import { z } from 'zod';
import { normalizedEmailSchema, otpSchema, strongPasswordSchema } from './auth.validator';

function isValidIanaTimezone(timezone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timezone is required')
  .max(64, 'Timezone identifier is too long')
  .refine(isValidIanaTimezone, 'Select a valid IANA timezone identifier (e.g., UTC, Asia/Kolkata)');

export const updateProfileBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(120, 'Full name must be at most 120 characters'),
    displayName: z
      .union([
        z.null(),
        z
          .string()
          .trim()
          .max(120, 'Display name must be at most 120 characters')
          .transform((val) => (val.length === 0 ? null : val)),
      ])
      .optional(),
    timezone: timezoneSchema,
  })
  .strict()
  .refine(
    (data) =>
      data.displayName === undefined || data.displayName === null || data.displayName.length >= 2,
    {
      message: 'Display name must be at least 2 characters when provided',
      path: ['displayName'],
    },
  );

export const requestChangePasswordOtpBodySchema = z
  .object({
    currentPassword: z
      .string()
      .max(128, 'Password length exceeds maximum limit')
      .optional()
      .default(''),
  })
  .strict();

export const changePasswordBodySchema = z
  .object({
    currentPassword: z
      .string()
      .max(128, 'Password length exceeds maximum limit')
      .optional()
      .default(''),
    otp: otpSchema,
    newPassword: strongPasswordSchema,
    confirmNewPassword: z.string().min(1, 'Please confirm your new password').max(128),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'New password and confirmation do not match',
    path: ['confirmNewPassword'],
  })
  .refine(
    (data) => data.currentPassword.length === 0 || data.newPassword !== data.currentPassword,
    {
      message: 'New password must differ from your current password',
      path: ['newPassword'],
    },
  );

export const requestChangeEmailOtpBodySchema = z
  .object({
    currentPassword: z
      .string()
      .max(128, 'Password length exceeds maximum limit')
      .optional()
      .default(''),
    newEmail: normalizedEmailSchema,
  })
  .strict();

export const changeEmailBodySchema = z
  .object({
    currentPassword: z
      .string()
      .max(128, 'Password length exceeds maximum limit')
      .optional()
      .default(''),
    newEmail: normalizedEmailSchema,
    otp: otpSchema,
  })
  .strict();

export const requestProfileChangeOtpBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(120, 'Full name cannot exceed 120 characters'),
    displayName: z
      .string()
      .trim()
      .max(120, 'Display name cannot exceed 120 characters')
      .optional()
      .nullable(),
    countryCode: z
      .string()
      .trim()
      .regex(/^\+\d{1,4}$/, 'Country code must be in +XX format')
      .optional()
      .nullable(),
    phoneNumber: z
      .string()
      .trim()
      .max(24, 'Phone number cannot exceed 24 characters')
      .optional()
      .nullable(),
    timezone: z
      .string()
      .trim()
      .min(2, 'Timezone is required')
      .max(80, 'Timezone cannot exceed 80 characters')
      .optional(),
  })
  .strict();

export const verifyProfileChangeOtpBodySchema = z
  .object({
    otp: otpSchema,
  })
  .strict();

export type RequestProfileChangeOtpInput = z.infer<typeof requestProfileChangeOtpBodySchema>;
export type VerifyProfileChangeOtpInput = z.infer<typeof verifyProfileChangeOtpBodySchema>;

export const sessionIdParamSchema = z.object({
  sessionId: z.string().uuid('Session ID must be a valid UUID'),
});

export const updateNotificationPreferencesBodySchema = z
  .object({
    emailSecurityAlerts: z
      .literal(true, {
        error: 'Security alert notifications are mandatory and cannot be disabled.',
      })
      .optional(),
    emailAccountActivity: z.boolean().optional(),
    emailDeliveryNotifications: z.boolean().optional(),
    emailScheduleReminders: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.emailSecurityAlerts !== undefined ||
      data.emailAccountActivity !== undefined ||
      data.emailDeliveryNotifications !== undefined ||
      data.emailScheduleReminders !== undefined,
    {
      message: 'At least one notification preference field must be provided',
    },
  );

export const userActivityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  category: z.enum(['ALL', 'SECURITY', 'ACCOUNT', 'ADMIN']).default('ALL'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileBodySchema>;
export type RequestChangePasswordOtpInput = z.infer<typeof requestChangePasswordOtpBodySchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordBodySchema>;
export type RequestChangeEmailOtpInput = z.infer<typeof requestChangeEmailOtpBodySchema>;
export type ChangeEmailInput = z.infer<typeof changeEmailBodySchema>;
export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesBodySchema
>;
export type UserActivityQuery = z.infer<typeof userActivityQuerySchema>;
