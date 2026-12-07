import type { AccountStatus, UserRole } from './common';

export interface AuthUser {
  id: string;
  email: string;
  emailMasked?: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
}

export interface RegisterPayload {
  fullName: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  firebaseIdToken?: string;
  acceptTerms: boolean;
}

export interface RegisterResponse {
  userId: string;
  emailMasked: string;
  accountStatus: AccountStatus;
  emailSent: boolean;
  emailDeliveryStatus: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  message: string;
}

export interface VerifyEmailPayload {
  email: string;
  otp: string;
}

export interface VerifyEmailResponse {
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailMasked: string;
  emailNotificationSent: boolean;
  message: string;
}

export interface ResendVerificationResponse {
  emailSent: boolean;
  cooldownSeconds: number;
  message: string;
}

export interface LoginPayload {
  email?: string;
  password?: string;
  firebaseIdToken?: string;
  rememberMe?: boolean;
}

export interface LoginResponse {
  authenticated: true;
  user: AuthUser;
  csrfToken: string;
  migratedToFirebase?: boolean;
}

export type GoogleAuthResponse =
  | {
      authenticated: true;
      user: AuthUser;
      csrfToken: string;
    }
  | {
      authenticated: false;
      pendingApproval: true;
      accountStatus: AccountStatus;
      emailMasked: string;
      emailNotificationSent: boolean;
      message: string;
    };

export interface MeResponse {
  authenticated: true;
  user: AuthUser;
  csrfToken: string;
}

export interface AccountStatusResponse {
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailMasked: string;
  fullName: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ResetPasswordPayload {
  email: string;
  otp: string;
  newPassword: string;
  confirmNewPassword: string;
}
