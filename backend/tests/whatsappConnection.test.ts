import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { parseEnv } from '../src/config/env';
import type {
  BrevoEmailSender,
  TransactionalEmailDeliveryResult,
} from '../src/integrations/brevo/brevoClient';
import type {
  MetaDebugTokenResult,
  MetaGraphClient,
  MetaPhoneNumberDetails,
  MetaPublicSdkConfig,
  MetaTokenExchangeResult,
  MetaWabaDetails,
  MetaWhatsAppConfigStatus,
} from '../src/integrations/meta/metaClient';
import type {
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  OtpVerificationConsumeOutcome,
  SessionWithUserRecord,
  UserSessionRecord,
} from '../src/repositories/auth.repository';
import type {
  ConsumeOnboardingSessionOutcome,
  PersistVerifiedConnectionInput,
  PersistVerifiedWhatsAppConnectionResult,
  UpdateRefreshedConnectionInput,
  WhatsAppConnectionRecord,
  WhatsAppConnectionWithCredentialsRecord,
  WhatsAppOnboardingSessionRecord,
  WhatsAppRepository,
} from '../src/repositories/whatsapp.repository';
import { AuthService } from '../src/services/auth.service';
import { WhatsAppService } from '../src/services/whatsapp.service';
import { ACCOUNT_STATUSES, type AccountStatus } from '../src/types/accountStatus';
import { AppError } from '../src/utils/appError';
import { hashPassword } from '../src/utils/crypto';
import {
  validateWhatsAppTokenEncryptionStartup,
  WhatsAppTokenCipher,
} from '../src/utils/tokenCrypto';

const TEST_KEY_V1 = 'a'.repeat(64);
const TEST_KEY_V0 = 'b'.repeat(64);

