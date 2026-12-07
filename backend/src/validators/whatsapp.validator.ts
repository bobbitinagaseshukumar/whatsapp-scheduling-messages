import { z } from 'zod';

export const completeWhatsAppConnectionBodySchema = z
  .object({
    onboardingSessionId: z.string().uuid('Invalid WhatsApp onboarding session ID'),
    stateNonce: z
      .string()
      .trim()
      .min(16, 'Invalid onboarding state nonce')
      .max(128, 'Invalid onboarding state nonce'),
    authorizationCode: z
      .string()
      .trim()
      .min(6, 'Valid Meta authorization code is required')
      .max(2048, 'Authorization code exceeds maximum length'),
    hintWabaId: z
      .string()
      .trim()
      .regex(/^\d{5,32}$/, 'Invalid Meta WABA identifier format')
      .optional(),
    hintPhoneNumberId: z
      .string()
      .trim()
      .regex(/^\d{5,32}$/, 'Invalid Meta phone number ID format')
      .optional(),
    hintBusinessId: z
      .string()
      .trim()
      .regex(/^\d{5,32}$/, 'Invalid Meta business ID format')
      .optional(),
  })
  .strict();

export const connectionIdParamSchema = z.object({
  connectionId: z.string().uuid('Connection ID must be a valid UUID'),
});

export type CompleteWhatsAppConnectionBody = z.infer<typeof completeWhatsAppConnectionBodySchema>;
