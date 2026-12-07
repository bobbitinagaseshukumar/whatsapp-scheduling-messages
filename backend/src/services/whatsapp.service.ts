import crypto from 'node:crypto';
import {
  defaultMetaGraphClient,
  type MetaGraphClient,
  type MetaPublicSdkConfig,
} from '../integrations/meta/metaClient';
import {
  defaultWhatsAppRepository,
  type WhatsAppConnectionRecord,
  type WhatsAppConnectionStatus,
  type WhatsAppRepository,
} from '../repositories/whatsapp.repository';
import {
  AppError,
  BadRequestError,
  IntegrationNotConfiguredError,
  NotFoundError,
} from '../utils/appError';
import { generateOpaqueToken, hashOtp } from '../utils/crypto';
import { logger } from '../utils/logger';
import { defaultWhatsAppTokenCipher, type WhatsAppTokenCipher } from '../utils/tokenCrypto';
import type { RequestMetadata } from './userDashboard.service';

export interface SafeWhatsAppConnectionDto {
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
  connection: SafeWhatsAppConnectionDto | null;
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

export interface CompleteWhatsAppConnectionInput {
  onboardingSessionId: string;
  stateNonce: string;
  authorizationCode: string;
  hintWabaId?: string;
  hintPhoneNumberId?: string;
  hintBusinessId?: string;
}

const REQUIRED_META_SCOPES = ['whatsapp_business_management', 'whatsapp_business_messaging'];
const ONBOARDING_SESSION_TTL_MINUTES = 15;

function serializeSafeConnection(record: WhatsAppConnectionRecord): SafeWhatsAppConnectionDto {
  return {
    id: record.id,
    wabaId: record.wabaId,
    metaBusinessId: record.metaBusinessId,
    businessDisplayName: record.businessDisplayName,
    phoneNumberId: record.phoneNumberId,
    displayPhoneNumber: record.displayPhoneNumber,
    verifiedName: record.verifiedName,
    codeVerificationStatus: record.codeVerificationStatus,
    qualityRating: record.qualityRating,
    connectionStatus: record.connectionStatus,
    statusReason: record.statusReason,
    tokenExpiresAt: record.tokenExpiresAt ? record.tokenExpiresAt.toISOString() : null,
    lastVerifiedAt: record.lastVerifiedAt ? record.lastVerifiedAt.toISOString() : null,
    connectedAt: record.connectedAt.toISOString(),
    disconnectedAt: record.disconnectedAt ? record.disconnectedAt.toISOString() : null,
  };
}

function timingSafeEqualsHex(expectedHex: string, candidateHex: string): boolean {
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const candidateBuf = Buffer.from(candidateHex, 'hex');
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

export class WhatsAppService {
  constructor(
    private readonly repo: WhatsAppRepository = defaultWhatsAppRepository,
    private readonly metaClient: MetaGraphClient = defaultMetaGraphClient,
    private readonly tokenCipher: WhatsAppTokenCipher = defaultWhatsAppTokenCipher,
  ) {}

  private assertMetaAndEncryptionReady(): {
    appId: string;
    configId: string;
    graphApiVersion: string;
  } {
    if (!this.tokenCipher.isConfigured()) {
      throw new IntegrationNotConfiguredError('WhatsApp token encryption key');
    }

    const sdkConfig = this.metaClient.getPublicSdkConfig();
    if (!sdkConfig.embeddedSignupReady || !sdkConfig.appId || !sdkConfig.configId) {
      throw new IntegrationNotConfiguredError('Meta WhatsApp Embedded Signup');
    }

    return {
      appId: sdkConfig.appId,
      configId: sdkConfig.configId,
      graphApiVersion: sdkConfig.graphApiVersion,
    };
  }

  async getConnectionState(userId: string): Promise<WhatsAppConnectionStateResponse> {
    const baseConfig = this.metaClient.getPublicSdkConfig();
    const activeConnection = await this.repo.getActiveConnectionByUserId(userId);

    return {
      config: {
        ...baseConfig,
        encryptionReady: this.tokenCipher.isConfigured(),
        embeddedSignupReady: baseConfig.embeddedSignupReady && this.tokenCipher.isConfigured(),
      },
      connection: activeConnection ? serializeSafeConnection(activeConnection) : null,
      connectionPolicy: {
        maxActiveConnectionsPerUser: 1,
      },
    };
  }

  async initiateConnection(
    userId: string,
    meta: RequestMetadata,
  ): Promise<InitiateWhatsAppConnectionResponse> {
    const sdkConfig = this.assertMetaAndEncryptionReady();

    const existingActive = await this.repo.getActiveConnectionByUserId(userId);
    if (existingActive) {
      throw new AppError({
        statusCode: 409,
        code: 'WHATSAPP_ALREADY_CONNECTED',
        message:
          'You already have an active WhatsApp Business connection. Disconnect it first before linking another number.',
      });
    }

    const stateNonce = generateOpaqueToken(24);
    const stateNonceHash = hashOtp(userId, 'WHATSAPP_EMBEDDED_SIGNUP', stateNonce);
    const expiresAt = new Date(Date.now() + ONBOARDING_SESSION_TTL_MINUTES * 60 * 1000);

    const session = await this.repo.createOnboardingSession({
      userId,
      stateNonceHash,
      expiresAt,
      auditLog: {
        actorUserId: userId,
        targetUserId: userId,
        action: 'WHATSAPP_CONNECTION_INITIATED',
        entityType: 'WHATSAPP_ONBOARDING_SESSION',
        entityId: null,
        metadata: {
          graphApiVersion: sdkConfig.graphApiVersion,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });

    return {
      onboardingSessionId: session.id,
      stateNonce,
      expiresAt: session.expiresAt.toISOString(),
      metaSdkConfig: sdkConfig,
    };
  }

  private async recordConnectionFailureAudit(
    userId: string,
    reasonCode: string,
    meta: RequestMetadata,
  ): Promise<void> {
    await this.repo
      .recordAuditLog({
        actorUserId: userId,
        targetUserId: userId,
        action: 'WHATSAPP_CONNECTION_FAILED',
        entityType: 'WHATSAPP_CONNECTION',
        entityId: null,
        metadata: {
          reasonCode,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      })
      .catch(() => undefined);
  }

  async completeConnection(
    userId: string,
    input: CompleteWhatsAppConnectionInput,
    meta: RequestMetadata,
  ): Promise<SafeWhatsAppConnectionDto> {
    const sdkConfig = this.assertMetaAndEncryptionReady();

    // Verify onboarding session ownership, single-use nonce, and expiration BEFORE calling Meta
    const consumeOutcome = await this.repo.consumeOnboardingSession({
      onboardingSessionId: input.onboardingSessionId,
      userId,
      verifyStateNonceHash: (expectedHash) =>
        timingSafeEqualsHex(
          expectedHash,
          hashOtp(userId, 'WHATSAPP_EMBEDDED_SIGNUP', input.stateNonce),
        ),
    });

    if (consumeOutcome.status !== 'CONSUMED') {
      await this.recordConnectionFailureAudit(userId, `ONBOARDING_${consumeOutcome.status}`, meta);
      throw new AppError({
        statusCode: 400,
        code: 'INVALID_ONBOARDING_SESSION',
        message:
          consumeOutcome.status === 'EXPIRED'
            ? 'Your WhatsApp connection session expired. Start the connection flow again.'
            : consumeOutcome.status === 'ALREADY_CONSUMED'
              ? 'This authorization response has already been processed.'
              : 'Invalid WhatsApp onboarding session state. Start the connection flow again.',
      });
    }

    const existingUserConnection = await this.repo.getActiveConnectionByUserId(userId);
    if (existingUserConnection) {
      await this.recordConnectionFailureAudit(userId, 'DUPLICATE_USER_CONNECTION', meta);
      throw new AppError({
        statusCode: 409,
        code: 'WHATSAPP_ALREADY_CONNECTED',
        message:
          'You already have an active WhatsApp Business connection. Disconnect it first before connecting another account.',
      });
    }

    let exchangedToken: Awaited<ReturnType<MetaGraphClient['exchangeAuthorizationCode']>>;
    try {
      exchangedToken = await this.metaClient.exchangeAuthorizationCode(input.authorizationCode);
    } catch (error) {
      await this.recordConnectionFailureAudit(userId, 'TOKEN_EXCHANGE_FAILED', meta);
      throw error;
    }

    let tokenInfo: Awaited<ReturnType<MetaGraphClient['debugAccessToken']>>;
    try {
      tokenInfo = await this.metaClient.debugAccessToken(exchangedToken.accessToken);
    } catch (error) {
      await this.recordConnectionFailureAudit(userId, 'DEBUG_TOKEN_FAILED', meta);
      throw error;
    }

    if (!tokenInfo.isValid || tokenInfo.appId !== sdkConfig.appId) {
      await this.recordConnectionFailureAudit(userId, 'INVALID_META_TOKEN', meta);
      throw new AppError({
        statusCode: 403,
        code: 'META_INVALID_TOKEN',
        message: 'Meta token verification failed or does not belong to this application.',
      });
    }

    const grantedScopeSet = new Set(tokenInfo.scopes);
    const hasAllPermissions = REQUIRED_META_SCOPES.every((scope) => grantedScopeSet.has(scope));
    if (!hasAllPermissions) {
      await this.recordConnectionFailureAudit(userId, 'MISSING_PERMISSIONS', meta);
      throw new AppError({
        statusCode: 403,
        code: 'META_MISSING_PERMISSIONS',
        message:
          'Required WhatsApp Business permissions (whatsapp_business_management and whatsapp_business_messaging) were not granted.',
      });
    }

    // Never trust browser-submitted IDs blindly: verify WABA ID against Meta token's authorized WABA IDs
    const authorizedWabaIds = tokenInfo.authorizedWabaIds;
    if (authorizedWabaIds.length === 0) {
      await this.recordConnectionFailureAudit(userId, 'NO_AUTHORIZED_WABA', meta);
      throw new AppError({
        statusCode: 422,
        code: 'META_UNSUPPORTED_ACCOUNT',
        message:
          'No eligible WhatsApp Business Account was shared in this Meta authorization. Complete Business Portfolio and WABA onboarding during Embedded Signup.',
      });
    }

    let selectedWabaId: string;
    if (input.hintWabaId) {
      if (!authorizedWabaIds.includes(input.hintWabaId)) {
        await this.recordConnectionFailureAudit(userId, 'UNVERIFIED_WABA_HINT', meta);
        throw new AppError({
          statusCode: 403,
          code: 'META_UNVERIFIED_ASSET',
          message:
            'The submitted WhatsApp Business Account is not authorized by your verified Meta grant.',
        });
      }
      selectedWabaId = input.hintWabaId;
    } else {
      selectedWabaId = authorizedWabaIds[0]!;
    }

    let wabaDetails: Awaited<ReturnType<MetaGraphClient['getWabaAccount']>>;
    let phoneNumbers: Awaited<ReturnType<MetaGraphClient['getWabaPhoneNumbers']>>;
    try {
      [wabaDetails, phoneNumbers] = await Promise.all([
        this.metaClient.getWabaAccount(selectedWabaId, exchangedToken.accessToken),
        this.metaClient.getWabaPhoneNumbers(selectedWabaId, exchangedToken.accessToken),
      ]);
    } catch (error) {
      await this.recordConnectionFailureAudit(userId, 'ASSET_VERIFICATION_FAILED', meta);
      throw error;
    }

    if (phoneNumbers.length === 0) {
      await this.recordConnectionFailureAudit(userId, 'NO_PHONE_NUMBER_FOUND', meta);
      throw new AppError({
        statusCode: 422,
        code: 'META_UNSUPPORTED_ACCOUNT',
        message:
          'Your selected WhatsApp Business Account has no registered WhatsApp phone numbers yet. Add and verify a phone number in Meta Business Manager first.',
      });
    }

    let selectedPhone: (typeof phoneNumbers)[number];
    if (input.hintPhoneNumberId) {
      const matched = phoneNumbers.find((p) => p.phoneNumberId === input.hintPhoneNumberId);
      if (!matched) {
        await this.recordConnectionFailureAudit(userId, 'UNVERIFIED_PHONE_HINT', meta);
        throw new AppError({
          statusCode: 403,
          code: 'META_UNVERIFIED_ASSET',
          message:
            'The submitted WhatsApp phone number could not be verified under your authorized Business Account.',
        });
      }
      selectedPhone = matched;
    } else if (phoneNumbers.length === 1) {
      selectedPhone = phoneNumbers[0]!;
    } else {
      // Pick first verified number if multiple exist on WABA without hint
      selectedPhone =
        phoneNumbers.find((p) => p.codeVerificationStatus === 'VERIFIED') ?? phoneNumbers[0]!;
    }

    const existingPhoneOwner = await this.repo.findActiveConnectionOwnerByPhoneNumberId(
      selectedPhone.phoneNumberId,
    );
    if (existingPhoneOwner) {
      await this.recordConnectionFailureAudit(userId, 'DUPLICATE_PHONE_NUMBER', meta);
      throw new AppError({
        statusCode: 409,
        code: 'DUPLICATE_PHONE_NUMBER',
        message:
          existingPhoneOwner.userId === userId
            ? 'This WhatsApp phone number is already connected to your account.'
            : 'This WhatsApp phone number is already connected to another workspace account.',
      });
    }

    const connectionId = crypto.randomUUID();
    const encryptedToken = this.tokenCipher.encryptToken(exchangedToken.accessToken, {
      userId,
      connectionId,
    });
    const tokenExpiresAt = tokenInfo.expiresAt ?? exchangedToken.expiresAt;
    const verifiedBusinessId = wabaDetails.businessId ?? tokenInfo.authorizedBusinessIds[0] ?? null;
    const businessDisplayName = wabaDetails.businessName || wabaDetails.name;

    const persisted = await this.repo.persistVerifiedConnection({
      connectionId,
      userId,
      wabaId: wabaDetails.wabaId,
      metaBusinessId: verifiedBusinessId,
      businessName: businessDisplayName,
      wabaVerificationStatus: wabaDetails.verificationStatus,
      accountReviewStatus: wabaDetails.accountReviewStatus,
      phoneNumberId: selectedPhone.phoneNumberId,
      displayPhoneNumber: selectedPhone.displayPhoneNumber,
      verifiedName: selectedPhone.verifiedName,
      businessDisplayName,
      codeVerificationStatus: selectedPhone.codeVerificationStatus,
      qualityRating: selectedPhone.qualityRating,
      tokenExpiresAt,
      grantedScopes: tokenInfo.scopes,
      encryptedToken,
      auditEvents: [
        {
          actorUserId: userId,
          targetUserId: userId,
          action: 'WHATSAPP_AUTHORIZATION_COMPLETED',
          entityType: 'WHATSAPP_CONNECTION',
          entityId: connectionId,
          metadata: {
            wabaId: wabaDetails.wabaId,
            scopes: tokenInfo.scopes,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        {
          actorUserId: userId,
          targetUserId: userId,
          action: 'WHATSAPP_CONNECTION_ESTABLISHED',
          entityType: 'WHATSAPP_CONNECTION',
          entityId: connectionId,
          metadata: {
            wabaId: wabaDetails.wabaId,
            phoneNumberId: selectedPhone.phoneNumberId,
            displayPhoneNumber: selectedPhone.displayPhoneNumber,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
      ],
    });

    if (persisted.status === 'CREATED') {
      return serializeSafeConnection(persisted.connection);
    }

    if (persisted.status === 'DUPLICATE_PHONE_NUMBER') {
      await this.recordConnectionFailureAudit(userId, 'DUPLICATE_PHONE_NUMBER', meta);
      throw new AppError({
        statusCode: 409,
        code: 'DUPLICATE_PHONE_NUMBER',
        message: 'This WhatsApp phone number is already actively connected to another account.',
      });
    }

    await this.recordConnectionFailureAudit(userId, 'DUPLICATE_USER_CONNECTION', meta);
    throw new AppError({
      statusCode: 409,
      code: 'WHATSAPP_ALREADY_CONNECTED',
      message:
        'You already have an active WhatsApp Business connection. Disconnect it before connecting another.',
    });
  }

  async refreshConnectionStatus(
    userId: string,
    connectionId: string,
    meta: RequestMetadata,
  ): Promise<SafeWhatsAppConnectionDto> {
    if (!this.tokenCipher.isConfigured()) {
      throw new IntegrationNotConfiguredError('WhatsApp token encryption key');
    }

    const record = await this.repo.getConnectionWithCredentialsForOwner(connectionId, userId);
    if (!record) {
      throw new NotFoundError('WhatsApp Business connection not found.');
    }

    let plaintextToken: string;
    try {
      plaintextToken = this.tokenCipher.decryptToken(record.credentials, {
        userId,
        connectionId,
      });
    } catch (error) {
      logger.error('Failed to decrypt WhatsApp connection token during status refresh', {
        userId,
        connectionId,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new AppError({
        statusCode: 500,
        code: 'TOKEN_DECRYPTION_FAILED',
        message:
          'Stored credentials could not be verified with the active encryption key. Reconnect your WhatsApp Business account.',
      });
    }

    const rotatedToken = this.tokenCipher.needsRotation(record.credentials.keyVersion)
      ? this.tokenCipher.encryptToken(plaintextToken, { userId, connectionId })
      : undefined;

    const previousStatus = record.connection.connectionStatus;
    let nextStatus: WhatsAppConnectionStatus = 'CONNECTED';
    let statusReason: string | null = null;
    let verifiedName = record.connection.verifiedName;
    let businessDisplayName = record.connection.businessDisplayName;
    let codeVerificationStatus = record.connection.codeVerificationStatus;
    let qualityRating = record.connection.qualityRating;
    let tokenExpiresAt = record.connection.tokenExpiresAt;

    try {
      const tokenInfo = await this.metaClient.debugAccessToken(plaintextToken);
      if (!tokenInfo.isValid) {
        nextStatus = 'EXPIRED';
        statusReason =
          'Meta authorization has expired or been revoked. Reconnect your WhatsApp Business account.';
      } else {
        tokenExpiresAt = tokenInfo.expiresAt ?? tokenExpiresAt;
        const [wabaDetails, phoneNumbers] = await Promise.all([
          this.metaClient.getWabaAccount(record.connection.wabaId, plaintextToken),
          this.metaClient.getWabaPhoneNumbers(record.connection.wabaId, plaintextToken),
        ]);
        const matchedPhone = phoneNumbers.find(
          (p) => p.phoneNumberId === record.connection.phoneNumberId,
        );
        if (!matchedPhone) {
          nextStatus = 'ERROR';
          statusReason =
            'This phone number was not found under your WhatsApp Business Account on Meta. Please reconnect.';
        } else {
          verifiedName = matchedPhone.verifiedName;
          businessDisplayName = wabaDetails.businessName || wabaDetails.name;
          codeVerificationStatus = matchedPhone.codeVerificationStatus;
          qualityRating = matchedPhone.qualityRating;
          nextStatus = 'CONNECTED';
          statusReason = null;
        }
      }
    } catch (error) {
      if (error instanceof AppError && error.code === 'META_AUTHORIZATION_EXPIRED') {
        nextStatus = 'EXPIRED';
        statusReason = error.message;
      } else {
        nextStatus = 'ERROR';
        statusReason =
          error instanceof AppError
            ? error.message
            : 'Unable to verify status with Meta Graph API right now.';
      }
    }

    const updated = await this.repo.updateRefreshedConnection({
      connectionId,
      userId,
      connectionStatus: nextStatus,
      statusReason,
      verifiedName,
      businessDisplayName,
      codeVerificationStatus,
      qualityRating,
      tokenExpiresAt,
      lastVerifiedAt: new Date(),
      rotatedToken,
      auditLog:
        previousStatus !== nextStatus
          ? {
              actorUserId: userId,
              targetUserId: userId,
              action: 'WHATSAPP_CONNECTION_STATUS_CHANGED',
              entityType: 'WHATSAPP_CONNECTION',
              entityId: connectionId,
              metadata: {
                previousStatus,
                newStatus: nextStatus,
                statusReason,
              },
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              requestId: meta.requestId,
            }
          : undefined,
    });

    if (!updated) {
      throw new NotFoundError('WhatsApp Business connection not found.');
    }

    return serializeSafeConnection(updated);
  }

  async disconnectConnection(
    userId: string,
    connectionId: string,
    meta: RequestMetadata,
  ): Promise<{ disconnected: true; connection: SafeWhatsAppConnectionDto }> {
    if (!connectionId) {
      throw new BadRequestError('Connection ID is required.');
    }

    const disconnected = await this.repo.disconnectConnectionForOwner(connectionId, userId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'WHATSAPP_CONNECTION_DISCONNECTED',
      entityType: 'WHATSAPP_CONNECTION',
      entityId: connectionId,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (!disconnected) {
      throw new NotFoundError('Active WhatsApp Business connection not found.');
    }

    return {
      disconnected: true,
      connection: serializeSafeConnection(disconnected),
    };
  }
}

export const defaultWhatsAppService = new WhatsAppService();
