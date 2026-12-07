import type {
  FieldValues,
  Path,
  UseFormClearErrors,
  UseFormRegister,
  UseFormTrigger,
} from 'react-hook-form';
import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email address is required')
  .max(254, 'Email address is too long')
  .email('Enter a valid email address')
  .transform((value) => value.toLowerCase());

export const passwordPolicySchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Include at least one uppercase letter')
  .regex(/[a-z]/, 'Include at least one lowercase letter')
  .regex(/[0-9]/, 'Include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Include at least one special character');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit verification code');

export const registerFormSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(120, 'Full name must be at most 120 characters'),
    email: emailSchema,
    password: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    acceptTerms: z.boolean().refine((val) => val === true, {
      message: 'You must accept the Terms of Service and Privacy Policy',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const verifyEmailFormSchema = z.object({
  email: emailSchema,
  otp: otpCodeSchema,
});

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().default(false),
});

export const forgotPasswordFormSchema = z.object({
  email: emailSchema,
});

export const resetPasswordFormSchema = z
  .object({
    email: emailSchema,
    otp: otpCodeSchema,
    newPassword: passwordPolicySchema,
    confirmNewPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'Passwords do not match',
    path: ['confirmNewPassword'],
  });

export type RegisterFormValues = z.infer<typeof registerFormSchema>;
export type VerifyEmailFormValues = z.infer<typeof verifyEmailFormSchema>;
export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

/**
 * Validates email once the user finishes entering it (on blur/submit), rather than
 * showing red errors on the first keystroke; while an error is visible, typing clears
 * it immediately once corrected.
 */
export function registerLiveEmailField<TFieldValues extends FieldValues>(
  registerFn: UseFormRegister<TFieldValues>,
  triggerFn: UseFormTrigger<TFieldValues>,
  clearErrorsFn: UseFormClearErrors<TFieldValues>,
  hasEmailError = false,
  fieldName: Path<TFieldValues> = 'email' as Path<TFieldValues>,
) {
  return registerFn(fieldName, {
    onChange: (event: { target: { value: string } }) => {
      const trimmed = event.target.value.trim();
      if (trimmed.length === 0) {
        clearErrorsFn(fieldName);
      } else if (hasEmailError) {
        void triggerFn(fieldName);
      }
    },
    onBlur: (event: { target: { value: string } }) => {
      if (event.target.value.trim().length > 0) {
        void triggerFn(fieldName);
      }
    },
  });
}
