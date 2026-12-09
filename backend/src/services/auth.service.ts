import crypto from 'node:crypto';
import { env } from '../config/env';
import { defaultBrevoSender, type BrevoEmailSender } from '../integrations/brevo/brevoClient';
import {
  buildAdminLoginOtpEmail,
  buildAdminNewApprovalAlertEmail,
  buildEmailVerifiedPendingApprovalEmail,
  buildPasswordChangedEmail,
  buildPasswordResetOtpEmail,
  buildRegistrationVerificationEmail,
} from '../integrations/brevo/brevoTemplates';
import {
  defaultFirebaseAuthProvider,
  hasFirebaseAdminSdk,
  type FirebaseAuthProvider,
  type FirebaseDecodedIdToken,
} from '../integrations/firebase/firebaseAdminClient';
import { syncFirebaseUserPassword } from '../integrations/firebase/firebaseUserSync';
import {
  defaultAuthRepository,
  type AuthRepository,
  type AuthUserRecord,
  type OtpVerificationConsumeOutcome,
} from '../repositories/auth.repository';
import { ACCOUNT_STATUSES, type AccountStatus } from '../types/accountStatus';
import type { AuthenticatedActor } from '../types/api';
import { isAdminRole, type UserRole } from '../types/roles';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  IntegrationNotConfiguredError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../utils/appError';
import { logger } from '../utils/logger';
import {
  generateNumericOtp,
  generateOpaqueToken,
  hashCsrfToken,
  hashOpaqueToken,
  hashOtp,
  hashPassword,
  maskEmail,
  signAdminLoginChallengeToken,
  signAuthContextToken,
  verifyAdminLoginChallengeToken,
  verifyAuthContextToken,
  verifyCsrfTokenHash,
  verifyOtpHash,
  verifyPassword,
} from '../utils/crypto';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from '../validators/auth.validator';

export interface RequestMetaContext {
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface SafeUserProfile {
  id: string;
  email: string;
  emailMasked: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
}

export interface RegisterOutcome {
  userId: string;
  emailMasked: string;
  accountStatus: AccountStatus;
  emailSent: boolean;
  emailDeliveryStatus: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  message: string;
  statusContextToken: string;
}

export interface VerifyEmailOutcome {
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailMasked: string;
  emailNotificationSent: boolean;
  statusContextToken: string;
  message: string;
}

export interface ResendVerificationOutcome {
  emailSent: boolean;
  cooldownSeconds: number;
  message: string;
}

export interface LoginOutcome {
  user: SafeUserProfile;
  sessionToken: string;
  csrfToken: string;
  sessionExpiresAt: Date;
  migratedToFirebase?: boolean;
}

export interface AdminLoginOtpChallengeOutcome {
  authenticated: false;
  otpRequired: true;
  challengeToken: string;
  emailMasked: string;
  expiresInMinutes: number;
  cooldownSeconds: number;
  message: string;
}

export type LoginStepOutcome =
  ({ authenticated: true } & LoginOutcome) | AdminLoginOtpChallengeOutcome;

export type GoogleAuthOutcome =
  | ({ authenticated: true } & LoginOutcome)
  | AdminLoginOtpChallengeOutcome
  | {
      authenticated: false;
      pendingApproval: true;
      accountStatus: AccountStatus;
      emailMasked: string;
      emailNotificationSent: boolean;
      statusContextToken: string;
      message: string;
    };

export interface AccountStatusOutcome {
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailMasked: string;
  fullName: string;
}

let dummyHashPromise: Promise<string> | null = null;
function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(generateOpaqueToken(24));
  }
  return dummyHashPromise;
}

function toSafeUser(user: AuthUserRecord): SafeUserProfile {
  return {
    id: user.id,
    email: user.email,
    emailMasked: maskEmail(user.email),
    fullName: user.fullName,
    role: user.role,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
  };
}

export function mapOtpFailureToError(
  outcome: Pick<OtpVerificationConsumeOutcome, 'status'>,
  contextLabel: string,
): never {
  switch (outcome.status) {
    case 'TOO_MANY_ATTEMPTS':
      throw new TooManyRequestsError(
        `Maximum ${contextLabel} code attempts exceeded. Please request a new code.`,
      );
    case 'EXPIRED':
      throw new BadRequestError(
        `This ${contextLabel} code has expired. Please request a new code.`,
      );
    case 'NOT_FOUND':
      throw new BadRequestError(`No active ${contextLabel} code found. Please request a new code.`);
    case 'INVALID_CODE':
    default:
      throw new BadRequestError(`Invalid ${contextLabel} code.`);
  }
}

export class AuthAccountStateError extends AppError {
  public readonly accountStatus: AccountStatus;
  public readonly emailMasked: string;
  public readonly statusContextToken?: string;

  constructor(options: {
    code: string;
    message: string;
    accountStatus: AccountStatus;
    emailMasked: string;
    statusContextToken?: string;
  }) {
    super({
      statusCode: 403,
      code: options.code,
      message: options.message,
    });
    this.accountStatus = options.accountStatus;
    this.emailMasked = options.emailMasked;
    this.statusContextToken = options.statusContextToken;
  }
}

export class AuthService {
  private readonly repository: AuthRepository;
  private readonly emailSender: BrevoEmailSender;
  private readonly firebaseAuth: FirebaseAuthProvider;

  constructor(deps?: {
    repository?: AuthRepository;
    emailSender?: BrevoEmailSender;
    firebaseAuth?: FirebaseAuthProvider;
  }) {
    this.repository = deps?.repository ?? defaultAuthRepository;
    this.emailSender = deps?.emailSender ?? defaultBrevoSender;
    this.firebaseAuth = deps?.firebaseAuth ?? defaultFirebaseAuthProvider;
  }

