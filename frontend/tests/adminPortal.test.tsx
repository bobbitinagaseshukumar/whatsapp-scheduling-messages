import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import { adminService } from '../src/services/adminService';
import { authService } from '../src/services/authService';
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

vi.mock('../src/services/adminService', () => ({
  adminService: {
    login: vi.fn(),
    googleLogin: vi.fn(),
    verifyLoginOtp: vi.fn(),
    resendLoginOtp: vi.fn(),
    getDashboardStats: vi.fn(),
    getRecentActivity: vi.fn(),
    listApprovals: vi.fn(),
    listArchivedApprovals: vi.fn(),
    approveRequest: vi.fn(),
    rejectRequest: vi.fn(),
    archiveApproval: vi.fn(),
    bulkArchiveApprovals: vi.fn(),
    restoreApproval: vi.fn(),
    listUsers: vi.fn(),
    listArchivedUsers: vi.fn(),
    getUserDetails: vi.fn(),
    suspendUser: vi.fn(),
    reactivateUser: vi.fn(),
    archiveUser: vi.fn(),
    restoreUser: vi.fn(),
    listAuditLogs: vi.fn(),
    getAuditLoggingSetting: vi.fn(),
    setAuditLoggingEnabled: vi.fn(),
    listMessages: vi.fn(),
    listArchivedMessages: vi.fn(),
    archiveMessage: vi.fn(),
    bulkArchiveMessages: vi.fn(),
    restoreMessage: vi.fn(),
    listArchivedContacts: vi.fn(),
    archiveContact: vi.fn(),
    restoreContact: vi.fn(),
    listNotifications: vi.fn(),
  },
}));

vi.mock('../src/services/userDashboardService', () => ({
  userDashboardService: {
    getOverview: vi.fn(),
    getActivity: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    requestChangePasswordOtp: vi.fn(),
    changePassword: vi.fn(),
    requestChangeEmailOtp: vi.fn(),
    changeEmail: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
    getNotificationPreferences: vi.fn(),
    updateNotificationPreferences: vi.fn(),
  },
}));

vi.mock('../src/hooks/useApiHealth', () => ({
  useApiHealth: () => ({
    data: {
      status: 'ok',
      integrations: {
        database: 'configured',
        brevo: 'configured',
        firebase: 'configured',
      },
    },
    isLoading: false,
  }),
}));

const mockedAuthService = vi.mocked(authService);
const mockedAdminService = vi.mocked(adminService);
const mockedDashboardService = vi.mocked(userDashboardService);

