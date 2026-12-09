import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import { authService } from '../src/services/authService';
import { messagesService } from '../src/services/messagesService';
import { userDashboardService } from '../src/services/userDashboardService';

vi.mock('../src/services/authService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/authService')>();
  return {
    ...actual,
    authService: {
      register: vi.fn(),
      verifyEmail: vi.fn(),
      resendVerification: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      getMe: vi.fn(),
      getAccountStatus: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
    },
  };
});

vi.mock('../src/services/userDashboardService', () => ({
  userDashboardService: {
    getOverview: vi.fn(),
    getActivity: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    requestProfileChangeOtp: vi.fn(),
    verifyProfileChangeOtp: vi.fn(),
    requestChangePasswordOtp: vi.fn(),
    changePassword: vi.fn(),
    requestChangeEmailOtp: vi.fn(),
    changeEmail: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
    getNotificationPreferences: vi.fn(),
    updateNotificationPreferences: vi.fn(),
    listNotifications: vi.fn(),
    markNotificationsRead: vi.fn(),
  },
}));

vi.mock('../src/services/messagesService', () => ({
  messagesService: {
    listMessages: vi.fn(),
    getMessageDetails: vi.fn(),
    listArchived: vi.fn(),
    restoreArchived: vi.fn(),
  },
}));

const mockedAuthService = vi.mocked(authService);
const mockedDashboardService = vi.mocked(userDashboardService);
const mockedMessagesService = vi.mocked(messagesService);

function mockApprovedUser(status: 'APPROVED' | 'PENDING_APPROVAL' | 'SUSPENDED' = 'APPROVED') {
  mockedAuthService.getMe.mockResolvedValue({
    authenticated: true,
    user: {
      id: 'user-101',
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      role: 'USER',
      accountStatus: status,
      emailVerified: true,
    },
    csrfToken: 'user-csrf-101',
  });
}