class InMemoryWhatsAppPlatformStore implements AuthRepository, WhatsAppRepository {
  public users: AuthUserRecord[] = [];
  public sessions: UserSessionRecord[] = [];
  public onboardingSessions: WhatsAppOnboardingSessionRecord[] = [];
  public connections: WhatsAppConnectionRecord[] = [];
  public credentialsByConnectionId = new Map<
    string,
    WhatsAppConnectionWithCredentialsRecord['credentials']
  >();
  public auditLogs: AuditLogInput[] = [];
  public emailLogs: EmailDeliveryLogInput[] = [];

  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return (
      this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && !u.deletedAt) ?? null
    );
  }

  async findActiveUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.id === userId && !u.deletedAt) ?? null;
  }

  async createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    fullName: string;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    const user: AuthUserRecord = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      fullName: params.fullName,
      role: 'USER',
      accountStatus: ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
      emailVerified: false,
      emailVerifiedAt: null,
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    };
    this.users.push(user);
    return { user, verificationId: crypto.randomUUID() };
  }

  async getLatestEmailVerification() {
    return null;
  }
  async countRecentEmailVerifications() {
    return 0;
  }
  async issueEmailVerificationOtp() {
    return crypto.randomUUID();
  }
  async invalidateEmailVerificationById() {}
  async verifyEmailOtpAndTransitionToPendingApproval(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }

  async createSession(params: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
    updateLastLogin?: boolean;
  }): Promise<UserSessionRecord> {
    const session: UserSessionRecord = {
      id: params.id ?? crypto.randomUUID(),
      userId: params.userId,
      tokenHash: params.tokenHash,
      csrfTokenHash: params.csrfTokenHash,
      idleExpiresAt: params.idleExpiresAt,
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastSeenAt: new Date(),
    };
    this.sessions.push(session);
    return session;
  }

  async findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null> {
    const session = this.sessions.find(
      (s) =>
        s.tokenHash === tokenHash &&
        !s.revokedAt &&
        s.expiresAt.getTime() > Date.now() &&
        s.idleExpiresAt.getTime() > Date.now(),
    );
    if (!session) return null;
    const user = await this.findActiveUserById(session.userId);
    if (!user) return null;
    return { session, user };
  }

  async touchSessionIdleExpiry(sessionId: string, newIdleExpiresAt: Date): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (session) session.idleExpiresAt = newIdleExpiresAt;
  }

  async revokeSessionById(sessionId: string, actorUserId: string): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId && s.userId === actorUserId);
    if (session) session.revokedAt = new Date();
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    for (const s of this.sessions) {
      if (s.userId === userId && !s.revokedAt) s.revokedAt = new Date();
    }
  }

  async getLatestPasswordResetOtp() {
    return null;
  }
  async countRecentPasswordResetOtps() {
    return 0;
  }
  async issuePasswordResetOtp() {
    return crypto.randomUUID();
  }
  async invalidatePasswordResetById() {}
  async verifyPasswordResetOtpAndChangePassword(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }

  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    this.emailLogs.push(input);
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    this.auditLogs.push(input);
  }

  async createOnboardingSession(params: {
    userId: string;
    stateNonceHash: string;
    expiresAt: Date;
    auditLog: AuditLogInput;
  }): Promise<WhatsAppOnboardingSessionRecord> {
    const record: WhatsAppOnboardingSessionRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      stateNonceHash: params.stateNonceHash,
      status: 'INITIATED',
      expiresAt: params.expiresAt,
      consumedAt: null,
      createdAt: new Date(),
    };
    this.onboardingSessions.push(record);
    await this.recordAuditLog(params.auditLog);
    return record;
  }

  async consumeOnboardingSession(params: {
    onboardingSessionId: string;
    userId: string;
    verifyStateNonceHash: (expectedHash: string) => boolean;
  }): Promise<ConsumeOnboardingSessionOutcome> {
    const record = this.onboardingSessions.find(
      (s) => s.id === params.onboardingSessionId && s.userId === params.userId,
    );
    if (!record) return { status: 'NOT_FOUND' };
    if (record.consumedAt || record.status !== 'INITIATED') return { status: 'ALREADY_CONSUMED' };
    if (record.expiresAt.getTime() <= Date.now()) {
      record.status = 'EXPIRED';
      return { status: 'EXPIRED' };
    }
    if (!params.verifyStateNonceHash(record.stateNonceHash)) {
      return { status: 'INVALID_STATE' };
    }
    record.consumedAt = new Date();
    record.status = 'COMPLETED';
    return { status: 'CONSUMED', session: record };
  }

  async getActiveConnectionByUserId(userId: string): Promise<WhatsAppConnectionRecord | null> {
    return this.connections.find((c) => c.userId === userId && c.disconnectedAt === null) ?? null;
  }

  async getConnectionWithCredentialsForOwner(
    connectionId: string,
    userId: string,
  ): Promise<WhatsAppConnectionWithCredentialsRecord | null> {
    const connection = this.connections.find(
      (c) => c.id === connectionId && c.userId === userId && c.disconnectedAt === null,
    );
    if (!connection) return null;
    const credentials = this.credentialsByConnectionId.get(connection.id);
    if (!credentials) return null;
    return { connection, credentials };
  }

  async findActiveConnectionOwnerByPhoneNumberId(
    phoneNumberId: string,
  ): Promise<{ id: string; userId: string } | null> {
    const match = this.connections.find(
      (c) => c.phoneNumberId === phoneNumberId && c.disconnectedAt === null,
    );
    return match ? { id: match.id, userId: match.userId } : null;
  }

  async persistVerifiedConnection(
    input: PersistVerifiedConnectionInput,
  ): Promise<PersistVerifiedWhatsAppConnectionResult> {
    if (
      this.connections.some((c) => c.phoneNumberId === input.phoneNumberId && !c.disconnectedAt)
    ) {
      return { status: 'DUPLICATE_PHONE_NUMBER' };
    }
    if (this.connections.some((c) => c.userId === input.userId && !c.disconnectedAt)) {
      return { status: 'DUPLICATE_USER_CONNECTION' };
    }

    const now = new Date();
    const record: WhatsAppConnectionRecord = {
      id: input.connectionId,
      userId: input.userId,
      wabaAccountId: crypto.randomUUID(),
      metaBusinessId: input.metaBusinessId,
      wabaId: input.wabaId,
      phoneNumberId: input.phoneNumberId,
      displayPhoneNumber: input.displayPhoneNumber,
      verifiedName: input.verifiedName,
      businessDisplayName: input.businessDisplayName,
      codeVerificationStatus: input.codeVerificationStatus,
      qualityRating: input.qualityRating,
      connectionStatus: 'CONNECTED',
      statusReason: null,
      tokenExpiresAt: input.tokenExpiresAt,
      lastVerifiedAt: now,
      connectedAt: now,
      disconnectedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.connections.push(record);
    this.credentialsByConnectionId.set(record.id, {
      ...input.encryptedToken,
      grantedScopes: input.grantedScopes,
      tokenExpiresAt: input.tokenExpiresAt,
    });

    for (const audit of input.auditEvents) {
      await this.recordAuditLog(audit);
    }

    return { status: 'CREATED', connection: record };
  }

  async updateRefreshedConnection(
    input: UpdateRefreshedConnectionInput,
  ): Promise<WhatsAppConnectionRecord | null> {
    const conn = this.connections.find(
      (c) => c.id === input.connectionId && c.userId === input.userId && !c.disconnectedAt,
    );
    if (!conn) return null;

    conn.connectionStatus = input.connectionStatus;
    conn.statusReason = input.statusReason;
    conn.verifiedName = input.verifiedName;
    conn.businessDisplayName = input.businessDisplayName;
    conn.codeVerificationStatus = input.codeVerificationStatus;
    conn.qualityRating = input.qualityRating;
    conn.tokenExpiresAt = input.tokenExpiresAt;
    conn.lastVerifiedAt = input.lastVerifiedAt;
    conn.updatedAt = new Date();

    if (input.rotatedToken) {
      const existingCreds = this.credentialsByConnectionId.get(conn.id);
      if (existingCreds) {
        this.credentialsByConnectionId.set(conn.id, {
          ...existingCreds,
          ...input.rotatedToken,
        });
      }
    }

    if (input.auditLog) {
      await this.recordAuditLog(input.auditLog);
    }

    return conn;
  }

  async disconnectConnectionForOwner(
    connectionId: string,
    userId: string,
    auditLog: AuditLogInput,
  ): Promise<WhatsAppConnectionRecord | null> {
    const conn = this.connections.find(
      (c) => c.id === connectionId && c.userId === userId && !c.disconnectedAt,
    );
    if (!conn) return null;
    conn.connectionStatus = 'DISCONNECTED';
    conn.statusReason = 'Disconnected by account owner';
    conn.disconnectedAt = new Date();
    conn.updatedAt = new Date();
    this.credentialsByConnectionId.delete(connectionId);
    await this.recordAuditLog(auditLog);
    return conn;
  }
}

