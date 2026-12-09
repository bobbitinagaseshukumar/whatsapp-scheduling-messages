import type { AccountStatus, UserRole } from './common';

export type UserActivityCategory = 'SECURITY' | 'ACCOUNT' | 'ADMIN';

export interface UserActivityItem {
  id: string;
  action: string;
  category: UserActivityCategory;
  summary: string;
  createdAt: string;
}

export interface PaginatedUserActivity {
  items: UserActivityItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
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

export interface UserDashboardOverview {
  profile: {
    userId: string;
    fullName: string;
    displayName: string | null;
    email: string;
    role: UserRole;
    accountStatus: AccountStatus;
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
  recentActivity: UserActivityItem[];
  notificationPreferences: {
    emailSecurityAlerts: boolean;
    emailAccountActivity: boolean;
  };
  supportContactEmail: string | null;
}

export interface UserProfileResponse {
  userId: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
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

export interface UpdateProfilePayload {
  fullName: string;
  displayName?: string | null;
  timezone: string;
}

export interface RequestProfileChangeOtpPayload {
  fullName: string;
  displayName?: string | null;
  countryCode?: string | null;
  phoneNumber?: string | null;
  timezone?: string;
}

export interface RequestProfileChangeOtpResponse {
  emailMasked: string;
  emailSent: boolean;
  expiresInMinutes: number;
  cooldownSeconds: number;
  changeType: string;
  message: string;
}

export interface VerifyProfileChangePayload {
  otp: string;
}

export interface VerifyProfileChangeResponse {
  profile: UserProfileResponse;
  notificationSent: boolean;
  firebaseSyncPending: boolean;
  message: string;
}

export interface RequestChangePasswordOtpPayload {
  currentPassword: string;
}

export interface RequestChangePasswordOtpResponse {
  emailMasked: string;
  emailSent: boolean;
  expiresInMinutes: number;
  cooldownSeconds: number;
  message: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  otp: string;
  newPassword: string;
  confirmNewPassword: string;
}

export interface ChangePasswordResponse {
  message: string;
  revokedOtherSessionsCount: number;
  notificationSent: boolean;
}

export interface RequestChangeEmailOtpPayload {
  currentPassword: string;
  newEmail: string;
}

export interface RequestChangeEmailOtpResponse {
  emailMasked: string;
  emailSent: boolean;
  expiresInMinutes: number;
  cooldownSeconds: number;
  message: string;
}

export interface ChangeEmailPayload {
  currentPassword: string;
  newEmail: string;
  otp: string;
}

export interface ChangeEmailResponse {
  email: string;
  message: string;
  revokedOtherSessionsCount: number;
  notificationSent: boolean;
}

export interface UserSessionItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent: boolean;
  lastSeenAt: string;
  expiresAt: string;
  idleExpiresAt: string;
  createdAt: string;
}

export interface NotificationPreferencesResponse {
  emailSecurityAlerts: boolean;
  emailAccountActivity: boolean;
  emailDeliveryNotifications: boolean;
  emailScheduleReminders: boolean;
  securityAlertsLocked: true;
  updatedAt: string;
}

export interface UpdateNotificationPreferencesPayload {
  emailAccountActivity?: boolean;
  emailDeliveryNotifications?: boolean;
  emailScheduleReminders?: boolean;
}

export interface InAppNotificationItem {
  id: string;
  category: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface PaginatedInAppNotifications {
  items: InAppNotificationItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  unreadCount: number;
}
