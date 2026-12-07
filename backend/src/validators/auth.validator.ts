import { z } from 'zod';

export const normalizedEmailSchema = z
  .string()
  .trim()
  .min(3, 'Email address is required')
  .max(254, 'Email address is too long')
  .email('Enter a valid email address')
  .transform((value) => value.toLowerCase());

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Verification code must be a 6-digit number');

export const registerBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(120, 'Full name must be at most 120 characters'),
    email: normalizedEmailSchema.optional(),
    password: strongPasswordSchema.optional(),
    confirmPassword: z.string().min(1, 'Please confirm your password').optional(),
    firebaseIdToken: z.string().trim().min(20).max(4096).optional(),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms of Service and Privacy Policy' }),
    }),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.firebaseIdToken) {
      return;
    }
    if (!data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Email address is required',
        path: ['email'],
      });
    }
    if (!data.password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must be at least 8 characters long',
        path: ['password'],
      });
    }
    if (!data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please confirm your password',
        path: ['confirmPassword'],
      });
    } else if (data.password && data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Passwords do not match',
        path: ['confirmPassword'],
      });
    }
  });

export const verifyEmailBodySchema = z.object({
  email: normalizedEmailSchema,
  otp: otpSchema,
});

export const resendVerificationBodySchema = z.object({
  email: normalizedEmailSchema,
});

export const loginBodySchema = z
  .object({
    email: normalizedEmailSchema.optional(),
    password: z.string().min(1, 'Password is required').max(128).optional(),
    firebaseIdToken: z.string().trim().min(20).max(4096).optional(),
    rememberMe: z.boolean().optional().default(false),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.firebaseIdToken) {
      return;
    }
    if (!data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Email address is required',
        path: ['email'],
      });
    }
    if (!data.password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password is required',
        path: ['password'],
      });
    }
  });

export const firebaseSessionBodySchema = z
  .object({
    firebaseIdToken: z.string().trim().min(20).max(4096),
    rememberMe: z.boolean().optional().default(false),
  })
  .strict();

export const forgotPasswordBodySchema = z.object({
  email: normalizedEmailSchema,
});

export const resetPasswordBodySchema = z
  .object({
    email: normalizedEmailSchema,
    otp: otpSchema,
    newPassword: strongPasswordSchema,
    confirmNewPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'Passwords do not match',
    path: ['confirmNewPassword'],
  });

export const adminLoginVerifyOtpBodySchema = z
  .object({
    challengeToken: z.string().trim().min(20).max(2048),
    otp: otpSchema,
  })
  .strict();

export const adminLoginResendOtpBodySchema = z
  .object({
    challengeToken: z.string().trim().min(20).max(2048),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerBodySchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailBodySchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationBodySchema>;
export type LoginInput = z.infer<typeof loginBodySchema>;
export type FirebaseSessionInput = z.infer<typeof firebaseSessionBodySchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordBodySchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordBodySchema>;
export type AdminLoginVerifyOtpInput = z.infer<typeof adminLoginVerifyOtpBodySchema>;
export type AdminLoginResendOtpInput = z.infer<typeof adminLoginResendOtpBodySchema>;
