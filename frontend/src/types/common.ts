export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'USER' | 'SUPPORT';

export type AccountStatus =
  'EMAIL_VERIFICATION_PENDING' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';

export type IntegrationReadiness = 'configured' | 'not_configured';

export interface FirebasePublicWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface ApiHealthPayload {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  integrations: {
    supabase: IntegrationReadiness;
    database: IntegrationReadiness;
    firebase?: IntegrationReadiness;
    securitySecrets: IntegrationReadiness;
    brevo: IntegrationReadiness;
    metaWhatsapp: IntegrationReadiness;
    n8n: IntegrationReadiness;
  };
  authConfig?: {
    firebaseConfigured: boolean;
    firebaseProjectId: string | null;
    firebaseWebConfig?: FirebasePublicWebConfig | null;
  };
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ field?: string; message: string }>;
    requestId?: string;
  };
}
