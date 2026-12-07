import { z } from 'zod';

export const COUNTRY_CODE_OPTIONS = [
  { value: '', label: 'Include +country code in number' },
  { value: '+1', label: '+1 (US / Canada)' },
  { value: '+91', label: '+91 (India)' },
  { value: '+44', label: '+44 (United Kingdom)' },
  { value: '+971', label: '+971 (United Arab Emirates)' },
  { value: '+65', label: '+65 (Singapore)' },
  { value: '+61', label: '+61 (Australia)' },
  { value: '+49', label: '+49 (Germany)' },
  { value: '+33', label: '+33 (France)' },
  { value: '+81', label: '+81 (Japan)' },
  { value: '+55', label: '+55 (Brazil)' },
] as const;

function hasFormulaPrefix(val: string): boolean {
  const trimmedStart = val.replace(/^ +/, '');
  return (
    /^[=@\t\r]/.test(val) || /^[=@\t\r]/.test(trimmedStart) || /^[+-][^0-9\s(]/.test(trimmedStart)
  );
}

export const contactFormSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Contact name must be at least 2 characters')
    .max(150, 'Contact name must be at most 150 characters')
    .refine(
      (val) => !hasFormulaPrefix(val),
      'Contact name cannot start with formula characters (=, @, +, -)',
    ),
  defaultCountryCode: z.string().trim().optional(),
  phoneNumber: z
    .string()
    .trim()
    .min(5, 'WhatsApp phone number is required')
    .max(35, 'Phone number is too long')
    .refine(
      (val) => /^\+?[\d\s().-]+$/.test(val),
      'Enter a valid phone number containing digits and international prefix',
    ),
  email: z
    .string()
    .trim()
    .max(254, 'Email address is too long')
    .refine(
      (val) => val.length === 0 || z.string().email().safeParse(val).success,
      'Enter a valid email address',
    ),
  company: z
    .string()
    .trim()
    .max(150, 'Company name must be at most 150 characters')
    .refine((val) => val.length === 0 || !hasFormulaPrefix(val), 'Invalid formula syntax'),
  notes: z
    .string()
    .trim()
    .max(2000, 'Notes must be at most 2000 characters')
    .refine((val) => val.length === 0 || !hasFormulaPrefix(val), 'Invalid formula syntax'),
});

export const optInConsentSchema = z.object({
  consentSource: z
    .string()
    .trim()
    .min(2, 'Consent source is required (e.g., Web Form, WhatsApp Chat)')
    .max(100, 'Consent source is too long'),
  consentNote: z.string().trim().max(1000, 'Note must be at most 1000 characters'),
});

export const optOutConsentSchema = z.object({
  consentSource: z.string().trim().min(2, 'Opt-out source is required').max(100),
  optOutReason: z.string().trim().max(500, 'Reason must be at most 500 characters'),
});

export const tagFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Tag name is required')
    .max(60, 'Tag name must be at most 60 characters')
    .refine((val) => !hasFormulaPrefix(val), 'Invalid characters at start of tag name'),
});

export type ContactFormValues = z.infer<typeof contactFormSchema>;
export type OptInConsentFormValues = z.infer<typeof optInConsentSchema>;
export type OptOutConsentFormValues = z.infer<typeof optOutConsentSchema>;
export type TagFormValues = z.infer<typeof tagFormSchema>;