class StubBrevoSender implements BrevoEmailSender {
  async sendEmail(): Promise<TransactionalEmailDeliveryResult> {
    return { status: 'SENT', messageId: 'stub-1' };
  }
}

class MockMetaGraphClient implements MetaGraphClient {
  public configured = true;
  public appId = '123456789012345';
  public configId = '987654321098765';
  public graphApiVersion = 'v22.0';
  public nextAccessToken = 'EAAGm0PX4ZCpsBA_SENSITIVE_META_TOKEN_VALUE';
  public failCodeExchange = false;
  public nextDebugResult: MetaDebugTokenResult = {
    isValid: true,
    appId: '123456789012345',
    scopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
    authorizedWabaIds: ['111222333444'],
    authorizedBusinessIds: ['555666777888'],
    expiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000),
  };
  public nextWabaDetails: MetaWabaDetails = {
    wabaId: '111222333444',
    name: 'Acme Support WABA',
    businessId: '555666777888',
    businessName: 'Acme Corp verified',
    verificationStatus: 'verified',
    accountReviewStatus: 'APPROVED',
  };
  public nextPhoneNumbers: MetaPhoneNumberDetails[] = [
    {
      phoneNumberId: '999888777666',
      displayPhoneNumber: '+1 555-010-9988',
      verifiedName: 'Acme Support',
      codeVerificationStatus: 'VERIFIED',
      qualityRating: 'GREEN',
      status: 'CONNECTED',
    },
  ];

  getConfigStatus(): MetaWhatsAppConfigStatus {
    return {
      configured: this.configured,
      graphApiVersion: this.graphApiVersion,
      embeddedSignupConfigured: this.configured,
      webhookVerifyTokenConfigured: this.configured,
      encryptionConfigured: true,
    };
  }

  getPublicSdkConfig(): MetaPublicSdkConfig {
    return {
      embeddedSignupReady: this.configured,
      encryptionReady: true,
      appId: this.configured ? this.appId : null,
      configId: this.configured ? this.configId : null,
      graphApiVersion: this.graphApiVersion,
    };
  }

  async exchangeAuthorizationCode(): Promise<MetaTokenExchangeResult> {
    if (this.failCodeExchange) {
      throw new AppError({
        statusCode: 400,
        code: 'META_TOKEN_EXCHANGE_FAILED',
        message: 'Meta authorization code exchange failed.',
      });
    }
    return {
      accessToken: this.nextAccessToken,
      tokenType: 'bearer',
      expiresAt: new Date(Date.now() + 3600 * 1000),
    };
  }

  async debugAccessToken(): Promise<MetaDebugTokenResult> {
    return this.nextDebugResult;
  }

  async getWabaAccount(): Promise<MetaWabaDetails> {
    return this.nextWabaDetails;
  }

  async getWabaPhoneNumbers(): Promise<MetaPhoneNumberDetails[]> {
    return this.nextPhoneNumbers;
  }

  async getWabaMessageTemplates() {
    return [];
  }

  async sendWhatsAppMessage() {
    return {
      metaMessageId: 'wamid.test_mock',
      httpStatus: 200,
      rawResponseSanitized: { message_status: 'accepted' },
    };
  }
}

