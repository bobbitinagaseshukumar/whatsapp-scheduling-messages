import type { AccountStatus } from './accountStatus';
import type { UserRole } from './roles';

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  };
}

export interface AuthenticatedActor {
  userId: string;
  email: string;
  fullName?: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified?: boolean;
  sessionId: string | null;
  csrfTokenHash?: string;
  firebaseUid?: string | null;
  authMethod?: 'cookie_session' | 'firebase_bearer';
  authTimeSeconds?: number | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      actor?: AuthenticatedActor;
      requestId?: string;
    }
  }
}
