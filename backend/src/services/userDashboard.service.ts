import { env } from '../config/env';
import {
  defaultBrevoSender,
  type BrevoEmailSender,
  type TransactionalEmailRequest,
} from '../integrations/brevo/brevoClient';
import {
  buildEmailChangedNoticeEmail,
  buildEmailChangeOtpEmail,
  buildPasswordChangedEmail,
  buildPasswordChangeOtpEmail,
  buildProfileChangedNoticeEmail,
  buildProfileChangeOtpEmail,
} from '../integrations/brevo/brevoTemplates';
import {
  defaultFirebaseAuthProvider,
  hasFirebaseAdminSdk,
  type FirebaseAuthProvider,
} from '../integrations/firebase/firebaseAdminClient';
import {
  syncFirebaseUserEmail,
  syncFirebaseUserPassword,
} from '../integrations/firebase/firebaseUserSync';
import {
  defaultUserDashboardRepository,
  type NotificationPreferencesRecord,
  type ProfileChangePendingPayload,
  type ProfileChangeType,
  type UserActivityCategory,
  type UserActivityRecord,
  type UserDashboardRepository,
  type UserPasswordCredentialsRecord,
  type UserProfileRecord,
} from '../repositories/userDashboard.repository';
import type { PaginatedResult } from '../repositories/base.repository';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../utils/appError';
import {
  generateNumericOtp,
  hashOtp,
  hashPassword,
  maskEmail,
  verifyOtpHash,
  verifyPassword,
} from '../utils/crypto';
import { normalizePhoneToE164 } from '../utils/phone';
import type {
  ChangeEmailInput,
  ChangePasswordInput,
  RequestChangeEmailOtpInput,
  RequestChangePasswordOtpInput,
  RequestProfileChangeOtpInput,
  UpdateNotificationPreferencesInput,
  UpdateProfileInput,
  VerifyProfileChangeOtpInput,
} from '../validators/account.validator';
import { mapOtpFailureToError } from './auth.service';