describe('Approved User Dashboard & Account Management UI (Prompt 05/10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedAuthService.getMe.mockRejectedValue(
      new ApiClientError({ status: 401, code: 'UNAUTHORIZED', message: 'Not authenticated' }),
    );
    mockedAuthService.getAccountStatus.mockResolvedValue({
      emailMasked: 'a***@example.com',
      accountStatus: 'PENDING_APPROVAL',
      emailVerified: true,
      fullName: 'Alice Mercer',
    });
    mockedDashboardService.getOverview.mockResolvedValue({
      profile: {
        userId: 'user-101',
        fullName: 'Alice Mercer',
        displayName: null,
        email: 'alice@example.com',
        role: 'USER',
        accountStatus: 'APPROVED',
        emailVerified: true,
        emailVerifiedAt: '2026-01-01T10:00:00.000Z',
        timezone: 'UTC',
        lastLoginAt: '2026-01-02T12:00:00.000Z',
        createdAt: '2026-01-01T09:00:00.000Z',
      },
      workspaceMetrics: {
        whatsappConnectionStatus: 'NOT_CONNECTED',
        connectedPhoneNumber: null,
        totalContacts: 0,
        scheduledMessagesCount: 0,
        sentMessagesCount: 0,
        failedMessagesCount: 0,
        activeSessionCount: 2,
      },
      setupChecklist: [
        {
          key: 'email_verified',
          label: 'Email address verified',
          completed: true,
          status: 'COMPLETED',
          description: 'Verified via OTP.',
        },
        {
          key: 'whatsapp_connection',
          label: 'Connect WhatsApp Business account',
          completed: false,
          status: 'COMING_SOON',
          description: 'Coming in upcoming release.',
        },
      ],
      moduleReadiness: [
        {
          key: 'account_security',
          title: 'Account & Session Security',
          description: 'Manage your profile and password.',
          status: 'AVAILABLE',
          href: '/dashboard/security',
        },
      ],
      recentActivity: [
        {
          id: 'act-1',
          action: 'USER_LOGIN_SUCCEEDED',
          category: 'SECURITY',
          summary: 'Signed in to your account',
          createdAt: '2026-01-02T12:00:00.000Z',
        },
      ],
      notificationPreferences: {
        emailSecurityAlerts: true,
        emailAccountActivity: true,
      },
      supportContactEmail: null,
    });
  });

  it('redirects unauthenticated users away from /dashboard/overview to login', async () => {
    window.history.pushState({}, '', '/dashboard/overview');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeInTheDocument();
  });

  it('redirects pending approval users away from /dashboard/overview to /account-pending', async () => {
    mockApprovedUser('PENDING_APPROVAL');
    window.history.pushState({}, '', '/dashboard/overview');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Waiting for Administrator Approval' }),
    ).toBeInTheDocument();
  });

  it('renders personalized Dashboard Overview with honest empty states and coming-soon sidebar items', async () => {
    mockApprovedUser('APPROVED');
    window.history.pushState({}, '', '/dashboard/overview');
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'User Dashboard Overview' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Welcome back, Alice Mercer/i)).toBeInTheDocument();
    expect(screen.getByText('Not Connected')).toBeInTheDocument();
    expect(screen.getByText('Signed in to your account')).toBeInTheDocument();

    const sidebarNav = screen.getByLabelText('User dashboard navigation');
    expect(within(sidebarNav).getByText('WhatsApp Connection')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Contacts')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Messages')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Calendar')).toBeInTheDocument();
  });

  it('allows direct timezone/displayName saves and enforces two-step OTP for fullName and phone changes', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedDashboardService.getProfile.mockResolvedValue({
      userId: 'user-101',
      email: 'alice@example.com',
      emailVerified: true,
      emailVerifiedAt: '2026-01-01T10:00:00.000Z',
      role: 'USER',
      accountStatus: 'APPROVED',
      fullName: 'Alice Mercer',
      displayName: null,
      countryCode: null,
      phoneNumber: null,
      phoneE164: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      timezone: 'UTC',
      hasPassword: true,
      lastLoginAt: '2026-01-02T12:00:00.000Z',
      createdAt: '2026-01-01T09:00:00.000Z',
      updatedAt: '2026-01-01T09:00:00.000Z',
    });
    mockedDashboardService.updateProfile.mockResolvedValue({
      userId: 'user-101',
      email: 'alice@example.com',
      emailVerified: true,
      emailVerifiedAt: '2026-01-01T10:00:00.000Z',
      role: 'USER',
      accountStatus: 'APPROVED',
      fullName: 'Alice Mercer',
      displayName: 'Ops Lead',
      countryCode: null,
      phoneNumber: null,
      phoneE164: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      timezone: 'Asia/Kolkata',
      hasPassword: true,
      lastLoginAt: '2026-01-02T12:00:00.000Z',
      createdAt: '2026-01-01T09:00:00.000Z',
      updatedAt: '2026-01-02T13:00:00.000Z',
    });
    mockedDashboardService.requestProfileChangeOtp.mockResolvedValue({
      emailMasked: 'a***@example.com',
      emailSent: true,
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      changeType: 'SENSITIVE_PROFILE_CHANGE',
      message: 'A 6-digit verification code has been sent to your registered email address.',
    });
    mockedDashboardService.verifyProfileChangeOtp.mockResolvedValue({
      profile: {
        userId: 'user-101',
        email: 'alice@example.com',
        emailVerified: true,
        emailVerifiedAt: '2026-01-01T10:00:00.000Z',
        role: 'USER',
        accountStatus: 'APPROVED',
        fullName: 'Alice Mercer Updated',
        displayName: 'Ops Lead',
        countryCode: '+1',
        phoneNumber: '4155552671',
        phoneE164: '+14155552671',
        phoneVerified: true,
        phoneVerifiedAt: '2026-01-02T13:05:00.000Z',
        timezone: 'Asia/Kolkata',
        hasPassword: true,
        lastLoginAt: '2026-01-02T12:00:00.000Z',
        createdAt: '2026-01-01T09:00:00.000Z',
        updatedAt: '2026-01-02T13:05:00.000Z',
      },
      notificationSent: true,
      firebaseSyncPending: false,
      message: 'Your profile changes have been verified and saved.',
    });

    window.history.pushState({}, '', '/dashboard/account');
    render(<App />);

    const fullNameInput = await screen.findByLabelText('Full name');
    expect(fullNameInput).toHaveValue('Alice Mercer');

    // Validation rejects short name
    await user.clear(fullNameInput);
    await user.type(fullNameInput, 'A');
    await user.click(screen.getByRole('button', { name: 'Save Profile Changes' }));
    expect(await screen.findByText('Full name must be at least 2 characters')).toBeInTheDocument();

    // Direct save for displayName & timezone only (without changing fullName or phone)
    await user.clear(fullNameInput);
    await user.type(fullNameInput, 'Alice Mercer');
    await user.type(screen.getByLabelText('Display name (optional)'), 'Ops Lead');
    await user.selectOptions(screen.getByLabelText('Preferred timezone'), 'Asia/Kolkata');
    await user.click(screen.getByRole('button', { name: 'Save Profile Changes' }));

    await waitFor(() => {
      expect(mockedDashboardService.updateProfile).toHaveBeenCalledWith(
        {
          fullName: 'Alice Mercer',
          displayName: 'Ops Lead',
          timezone: 'Asia/Kolkata',
        },
        'user-csrf-101',
      );
    });

    // Sensitive change (fullName + phone) requests and verifies email OTP
    await user.clear(fullNameInput);
    await user.type(fullNameInput, 'Alice Mercer Updated');
    await user.type(screen.getByLabelText('Country calling code (optional)'), '+1');
    await user.type(screen.getByLabelText('Phone number (optional)'), '4155552671');
    await user.click(screen.getByRole('button', { name: 'Save Profile Changes' }));

    await waitFor(() => {
      expect(mockedDashboardService.requestProfileChangeOtp).toHaveBeenCalledWith(
        {
          fullName: 'Alice Mercer Updated',
          displayName: 'Ops Lead',
          countryCode: '+1',
          phoneNumber: '4155552671',
          timezone: 'Asia/Kolkata',
        },
        'user-csrf-101',
      );
    });

    const otpContainer = await screen.findByText(/Verification code sent to/i);
    expect(otpContainer).toBeInTheDocument();
    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), String(i));
    }
    await user.click(screen.getByRole('button', { name: 'Verify OTP & Save Profile' }));

    await waitFor(() => {
      expect(mockedDashboardService.verifyProfileChangeOtp).toHaveBeenCalledWith(
        { otp: '123456' },
        'user-csrf-101',
      );
    });
  });

  it('supports changing password and revoking non-current active sessions on /dashboard/security', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedDashboardService.listSessions.mockResolvedValue({
      sessions: [
        {
          id: 'sess-current',
          ipAddress: '198.51.100.10',
          userAgent: 'Desktop Chrome',
          isCurrent: true,
          lastSeenAt: '2026-01-02T12:00:00.000Z',
          expiresAt: '2026-01-03T12:00:00.000Z',
          idleExpiresAt: '2026-01-02T14:00:00.000Z',
          createdAt: '2026-01-02T10:00:00.000Z',
        },
        {
          id: 'sess-mobile',
          ipAddress: '203.0.113.45',
          userAgent: 'Mobile Safari',
          isCurrent: false,
          lastSeenAt: '2026-01-02T09:00:00.000Z',
          expiresAt: '2026-01-03T09:00:00.000Z',
          idleExpiresAt: '2026-01-02T11:00:00.000Z',
          createdAt: '2026-01-02T08:00:00.000Z',
        },
      ],
    });
    mockedDashboardService.requestChangePasswordOtp.mockResolvedValue({
      emailMasked: 'a***@example.com',
      emailSent: true,
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      message: 'A 6-digit verification code has been sent to your registered email address.',
    });
    mockedDashboardService.changePassword.mockResolvedValue({
      message: 'Password updated cleanly.',
      revokedOtherSessionsCount: 1,
      notificationSent: true,
    });
    mockedDashboardService.revokeSession.mockResolvedValue({
      revoked: true,
      sessionId: 'sess-mobile',
    });

    window.history.pushState({}, '', '/dashboard/security');
    render(<App />);

    expect(await screen.findByText('Desktop Chrome')).toBeInTheDocument();
    expect(screen.getByText('Mobile Safari')).toBeInTheDocument();
    expect(screen.getByText('Current Session')).toBeInTheDocument();

    // Step 1: Enter passwords & request Brevo OTP
    await user.type(screen.getByLabelText('Current password'), 'OldStrong!123');
    await user.type(screen.getByLabelText('New password'), 'NewStrong!456');
    await user.type(screen.getByLabelText('Confirm new password'), 'NewStrong!456');
    await user.click(screen.getByRole('button', { name: 'Send Verification OTP' }));

    await waitFor(() => {
      expect(mockedDashboardService.requestChangePasswordOtp).toHaveBeenCalledWith(
        { currentPassword: 'OldStrong!123' },
        'user-csrf-101',
      );
    });

    expect(
      await screen.findByText(/Verification code sent to a\*\*\*@example\.com/i),
    ).toBeInTheDocument();

    // Step 2: Enter 6-digit OTP and confirm password update
    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), String(i));
    }
    await user.click(screen.getByRole('button', { name: 'Verify OTP & Update Password' }));

    await waitFor(() => {
      expect(mockedDashboardService.changePassword).toHaveBeenCalledWith(
        {
          currentPassword: 'OldStrong!123',
          otp: '123456',
          newPassword: 'NewStrong!456',
          confirmNewPassword: 'NewStrong!456',
        },
        'user-csrf-101',
      );
    });

    // Revoke other session via confirmation modal
    await user.click(screen.getByRole('button', { name: 'Revoke Session' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Revoke' }));

    await waitFor(() => {
      expect(mockedDashboardService.revokeSession).toHaveBeenCalledWith(
        'sess-mobile',
        'user-csrf-101',
      );
    });
  });

  it('keeps OTP step open and surfaces error feedback when password-change OTP verification fails', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedDashboardService.listSessions.mockResolvedValue({ sessions: [] });
    mockedDashboardService.requestChangePasswordOtp.mockResolvedValue({
      emailMasked: 'a***@example.com',
      emailSent: true,
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      message: 'Verification code dispatched.',
    });
    mockedDashboardService.changePassword.mockRejectedValueOnce(
      new ApiClientError({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid password change code.',
      }),
    );

    window.history.pushState({}, '', '/dashboard/security');
    render(<App />);

    await user.type(await screen.findByLabelText('Current password'), 'OldStrong!123');
    await user.type(screen.getByLabelText('New password'), 'NewStrong!456');
    await user.type(screen.getByLabelText('Confirm new password'), 'NewStrong!456');
    await user.click(screen.getByRole('button', { name: 'Send Verification OTP' }));

    expect(
      await screen.findByText(/Verification code sent to a\*\*\*@example\.com/i),
    ).toBeInTheDocument();

    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), '0');
    }
    await user.click(screen.getByRole('button', { name: 'Verify OTP & Update Password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid password change code.');
    expect(
      screen.getByRole('button', { name: 'Verify OTP & Update Password' }),
    ).toBeInTheDocument();
  });

  it('protects mandatory security alerts and saves editable email notification and delivery preferences', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedDashboardService.listNotifications.mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      unreadCount: 0,
    });
    mockedDashboardService.getNotificationPreferences.mockResolvedValue({
      emailSecurityAlerts: true,
      emailAccountActivity: true,
      emailDeliveryNotifications: true,
      emailScheduleReminders: false,
      securityAlertsLocked: true,
      updatedAt: '2026-01-02T10:00:00.000Z',
    });
    mockedDashboardService.updateNotificationPreferences.mockResolvedValue({
      emailSecurityAlerts: true,
      emailAccountActivity: false,
      emailDeliveryNotifications: false,
      emailScheduleReminders: true,
      securityAlertsLocked: true,
      updatedAt: '2026-01-02T12:00:00.000Z',
    });

    window.history.pushState({}, '', '/dashboard/notifications');
    render(<App />);

    const securityCheckbox = await screen.findByLabelText('Security alerts (required)');
    expect(securityCheckbox).toBeDisabled();
    expect(securityCheckbox).toBeChecked();

    const deliveryCheckbox = screen.getByLabelText('Message delivery notifications');
    expect(deliveryCheckbox).toBeEnabled();
    expect(deliveryCheckbox).toBeChecked();

    const remindersCheckbox = screen.getByLabelText('Schedule reminders');
    expect(remindersCheckbox).toBeEnabled();

    const activityCheckbox = screen.getByLabelText('Account activity notifications');
    expect(activityCheckbox).toBeChecked();
    await user.click(activityCheckbox);
    await user.click(deliveryCheckbox);
    await user.click(remindersCheckbox);
    await user.click(screen.getByRole('button', { name: 'Save Notification Preferences' }));

    await waitFor(() => {
      expect(mockedDashboardService.updateNotificationPreferences).toHaveBeenCalledWith(
        {
          emailAccountActivity: false,
          emailDeliveryNotifications: false,
          emailScheduleReminders: true,
        },
        'user-csrf-101',
      );
    });
  });

  it('renders activity log filters/pagination, help guidance, and mobile drawer toggle cleanly', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedDashboardService.getActivity.mockResolvedValue({
      items: [
        {
          id: 'act-2',
          action: 'USER_PROFILE_UPDATED',
          category: 'ACCOUNT',
          summary: 'Updated profile details or timezone preferences',
          createdAt: '2026-01-02T11:00:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    });

    window.history.pushState({}, '', '/dashboard/activity');
    render(<App />);

    expect(
      await screen.findByText('Updated profile details or timezone preferences'),
    ).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Filter activity category'), 'SECURITY');
    await waitFor(() => {
      expect(mockedDashboardService.getActivity).toHaveBeenCalledWith({
        page: 1,
        pageSize: 10,
        category: 'SECURITY',
      });
    });

    // Open and close responsive mobile sidebar drawer
    await user.click(screen.getByRole('button', { name: 'Open dashboard navigation' }));
    expect(screen.getByLabelText('Mobile dashboard navigation')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close dashboard navigation' }));

    // Navigate via sidebar link to Help & Support page
    const sidebarNav = screen.getByLabelText('User dashboard navigation');
    await user.click(within(sidebarNav).getByRole('link', { name: 'Help & Support' }));
    expect(
      await screen.findByText('Preparing an Eligible WhatsApp Business Account'),
    ).toBeInTheDocument();
    expect(screen.getByText('Support email channel not configured yet')).toBeInTheDocument();
  });

  it('supports two-step OTP email change on /dashboard/account with deferred red email validation', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedDashboardService.getProfile.mockResolvedValue({
      userId: 'user-101',
      email: 'alice@example.com',
      emailVerified: true,
      emailVerifiedAt: '2026-01-01T10:00:00.000Z',
      role: 'USER',
      accountStatus: 'APPROVED',
      fullName: 'Alice Mercer',
      displayName: null,
      countryCode: null,
      phoneNumber: null,
      phoneE164: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      timezone: 'UTC',
      hasPassword: true,
      lastLoginAt: '2026-01-02T12:00:00.000Z',
      createdAt: '2026-01-01T09:00:00.000Z',
      updatedAt: '2026-01-01T09:00:00.000Z',
    });
    mockedDashboardService.requestChangeEmailOtp.mockResolvedValue({
      emailMasked: 'a***@example.com',
      emailSent: true,
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      message: 'A 6-digit verification code has been sent to your new email address.',
    });
    mockedDashboardService.changeEmail.mockResolvedValue({
      email: 'alice.new@example.com',
      message: 'Email updated cleanly.',
      revokedOtherSessionsCount: 0,
      notificationSent: true,
    });

    window.history.pushState({}, '', '/dashboard/account');
    render(<App />);

    const newEmailInput = await screen.findByLabelText('New email address');
    await user.type(newEmailInput, 'not-an-email');
    expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();

    await user.tab();
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();

    await user.clear(newEmailInput);
    await user.type(newEmailInput, 'alice.new@example.com');
    await waitFor(() => {
      expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();
    });

    await user.type(screen.getByLabelText('Account password'), 'CurrentStrong!123');
    await user.click(screen.getByRole('button', { name: 'Send Email Verification OTP' }));

    await waitFor(() => {
      expect(mockedDashboardService.requestChangeEmailOtp).toHaveBeenCalledWith(
        {
          currentPassword: 'CurrentStrong!123',
          newEmail: 'alice.new@example.com',
        },
        'user-csrf-101',
      );
    });

    expect(
      await screen.findByText(/Email verification code sent to a\*\*\*@example\.com/i),
    ).toBeInTheDocument();

    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), String(i));
    }
    await user.click(screen.getByRole('button', { name: 'Verify OTP & Update Email' }));

    await waitFor(() => {
      expect(mockedDashboardService.changeEmail).toHaveBeenCalledWith(
        {
          currentPassword: 'CurrentStrong!123',
          newEmail: 'alice.new@example.com',
          otp: '123456',
        },
        'user-csrf-101',
      );
    });
  });

  it('navigates cleanly to /dashboard/calendar agenda and supports notifications history error/unread controls', async () => {
    const user = userEvent.setup();
    mockApprovedUser('APPROVED');
    mockedMessagesService.listMessages.mockResolvedValue({
      items: [
        {
          kind: 'MESSAGE',
          id: 'cal-msg-1',
          campaignId: 'camp-cal-1',
          campaignTitle: 'Holiday Reminder',
          contactId: 'c-1',
          recipientName: 'Priya Nair',
          recipientPhoneE164: '+919876543210',
          messageType: 'TEMPLATE',
          renderedBody: 'Friendly appointment reminder for tomorrow.',
          templateId: 'tpl-1',
          templateName: 'reminder',
          templateLanguage: 'en_US',
          templateVariables: [],
          status: 'SCHEDULED',
          scheduledForUtc: '2026-12-20T09:00:00.000Z',
          timezone: 'Asia/Kolkata',
          retryCount: 0,
          maxRetries: 3,
          canRetry: false,
          canEdit: true,
          canCancel: true,
          metaMessageId: null,
          failureCode: null,
          failureReason: null,
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          failedAt: null,
          cancelledAt: null,
          createdAt: '2026-12-08T10:00:00.000Z',
          updatedAt: '2026-12-08T10:00:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      counts: { draftsCount: 0, scheduledCount: 1, sentCount: 0, failedCount: 0 },
    });

    mockedMessagesService.getMessageDetails.mockResolvedValue({
      item: {
        kind: 'MESSAGE',
        id: 'cal-msg-1',
        campaignId: 'camp-1',
        campaignTitle: 'Reminder',
        contactId: 'c-1',
        recipientName: 'Priya Nair',
        recipientPhoneE164: '+919876543210',
        messageType: 'TEMPLATE',
        renderedBody: 'Your demo starts tomorrow at 10 AM.',
        templateId: 'tpl-1',
        templateName: 'demo_reminder',
        templateLanguage: 'en_US',
        templateVariables: ['Priya', '10 AM'],
        status: 'SCHEDULED',
        scheduledForUtc: '2026-12-20T09:00:00.000Z',
        timezone: 'Asia/Kolkata',
        retryCount: 0,
        maxRetries: 3,
        canRetry: false,
        canEdit: true,
        canCancel: true,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        failedAt: null,
        cancelledAt: null,
        createdAt: '2026-12-08T10:00:00.000Z',
        updatedAt: '2026-12-08T10:00:00.000Z',
        deliveryAttempts: [],
        statusHistory: [],
      },
    });

    window.history.pushState({}, '', '/dashboard/overview');
    render(<App />);

    const sidebarNav = await screen.findByLabelText('User dashboard navigation');
    await user.click(within(sidebarNav).getByRole('link', { name: 'Calendar' }));

    expect(await screen.findByRole('heading', { name: 'Schedule Calendar' })).toBeInTheDocument();
    expect(await screen.findByText('Priya Nair')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'History' }));
    const calHistoryDialog = await screen.findByRole('dialog');
    expect(
      within(calHistoryDialog).getByText('Message Delivery & Permanent History'),
    ).toBeInTheDocument();
    expect(within(calHistoryDialog).getByText('+919876543210')).toBeInTheDocument();
    await user.click(within(calHistoryDialog).getByRole('button', { name: 'Close' }));

    await user.selectOptions(screen.getByLabelText('Filter calendar by status'), 'SENT');
    await waitFor(() => {
      expect(mockedMessagesService.listMessages).toHaveBeenCalledWith(
        expect.objectContaining({ view: 'SENT' }),
      );
    });

    // Test notifications history error retry and Unread Only toggle
    mockedDashboardService.getNotificationPreferences.mockResolvedValue({
      emailSecurityAlerts: true,
      emailAccountActivity: true,
      emailDeliveryNotifications: true,
      emailScheduleReminders: true,
      securityAlertsLocked: true,
      updatedAt: '2026-12-08T10:00:00.000Z',
    });
    mockedDashboardService.listNotifications.mockRejectedValue(new Error('Network down'));

    await user.click(within(sidebarNav).getByRole('link', { name: 'Notifications' }));
    expect(
      await screen.findByText('Could not load notification history', {}, { timeout: 4000 }),
    ).toBeInTheDocument();

    mockedDashboardService.listNotifications.mockResolvedValue({
      items: [
        {
          id: 'notif-read-1',
          category: 'MESSAGE_SENT',
          title: 'Sent notification',
          message: 'Already read notification',
          metadata: {},
          isRead: true,
          readAt: '2026-12-08T11:00:00.000Z',
          createdAt: '2026-12-08T10:00:00.000Z',
        },
        {
          id: 'notif-unread-1',
          category: 'ACCOUNT_APPROVED',
          title: 'Account Approved',
          message: 'Unread important alert',
          metadata: {},
          isRead: false,
          readAt: null,
          createdAt: '2026-12-08T12:00:00.000Z',
        },
      ],
      totalCount: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      unreadCount: 1,
    });

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Unread important alert')).toBeInTheDocument();
    expect(screen.getByText('Already read notification')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Unread Only/i }));
    expect(screen.getByText('Unread important alert')).toBeInTheDocument();
    expect(screen.queryByText('Already read notification')).not.toBeInTheDocument();
  });
});
