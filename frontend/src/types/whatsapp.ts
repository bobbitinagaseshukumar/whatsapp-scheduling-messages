export type WhatsAppConnectionStatus = 'CONNECTED' | 'EXPIRED' | 'ERROR' | 'DISCONNECTED';

export interface MetaPublicSdkConfig {
  embeddedSignupReady: boolean;
  encryptionReady: boolean;
  appId: string | null;
  configId: string | null;
  graphApiVersion: string;
}

export interface SafeWhatsAppConnection {
  id: string;
  wabaId: string;
  metaBusinessId: string | null;
  businessDisplayName: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  codeVerificationStatus: string | null;
  qualityRating: string | null;
  connectionStatus: WhatsAppConnectionStatus;
  statusReason: string | null;
  tokenExpiresAt: string | null;
  lastVerifiedAt: string | null;
  connectedAt: string;
  disconnectedAt: string | null;
}

export interface WhatsAppConnectionStateResponse {
  config: MetaPublicSdkConfig;
  connection: SafeWhatsAppConnection | null;
  connectionPolicy: {
    maxActiveConnectionsPerUser: 1;
  };
}

export interface InitiateWhatsAppConnectionResponse {
  onboardingSessionId: string;
  stateNonce: string;
  expiresAt: string;
  metaSdkConfig: {
    appId: string;
    configId: string;
    graphApiVersion: string;
  };
}

export interface CompleteWhatsAppConnectionPayload {
  onboardingSessionId: string;
  stateNonce: string;
  authorizationCode: string;
  hintWabaId?: string;
  hintPhoneNumberId?: string;
  hintBusinessId?: string;
}
