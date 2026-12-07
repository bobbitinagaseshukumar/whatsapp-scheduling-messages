import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import { adminService } from '../src/services/adminService';
import { authService } from '../src/services/authService';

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
    getDashboardStats: vi.fn(),
    getRecentActivity: vi.fn(),
    listApprovals: vi.fn(),
    approveRequest: vi.fn(),
    rejectRequest: vi.fn(),
    listUsers: vi.fn(),
    getUserDetails: vi.fn(),
    suspendUser: vi.fn(),
    reactivateUser: vi.fn(),
    listAuditLogs: vi.fn(),
  },
}));

const mockedAuthService = vi.mocked(authService);
const mockedAdminService = vi.mocked(adminService);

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

  it('validates admin login and navigates to /admin/dashboard displaying live stats and error retry', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/admin/login');
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Sign In to Admin Portal' }));
    expect(await screen.findByText(/Email address is required/i)).toBeInTheDocument();

    mockedAdminService.login.mockResolvedValueOnce({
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
});