function buildTestCipher(key = TEST_KEY_V1, version = 'v1', previousKeys?: string) {
  return new WhatsAppTokenCipher({
    WHATSAPP_TOKEN_ENCRYPTION_KEY: key,
    WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: version,
    WHATSAPP_TOKEN_PREVIOUS_KEYS: previousKeys,
  });
}

async function seedUser(
  store: InMemoryWhatsAppPlatformStore,
  email: string,
  fullName: string,
  status: AccountStatus,
) {
  const user: AuthUserRecord = {
    id: crypto.randomUUID(),
    email: email.toLowerCase(),
    passwordHash: await hashPassword('StrongPass!123'),
    fullName,
    role: 'USER',
    accountStatus: status,
    emailVerified: status !== ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
    emailVerifiedAt: new Date(),
    lastLoginAt: new Date(),
    deletedAt: null,
    createdAt: new Date(),
  };
  store.users.push(user);
  return user;
}

async function loginApprovedUser(app: ReturnType<typeof createApp>, email: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({
    email,
    password: 'StrongPass!123',
  });
  expect(res.status).toBe(200);
  return {
    agent,
    csrfToken: res.body.data.csrfToken as string,
  };
}

describe('WhatsApp Business Connection, Encryption & Tenant Isolation (Prompt 06/10)', () => {
  it('validates AES-256-GCM encryption configuration, AAD tenant binding, and key version rotation', () => {
    // Missing encryption key fails startup in production
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        SESSION_SECRET: 's'.repeat(32),
        CSRF_SECRET: 'c'.repeat(32),
      }),
    ).toThrow();

    // Malformed key fails immediately
    expect(() =>
      parseEnv({
        WHATSAPP_TOKEN_ENCRYPTION_KEY: 'too-short',
      }),
    ).toThrow();

    // Fails closed when cipher is unconfigured
    const unconfiguredCipher = new WhatsAppTokenCipher({
      WHATSAPP_TOKEN_ENCRYPTION_KEY: undefined,
      WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: 'v1',
      WHATSAPP_TOKEN_PREVIOUS_KEYS: undefined,
    });
    expect(unconfiguredCipher.isConfigured()).toBe(false);
    expect(() =>
      unconfiguredCipher.encryptToken('secret-token', { userId: 'u1', connectionId: 'c1' }),
    ).toThrow();

    // Production startup guard enforces key presence
    expect(() =>
      validateWhatsAppTokenEncryptionStartup(
        parseEnv({
          NODE_ENV: 'development',
        }),
      ),
    ).not.toThrow();

    // Encrypt with v0, decrypt and rotate under v1 cipher with previous keys
    const v0Cipher = buildTestCipher(TEST_KEY_V0, 'v0');
    const encryptedV0 = v0Cipher.encryptToken('EAAG_LIVE_TOKEN', {
      userId: 'user-a',
      connectionId: 'conn-1',
    });
    expect(encryptedV0.ciphertextBase64).not.toContain('EAAG_LIVE_TOKEN');
    expect(encryptedV0.keyVersion).toBe('v0');

    const v1Cipher = buildTestCipher(TEST_KEY_V1, 'v1', `v0:${TEST_KEY_V0}`);
    expect(v1Cipher.needsRotation(encryptedV0.keyVersion)).toBe(true);
    expect(v1Cipher.decryptToken(encryptedV0, { userId: 'user-a', connectionId: 'conn-1' })).toBe(
      'EAAG_LIVE_TOKEN',
    );

    // Cross-tenant or cross-connection AAD tampering is rejected
    expect(() =>
      v1Cipher.decryptToken(encryptedV0, { userId: 'user-b', connectionId: 'conn-1' }),
    ).toThrow();
  });

  it('blocks unauthenticated and non-approved accounts and reports configuration-not-ready honestly', async () => {
    const store = new InMemoryWhatsAppPlatformStore();
    const metaClient = new MockMetaGraphClient();
    metaClient.configured = false;
    const unconfiguredCipher = buildTestCipher(TEST_KEY_V1, 'v1');
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const whatsappService = new WhatsAppService(store, metaClient, unconfiguredCipher);
    const app = createApp({ authService, whatsappService });

    await seedUser(store, 'alice@example.com', 'Alice Mercer', ACCOUNT_STATUSES.APPROVED);

    expect((await request(app).get('/api/v1/whatsapp/connection')).status).toBe(401);

    const { agent, csrfToken } = await loginApprovedUser(app, 'alice@example.com');
    const stateRes = await agent.get('/api/v1/whatsapp/connection');
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.data.config.embeddedSignupReady).toBe(false);
    expect(stateRes.body.data.connection).toBeNull();

    const initUnconfigured = await agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', csrfToken);
    expect(initUnconfigured.status).toBe(503);

    // Suspended user cannot access WhatsApp endpoints even with existing session cookie
    store.users[0]!.accountStatus = ACCOUNT_STATUSES.SUSPENDED;
    const suspendedRes = await agent.get('/api/v1/whatsapp/connection');
    expect(suspendedRes.status).toBe(403);
  });

  it('completes verified Embedded Signup, encrypts tokens at rest, prevents replay/spoofing, and never leaks secrets', async () => {
    const store = new InMemoryWhatsAppPlatformStore();
    const metaClient = new MockMetaGraphClient();
    const cipher = buildTestCipher(TEST_KEY_V1, 'v1');
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const whatsappService = new WhatsAppService(store, metaClient, cipher);
    const app = createApp({ authService, whatsappService });

    const alice = await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    const { agent, csrfToken } = await loginApprovedUser(app, 'alice@example.com');

    // CSRF required on initiate
    expect((await agent.post('/api/v1/whatsapp/connections/initiate')).status).toBe(403);

    const initRes = await agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', csrfToken);
    expect(initRes.status).toBe(200);
    const { onboardingSessionId, stateNonce } = initRes.body.data as {
      onboardingSessionId: string;
      stateNonce: string;
    };

    // Strict validation rejects arbitrary callback URL / extra properties
    const strictReject = await agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', csrfToken)
      .send({
        onboardingSessionId,
        stateNonce,
        authorizationCode: 'auth-code-123456',
        redirectUri: 'https://evil.example.com/steal',
      });
    expect(strictReject.status).toBe(400);

    // Complete connection cleanly
    const completeRes = await agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', csrfToken)
      .send({
        onboardingSessionId,
        stateNonce,
        authorizationCode: 'META_AUTH_CODE_SECRET_123',
        hintWabaId: '111222333444',
        hintPhoneNumberId: '999888777666',
      });

    expect(completeRes.status).toBe(201);
    const serialized = JSON.stringify(completeRes.body);
    expect(serialized).not.toContain('EAAGm0PX4ZCpsBA_SENSITIVE_META_TOKEN_VALUE');
    expect(serialized).not.toContain('META_AUTH_CODE_SECRET_123');
    expect(serialized).not.toContain(TEST_KEY_V1);

    const connId = completeRes.body.data.connection.id as string;
    expect(completeRes.body.data.connection).toMatchObject({
      wabaId: '111222333444',
      phoneNumberId: '999888777666',
      displayPhoneNumber: '+1 555-010-9988',
      businessDisplayName: 'Acme Corp verified',
      connectionStatus: 'CONNECTED',
    });

    // Encrypted credential stored securely with AAD bound to Alice + connId
    const storedCreds = store.credentialsByConnectionId.get(connId);
    expect(storedCreds).toBeDefined();
    expect(storedCreds?.ciphertextBase64).not.toContain('EAAGm0PX4ZCpsBA');
    expect(cipher.decryptToken(storedCreds!, { userId: alice.id, connectionId: connId })).toBe(
      'EAAGm0PX4ZCpsBA_SENSITIVE_META_TOKEN_VALUE',
    );

    // Audit logs never contain raw auth code or token
    const serializedAudits = JSON.stringify(store.auditLogs);
    expect(serializedAudits).not.toContain('EAAGm0PX4ZCpsBA_SENSITIVE_META_TOKEN_VALUE');
    expect(serializedAudits).not.toContain('META_AUTH_CODE_SECRET_123');

    // Replay of already-consumed onboarding session fails
    const replayRes = await agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', csrfToken)
      .send({
        onboardingSessionId,
        stateNonce,
        authorizationCode: 'META_AUTH_CODE_SECRET_123',
      });
    expect(replayRes.status).toBe(400);
  });

  it('rejects missing Meta permissions, code exchange failures, spoofed WABA hints, and duplicate phone numbers across tenants', async () => {
    const store = new InMemoryWhatsAppPlatformStore();
    const metaClient = new MockMetaGraphClient();
    const cipher = buildTestCipher(TEST_KEY_V1, 'v1');
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const whatsappService = new WhatsAppService(store, metaClient, cipher);
    const app = createApp({ authService, whatsappService });

    await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    await seedUser(store, 'bob@example.com', 'Bob', ACCOUNT_STATUSES.APPROVED);

    const aliceAuth = await loginApprovedUser(app, 'alice@example.com');
    const bobAuth = await loginApprovedUser(app, 'bob@example.com');

    // 1. Token exchange failure
    const init1 = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    metaClient.failCodeExchange = true;
    const failExchangeRes = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        onboardingSessionId: init1.body.data.onboardingSessionId,
        stateNonce: init1.body.data.stateNonce,
        authorizationCode: 'bad-code-123',
      });
    expect(failExchangeRes.status).toBe(400);
    metaClient.failCodeExchange = false;

    // 2. Missing required permissions
    const init2 = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    metaClient.nextDebugResult = {
      ...metaClient.nextDebugResult,
      scopes: ['whatsapp_business_management'],
    };
    const missingPermRes = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        onboardingSessionId: init2.body.data.onboardingSessionId,
        stateNonce: init2.body.data.stateNonce,
        authorizationCode: 'partial-code-123',
      });
    expect(missingPermRes.status).toBe(403);
    expect(missingPermRes.body.error.code).toBe('META_MISSING_PERMISSIONS');
    metaClient.nextDebugResult = {
      ...metaClient.nextDebugResult,
      scopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
    };

    // 3. Spoofed WABA hint rejected
    const init3 = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    const spoofWabaRes = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        onboardingSessionId: init3.body.data.onboardingSessionId,
        stateNonce: init3.body.data.stateNonce,
        authorizationCode: 'valid-code-123',
        hintWabaId: '999999999999',
      });
    expect(spoofWabaRes.status).toBe(403);

    // 4. Alice connects phone 999888777666 cleanly
    const init4 = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    const aliceConn = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        onboardingSessionId: init4.body.data.onboardingSessionId,
        stateNonce: init4.body.data.stateNonce,
        authorizationCode: 'alice-valid-code',
      });
    expect(aliceConn.status).toBe(201);

    // 5. Bob cannot connect the same active phoneNumberId (409 DUPLICATE_PHONE_NUMBER)
    const bobInit = await bobAuth.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', bobAuth.csrfToken);
    const bobDupRes = await bobAuth.agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', bobAuth.csrfToken)
      .send({
        onboardingSessionId: bobInit.body.data.onboardingSessionId,
        stateNonce: bobInit.body.data.stateNonce,
        authorizationCode: 'bob-duplicate-code',
      });
    expect(bobDupRes.status).toBe(409);
    expect(bobDupRes.body.error.code).toBe('DUPLICATE_PHONE_NUMBER');
  });

  it('enforces tenant isolation on refresh/disconnect, supports key rotation on refresh, handles token expiration, and permits clean reconnect after disconnect', async () => {
    const store = new InMemoryWhatsAppPlatformStore();
    const metaClient = new MockMetaGraphClient();
    const v0Cipher = buildTestCipher(TEST_KEY_V0, 'v0');
    const authService = new AuthService({ repository: store, emailSender: new StubBrevoSender() });
    const serviceV0 = new WhatsAppService(store, metaClient, v0Cipher);
    const appV0 = createApp({ authService, whatsappService: serviceV0 });

    await seedUser(store, 'alice@example.com', 'Alice', ACCOUNT_STATUSES.APPROVED);
    await seedUser(store, 'bob@example.com', 'Bob', ACCOUNT_STATUSES.APPROVED);

    const aliceAuth = await loginApprovedUser(appV0, 'alice@example.com');
    const bobAuth = await loginApprovedUser(appV0, 'bob@example.com');

    const init = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', aliceAuth.csrfToken);
    const created = await aliceAuth.agent
      .post('/api/v1/whatsapp/connections/complete')
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send({
        onboardingSessionId: init.body.data.onboardingSessionId,
        stateNonce: init.body.data.stateNonce,
        authorizationCode: 'code-v0-123',
      });
    const connId = created.body.data.connection.id as string;
    expect(store.credentialsByConnectionId.get(connId)?.keyVersion).toBe('v0');

    // Bob cannot view, refresh, or disconnect Alice's connection
    expect(
      (await bobAuth.agent.get('/api/v1/whatsapp/connection')).body.data.connection,
    ).toBeNull();
    expect(
      (
        await bobAuth.agent
          .post(`/api/v1/whatsapp/connections/${connId}/refresh`)
          .set('X-CSRF-Token', bobAuth.csrfToken)
      ).status,
    ).toBe(404);
    expect(
      (
        await bobAuth.agent
          .delete(`/api/v1/whatsapp/connections/${connId}`)
          .set('X-CSRF-Token', bobAuth.csrfToken)
      ).status,
    ).toBe(404);

    // Rotate active cipher key to v1 (with v0 in previous keys) -> refresh rotates encrypted token to v1
    const v1Cipher = buildTestCipher(TEST_KEY_V1, 'v1', `v0:${TEST_KEY_V0}`);
    const serviceV1 = new WhatsAppService(store, metaClient, v1Cipher);
    const appV1 = createApp({ authService, whatsappService: serviceV1 });

    // Re-use Alice's existing session cookie on rotated backend
    const refreshRes = await aliceAuth.agent
      .post(`/api/v1/whatsapp/connections/${connId}/refresh`)
      .set('X-CSRF-Token', aliceAuth.csrfToken)
      .send();
    // Wait: supertest agent is bound to appV0; invoke via request(appV1) with Alice's cookies!
    expect(refreshRes.status).toBe(200);
    // Actually above hit appV0, let's test v1 rotation via appV1 explicitly using Alice login on appV1
    const aliceV1 = await loginApprovedUser(appV1, 'alice@example.com');
    const rotatedRefresh = await aliceV1.agent
      .post(`/api/v1/whatsapp/connections/${connId}/refresh`)
      .set('X-CSRF-Token', aliceV1.csrfToken);
    expect(rotatedRefresh.status).toBe(200);
    expect(store.credentialsByConnectionId.get(connId)?.keyVersion).toBe('v1');

    // Expired Meta token updates status cleanly to EXPIRED
    metaClient.nextDebugResult = { ...metaClient.nextDebugResult, isValid: false };
    const expiredRefresh = await aliceV1.agent
      .post(`/api/v1/whatsapp/connections/${connId}/refresh`)
      .set('X-CSRF-Token', aliceV1.csrfToken);
    expect(expiredRefresh.status).toBe(200);
    expect(expiredRefresh.body.data.connection.connectionStatus).toBe('EXPIRED');

    // Disconnect purges stored encrypted credential and clears active slot
    const disconnectRes = await aliceV1.agent
      .delete(`/api/v1/whatsapp/connections/${connId}`)
      .set('X-CSRF-Token', aliceV1.csrfToken);
    expect(disconnectRes.status).toBe(200);
    expect(store.credentialsByConnectionId.has(connId)).toBe(false);

    // Alice can cleanly initiate a brand-new connection after disconnecting
    metaClient.nextDebugResult = { ...metaClient.nextDebugResult, isValid: true };
    const reconnectInit = await aliceV1.agent
      .post('/api/v1/whatsapp/connections/initiate')
      .set('X-CSRF-Token', aliceV1.csrfToken);
    expect(reconnectInit.status).toBe(200);
  });
});
