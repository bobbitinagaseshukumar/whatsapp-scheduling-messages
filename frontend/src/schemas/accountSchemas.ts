import { z } from 'zod';
import { emailSchema, otpCodeSchema, passwordPolicySchema } from './authSchemas';

export const COMMON_IANA_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
] as const;

export function buildTimezoneOptions(currentTimezone?: string | null) {
  const set = new Set<string>(COMMON_IANA_TIMEZONES);
  try {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browserTz) {
      set.add(browserTz);
    }
  } catch {
    // Ignore unsupported environment timezone resolution
  }
  if (currentTimezone) {
    set.add(currentTimezone);
  }

  return Array.from(set).map((tz) => ({
    value: tz,
    label: tz.replaceAll('_', ' '),
  }));
}

export const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120, 'Full name must be at most 120 characters'),
  displayName: z
    .string()
    .trim()
    .max(120, 'Display name must be at most 120 characters')
    .refine((val) => val.length === 0 || val.length >= 2, {
      message: 'Display name must be at least 2 characters when provided',
    }),
  timezone: z.string().trim().min(1, 'Please select a timezone'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    otp: otpCodeSchema,
    newPassword: passwordPolicySchema,
    confirmNewPassword: z.string().min(1, 'Please confirm your new password').max(128),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'New password and confirmation do not match',
    path: ['confirmNewPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

export const changePasswordStepOneSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordPolicySchema,
    confirmNewPassword: z.string().min(1, 'Please confirm your new password').max(128),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'New password and confirmation do not match',
    path: ['confirmNewPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

export const changeEmailStepOneSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newEmail: emailSchema,
});

export const changeEmailSchema = changeEmailStepOneSchema.extend({
  otp: otpCodeSchema,
});

export type UpdateProfileFormValues = z.infer<typeof updateProfileSchema>;
export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
export type ChangeEmailFormValues = z.infer<typeof changeEmailSchema>;