export interface RequestMetadata {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface SafeSessionView {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent: boolean;
  lastSeenAt: string;
  expiresAt: string;
  idleExpiresAt: string;
  createdAt: string;
}

export interface SetupChecklistItem {
  key: string;
  label: string;
  completed: boolean;
  status: 'COMPLETED' | 'READY' | 'COMING_SOON';
  description: string;
  href?: string;
}

export interface ModuleReadinessItem {
  key: string;
  title: string;
  description: string;
  status: 'AVAILABLE' | 'COMING_SOON';
  href?: string;
}

export interface SafeUserDashboardOverview {
  profile: {
    userId: string;
    fullName: string;
    displayName: string | null;
    email: string;
    role: string;
    accountStatus: string;
    emailVerified: boolean;
    emailVerifiedAt: string | null;
    timezone: string;
    lastLoginAt: string | null;
    createdAt: string;
  };
  workspaceMetrics: {
    whatsappConnectionStatus: 'NOT_CONNECTED' | 'CONNECTED' | 'EXPIRED' | 'ERROR';
    connectedPhoneNumber: string | null;
    totalContacts: number;
    scheduledMessagesCount: number;
    sentMessagesCount: number;
    failedMessagesCount: number;
    activeSessionCount: number;
  };
  setupChecklist: SetupChecklistItem[];
  moduleReadiness: ModuleReadinessItem[];
  recentActivity: UserActivityRecord[];
  notificationPreferences: {
    emailSecurityAlerts: boolean;
    emailAccountActivity: boolean;
  };
  supportContactEmail: string | null;
}

export interface SafeUserProfileResponse {
  userId: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  role: string;
  accountStatus: string;
  fullName: string;
  displayName: string | null;
  countryCode: string | null;
  phoneNumber: string | null;
  phoneE164: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  timezone: string;
  hasPassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequestProfileChangeOtpResult {
  emailMasked: string;
  emailSent: boolean;
  expiresInMinutes: number;
  cooldownSeconds: number;
  changeType: ProfileChangeType;
  message: string;
}

export interface VerifyProfileChangeResult {
  profile: SafeUserProfileResponse;
  notificationSent: boolean;
  firebaseSyncPending: boolean;
  message: string;
}

export interface SafeNotificationPreferencesResponse {
  emailSecurityAlerts: boolean;
  emailAccountActivity: boolean;
  emailDeliveryNotifications: boolean;
  emailScheduleReminders: boolean;
  securityAlertsLocked: true;
  updatedAt: string;
}

export interface RequestChangePasswordOtpResult {
  emailMasked: string;
  emailSent: boolean;
  expiresInMinutes: number;
  cooldownSeconds: number;
  message: string;
}

export interface ChangePasswordResult {
  message: string;
  revokedOtherSessionsCount: number;
  notificationSent: boolean;
}

export interface RequestChangeEmailOtpResult {
  emailMasked: string;
  emailSent: boolean;
  expiresInMinutes: number;
  cooldownSeconds: number;
  message: string;
}

export interface ChangeEmailResult {
  email: string;
  message: string;
  revokedOtherSessionsCount: number;
  notificationSent: boolean;
}

function serializeProfile(record: UserProfileRecord): SafeUserProfileResponse {
  return {
    userId: record.userId,
    email: record.email,
    emailVerified: record.emailVerified,
    emailVerifiedAt: record.emailVerifiedAt ? record.emailVerifiedAt.toISOString() : null,
    role: record.role,
    accountStatus: record.accountStatus,
    fullName: record.fullName,
    displayName: record.displayName,
    countryCode: record.countryCode,
    phoneNumber: record.phoneNumber,
    phoneE164: record.phoneE164,
    phoneVerified: record.phoneVerified,
    phoneVerifiedAt: record.phoneVerifiedAt ? record.phoneVerifiedAt.toISOString() : null,
    timezone: record.timezone,
    hasPassword: record.hasPassword,
    lastLoginAt: record.lastLoginAt ? record.lastLoginAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function serializeNotificationPreferences(
  prefs: NotificationPreferencesRecord,
): SafeNotificationPreferencesResponse {
  return {
    emailSecurityAlerts: true,
    emailAccountActivity: prefs.emailAccountActivity,
    emailDeliveryNotifications: prefs.emailDeliveryNotifications,
    emailScheduleReminders: prefs.emailScheduleReminders,
    securityAlertsLocked: true,
    updatedAt: prefs.updatedAt.toISOString(),
  };
}

export class UserDashboardService {
  constructor(
    private readonly repo: UserDashboardRepository = defaultUserDashboardRepository,
    private readonly brevoSender: BrevoEmailSender = defaultBrevoSender,
    private readonly firebaseAuth: FirebaseAuthProvider = defaultFirebaseAuthProvider,
  ) {}

  private async verifyCurrentPasswordForUser(
    credentials: UserPasswordCredentialsRecord,
    currentPassword: string,
    actorAuthTimeSeconds?: number | null,
  ): Promise<boolean> {
    // Passwordless OAuth (Google) accounts authenticate sensitive flows via active session + email OTP
    if (!credentials.passwordHash) {
      return currentPassword.trim().length === 0;
    }

    if (credentials.firebaseUid && this.firebaseAuth.isConfigured()) {
      if (this.firebaseAuth.hasPasswordVerificationSupport()) {
        const matchesFirebase = await this.firebaseAuth.verifyPasswordWithRestApi(
          credentials.email,
          currentPassword,
        );
        if (matchesFirebase) {
          return true;
        }
        if (!hasFirebaseAdminSdk(this.firebaseAuth) && credentials.passwordHash) {
          return verifyPassword(credentials.passwordHash, currentPassword);
        }
        return false;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const hasRecentFirebaseReauth =
        typeof actorAuthTimeSeconds === 'number' && nowSec - actorAuthTimeSeconds <= 300;
      if (credentials.passwordHash) {
        return verifyPassword(credentials.passwordHash, currentPassword);
      }
      return hasRecentFirebaseReauth;
    }

    return verifyPassword(credentials.passwordHash, currentPassword);
  }

  private async trySendEmail(
    userId: string,
    emailRequest: TransactionalEmailRequest,
  ): Promise<boolean> {
    try {
      const result = await this.brevoSender.sendEmail(emailRequest);
      await this.repo
        .recordEmailDelivery({
          userId,
          recipientEmail: emailRequest.toEmail,
          category: emailRequest.category,
          providerMessageId: result.messageId,
          status: result.status,
          errorMessage: result.errorMessage,
        })
        .catch(() => undefined);
      return result.status === 'SENT';
    } catch (error) {
      await this.repo
        .recordEmailDelivery({
          userId,
          recipientEmail: emailRequest.toEmail,
          category: emailRequest.category,
          status: 'FAILED',
          errorMessage:
            error instanceof Error ? error.message : 'Unexpected email delivery failure',
        })
        .catch(() => undefined);
      return false;
    }
  }

  async getOverview(userId: string): Promise<SafeUserDashboardOverview> {
    const [
      profile,
      activeSessionCount,
      activityPage,
      prefs,
      whatsappSummary,
      totalContacts,
      messageCounts,
    ] = await Promise.all([
      this.repo.getProfileByUserId(userId),
      this.repo.countActiveSessions(userId),
      this.repo.listUserActivity({ userId, category: 'ALL', page: 1, pageSize: 5 }),
      this.repo.getNotificationPreferences(userId),
      this.repo.getWhatsAppConnectionSummary
        ? this.repo.getWhatsAppConnectionSummary(userId)
        : Promise.resolve(null),
      this.repo.getContactsCountSummary
        ? this.repo.getContactsCountSummary(userId)
        : Promise.resolve(0),
      this.repo.getMessageCountSummary
        ? this.repo.getMessageCountSummary(userId)
        : Promise.resolve({ scheduled: 0, sent: 0, failed: 0 }),
    ]);

    if (!profile) {
      throw new NotFoundError('User profile not found.');
    }

    const whatsappConnectionStatus = whatsappSummary?.status ?? 'NOT_CONNECTED';
    const isWhatsAppConnected = whatsappConnectionStatus === 'CONNECTED';
    const hasContacts = totalContacts > 0;
    const hasMessages = messageCounts.scheduled + messageCounts.sent + messageCounts.failed > 0;

    const setupChecklist: SetupChecklistItem[] = [
      {
        key: 'email_verified',
        label: 'Email address verified',
        completed: profile.emailVerified,
        status: profile.emailVerified ? 'COMPLETED' : 'READY',
        description: 'Your email ownership was verified via one-time verification code.',
      },
      {
        key: 'account_approved',
        label: 'Administrator approval complete',
        completed: profile.accountStatus === 'APPROVED',
        status: profile.accountStatus === 'APPROVED' ? 'COMPLETED' : 'READY',
        description: 'Your workspace access has been approved by a platform administrator.',
      },
      {
        key: 'profile_reviewed',
        label: 'Account profile & timezone reviewed',
        completed: Boolean(profile.displayName || profile.timezone !== 'UTC'),
        status: profile.displayName || profile.timezone !== 'UTC' ? 'COMPLETED' : 'READY',
        description: 'Configure your display name and scheduling timezone under Account Settings.',
        href: '/dashboard/account',
      },
      {
        key: 'whatsapp_connection',
        label: 'Connect WhatsApp Business account',
        completed: isWhatsAppConnected,
        status: isWhatsAppConnected ? 'COMPLETED' : 'READY',
        description: isWhatsAppConnected
          ? `Connected WhatsApp Business number: ${whatsappSummary?.displayPhoneNumber ?? 'Verified'}.`
          : 'Connect your eligible Meta WhatsApp Business Account using Embedded Signup.',
        href: '/dashboard/whatsapp',
      },
      {
        key: 'contacts_setup',
        label: 'Import or add contacts',
        completed: hasContacts,
        status: hasContacts ? 'COMPLETED' : 'READY',
        description: hasContacts
          ? `Manage your ${totalContacts} saved contact${totalContacts === 1 ? '' : 's'} and consent records.`
          : 'Add or import verified international contacts and track messaging consent.',
        href: '/dashboard/contacts',
      },
      {
        key: 'first_schedule',
        label: 'Schedule a WhatsApp message',
        completed: hasMessages,
        status: hasMessages ? 'COMPLETED' : 'READY',
        description:
          'Compose and schedule Meta-compliant WhatsApp messages in your local timezone.',
        href: '/dashboard/messages',
      },
    ];

    const moduleReadiness: ModuleReadinessItem[] = [
      {
        key: 'account_security',
        title: 'Account & Session Security',
        description: 'Manage your profile, password, active sessions, and security alerts.',
        status: 'AVAILABLE',
        href: '/dashboard/security',
      },
      {
        key: 'whatsapp_integration',
        title: 'WhatsApp Business Connection',
        description: 'Connect an eligible WhatsApp Business number via Meta Cloud API.',
        status: 'AVAILABLE',
        href: '/dashboard/whatsapp',
      },
      {
        key: 'contacts_directory',
        title: 'Contacts & Messaging Consent',
        description: 'Manage recipients, E.164 numbers, tags, CSV imports, and opt-in consent.',
        status: 'AVAILABLE',
        href: '/dashboard/contacts',
      },
      {
        key: 'message_scheduler',
        title: 'Messages & Scheduling',
        description: 'Compose, schedule, edit, cancel, and track WhatsApp campaigns.',
        status: 'AVAILABLE',
        href: '/dashboard/messages',
      },
    ];

    return {
      profile: {
        userId: profile.userId,
        fullName: profile.fullName,
        displayName: profile.displayName,
        email: profile.email,
        role: profile.role,
        accountStatus: profile.accountStatus,
        emailVerified: profile.emailVerified,
        emailVerifiedAt: profile.emailVerifiedAt ? profile.emailVerifiedAt.toISOString() : null,
        timezone: profile.timezone,
        lastLoginAt: profile.lastLoginAt ? profile.lastLoginAt.toISOString() : null,
        createdAt: profile.createdAt.toISOString(),
      },
      workspaceMetrics: {
        whatsappConnectionStatus,
        connectedPhoneNumber: whatsappSummary?.displayPhoneNumber ?? null,
        totalContacts,
        scheduledMessagesCount: messageCounts.scheduled,
        sentMessagesCount: messageCounts.sent,
        failedMessagesCount: messageCounts.failed,
        activeSessionCount,
      },
      setupChecklist,
      moduleReadiness,
      recentActivity: activityPage.items,
      notificationPreferences: {
        emailSecurityAlerts: true,
        emailAccountActivity: prefs.emailAccountActivity,
      },
      supportContactEmail: env.SUPPORT_CONTACT_EMAIL ?? null,
    };
  }

  async getActivity(params: {
    userId: string;
    category: 'ALL' | UserActivityCategory;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<UserActivityRecord> & { totalPages: number }> {
    return this.repo.listUserActivity(params);
  }

  async getProfile(userId: string): Promise<SafeUserProfileResponse> {
    const profile = await this.repo.getProfileByUserId(userId);
    if (!profile) {
      throw new NotFoundError('User profile not found.');
    }
    return serializeProfile(profile);
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    meta: RequestMetadata,
  ): Promise<SafeUserProfileResponse> {
    const existing = await this.repo.getProfileByUserId(userId);
    if (!existing) {
      throw new NotFoundError('User profile not found.');
    }

    if (input.fullName.trim() !== existing.fullName) {
      throw new AppError({
        statusCode: 403,
        code: 'OTP_VERIFICATION_REQUIRED',
        message: 'Full name changes require email OTP verification.',
      });
    }

    const updated = await this.repo.updateProfile(
      {
        userId,
        fullName: input.fullName.trim(),
        displayName: input.displayName,
        timezone: input.timezone,
      },
      {
        actorUserId: userId,
        targetUserId: userId,
        action: 'USER_PROFILE_UPDATED',
        entityType: 'USER_PROFILE',
        entityId: userId,
        metadata: {
          timezone: input.timezone,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    );

    return serializeProfile(updated);
  }

  async requestProfileChangeOtp(
    userId: string,
    input: RequestProfileChangeOtpInput,
    meta: RequestMetadata,
  ): Promise<RequestProfileChangeOtpResult> {
    if (!this.repo.issueProfileChangeOtp || !this.repo.invalidateProfileChangeOtpById) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Profile change OTP storage is not configured.',
      });
    }

    const existing = await this.repo.getProfileByUserId(userId);
    if (!existing) {
      throw new NotFoundError('User profile not found.');
    }

    const nextFullName = input.fullName.trim();
    const nameChanged = nextFullName !== existing.fullName;

    let normalizedCountryCode: string | null | undefined = undefined;
    let normalizedPhoneNumber: string | null | undefined = undefined;
    let normalizedPhoneE164: string | null | undefined = undefined;

    if (input.phoneNumber !== undefined) {
      const trimmedPhone = (input.phoneNumber ?? '').trim();
      if (trimmedPhone.length === 0) {
        normalizedCountryCode = null;
        normalizedPhoneNumber = null;
        normalizedPhoneE164 = null;
      } else {
        const phoneCheck = normalizePhoneToE164(trimmedPhone, input.countryCode ?? undefined);
        if (!phoneCheck.valid) {
          throw new AppError({
            statusCode: 400,
            code: 'INVALID_PHONE_NUMBER',
            message: phoneCheck.error,
          });
        }
        normalizedCountryCode = `+${phoneCheck.countryCode}`;
        normalizedPhoneNumber = phoneCheck.nationalNumber;
        normalizedPhoneE164 = phoneCheck.e164;
      }
    }

    const phoneChanged =
      normalizedPhoneE164 !== undefined && normalizedPhoneE164 !== existing.phoneE164;
    const displayNameChanged =
      input.displayName !== undefined && (input.displayName ?? null) !== existing.displayName;
    const timezoneChanged =
      input.timezone !== undefined && input.timezone.trim() !== existing.timezone;

    if (!nameChanged && !phoneChanged && !displayNameChanged && !timezoneChanged) {
      throw new AppError({
        statusCode: 400,
        code: 'NO_PROFILE_CHANGES',
        message: 'No profile changes detected to verify.',
      });
    }

    const changeType: ProfileChangeType =
      nameChanged && phoneChanged
        ? 'SENSITIVE_PROFILE_CHANGE'
        : nameChanged
          ? 'FULL_NAME_CHANGE'
          : phoneChanged
            ? 'PHONE_CHANGE'
            : 'SENSITIVE_PROFILE_CHANGE';

    const oneHourAgo = new Date(Date.now() - 3600_000);
    if (this.repo.getProfileChangeOtpState) {
      const otpState = await this.repo.getProfileChangeOtpState(userId, oneHourAgo);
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
          'Too many profile-change verification requests. Please try again later.',
          3600,
        );
      }
    }

    const pendingPayload: ProfileChangePendingPayload = {
      fullName: nextFullName,
      ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      ...(input.timezone !== undefined ? { timezone: input.timezone.trim() } : {}),
      ...(normalizedPhoneE164 !== undefined
        ? {
            countryCode: normalizedCountryCode ?? null,
            phoneNumber: normalizedPhoneNumber ?? null,
            phoneE164: normalizedPhoneE164 ?? null,
          }
        : {}),
    };

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);
    const otpId = await this.repo.issueProfileChangeOtp({
      userId,
      changeType,
      pendingPayload,
      otpHash: hashOtp(userId, 'PROFILE_CHANGE', otp),
      expiresAt,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const summaryParts = [
      nameChanged ? 'full name' : null,
      phoneChanged ? 'verified phone number' : null,
      displayNameChanged ? 'display name' : null,
      timezoneChanged ? 'timezone' : null,
    ].filter((part): part is string => part !== null);

    const template = buildProfileChangeOtpEmail({
      fullName: existing.fullName,
      changeSummary: summaryParts.join(', ') || 'account profile details',
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.brevoSender.sendEmail({
      toEmail: existing.email,
      toName: existing.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'PROFILE_CHANGE_OTP',
    });

    await this.repo
      .recordEmailDelivery({
        userId,
        recipientEmail: existing.email,
        category: 'PROFILE_CHANGE_OTP',
        providerMessageId: delivery.messageId,
        status: delivery.status,
        errorMessage: delivery.errorMessage,
        relatedEntityType: 'PROFILE_CHANGE_OTP',
        relatedEntityId: otpId,
      })
      .catch(() => undefined);

    if (delivery.status !== 'SENT') {
      await this.repo.invalidateProfileChangeOtpById(otpId);
      throw new AppError({
        statusCode: delivery.status === 'NOT_CONFIGURED' ? 503 : 502,
        code:
          delivery.status === 'NOT_CONFIGURED'
            ? 'EMAIL_PROVIDER_NOT_CONFIGURED'
            : 'EMAIL_DELIVERY_FAILED',
        message: 'Could not send profile verification OTP right now. Please try again later.',
      });
    }

    return {
      emailMasked: maskEmail(existing.email),
      emailSent: true,
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      changeType,
      message: 'A 6-digit verification code has been sent to your registered email address.',
    };
  }

  async verifyAndApplyProfileChange(
    userId: string,
    input: VerifyProfileChangeOtpInput,
    meta: RequestMetadata,
  ): Promise<VerifyProfileChangeResult> {
    if (!this.repo.verifyProfileChangeOtpAndApply) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Profile change OTP verification is not configured.',
      });
    }

    const existing = await this.repo.getProfileByUserId(userId);
    if (!existing) {
      throw new NotFoundError('User profile not found.');
    }

    const outcome = await this.repo.verifyProfileChangeOtpAndApply({
      userId,
      verifyHash: (expectedHash) =>
        verifyOtpHash(expectedHash, userId, 'PROFILE_CHANGE', input.otp),
      onVerifiedBeforeCommit: async ({ firebaseUid, nextFullName }) => {
        if (
          firebaseUid &&
          hasFirebaseAdminSdk(this.firebaseAuth) &&
          nextFullName.trim() !== existing.fullName
        ) {
          try {
            await this.firebaseAuth.updateUser(firebaseUid, { displayName: nextFullName });
            return { firebaseSyncPending: false };
          } catch {
            return { firebaseSyncPending: true };
          }
        }
        return { firebaseSyncPending: false };
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (outcome.status !== 'VERIFIED' || !outcome.profile) {
      mapOtpFailureToError(outcome, 'profile update');
      throw new BadRequestError('Invalid profile verification code.');
    }

    const changedParts = [
      outcome.previousFullName && outcome.previousFullName !== outcome.profile.fullName
        ? 'full name'
        : null,
      outcome.previousPhoneE164 !== outcome.profile.phoneE164 ? 'verified phone number' : null,
      existing.timezone !== outcome.profile.timezone ? 'timezone' : null,
    ].filter((part): part is string => part !== null);

    const template = buildProfileChangedNoticeEmail({
      fullName: outcome.profile.fullName,
      updatedFieldsSummary: changedParts.join(', ') || 'account profile details',
    });

    const notificationSent = await this.trySendEmail(userId, {
      toEmail: outcome.profile.email,
      toName: outcome.profile.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'PROFILE_CHANGED_NOTICE',
    });

    if (this.repo.createInAppNotifications) {
      await this.repo
        .createInAppNotifications([
          {
            userId,
            category: 'PROFILE_UPDATED',
            title: 'Profile details updated',
            message: `Your ${changedParts.join(', ') || 'account profile'} changes have been verified and saved.`,
            metadata: {
              firebaseSyncPending: Boolean(outcome.firebaseSyncPending),
            },
          },
        ])
        .catch(() => undefined);
    }

    return {
      profile: serializeProfile(outcome.profile),
      notificationSent,
      firebaseSyncPending: Boolean(outcome.firebaseSyncPending),
      message: 'Your profile changes have been verified and saved.',
    };
  }

  async requestChangePasswordOtp(
    userId: string,
    input: RequestChangePasswordOtpInput,
    meta: RequestMetadata,
    options?: { actorAuthTimeSeconds?: number | null },
  ): Promise<RequestChangePasswordOtpResult> {
    const credentials = await this.repo.getPasswordCredentials(userId);
    if (!credentials) {
      throw new NotFoundError('User account not found.');
    }

    const isCurrentPasswordValid = await this.verifyCurrentPasswordForUser(
      credentials,
      input.currentPassword,
      options?.actorAuthTimeSeconds,
    );
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedError('Your current password is incorrect.');
    }

    const oneHourAgo = new Date(Date.now() - 3600_000);
    const otpState = this.repo.getPasswordChangeOtpState
      ? await this.repo.getPasswordChangeOtpState(userId, oneHourAgo)
      : {
          latest: await this.repo.getLatestPasswordChangeOtp(userId),
          recentCount: await this.repo.countRecentPasswordChangeOtps(userId, oneHourAgo),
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
        'Too many password-change verification requests. Please try again later.',
        3600,
      );
    }

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);
    const otpId = await this.repo.issuePasswordChangeOtp({
      userId,
      otpHash: hashOtp(userId, 'PASSWORD_CHANGE', otp),
      expiresAt,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const template = buildPasswordChangeOtpEmail({
      fullName: credentials.fullName,
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.brevoSender.sendEmail({
      toEmail: credentials.email,
      toName: credentials.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'PASSWORD_CHANGE_OTP',
    });

    await this.repo
      .recordEmailDelivery({
        userId,
        recipientEmail: credentials.email,
        category: 'PASSWORD_CHANGE_OTP',
        providerMessageId: delivery.messageId,
        status: delivery.status,
        errorMessage: delivery.errorMessage,
      })
      .catch(() => undefined);

    if (delivery.status !== 'SENT') {
      await this.repo.invalidatePasswordChangeOtpById(otpId);
      throw new AppError({
        statusCode: delivery.status === 'NOT_CONFIGURED' ? 503 : 502,
        code:
          delivery.status === 'NOT_CONFIGURED'
            ? 'EMAIL_PROVIDER_NOT_CONFIGURED'
            : 'EMAIL_DELIVERY_FAILED',
        message:
          'Could not send password-change verification OTP right now. Please try again later.',
      });
    }

    return {
      emailMasked: maskEmail(credentials.email),
      emailSent: true,
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      message: 'A 6-digit verification code has been sent to your registered email address.',
    };
  }

  async changePassword(
    userId: string,
    currentSessionId: string | null,
    input: ChangePasswordInput,
    meta: RequestMetadata,
    options?: { actorAuthTimeSeconds?: number | null },
  ): Promise<ChangePasswordResult> {
    const credentials = await this.repo.getPasswordCredentials(userId);
    if (!credentials) {
      throw new NotFoundError('User account not found.');
    }

    const isCurrentPasswordValid = await this.verifyCurrentPasswordForUser(
      credentials,
      input.currentPassword,
      options?.actorAuthTimeSeconds,
    );
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedError('Your current password is incorrect.');
    }

    const newPasswordHash = await hashPassword(input.newPassword);
    const consumeOutcome = await this.repo.verifyPasswordChangeOtpAndUpdatePassword({
      userId,
      currentSessionId,
      newPasswordHash,
      verifyHash: (expectedHash) =>
        verifyOtpHash(expectedHash, userId, 'PASSWORD_CHANGE', input.otp),
      onVerifiedBeforeCommit: async (creds) =>
        syncFirebaseUserPassword({
          firebaseAuth: this.firebaseAuth,
          userId: creds.userId,
          email: creds.email,
          fullName: creds.fullName,
          emailVerified: true,
          firebaseUid: creds.firebaseUid,
          newPassword: input.newPassword,
          revokeTokens: true,
        }),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (consumeOutcome.status !== 'VERIFIED') {
      mapOtpFailureToError(consumeOutcome, 'password change');
    }

    const revokedOtherSessionsCount = consumeOutcome.revokedOtherSessionsCount ?? 0;

    const template = buildPasswordChangedEmail({ fullName: credentials.fullName });
    const notificationSent = await this.trySendEmail(userId, {
      toEmail: credentials.email,
      toName: credentials.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'PASSWORD_CHANGED_NOTICE',
    });

    return {
      message:
        'Your password has been updated. All other active sessions have been signed out for your security.',
      revokedOtherSessionsCount,
      notificationSent,
    };
  }

  private async ensureEmailChangeTargetAvailable(
    credentials: UserPasswordCredentialsRecord,
    newEmail: string,
  ): Promise<void> {
    if (newEmail === credentials.email.toLowerCase()) {
      throw new BadRequestError('New email address must differ from your current email address.');
    }

    const emailTakenInDb = await this.repo.isEmailTakenByAnotherUser(newEmail, credentials.userId);
    if (emailTakenInDb) {
      throw new ConflictError('An account with this email address already exists.');
    }

    if (hasFirebaseAdminSdk(this.firebaseAuth)) {
      const existingFirebase = await this.firebaseAuth.getUserByEmail(newEmail);
      if (existingFirebase && existingFirebase.uid !== credentials.firebaseUid) {
        throw new ConflictError('An account with this email address already exists.');
      }
    }
  }

  async requestChangeEmailOtp(
    userId: string,
    input: RequestChangeEmailOtpInput,
    meta: RequestMetadata,
    options?: { actorAuthTimeSeconds?: number | null },
  ): Promise<RequestChangeEmailOtpResult> {
    const credentials = await this.repo.getPasswordCredentials(userId);
    if (!credentials) {
      throw new NotFoundError('User account not found.');
    }

    const isCurrentPasswordValid = await this.verifyCurrentPasswordForUser(
      credentials,
      input.currentPassword,
      options?.actorAuthTimeSeconds,
    );
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedError('Your current password is incorrect.');
    }

    await this.ensureEmailChangeTargetAvailable(credentials, input.newEmail);

    const oneHourAgo = new Date(Date.now() - 3600_000);
    const emailOtpState = this.repo.getEmailChangeOtpState
      ? await this.repo.getEmailChangeOtpState(userId, oneHourAgo)
      : {
          latest: await this.repo.getLatestEmailChangeOtp(userId),
          recentCount: await this.repo.countRecentEmailChangeOtps(userId, oneHourAgo),
        };

    const latest = emailOtpState.latest;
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

    if (emailOtpState.recentCount >= 5) {
      throw new TooManyRequestsError(
        'Too many email-change verification requests. Please try again later.',
        3600,
      );
    }

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60_000);
    const otpId = await this.repo.issueEmailChangeOtp({
      userId,
      newEmail: input.newEmail,
      otpHash: hashOtp(userId, `EMAIL_CHANGE:${input.newEmail}`, otp),
      expiresAt,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const template = buildEmailChangeOtpEmail({
      fullName: credentials.fullName,
      newEmail: input.newEmail,
      otp,
      expiryMinutes: env.OTP_EXPIRY_MINUTES,
    });

    const delivery = await this.brevoSender.sendEmail({
      toEmail: input.newEmail,
      toName: credentials.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'EMAIL_CHANGE_OTP',
    });

    await this.repo
      .recordEmailDelivery({
        userId,
        recipientEmail: input.newEmail,
        category: 'EMAIL_CHANGE_OTP',
        providerMessageId: delivery.messageId,
        status: delivery.status,
        errorMessage: delivery.errorMessage,
      })
      .catch(() => undefined);

    if (delivery.status !== 'SENT') {
      await this.repo.invalidateEmailChangeOtpById(otpId);
      throw new AppError({
        statusCode: delivery.status === 'NOT_CONFIGURED' ? 503 : 502,
        code:
          delivery.status === 'NOT_CONFIGURED'
            ? 'EMAIL_PROVIDER_NOT_CONFIGURED'
            : 'EMAIL_DELIVERY_FAILED',
        message: 'Could not send email verification OTP right now. Please try again later.',
      });
    }

    return {
      emailMasked: maskEmail(input.newEmail),
      emailSent: true,
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      message: 'A 6-digit verification code has been sent to your new email address.',
    };
  }

  async changeEmail(
    userId: string,
    currentSessionId: string | null,
    input: ChangeEmailInput,
    meta: RequestMetadata,
    options?: { actorAuthTimeSeconds?: number | null },
  ): Promise<ChangeEmailResult> {
    const credentials = await this.repo.getPasswordCredentials(userId);
    if (!credentials) {
      throw new NotFoundError('User account not found.');
    }

    const isCurrentPasswordValid = await this.verifyCurrentPasswordForUser(
      credentials,
      input.currentPassword,
      options?.actorAuthTimeSeconds,
    );
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedError('Your current password is incorrect.');
    }

    await this.ensureEmailChangeTargetAvailable(credentials, input.newEmail);

    const consumeOutcome = await this.repo.verifyEmailChangeOtpAndUpdateEmail({
      userId,
      currentSessionId,
      newEmail: input.newEmail,
      verifyHash: (expectedHash) =>
        verifyOtpHash(expectedHash, userId, `EMAIL_CHANGE:${input.newEmail}`, input.otp),
      onVerifiedBeforeCommit: async (creds) =>
        syncFirebaseUserEmail({
          firebaseAuth: this.firebaseAuth,
          userId: creds.userId,
          currentEmail: creds.email,
          newEmail: input.newEmail,
          firebaseUid: creds.firebaseUid,
          revokeTokens: true,
        }),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (consumeOutcome.status !== 'VERIFIED') {
      mapOtpFailureToError(consumeOutcome, 'email change');
    }

    const revokedOtherSessionsCount = consumeOutcome.revokedOtherSessionsCount ?? 0;

    const template = buildEmailChangedNoticeEmail({
      fullName: credentials.fullName,
      oldEmail: credentials.email,
      newEmail: input.newEmail,
    });
    const notificationSent = await this.trySendEmail(userId, {
      toEmail: credentials.email,
      toName: credentials.fullName,
      subject: template.subject,
      htmlContent: template.htmlContent,
      textContent: template.textContent,
      category: 'EMAIL_CHANGED_NOTICE',
    });

    return {
      email: input.newEmail,
      message:
        'Your email address has been updated. All other active sessions have been signed out for your security.',
      revokedOtherSessionsCount,
      notificationSent,
    };
  }

  async listSessions(userId: string, currentSessionId: string | null): Promise<SafeSessionView[]> {
    const sessions = await this.repo.listActiveSessions(userId);
    return sessions.map((session) => ({
      id: session.id,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      isCurrent: currentSessionId !== null && session.id === currentSessionId,
      lastSeenAt: session.lastSeenAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      idleExpiresAt: session.idleExpiresAt.toISOString(),
      createdAt: session.createdAt.toISOString(),
    }));
  }

  async revokeSession(
    userId: string,
    currentSessionId: string | null,
    targetSessionId: string,
    meta: RequestMetadata,
  ): Promise<{ revoked: true; sessionId: string }> {
    if (currentSessionId && targetSessionId === currentSessionId) {
      throw new BadRequestError('Use the Logout action to sign out of your current session.');
    }

    const session = await this.repo.findSessionForUser(userId, targetSessionId);
    if (!session || session.revokedAt !== null) {
      throw new NotFoundError('Active session not found.');
    }

    const revoked = await this.repo.revokeSessionForUser(userId, targetSessionId, {
      actorUserId: userId,
      targetUserId: userId,
      action: 'USER_SESSION_REVOKED',
      entityType: 'USER_SESSION',
      entityId: targetSessionId,
      metadata: {
        revokedSessionId: targetSessionId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (!revoked) {
      throw new NotFoundError('Active session not found.');
    }

    return {
      revoked: true,
      sessionId: targetSessionId,
    };
  }

  async getNotificationPreferences(userId: string): Promise<SafeNotificationPreferencesResponse> {
    const prefs = await this.repo.getNotificationPreferences(userId);
    return serializeNotificationPreferences(prefs);
  }

  async updateNotificationPreferences(
    userId: string,
    input: UpdateNotificationPreferencesInput,
    meta: RequestMetadata,
  ): Promise<SafeNotificationPreferencesResponse> {
    const updated = await this.repo.upsertNotificationPreferences(
      {
        userId,
        emailAccountActivity: input.emailAccountActivity,
        emailDeliveryNotifications: input.emailDeliveryNotifications,
        emailScheduleReminders: input.emailScheduleReminders,
      },
      {
        actorUserId: userId,
        targetUserId: userId,
        action: 'USER_NOTIFICATION_PREFERENCES_UPDATED',
        entityType: 'USER_NOTIFICATION_PREFERENCES',
        entityId: userId,
        metadata: {
          emailAccountActivity: input.emailAccountActivity,
          emailDeliveryNotifications: input.emailDeliveryNotifications,
          emailScheduleReminders: input.emailScheduleReminders,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    );

    return serializeNotificationPreferences(updated);
  }

  async listInAppNotifications(params: { userId: string; page?: number; pageSize?: number }) {
    if (!this.repo.listInAppNotifications) {
      return {
        items: [],
        totalCount: 0,
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 20,
        totalPages: 1,
        unreadCount: 0,
      };
    }

    const result = await this.repo.listInAppNotifications({
      userId: params.userId,
      page: Math.max(1, params.page ?? 1),
      pageSize: Math.min(Math.max(params.pageSize ?? 20, 1), 50),
    });

    return {
      ...result,
      items: result.items.map((item) => ({
        id: item.id,
        category: item.category,
        title: item.title,
        message: item.message,
        metadata: item.metadata,
        isRead: item.isRead,
        readAt: item.readAt ? item.readAt.toISOString() : null,
        createdAt: item.createdAt.toISOString(),
      })),
    };
  }

  async markInAppNotificationsRead(params: {
    userId: string;
    notificationId?: string;
    markAll?: boolean;
  }): Promise<{ updatedCount: number }> {
    if (!this.repo.markInAppNotificationRead) {
      return { updatedCount: 0 };
    }

    const updatedCount = await this.repo.markInAppNotificationRead(params);
    return { updatedCount };
  }
}

export const defaultUserDashboardService = new UserDashboardService();
