import { apiRequest } from '../api/client';
import type {
  AccountStatusResponse,
  ForgotPasswordPayload,
  GoogleAuthResponse,
  LoginPayload,
  LoginResponse,
  MeResponse,
  RegisterPayload,
  RegisterResponse,
  ResendVerificationResponse,
  ResetPasswordPayload,
  VerifyEmailPayload,
  VerifyEmailResponse,
} from '../types/auth';

export function maskEmailDisplay(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  if (local.length <= 2) return `${local[0] ?? '*'}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

export const authService = {
  async register(payload: RegisterPayload): Promise<RegisterResponse> {
    const response = await apiRequest<RegisterResponse>('/auth/register', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async verifyEmail(payload: VerifyEmailPayload): Promise<VerifyEmailResponse> {
    const response = await apiRequest<VerifyEmailResponse>('/auth/verify-email', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async resendVerification(email: string): Promise<ResendVerificationResponse> {
    const response = await apiRequest<ResendVerificationResponse>('/auth/resend-verification', {
      method: 'POST',
      body: { email },
    });
    return response.data;
  },

  async login(payload: LoginPayload): Promise<LoginResponse> {
    const response = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async googleAuth(payload: {
    firebaseIdToken: string;
    rememberMe?: boolean;
  }): Promise<GoogleAuthResponse> {
    const response = await apiRequest<GoogleAuthResponse>('/auth/google', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async logout(csrfToken?: string): Promise<void> {
    await apiRequest<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST',
      csrfToken,
    });
  },

  async getMe(): Promise<MeResponse> {
    const response = await apiRequest<MeResponse>('/auth/me', {
      method: 'GET',
    });
    return response.data;
  },

  async getAccountStatus(): Promise<AccountStatusResponse> {
    const response = await apiRequest<AccountStatusResponse>('/auth/account-status', {
      method: 'GET',
    });
    return response.data;
  },

  async forgotPassword(payload: ForgotPasswordPayload): Promise<{ message: string }> {
    const response = await apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async resetPassword(
    payload: ResetPasswordPayload,
  ): Promise<{ message: string; notificationSent: boolean }> {
    const response = await apiRequest<{ message: string; notificationSent: boolean }>(
      '/auth/reset-password',
      {
        method: 'POST',
        body: payload,
      },
    );
    return response.data;
  },
};
