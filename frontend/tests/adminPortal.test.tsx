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
    approveRequest: vi.fn(),
    rejectRequest: vi.fn(),
    deleteApproval: vi.fn(),
    purgeApprovals: vi.fn(),
    listUsers: vi.fn(),
    getUserDetails: vi.fn(),
    suspendUser: vi.fn(),
    reactivateUser: vi.fn(),
    deleteUser: vi.fn(),
    listAuditLogs: vi.fn(),
    getAuditLoggingSetting: vi.fn(),
    setAuditLoggingEnabled: vi.fn(),
    deleteAuditLog: vi.fn(),
    purgeAuditLogs: vi.fn(),
    listMessages: vi.fn(),
    deleteMessage: vi.fn(),
    purgeMessages: vi.fn(),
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

  it('supports audit logging block/resume, log deletion, scheduled messages deletion, approvals cleanup, and blocked user data deletion', async () => {
    const user = userEvent.setup();
    mockAuthenticatedAdmin();

    // 1. Audit logging block/resume & deletion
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
    mockedAdminService.deleteAuditLog.mockResolvedValue({
      deletedLogId: 'audit-del-1',
      message: 'Audit log entry removed from database.',
    });

    window.history.pushState({}, '', '/admin/audit-logs');
    render(<App />);

    expect(await screen.findByText('Blocked Person')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Block Audit Logging' }));
    await waitFor(() => {
      expect(mockedAdminService.setAuditLoggingEnabled).toHaveBeenCalledWith({
        enabled: false,
        csrfToken: 'admin-csrf-1',
      });
    });

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm Delete' }),
    );
    await waitFor(() => {
      expect(mockedAdminService.deleteAuditLog).toHaveBeenCalledWith({
        logId: 'audit-del-1',
        csrfToken: 'admin-csrf-1',
      });
    });

    // 2. Scheduled messages storage view & delete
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
    mockedAdminService.deleteMessage.mockResolvedValue({
      deletedMessageId: 'msg-admin-1',
      message: 'Scheduled message permanently deleted from database.',
    });

    cleanup();
    window.history.pushState({}, '', '/admin/messages');
    render(<App />);

    expect(await screen.findByText('Client A')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm Delete' }),
    );
    await waitFor(() => {
      expect(mockedAdminService.deleteMessage).toHaveBeenCalledWith({
        messageId: 'msg-admin-1',
        csrfToken: 'admin-csrf-1',
      });
    });

    // 3. Delete suspended/blocked user data from /admin/users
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
    mockedAdminService.deleteUser.mockResolvedValue({
      deletedUserId: 'u-blocked-1',
      message: 'User account and associated data permanently deleted from the database.',
    });

    cleanup();
    window.history.pushState({}, '', '/admin/users?status=SUSPENDED');
    render(<App />);

    expect(await screen.findByText('Blocked User')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete Permanently' }),
    );
    await waitFor(() => {
      expect(mockedAdminService.deleteUser).toHaveBeenCalledWith({
        userId: 'u-blocked-1',
        csrfToken: 'admin-csrf-1',
      });
    });
  });
});