  private async resolveOrLinkUserFromDecodedToken(
    decoded: FirebaseDecodedIdToken,
    meta: RequestMetaContext = {},
  ): Promise<{ user: AuthUserRecord | null; linkedLegacy: boolean }> {
    const byUid = await this.repository.findActiveUserByFirebaseUid?.(decoded.uid);
    if (byUid) {
      if (byUid.emailVerified && !decoded.emailVerified && hasFirebaseAdminSdk(this.firebaseAuth)) {
        this.firebaseAuth.updateUser(decoded.uid, { emailVerified: true }).catch((error) => {
          logger.warn('Failed to reconcile Firebase emailVerified flag during login', {
            userId: byUid.id,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        });
      }
      return { user: byUid, linkedLegacy: false };
    }

    const byEmail = await this.repository.findActiveUserByEmail(decoded.email);
    if (!byEmail) {
      return { user: null, linkedLegacy: false };
    }

    const canReclaimUnverifiedAccount =
      !byEmail.emailVerified &&
      byEmail.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING &&
      decoded.emailVerified;

    if (
      byEmail.firebaseUid &&
      byEmail.firebaseUid !== decoded.uid &&
      !canReclaimUnverifiedAccount
    ) {
      await this.repository.recordAuditLog({
        actorUserId: byEmail.id,
        targetUserId: byEmail.id,
        action: 'FIREBASE_UID_MISMATCH_BLOCKED',
        entityType: 'users',
        entityId: byEmail.id,
        metadata: { attemptedUidPrefix: decoded.uid.slice(0, 6) },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new ConflictError('This account is already linked to a different Firebase identity.');
    }

    if (!byEmail.firebaseUid) {
      if (!decoded.emailVerified) {
        if (
          !byEmail.emailVerified ||
          byEmail.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING
        ) {
          throw new AuthAccountStateError({
            code: 'EMAIL_NOT_VERIFIED',
            message: 'Please verify your email address before logging in.',
            accountStatus: ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
            emailMasked: maskEmail(byEmail.email),
            statusContextToken: signAuthContextToken(byEmail.id),
          });
        }
        throw new ForbiddenError(
          'Your Firebase email must be verified before linking to this existing account.',
        );
      }

      if (this.repository.linkFirebaseUid) {
        const outcome = await this.repository.linkFirebaseUid({
          userId: byEmail.id,
          firebaseUid: decoded.uid,
        });
        if (outcome === 'CONFLICT') {
          throw new ConflictError(
            'This account is already linked to a different Firebase identity.',
          );
        }
        if (outcome === 'LINKED') {
          await this.repository.recordAuditLog({
            actorUserId: byEmail.id,
            targetUserId: byEmail.id,
            action: 'LEGACY_USER_MIGRATED_TO_FIREBASE',
            entityType: 'users',
            entityId: byEmail.id,
            metadata: { mode: 'verified_email_link' },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          return {
            user: {
              ...byEmail,
              firebaseUid: decoded.uid,
              authProvider: byEmail.passwordHash ? 'HYBRID' : 'FIREBASE',
            },
            linkedLegacy: true,
          };
        }
      }
    }

    return { user: byEmail, linkedLegacy: false };
  }

  private async ensureFirebaseAccountForLegacyUser(
    user: AuthUserRecord,
    plainPassword: string,
    meta: RequestMetaContext,
  ): Promise<{ user: AuthUserRecord; migrated: boolean }> {
    if (user.firebaseUid || !hasFirebaseAdminSdk(this.firebaseAuth)) {
      return { user, migrated: false };
    }

    try {
      let targetUid: string | null = null;
      const existingFb = await this.firebaseAuth.getUserByEmail(user.email);

      if (existingFb) {
        const passwordMatchesExistingFb = this.firebaseAuth.hasPasswordVerificationSupport()
          ? await this.firebaseAuth.verifyPasswordWithRestApi(user.email, plainPassword)
          : existingFb.emailVerified && user.emailVerified;

        if (!passwordMatchesExistingFb) {
          logger.warn(
            'Skipped legacy Firebase link because pre-existing Firebase credentials did not match verified DB login',
            {
              userId: user.id,
            },
          );
          return { user, migrated: false };
        }
        targetUid = existingFb.uid;
      } else {
        const createdFb = await this.firebaseAuth.createUser({
          email: user.email,
          password: plainPassword,
          displayName: user.fullName,
          emailVerified: user.emailVerified,
        });
        targetUid = createdFb.uid;
      }

      if (targetUid && this.repository.linkFirebaseUid) {
        const linkOutcome = await this.repository.linkFirebaseUid({
          userId: user.id,
          firebaseUid: targetUid,
          authProvider: 'HYBRID',
        });
        if (linkOutcome === 'LINKED') {
          await this.repository.recordAuditLog({
            actorUserId: user.id,
            targetUserId: user.id,
            action: 'LEGACY_USER_MIGRATED_TO_FIREBASE',
            entityType: 'users',
            entityId: user.id,
            metadata: { mode: 'jit_password_login' },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          return {
            user: { ...user, firebaseUid: targetUid, authProvider: 'HYBRID' },
            migrated: true,
          };
        }
      }

      return { user, migrated: false };
    } catch (error) {
      logger.warn(
        'Deferred legacy user Firebase JIT provisioning due to transient provider error',
        {
          userId: user.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        },
      );
      await this.repository
        .recordAuditLog({
          actorUserId: user.id,
          targetUserId: user.id,
          action: 'FIREBASE_JIT_SYNC_DEFERRED',
          entityType: 'users',
          entityId: user.id,
          metadata: { reason: error instanceof Error ? error.message.slice(0, 120) : 'unknown' },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        })
        .catch(() => undefined);
      return { user, migrated: false };
    }
  }

  async register(input: RegisterInput, meta: RequestMetaContext = {}): Promise<RegisterOutcome> {
    let targetEmail: string;
    let passwordHash: string | null = null;
    let firebaseUid: string | null = null;
    let createdFirebaseOnBackend = false;

    if (input.firebaseIdToken) {
      if (!this.firebaseAuth.isConfigured()) {
        throw new IntegrationNotConfiguredError('Firebase Authentication');
      }
      const decoded = await this.firebaseAuth.verifyIdToken(input.firebaseIdToken, true);
      if (input.email && input.email !== decoded.email) {
        throw new BadRequestError('Submitted email does not match Firebase authentication token.');
      }
      targetEmail = decoded.email;
      firebaseUid = decoded.uid;
    } else {
      if (!input.email || !input.password) {
        throw new BadRequestError('Email and password are required to register.');
      }
      targetEmail = input.email;
    }

    const existing =
      (firebaseUid ? await this.repository.findActiveUserByFirebaseUid?.(firebaseUid) : null) ??
      (await this.repository.findActiveUserByEmail(targetEmail));

    if (existing) {
      if (
        !existing.emailVerified &&
        existing.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING
      ) {
        throw new AppError({
          statusCode: 409,
          code: 'ACCOUNT_VERIFICATION_PENDING',
          message:
            'An account with this email is already registered and awaiting email verification. Please verify your email or request a new OTP.',
        });
      }
      throw new ConflictError('An account with this email address already exists.');
    }

    if (!input.firebaseIdToken && input.password) {
      passwordHash = await hashPassword(input.password);
      if (hasFirebaseAdminSdk(this.firebaseAuth)) {
        try {
          const created = await this.firebaseAuth.createUser({
            email: targetEmail,
            password: input.password,
            displayName: input.fullName,
            emailVerified: false,
          });
          firebaseUid = created.uid;
          createdFirebaseOnBackend = true;
        } catch (error) {
          if (
            error instanceof ConflictError &&
            this.firebaseAuth.hasPasswordVerificationSupport()
          ) {
            const existingFb = await this.firebaseAuth.getUserByEmail(targetEmail);
            const verifiedRecovered =
              existingFb &&
              (await this.firebaseAuth.verifyPasswordWithRestApi(targetEmail, input.password));
            if (verifiedRecovered && existingFb) {
              firebaseUid = existingFb.uid;
            } else {
              throw error;
            }
          } else {
            throw error;
          }
        }
      }
    }

    const otp = generateNumericOtp(6);
    const otpExpiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);

    let registrationResult: { user: AuthUserRecord; verificationId: string };
    try {
      if (
        passwordHash === null &&
        firebaseUid &&
        this.repository.createFirebaseRegisteredUserWithOtp
      ) {
        registrationResult = await this.repository.createFirebaseRegisteredUserWithOtp({
          email: targetEmail,
          firebaseUid,
          fullName: input.fullName,
          buildOtpHash: (userId) => hashOtp(userId, 'REGISTRATION', otp),
          otpExpiresAt,
          otpMaxAttempts: env.OTP_MAX_ATTEMPTS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      } else {
        registrationResult = await this.repository.createRegisteredUserWithOtp({
          email: targetEmail,
          passwordHash: passwordHash ?? (await hashPassword(generateOpaqueToken(32))),
          firebaseUid,
          authProvider: firebaseUid ? (passwordHash ? 'HYBRID' : 'FIREBASE') : 'LOCAL',
          fullName: input.fullName,
          buildOtpHash: (userId) => hashOtp(userId, 'REGISTRATION', otp),
          otpExpiresAt,
          otpMaxAttempts: env.OTP_MAX_ATTEMPTS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
    } catch (error) {
      if (createdFirebaseOnBackend && firebaseUid) {
        await this.firebaseAuth.deleteUser(firebaseUid).catch((cleanupError) => {
          logger.error('Failed to compensate Firebase user after PostgreSQL registration failure', {
            error: cleanupError instanceof Error ? cleanupError.message : 'Unknown error',
          });
        });
      }
      throw error;
    }

    const { user, verificationId } = registrationResult;

    const template = buildRegistrationVerificationEmail({
      fullName: user.fullName,
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.emailSender.sendEmail({
      toEmail: user.email,
      toName: user.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'EMAIL_VERIFICATION_OTP',
    });

    await this.repository.recordEmailDelivery({
      userId: user.id,
      recipientEmail: user.email,
      category: 'EMAIL_VERIFICATION_OTP',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    if (delivery.status !== 'SENT') {
      await this.repository.invalidateEmailVerificationById(verificationId);
    }

    const statusContextToken = signAuthContextToken(user.id);

    return {
      userId: user.id,
      emailMasked: maskEmail(user.email),
      accountStatus: user.accountStatus,
      emailSent: delivery.status === 'SENT',
      emailDeliveryStatus: delivery.status,
      message:
        delivery.status === 'SENT'
          ? 'Account created. Please check your email for the 6-digit verification code.'
          : 'Account created, but we could not deliver the verification email right now. Please use Resend OTP to retry.',
      statusContextToken,
    };
  }

  async verifyEmail(
    input: VerifyEmailInput,
    meta: RequestMetaContext = {},
  ): Promise<VerifyEmailOutcome> {
    const user = await this.repository.findActiveUserByEmail(input.email);
    if (!user) {
      throw new BadRequestError('Invalid verification request.');
    }

    if (user.emailVerified || user.accountStatus === ACCOUNT_STATUSES.PENDING_APPROVAL) {
      throw new ConflictError('Email address is already verified.');
    }

    if (user.accountStatus !== ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING) {
      throw new AppError({
        statusCode: 403,
        code: 'ACCOUNT_STATE_INVALID',
        message: 'This account cannot be verified in its current state.',
      });
    }

    const outcome = await this.repository.verifyEmailOtpAndTransitionToPendingApproval({
      userId: user.id,
      verifyHash: (expectedHash) => verifyOtpHash(expectedHash, user.id, 'REGISTRATION', input.otp),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    if (outcome.status !== 'VERIFIED' || !outcome.user) {
      mapOtpFailureToError(outcome, 'verification');
    }

    if (outcome.user.firebaseUid && hasFirebaseAdminSdk(this.firebaseAuth)) {
      try {
        await this.firebaseAuth.updateUser(outcome.user.firebaseUid, { emailVerified: true });
      } catch (error) {
        logger.warn('PostgreSQL email verified, deferring Firebase emailVerified flag sync', {
          userId: outcome.user.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        await this.repository
          .recordAuditLog({
            actorUserId: outcome.user.id,
            targetUserId: outcome.user.id,
            action: 'FIREBASE_EMAIL_VERIFIED_SYNC_PENDING',
            entityType: 'users',
            entityId: outcome.user.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          })
          .catch(() => undefined);
      }
    }

    const template = buildEmailVerifiedPendingApprovalEmail({
      fullName: outcome.user.fullName,
    });

    const [delivery] = await Promise.all([
      this.emailSender.sendEmail({
        toEmail: outcome.user.email,
        toName: outcome.user.fullName,
        subject: template.subject,
        htmlContent: template.htmlContent,
        textContent: template.textContent,
        category: 'EMAIL_VERIFIED_CONFIRMATION',
      }),
      this.notifyAdminsOfPendingApproval(outcome.user, 'EMAIL_OTP'),
    ]);

    await this.repository.recordEmailDelivery({
      userId: outcome.user.id,
      recipientEmail: outcome.user.email,
      category: 'EMAIL_VERIFIED_CONFIRMATION',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    return {
      accountStatus: outcome.user.accountStatus,
      emailVerified: true,
      emailMasked: maskEmail(outcome.user.email),
      emailNotificationSent: delivery.status === 'SENT',
      statusContextToken: signAuthContextToken(outcome.user.id),
      message:
        'Your email has been verified. Your account is now waiting for administrator approval.',
    };
  }

  async resendVerification(input: ResendVerificationInput): Promise<ResendVerificationOutcome> {
    const user = await this.repository.findActiveUserByEmail(input.email);
    if (!user) {
      return {
        emailSent: false,
        cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
        message:
          'If an unverified account exists for this email, a new verification code will be sent.',
      };
    }

    if (user.emailVerified || user.accountStatus !== ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING) {
      throw new ConflictError(
        'This email address is already verified or no longer pending verification.',
      );
    }

    const oneHourAgo = new Date(Date.now() - 3600_000);
    const otpState = this.repository.getEmailVerificationOtpState
      ? await this.repository.getEmailVerificationOtpState(user.id, oneHourAgo)
      : {
          latest: await this.repository.getLatestEmailVerification(user.id),
          recentCount: await this.repository.countRecentEmailVerifications(user.id, oneHourAgo),
        };

    const latest = otpState.latest;
    if (latest && !latest.invalidatedAt && !latest.consumedAt) {
      const elapsedSeconds = Math.floor((Date.now() - latest.createdAt.getTime()) / 1000);
      if (elapsedSeconds < env.OTP_RESEND_COOLDOWN_SECONDS) {
        const retryAfter = env.OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds;
        throw new TooManyRequestsError(
          `Please wait ${retryAfter} seconds before requesting another verification code.`,
          retryAfter,
        );
      }
    }

    if (otpState.recentCount >= 5) {
      throw new TooManyRequestsError(
        'Too many verification code requests. Please try again later.',
        3600,
      );
    }

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);
    const verificationId = await this.repository.issueEmailVerificationOtp({
      userId: user.id,
      email: user.email,
      otpHash: hashOtp(user.id, 'REGISTRATION', otp),
      expiresAt,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
    });

    const template = buildRegistrationVerificationEmail({
      fullName: user.fullName,
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.emailSender.sendEmail({
      toEmail: user.email,
      toName: user.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'EMAIL_VERIFICATION_OTP',
    });

    await this.repository.recordEmailDelivery({
      userId: user.id,
      recipientEmail: user.email,
      category: 'EMAIL_VERIFICATION_OTP',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    if (delivery.status !== 'SENT') {
      await this.repository.invalidateEmailVerificationById(verificationId);
      throw new AppError({
        statusCode: delivery.status === 'NOT_CONFIGURED' ? 503 : 502,
        code:
          delivery.status === 'NOT_CONFIGURED'
            ? 'EMAIL_PROVIDER_NOT_CONFIGURED'
            : 'EMAIL_DELIVERY_FAILED',
        message: 'Could not send verification email right now. Please try again later.',
      });
    }

    return {
      emailSent: true,
      cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      message: 'A new 6-digit verification code has been sent to your email address.',
    };
  }

  async login(
    input: LoginInput,
    meta: RequestMetaContext = {},
    options?: { allowedRoles?: readonly UserRole[]; auditActionOverride?: string },
  ): Promise<LoginStepOutcome> {
    let user: AuthUserRecord | null = null;
    let migratedToFirebase = false;

    if (input.firebaseIdToken) {
      if (!this.firebaseAuth.isConfigured()) {
        throw new IntegrationNotConfiguredError('Firebase Authentication');
      }
      const decoded = await this.firebaseAuth.verifyIdToken(input.firebaseIdToken, true);
      const resolved = await this.resolveOrLinkUserFromDecodedToken(decoded, meta);
      user = resolved.user;
      migratedToFirebase = resolved.linkedLegacy;

      if (!user) {
        throw new UnauthorizedError('Invalid email or password.');
      }
    } else {
      if (!input.email || !input.password) {
        throw new UnauthorizedError('Invalid email or password.');
      }

      user = await this.repository.findActiveUserByEmail(input.email);

      let passwordMatches = false;
      if (
        user?.firebaseUid &&
        this.firebaseAuth.isConfigured() &&
        this.firebaseAuth.hasPasswordVerificationSupport()
      ) {
        passwordMatches = await this.firebaseAuth.verifyPasswordWithRestApi(
          user.email,
          input.password,
        );
        if (!passwordMatches && !hasFirebaseAdminSdk(this.firebaseAuth) && user.passwordHash) {
          passwordMatches = await verifyPassword(user.passwordHash, input.password);
        }
      } else if (user && !user.passwordHash && env.NODE_ENV === 'production') {
        if (
          !this.firebaseAuth.isConfigured() ||
          !this.firebaseAuth.hasPasswordVerificationSupport()
        ) {
          throw new IntegrationNotConfiguredError('Firebase Authentication Web API key');
        }
      } else {
        const hashToCheck = user?.passwordHash ?? (await getDummyPasswordHash());
        const localPasswordMatches = await verifyPassword(hashToCheck, input.password);
        if (user?.passwordHash) {
          passwordMatches = localPasswordMatches;
        }
      }

      if (!user || !passwordMatches) {
        throw new UnauthorizedError('Invalid email or password.');
      }
    }

    if (options?.allowedRoles && !options.allowedRoles.includes(user.role)) {
      await this.repository.recordAuditLog({
        actorUserId: user.id,
        targetUserId: user.id,
        action: 'ADMIN_LOGIN_DENIED_ROLE',
        entityType: 'users',
        entityId: user.id,
        metadata: { role: user.role },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new ForbiddenError('Administrator privileges are required to access this portal.');
    }

    this.assertUserCanAuthenticate(user);

    if (!input.firebaseIdToken && input.password) {
      const jitResult = await this.ensureFirebaseAccountForLegacyUser(user, input.password, meta);
      user = jitResult.user;
      migratedToFirebase = migratedToFirebase || jitResult.migrated;
    }

    const authMethod = input.firebaseIdToken ? 'firebase' : 'password';

    if (isAdminRole(user.role)) {
      return this.issueAdminLoginOtpChallenge(
        user,
        {
          rememberMe: Boolean(input.rememberMe),
          authMethod,
          migratedToFirebase,
          enforceCooldown: false,
        },
        meta,
      );
    }

    const outcome = await this.finalizeLoginSession(user, {
      rememberMe: input.rememberMe,
      authMethod,
      migratedToFirebase,
      auditActionOverride: options?.auditActionOverride,
      meta,
    });

    return {
      authenticated: true,
      ...outcome,
    };
  }

  async verifyAdminLoginOtp(
    input: { challengeToken: string; otp: string },
    meta: RequestMetaContext = {},
  ): Promise<LoginOutcome> {
    const challenge = verifyAdminLoginChallengeToken(input.challengeToken);
    if (!challenge) {
      throw new UnauthorizedError(
        'Your administrator verification session expired or is invalid. Please sign in again.',
      );
    }

    const user = await this.repository.findActiveUserById(challenge.userId);
    if (!user) {
      throw new UnauthorizedError(
        'Your administrator verification session expired or is invalid. Please sign in again.',
      );
    }

    if (!isAdminRole(user.role)) {
      throw new ForbiddenError('Administrator privileges are required to access this portal.');
    }

    this.assertUserCanAuthenticate(user);

    if (!this.repository.verifyAdminLoginOtpAndConsume) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_LOGIN_OTP_UNSUPPORTED',
        message: 'Administrator login OTP verification is not available.',
      });
    }

    const outcome = await this.repository.verifyAdminLoginOtpAndConsume({
      userId: user.id,
      challengeId: challenge.challengeId,
      verifyHash: (expectedHash) => verifyOtpHash(expectedHash, user.id, 'ADMIN_LOGIN', input.otp),
    });

    if (outcome.status !== 'VERIFIED') {
      mapOtpFailureToError(outcome, 'administrator verification');
    }

    return this.finalizeLoginSession(outcome.user ?? user, {
      rememberMe: challenge.rememberMe,
      authMethod: challenge.authMethod,
      migratedToFirebase: challenge.migratedToFirebase,
      auditActionOverride: 'ADMIN_LOGIN_SUCCEEDED',
      meta,
    });
  }

  async resendAdminLoginOtp(
    input: { challengeToken: string },
    meta: RequestMetaContext = {},
  ): Promise<AdminLoginOtpChallengeOutcome> {
    const challenge = verifyAdminLoginChallengeToken(input.challengeToken);
    if (!challenge) {
      throw new UnauthorizedError(
        'Your administrator verification session expired or is invalid. Please sign in again.',
      );
    }

    const user = await this.repository.findActiveUserById(challenge.userId);
    if (!user) {
      throw new UnauthorizedError(
        'Your administrator verification session expired or is invalid. Please sign in again.',
      );
    }

    if (!isAdminRole(user.role)) {
      throw new ForbiddenError('Administrator privileges are required to access this portal.');
    }

    this.assertUserCanAuthenticate(user);

    return this.issueAdminLoginOtpChallenge(
      user,
      {
        rememberMe: challenge.rememberMe,
        authMethod: challenge.authMethod,
        enforceCooldown: true,
      },
      meta,
    );
  }

  private assertUserCanAuthenticate(user: AuthUserRecord): void {
    if (!user.emailVerified || user.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING) {
      throw new AuthAccountStateError({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before logging in.',
        accountStatus: ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
        emailMasked: maskEmail(user.email),
        statusContextToken: signAuthContextToken(user.id),
      });
    }

    if (user.accountStatus === ACCOUNT_STATUSES.PENDING_APPROVAL) {
      throw new AuthAccountStateError({
        code: 'ACCOUNT_PENDING_APPROVAL',
        message: 'Your email is verified, and your account is awaiting administrator approval.',
        accountStatus: ACCOUNT_STATUSES.PENDING_APPROVAL,
        emailMasked: maskEmail(user.email),
        statusContextToken: signAuthContextToken(user.id),
      });
    }

    if (user.accountStatus === ACCOUNT_STATUSES.REJECTED) {
      throw new AuthAccountStateError({
        code: 'ACCOUNT_REJECTED',
        message: 'Your account registration was not approved.',
        accountStatus: ACCOUNT_STATUSES.REJECTED,
        emailMasked: maskEmail(user.email),
      });
    }

    if (user.accountStatus === ACCOUNT_STATUSES.SUSPENDED) {
      throw new AuthAccountStateError({
        code: 'ACCOUNT_SUSPENDED',
        message: 'Your account has been suspended.',
        accountStatus: ACCOUNT_STATUSES.SUSPENDED,
        emailMasked: maskEmail(user.email),
      });
    }
  }

  private async issueAdminLoginOtpChallenge(
    user: AuthUserRecord,
    params: {
      rememberMe: boolean;
      authMethod: 'firebase' | 'password' | 'google';
      migratedToFirebase?: boolean;
      enforceCooldown: boolean;
    },
    meta: RequestMetaContext,
  ): Promise<AdminLoginOtpChallengeOutcome> {
    if (
      !this.repository.issueAdminLoginOtp ||
      !this.repository.invalidateAdminLoginOtpById ||
      !this.repository.getLatestAdminLoginOtp ||
      !this.repository.countRecentAdminLoginOtps
    ) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_LOGIN_OTP_UNSUPPORTED',
        message: 'Administrator login OTP issuance is not available.',
      });
    }

    if (params.enforceCooldown) {
      const oneHourAgo = new Date(Date.now() - 3600_000);
      const otpState = this.repository.getAdminLoginOtpState
        ? await this.repository.getAdminLoginOtpState(user.id, oneHourAgo)
        : {
            latest: await this.repository.getLatestAdminLoginOtp(user.id),
            recentCount: await this.repository.countRecentAdminLoginOtps(user.id, oneHourAgo),
          };

      const latest = otpState.latest;
      if (latest) {
        const elapsedSeconds = Math.floor((Date.now() - latest.createdAt.getTime()) / 1000);
        if (elapsedSeconds < env.OTP_RESEND_COOLDOWN_SECONDS) {
          throw new TooManyRequestsError(
            `Please wait ${env.OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds} seconds before requesting another administrator code.`,
          );
        }
      }

      if (otpState.recentCount >= 10) {
        throw new TooManyRequestsError(
          'Hourly administrator verification code limit reached. Please try again later.',
        );
      }
    }

    const otp = generateNumericOtp();
    const otpHash = hashOtp(user.id, 'ADMIN_LOGIN', otp);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);

    const challengeId = await this.repository.issueAdminLoginOtp({
      userId: user.id,
      otpHash,
      expiresAt,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const template = buildAdminLoginOtpEmail({
      fullName: user.fullName,
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.emailSender.sendEmail({
      toEmail: user.email,
      toName: user.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'ADMIN_LOGIN_OTP',
    });

    await this.repository.recordEmailDelivery({
      userId: user.id,
      recipientEmail: user.email,
      category: 'ADMIN_LOGIN_OTP',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    if (delivery.status !== 'SENT') {
      await this.repository.invalidateAdminLoginOtpById(challengeId);
      if (delivery.status === 'NOT_CONFIGURED') {
        throw new AppError({
          statusCode: 503,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          message:
            'Email delivery service is not configured. Administrator login OTP verification cannot proceed.',
        });
      }
      throw new AppError({
        statusCode: 502,
        code: 'EMAIL_DELIVERY_FAILED',
        message:
          'Unable to send administrator verification code email right now. Please try again.',
      });
    }

    const challengeToken = signAdminLoginChallengeToken(
      {
        userId: user.id,
        challengeId,
        rememberMe: params.rememberMe,
        authMethod: params.authMethod,
        ...(params.migratedToFirebase ? { migratedToFirebase: true } : {}),
      },
      env.OTP_EXPIRY_MINUTES * 60,
    );

    return {
      authenticated: false,
      otpRequired: true,
      challengeToken,
      emailMasked: maskEmail(user.email),
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      message: 'A 6-digit verification code has been sent to your administrator email address.',
    };
  }

  private async notifyAdminsOfPendingApproval(
    applicant: AuthUserRecord,
    verificationMethod: 'EMAIL_OTP' | 'GOOGLE',
  ): Promise<void> {
    try {
      const dbAdmins = (await this.repository.listActiveAdminRecipients?.()) ?? [];
      const recipientsByEmail = new Map<
        string,
        { userId: string | null; email: string; fullName: string }
      >();

      for (const admin of dbAdmins) {
        const key = admin.email.trim().toLowerCase();
        if (key) {
          recipientsByEmail.set(key, {
            userId: admin.id,
            email: admin.email,
            fullName: admin.fullName,
          });
        }
      }

      if (env.ADMIN_NOTIFICATION_EMAIL) {
        const configuredEmail = env.ADMIN_NOTIFICATION_EMAIL.trim().toLowerCase();
        if (configuredEmail && !recipientsByEmail.has(configuredEmail)) {
          recipientsByEmail.set(configuredEmail, {
            userId: null,
            email: configuredEmail,
            fullName: 'Administrator',
          });
        }
      }

      if (recipientsByEmail.size === 0) {
        return;
      }

      const primaryFrontendUrl = env.FRONTEND_URL.split(',')[0] ?? 'http://localhost:5173';
      const approvalsUrl = `${primaryFrontendUrl.replace(/\/$/, '')}/admin/approvals`;
      const template = buildAdminNewApprovalAlertEmail({
        applicantName: applicant.fullName,
        applicantEmail: applicant.email,
        signupMethod: verificationMethod,
        approvalsUrl,
      });

      const adminUserIds = Array.from(recipientsByEmail.values())
        .map((r) => r.userId)
        .filter((id): id is string => Boolean(id));

      if (adminUserIds.length > 0 && this.repository.createInAppNotifications) {
        await this.repository
          .createInAppNotifications(
            adminUserIds.map((adminId) => ({
              userId: adminId,
              category: 'NEW_APPROVAL_REQUEST',
              title: `New registration approval needed: ${applicant.fullName}`,
              message: `${applicant.email} verified via ${verificationMethod} and is awaiting administrator review.`,
              metadata: {
                applicantUserId: applicant.id,
                applicantEmail: applicant.email,
                signupMethod: verificationMethod,
              },
            })),
          )
          .catch(() => undefined);
      }

      await Promise.allSettled(
        Array.from(recipientsByEmail.values()).map(async (recipient) => {
          const delivery = await this.emailSender.sendEmail({
            toEmail: recipient.email,
            toName: recipient.fullName,
            subject: template.subject,
            htmlContent: template.htmlContent,
            textContent: template.textContent,
            category: 'NEW_APPROVAL_REQUEST_ALERT',
          });

          await this.repository
            .recordEmailDelivery({
              userId: recipient.userId ?? applicant.id,
              recipientEmail: recipient.email,
              category: 'NEW_APPROVAL_REQUEST_ALERT',
              providerMessageId: delivery.messageId,
              status: delivery.status,
              errorMessage: delivery.errorMessage,
              relatedEntityType: 'USER',
              relatedEntityId: applicant.id,
              dedupeKey: `new-approval:${applicant.id}:${recipient.email.toLowerCase()}`,
            })
            .catch(() => undefined);
        }),
      );
    } catch (error) {
      logger.warn('Failed sending administrator approval notification alert', {
        applicantUserId: applicant.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  private async finalizeLoginSession(
    user: AuthUserRecord,
    params: {
      rememberMe?: boolean;
      authMethod: 'firebase' | 'password' | 'google';
      migratedToFirebase?: boolean;
      auditActionOverride?: string;
      meta: RequestMetaContext;
    },
  ): Promise<LoginOutcome> {
    this.assertUserCanAuthenticate(user);

    const sessionId = crypto.randomUUID();
    const sessionToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(sessionToken);
    const csrfToken = hashCsrfToken(`${sessionId}:${tokenHash}`);
    const absoluteTtlMs = params.rememberMe
      ? env.SESSION_REMEMBER_TTL_DAYS * 24 * 3600_000
      : env.SESSION_TTL_HOURS * 3600_000;
    const idleTtlMs = env.SESSION_IDLE_TTL_MINUTES * 60_000;
    const now = Date.now();
    const expiresAt = new Date(now + absoluteTtlMs);
    const idleExpiresAt = new Date(Math.min(expiresAt.getTime(), now + idleTtlMs));

    await this.repository.createSession({
      id: sessionId,
      userId: user.id,
      tokenHash,
      csrfTokenHash: hashCsrfToken(csrfToken),
      idleExpiresAt,
      expiresAt,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
      updateLastLogin: true,
    });

    await this.repository.recordAuditLog({
      actorUserId: user.id,
      targetUserId: user.id,
      action: params.auditActionOverride ?? 'USER_LOGIN_SUCCEEDED',
      entityType: 'users',
      entityId: user.id,
      metadata: {
        authMethod: params.authMethod,
      },
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    return {
      user: toSafeUser(user),
      sessionToken,
      csrfToken,
      sessionExpiresAt: expiresAt,
      ...(params.migratedToFirebase ? { migratedToFirebase: true } : {}),
    };
  }

  /**
   * Signs in an existing user via Firebase Google ID token, or creates a new
   * `PENDING_APPROVAL` account when no local record exists yet.
   */
  async authenticateWithGoogle(
    input: { firebaseIdToken: string; rememberMe?: boolean },
    meta: RequestMetaContext = {},
    options?: { allowedRoles?: readonly UserRole[] },
  ): Promise<GoogleAuthOutcome> {
    if (!this.firebaseAuth.isConfigured()) {
      throw new IntegrationNotConfiguredError('Firebase Authentication');
    }

    const decoded = await this.firebaseAuth.verifyIdToken(input.firebaseIdToken, true);
    if (!decoded.emailVerified) {
      throw new ForbiddenError('Your Google account email must be verified before signing in.');
    }

    const resolved = await this.resolveOrLinkUserFromDecodedToken(decoded, meta);
    if (resolved.user) {
      if (options?.allowedRoles && !options.allowedRoles.includes(resolved.user.role)) {
        await this.repository.recordAuditLog({
          actorUserId: resolved.user.id,
          targetUserId: resolved.user.id,
          action: 'ADMIN_LOGIN_DENIED_ROLE',
          entityType: 'users',
          entityId: resolved.user.id,
          metadata: { role: resolved.user.role, authMethod: 'google' },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new ForbiddenError('Administrator privileges are required to access this portal.');
      }

      if (
        (!resolved.user.emailVerified ||
          resolved.user.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING) &&
        this.repository.markEmailVerifiedPendingApproval
      ) {
        const transitioned = await this.repository.markEmailVerifiedPendingApproval({
          userId: resolved.user.id,
          firebaseUid: decoded.uid,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        if (transitioned) {
          const template = buildEmailVerifiedPendingApprovalEmail({
            fullName: transitioned.fullName,
          });
          const [delivery] = await Promise.all([
            this.emailSender.sendEmail({
              toEmail: transitioned.email,
              toName: transitioned.fullName,
              subject: template.subject,
              htmlContent: template.htmlContent,
              textContent: template.textContent,
              category: 'ACCOUNT_PENDING_APPROVAL',
            }),
            this.notifyAdminsOfPendingApproval(transitioned, 'GOOGLE'),
          ]);

          await this.repository.recordEmailDelivery({
            userId: transitioned.id,
            recipientEmail: transitioned.email,
            category: 'ACCOUNT_PENDING_APPROVAL',
            providerMessageId: delivery.messageId,
            status: delivery.status,
            errorMessage: delivery.errorMessage,
          });

          return {
            authenticated: false,
            pendingApproval: true,
            accountStatus: transitioned.accountStatus,
            emailMasked: maskEmail(transitioned.email),
            emailNotificationSent: delivery.status === 'SENT',
            statusContextToken: signAuthContextToken(transitioned.id),
            message:
              'Your email is verified via Google and your account is now waiting for administrator approval.',
          };
        }
      }

      this.assertUserCanAuthenticate(resolved.user);

      if (isAdminRole(resolved.user.role)) {
        return this.issueAdminLoginOtpChallenge(
          resolved.user,
          {
            rememberMe: Boolean(input.rememberMe),
            authMethod: 'google',
            enforceCooldown: false,
          },
          meta,
        );
      }

      const outcome = await this.finalizeLoginSession(resolved.user, {
        rememberMe: input.rememberMe,
        authMethod: 'google',
        meta,
      });

      return {
        authenticated: true,
        ...outcome,
      };
    }

    if (options?.allowedRoles) {
      throw new ForbiddenError('Administrator privileges are required to access this portal.');
    }

    if (!this.repository.createGooglePendingApprovalUser) {
      throw new AppError({
        statusCode: 500,
        code: 'GOOGLE_REGISTRATION_UNSUPPORTED',
        message: 'Google account registration is not enabled in the repository.',
      });
    }

    const emailPrefix =
      decoded.email
        .split('@')[0]
        ?.replace(/[._-]+/g, ' ')
        .trim() ?? '';
    const candidateName = (decoded.name ?? '').trim();
    const resolvedFullName = (
      candidateName.length >= 2
        ? candidateName
        : emailPrefix.length >= 2
          ? emailPrefix
          : 'Google User'
    ).slice(0, 120);

    const createdUser = await this.repository.createGooglePendingApprovalUser({
      email: decoded.email,
      firebaseUid: decoded.uid,
      fullName: resolvedFullName,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const template = buildEmailVerifiedPendingApprovalEmail({
      fullName: createdUser.fullName,
    });
    const [delivery] = await Promise.all([
      this.emailSender.sendEmail({
        toEmail: createdUser.email,
        toName: createdUser.fullName,
        subject: template.subject,
        htmlContent: template.htmlContent,
        textContent: template.textContent,
        category: 'ACCOUNT_PENDING_APPROVAL',
      }),
      this.notifyAdminsOfPendingApproval(createdUser, 'GOOGLE'),
    ]);

    await this.repository.recordEmailDelivery({
      userId: createdUser.id,
      recipientEmail: createdUser.email,
      category: 'ACCOUNT_PENDING_APPROVAL',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    return {
      authenticated: false,
      pendingApproval: true,
      accountStatus: createdUser.accountStatus,
      emailMasked: maskEmail(createdUser.email),
      emailNotificationSent: delivery.status === 'SENT',
      statusContextToken: signAuthContextToken(createdUser.id),
      message: 'Your Google account has been registered and is waiting for administrator approval.',
    };
  }

  async resolveFirebaseBearerActor(
    idToken: string,
    meta: RequestMetaContext = {},
  ): Promise<{
    actor: AuthenticatedActor;
    user: SafeUserProfile;
  } | null> {
    if (!this.firebaseAuth.isConfigured()) {
      throw new IntegrationNotConfiguredError('Firebase Authentication');
    }

    const decoded = await this.firebaseAuth.verifyIdToken(idToken, true);
    const { user } = await this.resolveOrLinkUserFromDecodedToken(decoded, meta);
    if (!user) {
      return null;
    }

    if (
      user.accountStatus === ACCOUNT_STATUSES.SUSPENDED ||
      user.accountStatus === ACCOUNT_STATUSES.REJECTED
    ) {
      this.assertUserCanAuthenticate(user);
    }

    return {
      actor: {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        accountStatus: user.accountStatus,
        emailVerified: user.emailVerified,
        sessionId: null,
        firebaseUid: decoded.uid,
        authMethod: 'firebase_bearer',
        authTimeSeconds: decoded.authTimeSeconds ?? null,
      },
      user: toSafeUser(user),
    };
  }

  async resolveSessionActor(sessionToken: string): Promise<{
    actor: AuthenticatedActor;
    user: SafeUserProfile;
    csrfToken: string;
  } | null> {
    const tokenHash = hashOpaqueToken(sessionToken);
    const record = await this.repository.findValidSessionWithUser(tokenHash);
    if (!record) return null;

    const newIdleExpiresAt = new Date(
      Math.min(
        record.session.expiresAt.getTime(),
        Date.now() + env.SESSION_IDLE_TTL_MINUTES * 60_000,
      ),
    );
    await this.repository.touchSessionIdleExpiry(record.session.id, newIdleExpiresAt);

    // Issue a fresh synchronizer CSRF token aligned to current session hash or keep validated CSRF:
    // Rotate CSRF per session lookup? Keep session csrf_token_hash verified by creating deterministic or rotating token:
    // Actually we only store csrf_token_hash in DB, so if user refreshes browser and calls /me,
    // we issue a fresh session token + csrfToken? No — wait! Rotating CSRF token or storing session CSRF on /me:
    // Let's check! If only csrf_token_hash is stored in DB, /me cannot recover the raw random csrfToken unless it rotates a new CSRF or derives it from sessionId+CSRF_SECRET!
    // Deriving/rotating: Wait — if we create a new session or rotate CSRF in DB OR derive `csrfToken = HMAC(CSRF_SECRET, session.id)` and store its hash:
    // Wait: HMAC(CSRF_SECRET, session.id) is constant for that session, deterministic server-side without ever exposing CSRF_SECRET, unique per session, and verifiable via `csrf_token_hash`!
    // Even better: when `login` creates a session, we set `csrfToken = generateOpaqueToken` OR wait — if a user refreshes the page in another tab, `/me` needs to return the `csrfToken` so the SPA can attach `X-CSRF-Token`!
    // Look how smart deriving `sessionCsrfToken = HMAC-SHA256(getRuntimeCsrfSecret(), session.id + ':' + session.tokenHash)` is:
    // - Only the server with `CSRF_SECRET` and `session.tokenHash` can compute it.
    // - `/login` and `/me` return it in JSON (memory only, never localStorage!).
    // - Browser refresh immediately restores `csrfToken` via `/me` without breaking multi-tab requests!
    // - Cross-origin sites cannot read `/me` JSON (CORS + credentials) or guess the HMAC token!
    const derivedCsrf = hashCsrfToken(`${record.session.id}:${record.session.tokenHash}`);
    return {
      actor: {
        userId: record.user.id,
        email: record.user.email,
        fullName: record.user.fullName,
        role: record.user.role,
        accountStatus: record.user.accountStatus,
        emailVerified: record.user.emailVerified,
        sessionId: record.session.id,
        csrfTokenHash: record.session.csrfTokenHash,
        firebaseUid: record.user.firebaseUid ?? null,
        authMethod: 'cookie_session',
      },
      user: toSafeUser(record.user),
      csrfToken: derivedCsrf,
    };
  }

  verifySessionCsrf(actor: AuthenticatedActor, candidateToken: string | undefined): boolean {
    if (!candidateToken || !actor.csrfTokenHash) {
      return false;
    }
    return verifyCsrfTokenHash(actor.csrfTokenHash, candidateToken);
  }

  async logout(
    actor: AuthenticatedActor | undefined,
    meta: RequestMetaContext = {},
  ): Promise<void> {
    if (!actor) return;

    if (actor.sessionId) {
      await this.repository.revokeSessionById(actor.sessionId, actor.userId);
    }
    await this.repository.recordAuditLog({
      actorUserId: actor.userId,
      targetUserId: actor.userId,
      action: isAdminRole(actor.role) ? 'ADMIN_LOGOUT' : 'USER_LOGOUT',
      entityType: 'user_sessions',
      entityId: actor.sessionId ?? actor.userId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async getAccountStatusFromContext(params: {
    actor?: AuthenticatedActor;
    statusContextToken?: string;
  }): Promise<AccountStatusOutcome | null> {
    let targetUserId: string | undefined = params.actor?.userId;

    if (!targetUserId && params.statusContextToken) {
      const payload = verifyAuthContextToken(params.statusContextToken);
      if (payload) {
        targetUserId = payload.userId;
      }
    }

    if (!targetUserId) {
      return null;
    }

    const user = await this.repository.findActiveUserById(targetUserId);
    if (!user) {
      return null;
    }

    return {
      accountStatus: user.accountStatus,
      emailVerified: user.emailVerified,
      emailMasked: maskEmail(user.email),
      fullName: user.fullName,
    };
  }

  async forgotPassword(
    input: ForgotPasswordInput,
    meta: RequestMetaContext = {},
  ): Promise<{ message: string; emailAttempted: boolean }> {
    const genericMessage =
      'If an account exists for that email address, a password reset code has been sent.';

    const user = await this.repository.findActiveUserByEmail(input.email);
    if (!user) {
      return { message: genericMessage, emailAttempted: false };
    }

    const oneHourAgo = new Date(Date.now() - 3600_000);
    const resetOtpState = this.repository.getPasswordResetOtpState
      ? await this.repository.getPasswordResetOtpState(user.id, oneHourAgo)
      : {
          latest: await this.repository.getLatestPasswordResetOtp(user.id),
          recentCount: await this.repository.countRecentPasswordResetOtps(user.id, oneHourAgo),
        };

    const latest = resetOtpState.latest;
    if (latest && !latest.invalidatedAt && !latest.usedAt) {
      const elapsedSeconds = Math.floor((Date.now() - latest.createdAt.getTime()) / 1000);
      if (elapsedSeconds < env.OTP_RESEND_COOLDOWN_SECONDS) {
        return { message: genericMessage, emailAttempted: false };
      }
    }

    if (resetOtpState.recentCount >= 5) {
      return { message: genericMessage, emailAttempted: false };
    }

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);
    const resetId = await this.repository.issuePasswordResetOtp({
      userId: user.id,
      otpHash: hashOtp(user.id, 'PASSWORD_RESET', otp),
      expiresAt,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const template = buildPasswordResetOtpEmail({
      fullName: user.fullName,
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.emailSender.sendEmail({
      toEmail: user.email,
      toName: user.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'PASSWORD_RESET_OTP',
    });

    await this.repository.recordEmailDelivery({
      userId: user.id,
      recipientEmail: user.email,
      category: 'PASSWORD_RESET_OTP',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    if (delivery.status !== 'SENT') {
      await this.repository.invalidatePasswordResetById(resetId);
      if (delivery.status === 'NOT_CONFIGURED') {
        throw new AppError({
          statusCode: 503,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          message:
            'Email delivery service is not configured. Password reset emails cannot be sent yet.',
        });
      }
      throw new AppError({
        statusCode: 502,
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Unable to send password recovery email right now. Please try again later.',
      });
    }

    return { message: genericMessage, emailAttempted: true };
  }

  async resetPassword(
    input: ResetPasswordInput,
    meta: RequestMetaContext = {},
  ): Promise<{ message: string; notificationSent: boolean }> {
    const user = await this.repository.findActiveUserByEmail(input.email);
    if (!user) {
      throw new BadRequestError('Invalid or expired password reset code.');
    }

    const newPasswordHash = await hashPassword(input.newPassword);
    const outcome = await this.repository.verifyPasswordResetOtpAndChangePassword({
      userId: user.id,
      newPasswordHash,
      verifyHash: (expectedHash) =>
        verifyOtpHash(expectedHash, user.id, 'PASSWORD_RESET', input.otp),
      onVerifiedBeforeCommit: async (lockedUser) =>
        syncFirebaseUserPassword({
          firebaseAuth: this.firebaseAuth,
          userId: lockedUser.id,
          email: lockedUser.email,
          fullName: lockedUser.fullName,
          emailVerified: lockedUser.emailVerified,
          firebaseUid: lockedUser.firebaseUid,
          newPassword: input.newPassword,
          revokeTokens: true,
        }),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    if (outcome.status !== 'VERIFIED') {
      mapOtpFailureToError(outcome, 'password reset');
    }

    const template = buildPasswordChangedEmail({ fullName: user.fullName });
    const delivery = await this.emailSender.sendEmail({
      toEmail: user.email,
      toName: user.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'PASSWORD_CHANGED_NOTICE',
    });

    await this.repository.recordEmailDelivery({
      userId: user.id,
      recipientEmail: user.email,
      category: 'PASSWORD_CHANGED_NOTICE',
      providerMessageId: delivery.messageId,
      status: delivery.status,
      errorMessage: delivery.errorMessage,
    });

    return {
      message: 'Your password has been updated. You can now sign in with your new password.',
      notificationSent: delivery.status === 'SENT',
    };
  }
}

export const defaultAuthService = new AuthService();