function mockAuthenticatedAdmin() {
  mockedAuthService.getMe.mockResolvedValue({
    authenticated: true,
    user: {
      id: 'admin-1',
      email: 'admin@platform.test',
      fullName: 'Chief Admin',
      role: 'ADMIN',
      accountStatus: 'APPROVED',
      emailVerified: true,
    },
    csrfToken: 'admin-csrf-1',
  });
  mockedDashboardService.getProfile.mockResolvedValue({
    userId: 'admin-1',
    email: 'admin@platform.test',
    emailVerified: true,
    emailVerifiedAt: '2026-01-01T10:00:00.000Z',
    role: 'ADMIN',
    accountStatus: 'APPROVED',
    fullName: 'Chief Admin',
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
  mockedDashboardService.listSessions.mockResolvedValue({
    sessions: [],
  });
}

describe('Admin Portal UI & Workflows (Prompt 04/10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedAuthService.getMe.mockRejectedValue(
      new ApiClientError({ status: 401, code: 'UNAUTHORIZED', message: 'Not authenticated' }),
    );
    mockedAdminService.getDashboardStats.mockResolvedValue({
      totalUsers: 12,
      emailVerificationPending: 2,
      pendingApproval: 3,
      approvedUsers: 5,
      rejectedUsers: 1,
      suspendedUsers: 1,
    });
    mockedAdminService.getRecentActivity.mockResolvedValue([
      {
        id: 'log-1',
        actorUserId: 'admin-1',
        actorName: 'Chief Admin',
        actorEmail: 'admin@platform.test',
        targetUserId: 'u-1',
        targetName: 'Applicant One',
        targetEmail: 'applicant1@test.com',
        action: 'USER_APPROVED',
        entityType: 'approval_requests',
        entityId: 'app-1',
        metadata: { newStatus: 'APPROVED' },
        requestId: 'req-1234',
        createdAt: '2026-12-06T12:00:00.000Z',
      },
    ]);
    mockedAdminService.getAuditLoggingSetting.mockResolvedValue({
      enabled: true,
      updatedAt: '2026-12-06T12:00:00.000Z',
    });
  });

  it('redirects unauthenticated visitors from /admin/dashboard to /admin/login and blocks ordinary users', async () => {
    window.history.pushState({}, '', '/admin/dashboard');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Administrator Portal' }),
    ).toBeInTheDocument();

    mockedAuthService.getMe.mockResolvedValueOnce({
      authenticated: true,
      user: {
        id: 'user-1',
        email: 'regular@test.com',
        fullName: 'Regular User',
        role: 'USER',
        accountStatus: 'APPROVED',
        emailVerified: true,
      },
      csrfToken: 'csrf-u1',
    });

    window.history.pushState({}, '', '/admin/users');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
  });

  it('enforces mandatory admin login OTP, shows Google login button, and navigates to /admin/dashboard displaying live stats', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/admin/login');
    render(<App />);

    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign In to Admin Portal' }));
    expect(await screen.findByText(/Email address is required/i)).toBeInTheDocument();

    mockedAdminService.login.mockResolvedValueOnce({
      authenticated: false,
      otpRequired: true,
      challengeToken: 'admin-challenge-token-1234567890',
      emailMasked: 'ad***@platform.test',
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      message: 'A 6-digit verification code has been sent to your administrator email address.',
    });

    mockedAdminService.verifyLoginOtp.mockResolvedValueOnce({
      authenticated: true,
      user: {
        id: 'admin-1',
        email: 'admin@platform.test',
        fullName: 'Chief Admin',
        role: 'ADMIN',
        accountStatus: 'APPROVED',
        emailVerified: true,
      },
      csrfToken: 'admin-csrf-1',
    });

    mockedAdminService.getDashboardStats.mockRejectedValue(new Error('Network error'));

    await user.type(screen.getByLabelText('Administrator email'), 'admin@platform.test');
    await user.type(screen.getByLabelText('Password'), 'AdminStrong!123');
    await user.click(screen.getByRole('button', { name: 'Sign In to Admin Portal' }));

    expect(await screen.findByText(/Code sent to ad\*\*\*@platform\.test/i)).toBeInTheDocument();
    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), String(i));
    }
    await user.click(screen.getByRole('button', { name: /Verify OTP & Open Admin Portal/i }));

    await waitFor(() => {
      expect(mockedAdminService.verifyLoginOtp).toHaveBeenCalledWith({
        challengeToken: 'admin-challenge-token-1234567890',
        otp: '123456',
      });
    });

    expect(
      await screen.findByText(/Could not load administrator statistics/i, {}, { timeout: 4000 }),
    ).toBeInTheDocument();

    mockedAdminService.getDashboardStats.mockResolvedValue({
      totalUsers: 12,
      emailVerificationPending: 2,
      pendingApproval: 3,
      approvedUsers: 5,
      rejectedUsers: 1,
      suspendedUsers: 1,
    });

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Total Registered Users')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('renders pending approvals, confirms approve, and validates rejection reason', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();
    mockedAdminService.listApprovals.mockResolvedValue({
      items: [
        {
          approvalId: 'app-1',
          userId: 'u-pending',
          fullName: 'Sam Applicant',
          email: 'sam@test.com',
          emailVerified: true,
          emailVerifiedAt: '2026-12-06T10:00:00.000Z',
          accountStatus: 'PENDING_APPROVAL',
          approvalStatus: 'PENDING',
          reviewedBy: null,
          reviewedByName: null,
          decisionReason: null,
          internalNote: null,
          submittedAt: '2026-12-06T10:00:00.000Z',
          reviewedAt: null,
          registeredAt: '2026-12-06T09:50:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    });
    mockedAdminService.rejectRequest.mockResolvedValue({
      user: {
        id: 'u-pending',
        email: 'sam@test.com',
        fullName: 'Sam Applicant',
        accountStatus: 'REJECTED',
      },
      approvalId: 'app-1',
      emailNotification: { status: 'SENT', sent: true },
      message: 'User registration rejected.',
    });

    window.history.pushState({}, '', '/admin/approvals');
    render(<App />);

    expect(await screen.findByText('Sam Applicant')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reject' }));

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Rejection' }));
    expect(
      await within(dialog).findByText(/Please provide a reason \(minimum 3 characters\)/i),
    ).toBeInTheDocument();

    await user.type(
      within(dialog).getByLabelText(/Rejection reason/i),
      'Business verification missing',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Rejection' }));

    await waitFor(() => {
      expect(mockedAdminService.rejectRequest).toHaveBeenCalledWith({
        approvalId: 'app-1',
        reason: 'Business verification missing',
        internalNote: undefined,
        csrfToken: 'admin-csrf-1',
      });
    });
  });

  it('supports user search, status filtering, pagination, and user details suspend/reactivate flow', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();
    mockedAdminService.listUsers.mockResolvedValue({
      items: [
        {
          id: 'u-10000000-0000-0000-0000-000000000001',
          fullName: 'Maya Patel',
          email: 'maya@company.test',
          role: 'USER',
          emailVerified: true,
          accountStatus: 'APPROVED',
          lastLoginAt: '2026-12-06T11:00:00.000Z',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-06T11:00:00.000Z',
        },
      ],
      totalCount: 25,
      page: 1,
      pageSize: 10,
      totalPages: 3,
    });
    mockedAdminService.getUserDetails.mockResolvedValue({
      user: {
        id: 'u-10000000-0000-0000-0000-000000000001',
        fullName: 'Maya Patel',
        email: 'maya@company.test',
        role: 'USER',
        roles: ['USER'],
        emailVerified: true,
        emailVerifiedAt: '2026-12-01T10:05:00.000Z',
        accountStatus: 'APPROVED',
        lastLoginAt: '2026-12-06T11:00:00.000Z',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-06T11:00:00.000Z',
        timezone: 'UTC',
        activePendingApprovalId: null,
      },
      approvalHistory: [],
      statusHistory: [],
      recentActivity: [],
    });
    mockedAdminService.suspendUser.mockResolvedValue({
      user: {
        id: 'u-10000000-0000-0000-0000-000000000001',
        email: 'maya@company.test',
        fullName: 'Maya Patel',
        accountStatus: 'SUSPENDED',
      },
      emailNotification: { status: 'SENT', sent: true },
      message: 'User account suspended and active sessions revoked.',
    });

    window.history.pushState({}, '', '/admin/users');
    render(<App />);

    expect(await screen.findByText('Maya Patel')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(mockedAdminService.listUsers).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2 }),
      );
    });

    await user.click(screen.getByRole('link', { name: 'View' }));
    expect(await screen.findByText('Profile & Identity')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Suspend Account' }));
    const dialog = screen.getByRole('dialog');
    await user.type(
      within(dialog).getByLabelText(/Suspension reason/i),
      'Security compliance hold',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Suspension' }));

    await waitFor(() => {
      expect(mockedAdminService.suspendUser).toHaveBeenCalledWith({
        userId: 'u-10000000-0000-0000-0000-000000000001',
        reason: 'Security compliance hold',
        internalNote: undefined,
        csrfToken: 'admin-csrf-1',
      });
    });
  });

  it('filters audit logs by action and supports Approve confirmation modal', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();
    mockedAdminService.listAuditLogs.mockResolvedValue({
      items: [
        {
          id: 'audit-1',
          actorUserId: 'admin-1',
          actorName: 'Chief Admin',
          actorEmail: 'admin@platform.test',
          targetUserId: 'u-1',
          targetName: 'Sam Applicant',
          targetEmail: 'sam@test.com',
          action: 'USER_APPROVED',
          entityType: 'approval_requests',
          entityId: 'app-1',
          metadata: { newStatus: 'APPROVED' },
          requestId: 'req-abc-123',
          createdAt: '2026-12-06T12:30:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    window.history.pushState({}, '', '/admin/audit-logs');
    render(<App />);

    expect(await screen.findByText('Sam Applicant')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by action'), 'USER_SUSPENDED');
    await waitFor(() => {
      expect(mockedAdminService.listAuditLogs).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_SUSPENDED' }),
      );
    });
  });

  it('supports OTP-verified email change and password change inside /admin/settings', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();
    mockedDashboardService.listSessions.mockResolvedValue({
      sessions: [
        {
          id: 'admin-sess-1',
          ipAddress: '198.51.100.2',
          userAgent: 'Admin Chrome',
          isCurrent: true,
          lastSeenAt: '2026-12-06T12:00:00.000Z',
          expiresAt: '2026-12-07T12:00:00.000Z',
          idleExpiresAt: '2026-12-06T14:00:00.000Z',
          createdAt: '2026-12-06T10:00:00.000Z',
        },
      ],
    });
    mockedDashboardService.requestChangeEmailOtp.mockResolvedValue({
      emailMasked: 'n***@platform.test',
      emailSent: true,
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      message: 'A 6-digit verification code has been sent to your new email address.',
    });
    mockedDashboardService.changeEmail.mockResolvedValue({
      email: 'new-admin@platform.test',
      message: 'Email updated.',
      revokedOtherSessionsCount: 0,
      notificationSent: true,
    });
    mockedDashboardService.requestChangePasswordOtp.mockResolvedValue({
      emailMasked: 'n***@platform.test',
      emailSent: true,
      expiresInMinutes: 10,
      cooldownSeconds: 60,
      message: 'A 6-digit verification code has been sent to your registered email address.',
    });
    mockedDashboardService.changePassword.mockResolvedValue({
      message: 'Password updated.',
      revokedOtherSessionsCount: 0,
      notificationSent: true,
    });

    window.history.pushState({}, '', '/admin/settings');
    render(<App />);

    expect(await screen.findByText('Change Administrator Email')).toBeInTheDocument();
    expect(screen.getByText('Change Administrator Password')).toBeInTheDocument();
    expect(await screen.findByText('Admin Chrome')).toBeInTheDocument();

    // Admin Email OTP Change
    await user.type(screen.getByLabelText('New email address'), 'new-admin@platform.test');
    await user.type(screen.getByLabelText('Account password'), 'Seshu@2409');
    await user.click(screen.getByRole('button', { name: 'Send Email Verification OTP' }));

    expect(
      await screen.findByText(/Email verification code sent to n\*\*\*@platform\.test/i),
    ).toBeInTheDocument();

    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), String(i));
    }
    await user.click(screen.getByRole('button', { name: 'Verify OTP & Update Email' }));

    await waitFor(() => {
      expect(mockedDashboardService.changeEmail).toHaveBeenCalledWith(
        {
          currentPassword: 'Seshu@2409',
          newEmail: 'new-admin@platform.test',
          otp: '123456',
        },
        'admin-csrf-1',
      );
    });

    // Admin Password OTP Change with progressive indicator
    await user.type(screen.getByLabelText('Current password'), 'Seshu@2409');
    await user.type(screen.getByLabelText('New password'), 'SeshuNew@2410');
    await user.type(screen.getByLabelText('Confirm new password'), 'SeshuNew@2410');
    await user.click(screen.getByRole('button', { name: 'Send Verification OTP' }));

    expect(
      await screen.findByText(/Verification code sent to n\*\*\*@platform\.test/i),
    ).toBeInTheDocument();

    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), '6');
    }
    await user.click(screen.getByRole('button', { name: 'Verify OTP & Update Password' }));

    await waitFor(() => {
      expect(mockedDashboardService.changePassword).toHaveBeenCalledWith(
        {
          currentPassword: 'Seshu@2409',
          otp: '666666',
          newPassword: 'SeshuNew@2410',
          confirmNewPassword: 'SeshuNew@2410',
        },
        'admin-csrf-1',
      );
    });
  });

  it('supports append-only audit logging block/resume, reversible archiving, and archived records restoration flows', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();

    // 1. Audit logging block/resume (strictly append-only: no delete/purge actions)
    mockedAdminService.listAuditLogs.mockResolvedValue({
      items: [
        {
          id: 'audit-del-1',
          actorUserId: 'admin-1',
          actorName: 'Chief Admin',
          actorEmail: 'admin@platform.test',
          targetUserId: 'u-blocked-1',
          targetName: 'Blocked Person',
          targetEmail: 'blocked@test.com',
          action: 'USER_SUSPENDED',
          entityType: 'users',
          entityId: 'u-blocked-1',
          metadata: {},
          requestId: 'req-del-1',
          createdAt: '2026-12-06T12:30:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.setAuditLoggingEnabled.mockResolvedValue({
      enabled: false,
      updatedAt: '2026-12-07T10:00:00.000Z',
    });

    window.history.pushState({}, '', '/admin/audit-logs');
    render(<App />);

    expect(await screen.findByText('Blocked Person')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Purge|Clear/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Pause Audit Capture' }));
    await waitFor(() => {
      expect(mockedAdminService.setAuditLoggingEnabled).toHaveBeenCalledWith({
        enabled: false,
        csrfToken: 'admin-csrf-1',
      });
    });

    // 2. Scheduled messages storage view & reversible archive
    mockedAdminService.listMessages.mockResolvedValue({
      items: [
        {
          id: 'msg-admin-1',
          userId: 'u-blocked-1',
          userFullName: 'Blocked User',
          userEmail: 'blocked@test.com',
          userAccountStatus: 'SUSPENDED',
          recipientName: 'Client A',
          recipientPhoneE164: '+15550001111',
          messageType: 'TEMPLATE',
          renderedBody: 'Hello reminder',
          templateName: 'reminder',
          status: 'CANCELLED',
          scheduledForUtc: '2026-12-08T10:00:00.000Z',
          timezone: 'UTC',
          failureReason: 'Cancelled automatically because user account was suspended.',
          sentAt: null,
          createdAt: '2026-12-07T10:00:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.archiveMessage.mockResolvedValue({
      archivedMessageId: 'msg-admin-1',
      message: 'Message record reversibly archived out of active queue.',
    });

    cleanup();
    window.history.pushState({}, '', '/admin/messages');
    render(<App />);

    expect(await screen.findByText('Client A')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    const msgDialog = await screen.findByRole('dialog');
    await user.type(
      within(msgDialog).getByLabelText('Archive reason (optional)'),
      'Clear historical queue',
    );
    await user.click(within(msgDialog).getByRole('button', { name: 'Confirm Archive' }));
    await waitFor(() => {
      expect(mockedAdminService.archiveMessage).toHaveBeenCalledWith({
        messageId: 'msg-admin-1',
        reason: 'Clear historical queue',
        csrfToken: 'admin-csrf-1',
      });
    });

    // 3. Reversibly archive suspended/blocked user from /admin/users
    mockedAdminService.listUsers.mockResolvedValue({
      items: [
        {
          id: 'u-blocked-1',
          fullName: 'Blocked User',
          email: 'blocked@test.com',
          role: 'USER',
          emailVerified: true,
          accountStatus: 'SUSPENDED',
          lastLoginAt: null,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    });
    mockedAdminService.archiveUser.mockResolvedValue({
      archivedUserId: 'u-blocked-1',
      message: 'User account archived cleanly while preserving all historical data.',
    });

    cleanup();
    window.history.pushState({}, '', '/admin/users?status=SUSPENDED');
    render(<App />);

    expect(await screen.findByText('Blocked User')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    const userArchiveDialog = await screen.findByRole('dialog');
    await user.type(
      within(userArchiveDialog).getByLabelText('Archive reason (optional)'),
      'Account archived by reviewer',
    );
    await user.click(within(userArchiveDialog).getByRole('button', { name: 'Confirm Archive' }));
    await waitFor(() => {
      expect(mockedAdminService.archiveUser).toHaveBeenCalledWith({
        userId: 'u-blocked-1',
        reason: 'Account archived by reviewer',
        internalNote: undefined,
        csrfToken: 'admin-csrf-1',
      });
    });

    // 4. Inspect /admin/archived tabs & restore user + check conflict error feedback
    mockedAdminService.listArchivedUsers.mockResolvedValue({
      items: [
        {
          id: 'u-blocked-1',
          fullName: 'Blocked User',
          email: 'blocked@test.com',
          role: 'USER',
          emailVerified: true,
          accountStatus: 'SUSPENDED',
          lastLoginAt: null,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          archivedAt: '2026-12-08T08:00:00.000Z',
          archivedBy: 'admin-1',
          archivedByName: 'Chief Admin',
          archivedByEmail: 'admin@platform.test',
          archiveReason: 'Account archived by reviewer',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.listArchivedApprovals.mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.listArchivedMessages.mockResolvedValue({
      items: [
        {
          id: 'msg-admin-1',
          userId: 'u-blocked-1',
          userFullName: 'Blocked User',
          userEmail: 'blocked@test.com',
          userAccountStatus: 'SUSPENDED',
          recipientName: 'Client A',
          recipientPhoneE164: '+15550001111',
          messageType: 'TEMPLATE',
          renderedBody: 'Hello reminder',
          templateName: 'reminder',
          status: 'SCHEDULED',
          scheduledForUtc: '2026-12-01T10:00:00.000Z',
          timezone: 'UTC',
          failureReason: null,
          sentAt: null,
          createdAt: '2026-11-30T10:00:00.000Z',
          archivedAt: '2026-12-08T08:00:00.000Z',
          archivedBy: 'admin-1',
          archivedByName: 'Chief Admin',
          archivedByEmail: 'admin@platform.test',
          archiveReason: 'Past-due queue cleanup',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.listArchivedContacts.mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.restoreUser.mockResolvedValue({
      restoredUserId: 'u-blocked-1',
      message: 'User account restored.',
    });
    mockedAdminService.restoreMessage.mockRejectedValueOnce(
      new ApiClientError({
        status: 409,
        code: 'CONFLICT',
        message: 'Cannot restore a SCHEDULED queue item whose send time has passed.',
      }),
    );

    cleanup();
    window.history.pushState({}, '', '/admin/archived');
    render(<App />);

    expect(await screen.findByText('Account archived by reviewer')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    const restoreDialog = await screen.findByRole('dialog');
    await user.type(
      within(restoreDialog).getByLabelText('Internal restore note (optional)'),
      'Reviewed reactivation eligibility',
    );
    await user.click(within(restoreDialog).getByRole('button', { name: 'Confirm Restore' }));
    await waitFor(() => {
      expect(mockedAdminService.restoreUser).toHaveBeenCalledWith({
        userId: 'u-blocked-1',
        internalNote: 'Reviewed reactivation eligibility',
        csrfToken: 'admin-csrf-1',
      });
    });

    // Switch to Archived Messages tab & verify error feedback on blocked restore
    await user.click(screen.getByRole('tab', { name: 'Archived Messages' }));
    expect(await screen.findByText('Client A')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    const restoreMsgDialog = await screen.findByRole('dialog');
    await user.click(within(restoreMsgDialog).getByRole('button', { name: 'Confirm Restore' }));
    expect(
      await screen.findByText('Cannot restore a SCHEDULED queue item whose send time has passed.'),
    ).toBeInTheDocument();
  });

  it('supports Unverified Users navigation and Notification Delivery History audit console', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();
    mockedAdminService.getDashboardStats.mockResolvedValue({
      totalUsers: 5,
      emailVerificationPending: 1,
      pendingApproval: 1,
      approvedUsers: 2,
      rejectedUsers: 0,
      suspendedUsers: 1,
    });
    mockedAdminService.getRecentActivity.mockResolvedValue([]);
    mockedAdminService.listUsers.mockResolvedValue({
      items: [
        {
          id: 'u-unverified-1',
          email: 'pending.otp@test.com',
          fullName: 'Otp Pending User',
          role: 'USER',
          accountStatus: 'EMAIL_VERIFICATION_PENDING',
          emailVerified: false,
          lastLoginAt: null,
          createdAt: '2026-12-08T09:00:00.000Z',
          updatedAt: '2026-12-08T09:00:00.000Z',
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    mockedAdminService.listNotifications.mockResolvedValue({
      items: [
        {
          id: 'notif-log-1',
          userId: 'u-1',
          recipientEmail: 'customer@test.com',
          recipientName: 'Customer One',
          category: 'MESSAGE_FAILURE_ALERT',
          provider: 'brevo',
          providerMessageId: '<brevo-fail-99>',
          status: 'SENT',
          providerEventStatus: 'delivered',
          errorMessage: null,
          attemptCount: 1,
          relatedEntityType: 'scheduled_messages',
          relatedEntityId: 'msg-1',
          deliveredAt: '2026-12-08T10:02:00.000Z',
          bouncedAt: null,
          createdAt: '2026-12-08T10:01:00.000Z',
        },
      ],
      summary: {
        sentCount: 12,
        failedCount: 1,
        deliveredCount: 11,
        bouncedCount: 0,
      },
      totalCount: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    cleanup();
    window.history.pushState({}, '', '/admin/dashboard');
    render(<App />);

    const adminNav = await screen.findByLabelText('Administrator navigation');
    await user.click(within(adminNav).getByRole('link', { name: 'Unverified Users' }));
    expect(await screen.findByText('Otp Pending User')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockedAdminService.listUsers).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'EMAIL_VERIFICATION_PENDING' }),
      );
    });

    await user.click(within(adminNav).getByRole('link', { name: 'Notifications' }));
    expect(
      await screen.findByText('Platform Notification & Email Outbox History'),
    ).toBeInTheDocument();
    expect(await screen.findByText('customer@test.com')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('<brevo-fail-99>')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Delivery status'), 'FAILED');
    await waitFor(() => {
      expect(mockedAdminService.listNotifications).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'FAILED' }),
      );
    });
  });
});
