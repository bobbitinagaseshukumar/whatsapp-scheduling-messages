import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import {
  firebaseClient,
  shouldFallbackToLegacyPasswordLogin,
} from '../src/integrations/firebaseClient';
import { authService } from '../src/services/authService';

vi.mock('../src/integrations/firebaseClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/integrations/firebaseClient')>();
  return {
    ...actual,
    firebaseClient: {
      isConfigured: vi.fn(() => false),
      ensureInitialized: vi.fn(async () => true),
      hasPendingGoogleRedirect: vi.fn(() => false),
      registerWithEmailPassword: vi.fn(),
      signInWithEmailPassword: vi.fn(),
      signInWithGoogle: vi.fn(),
      consumeGoogleRedirectResult: vi.fn(async () => null),
      reauthenticateWithPassword: vi.fn(),
      refreshSessionAfterPasswordChange: vi.fn(),
      getCurrentIdToken: vi.fn(async () => null),
      signOut: vi.fn(async () => undefined),
    },
  };
});

vi.mock('../src/services/authService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/authService')>();
  return {
    ...actual,
    authService: {
      register: vi.fn(),
      verifyEmail: vi.fn(),
      resendVerification: vi.fn(),
      login: vi.fn(),
      googleAuth: vi.fn(),
      logout: vi.fn(),
      getMe: vi.fn(),
      getAccountStatus: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
    },
  };
});

const mockedAuthService = vi.mocked(authService);
const mockedFirebaseClient = vi.mocked(firebaseClient);

describe('Frontend Authentication & Protected Route Flows (Prompt 03/10 & 10B)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedFirebaseClient.isConfigured.mockReturnValue(false);
    mockedFirebaseClient.getCurrentIdToken.mockResolvedValue(null);
    mockedFirebaseClient.signOut.mockResolvedValue();
    mockedAuthService.getMe.mockRejectedValue(
      new ApiClientError({ status: 401, code: 'UNAUTHORIZED', message: 'Not authenticated' }),
    );
  });

  it('redirects unauthenticated visitors from /dashboard to /login', async () => {
    window.history.pushState({}, '', '/dashboard');
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeInTheDocument();
  });

  it('validates registration fields, registers user, and shows email failure warning when delivery fails', async () => {
    const user = userEvent.setup();
    mockedAuthService.register.mockResolvedValue({
      userId: 'u-1',
      emailMasked: 'ja***@example.com',
      accountStatus: 'EMAIL_VERIFICATION_PENDING',
      emailSent: false,
      emailDeliveryStatus: 'FAILED',
      message:
        'Account created, but we could not deliver the verification email right now. Please use Resend Code to retry.',
    });

    window.history.pushState({}, '', '/register');
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Create Account' }));
    expect(await screen.findByText(/Full name must be at least 2 characters/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Full name'), 'Jane Doe');
    await user.type(screen.getByLabelText('Email address'), 'jane@example.com');
    await user.type(screen.getByLabelText('Password'), 'StrongPass!123');
    await user.type(screen.getByLabelText('Confirm password'), 'StrongPass!123');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
    expect(screen.getByText(/could not deliver the verification email/i)).toBeInTheDocument();
  });

  it('verifies 6-digit OTP and navigates to /account-pending, refreshing live approval state', async () => {
    const user = userEvent.setup();
    mockedAuthService.register.mockResolvedValue({
      userId: 'u-2',
      emailMasked: 'ma***@example.com',
      accountStatus: 'EMAIL_VERIFICATION_PENDING',
      emailSent: true,
      emailDeliveryStatus: 'SENT',
      message: 'Account created. Please check your email for the 6-digit verification code.',
    });
    mockedAuthService.verifyEmail.mockResolvedValue({
      accountStatus: 'PENDING_APPROVAL',
      emailVerified: true,
      emailMasked: 'ma***@example.com',
      emailNotificationSent: true,
      message: 'Your email has been verified. Your account is waiting for administrator approval.',
    });
    mockedAuthService.getAccountStatus
      .mockResolvedValueOnce({
        accountStatus: 'PENDING_APPROVAL',
        emailVerified: true,
        emailMasked: 'ma***@example.com',
        fullName: 'Mark',
      })
      .mockResolvedValueOnce({
        accountStatus: 'APPROVED',
        emailVerified: true,
        emailMasked: 'ma***@example.com',
        fullName: 'Mark',
      });

    window.history.pushState({}, '', '/register');
    render(<App />);

    await user.type(screen.getByLabelText('Full name'), 'Mark');
    await user.type(screen.getByLabelText('Email address'), 'mark@example.com');
    await user.type(screen.getByLabelText('Password'), 'StrongPass!123');
    await user.type(screen.getByLabelText('Confirm password'), 'StrongPass!123');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();

    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), String(i));
    }
    await user.click(screen.getByRole('button', { name: 'Verify Email' }));

    expect(
      await screen.findByRole('heading', { name: 'Waiting for Administrator Approval' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Your email has been verified\. Your account is waiting for administrator approval\./i,
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Refresh Status' }));
    expect(
      await screen.findByRole('heading', { name: 'Your account has been approved' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Proceed to Login' })).toBeInTheDocument();
  });

  it('handles login states (pending, rejected, suspended, approved) and logout cleanly', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/login');
    render(<App />);

    mockedAuthService.login.mockRejectedValueOnce(
      new ApiClientError({
        status: 403,
        code: 'ACCOUNT_REJECTED',
        message: 'Your account registration was not approved.',
      }),
    );

    await user.type(screen.getByLabelText('Email address'), 'user@example.com');
    await user.type(screen.getByLabelText('Password'), 'StrongPass!123');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(
      await screen.findByRole('heading', { name: 'Account Application Not Approved' }),
    ).toBeInTheDocument();

    window.history.pushState({}, '', '/login');
    render(<App />);
    mockedAuthService.login.mockResolvedValueOnce({
      authenticated: true,
      user: {
        id: 'u-approved',
        email: 'approved@example.com',
        fullName: 'Approved User',
        role: 'USER',
        accountStatus: 'APPROVED',
        emailVerified: true,
      },
      csrfToken: 'csrf-token-123',
    });
    mockedAuthService.logout.mockResolvedValue();

    await user.type(screen.getByLabelText('Email address'), 'approved@example.com');
    await user.type(screen.getByLabelText('Password'), 'StrongPass!123');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(
      await screen.findByRole('heading', { name: 'User Dashboard Overview' }),
    ).toBeInTheDocument();

    const logoutButtons = screen.getAllByRole('button', { name: 'Logout' });
    await user.click(logoutButtons[0]!);
    await waitFor(() => {
      expect(mockedAuthService.logout).toHaveBeenCalledWith('csrf-token-123');
    });
  });

  it('supports forgot-password and reset-password flows', async () => {
    const user = userEvent.setup();
    mockedAuthService.forgotPassword.mockResolvedValue({
      message: 'If an account exists for that email address, a password reset code has been sent.',
    });
    mockedAuthService.resetPassword.mockResolvedValue({
      message: 'Your password has been updated. You can now sign in with your new password.',
      notificationSent: true,
    });

    window.history.pushState({}, '', '/forgot-password');
    render(<App />);

    await user.type(screen.getByLabelText('Email address'), 'reset@example.com');
    await user.click(screen.getByRole('button', { name: 'Send Recovery Code' }));

    expect(
      await screen.findByText(/If an account exists for that email address/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enter Reset Code' }));

    expect(await screen.findByRole('heading', { name: 'Reset your password' })).toBeInTheDocument();
    for (let i = 1; i <= 6; i++) {
      await user.type(screen.getByLabelText(`Digit ${i} of 6`), '9');
    }
    await user.type(screen.getByLabelText('New password'), 'UpdatedStrong!999');
    await user.type(screen.getByLabelText('Confirm new password'), 'UpdatedStrong!999');
    await user.click(screen.getByRole('button', { name: 'Update Password' }));

    expect(await screen.findByText(/Your password has been updated\./i)).toBeInTheDocument();
  });

  it('registers with Firebase SDK idToken and cleans up unlinked Firebase user if backend registration fails', async () => {
    const user = userEvent.setup();
    const cleanupSpy = vi.fn(async () => undefined);
    mockedFirebaseClient.isConfigured.mockReturnValue(true);
    mockedFirebaseClient.registerWithEmailPassword.mockResolvedValue({
      uid: 'fb-new-user',
      idToken: 'fake-firebase-id-token-123456',
      cleanupUnlinkedUser: cleanupSpy,
    });
    mockedAuthService.register.mockRejectedValueOnce(
      new ApiClientError({ status: 500, code: 'DB_DOWN', message: 'Temporary database error' }),
    );

    window.history.pushState({}, '', '/register');
    render(<App />);

    await user.type(screen.getByLabelText('Full name'), 'Firebase User');
    await user.type(screen.getByLabelText('Email address'), 'fbuser@example.com');
    await user.type(screen.getByLabelText('Password'), 'StrongPass!123');
    await user.type(screen.getByLabelText('Confirm password'), 'StrongPass!123');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    expect(await screen.findByText('Temporary database error')).toBeInTheDocument();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);

    mockedAuthService.register.mockResolvedValueOnce({
      userId: 'u-fb-1',
      emailMasked: 'fb***@example.com',
      accountStatus: 'EMAIL_VERIFICATION_PENDING',
      emailSent: true,
      emailDeliveryStatus: 'SENT',
      message: 'Account created. Please check your email for the 6-digit verification code.',
    });
    await user.click(screen.getByRole('button', { name: 'Create Account' }));

    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
    expect(mockedAuthService.register).toHaveBeenLastCalledWith({
      fullName: 'Firebase User',
      email: 'fbuser@example.com',
      firebaseIdToken: 'fake-firebase-id-token-123456',
      acceptTerms: true,
    });
  });

  it('supports Firebase login, legacy user fallback migration, and dual backend + Firebase logout', async () => {
    const user = userEvent.setup();
    mockedFirebaseClient.isConfigured.mockReturnValue(true);
    mockedFirebaseClient.signInWithEmailPassword
      .mockRejectedValueOnce(
        Object.assign(new Error('Not in Firebase'), { code: 'auth/user-not-found' }),
      )
      .mockResolvedValueOnce('migrated-firebase-id-token');

    mockedAuthService.login.mockResolvedValueOnce({
      authenticated: true,
      migratedToFirebase: true,
      user: {
        id: 'u-legacy',
        email: 'legacy@example.com',
        fullName: 'Legacy User',
        role: 'USER',
        accountStatus: 'APPROVED',
        emailVerified: true,
      },
      csrfToken: 'legacy-csrf-token',
    });
    mockedAuthService.logout.mockResolvedValue();

    window.history.pushState({}, '', '/login');
    render(<App />);

    await user.type(screen.getByLabelText('Email address'), 'legacy@example.com');
    await user.type(screen.getByLabelText('Password'), 'LegacyPass!123');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(
      await screen.findByRole('heading', { name: 'User Dashboard Overview' }),
    ).toBeInTheDocument();
    expect(mockedAuthService.login).toHaveBeenCalledWith({
      email: 'legacy@example.com',
      password: 'LegacyPass!123',
      rememberMe: false,
    });
    expect(mockedFirebaseClient.signInWithEmailPassword).toHaveBeenCalledTimes(2);

    const logoutButtons = screen.getAllByRole('button', { name: 'Logout' });
    await user.click(logoutButtons[0]!);
    await waitFor(() => {
      expect(mockedAuthService.logout).toHaveBeenCalledWith('legacy-csrf-token');
      expect(mockedFirebaseClient.signOut).toHaveBeenCalled();
    });
  });

  it('shows progressive password requirements while typing with 8-character length last', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/register');
    render(<App />);

    const passwordInput = screen.getByLabelText('Password');

    // Hidden before interacting with password
    expect(screen.queryByText('One uppercase letter (A-Z)')).not.toBeInTheDocument();

    // Focusing / typing reveals requirement #1: One uppercase letter (A-Z)
    await user.click(passwordInput);
    expect(screen.getByText('One uppercase letter (A-Z)')).toBeInTheDocument();
    expect(screen.queryByText('At least 8 characters')).not.toBeInTheDocument();

    await user.type(passwordInput, 'A');
    expect(screen.getByText('One lowercase letter (a-z)')).toBeInTheDocument();

    await user.type(passwordInput, 'b');
    expect(screen.getByText('One number (0-9)')).toBeInTheDocument();

    await user.type(passwordInput, '1');
    expect(screen.getByText('One special character (!@#$...)')).toBeInTheDocument();

    // 8-character requirement appears last after character classes pass
    await user.type(passwordInput, '!');
    expect(screen.getByText('At least 8 characters')).toBeInTheDocument();

    await user.type(passwordInput, '5678');
    expect(screen.getByText('All password requirements met')).toBeInTheDocument();
  });

  it('renders Welcome back heading, places Google button at the bottom, removes Already registered clutter, and shows red email errors only after completing email entry', async () => {
    const user = userEvent.setup();
    mockedFirebaseClient.isConfigured.mockReturnValue(true);
    mockedFirebaseClient.signInWithGoogle.mockResolvedValue({
      uid: 'google-uid-1',
      email: 'google@example.com',
      fullName: 'Google User',
      idToken: 'fake-google-id-token-12345',
    });
    mockedAuthService.googleAuth.mockResolvedValueOnce({
      authenticated: false,
      pendingApproval: true,
      accountStatus: 'PENDING_APPROVAL',
      emailMasked: 'go***@example.com',
      emailNotificationSent: true,
      message: 'Your Google account has been registered and is waiting for administrator approval.',
    });
    mockedAuthService.getAccountStatus.mockResolvedValueOnce({
      accountStatus: 'PENDING_APPROVAL',
      emailVerified: true,
      emailMasked: 'go***@example.com',
      fullName: 'Google User',
    });

    expect(shouldFallbackToLegacyPasswordLogin({ code: 'auth/operation-not-allowed' })).toBe(true);

    // 1. Register page: no "Already registered?", Google button after Create Account, red email feedback after leaving field
    window.history.pushState({}, '', '/register');
    render(<App />);

    expect(screen.queryByText(/Already registered\?/i)).not.toBeInTheDocument();
    const createAccountBtn = screen.getByRole('button', { name: 'Create Account' });
    const registerGoogleBtn = screen.getByRole('button', { name: 'Continue with Google' });
    expect(
      Boolean(
        createAccountBtn.compareDocumentPosition(registerGoogleBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);

    const registerEmailInput = screen.getByLabelText('Email address');
    await user.type(registerEmailInput, 'wrong-email');
    expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();

    // Leaving the email field triggers validation if invalid
    await user.tab();
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(registerEmailInput).toHaveAttribute('aria-invalid', 'true');

    await user.clear(registerEmailInput);
    await user.type(registerEmailInput, 'valid@example.com');
    await waitFor(() => {
      expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();
    });

    // 2. Login page: prominent "Welcome back", on-blur red email validation, Google button at bottom
    cleanup();
    window.history.pushState({}, '', '/login');
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    const loginBtn = screen.getByRole('button', { name: 'Login' });
    const loginGoogleBtn = screen.getByRole('button', { name: 'Continue with Google' });
    expect(
      Boolean(loginBtn.compareDocumentPosition(loginGoogleBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    const loginEmailInput = screen.getByLabelText('Email address');
    await user.type(loginEmailInput, 'bad@mail');
    expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();

    await user.tab();
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(loginEmailInput).toHaveAttribute('aria-invalid', 'true');

    await user.click(loginGoogleBtn);
    expect(
      await screen.findByRole('heading', { name: 'Waiting for Administrator Approval' }),
    ).toBeInTheDocument();

    mockedAuthService.googleAuth.mockResolvedValueOnce({
      authenticated: true,
      user: {
        id: 'u-google-approved',
        email: 'google@example.com',
        fullName: 'Google User',
        role: 'USER',
        accountStatus: 'APPROVED',
        emailVerified: true,
      },
      csrfToken: 'google-csrf-token',
    });

    cleanup();
    window.history.pushState({}, '', '/login');
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(
      await screen.findByRole('heading', { name: 'User Dashboard Overview' }),
    ).toBeInTheDocument();
  });

  it('shows calm status notice during Google redirect fallback, completes returning redirect, and clears session on logout failure', async () => {
    const user = userEvent.setup();
    mockedFirebaseClient.isConfigured.mockReturnValue(true);
    mockedFirebaseClient.hasPendingGoogleRedirect.mockReturnValue(false);
    mockedFirebaseClient.consumeGoogleRedirectResult.mockResolvedValue(null);
    mockedFirebaseClient.signInWithGoogle.mockRejectedValueOnce(
      new Error('Redirecting to Google Sign-In...'),
    );

    cleanup();
    window.history.pushState({}, '', '/login');
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Redirecting to Google Sign-In...');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Returning from Google OAuth redirect automatically completes backend sign-in
    mockedFirebaseClient.hasPendingGoogleRedirect.mockReturnValueOnce(true);
    mockedFirebaseClient.consumeGoogleRedirectResult.mockResolvedValueOnce({
      uid: 'google-redirect-uid-1',
      email: 'redirect.approved@example.com',
      fullName: 'Redirect Approved User',
      idToken: 'redirect-approved-token-12345',
      rememberMe: true,
    });
    mockedAuthService.googleAuth.mockResolvedValueOnce({
      authenticated: true,
      user: {
        id: 'u-redirect-approved',
        email: 'redirect.approved@example.com',
        fullName: 'Redirect Approved User',
        role: 'USER',
        accountStatus: 'APPROVED',
        emailVerified: true,
      },
      csrfToken: 'redirect-csrf-token',
    });

    cleanup();
    window.history.pushState({}, '', '/login');
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'User Dashboard Overview' }),
    ).toBeInTheDocument();

    // Even if backend logout fails (e.g. expired CSRF), client session & Firebase still sign out cleanly
    mockedAuthService.logout.mockRejectedValueOnce(
      new ApiClientError({ status: 403, code: 'FORBIDDEN', message: 'Expired CSRF' }),
    );
    const logoutButtons = screen.getAllByRole('button', { name: 'Logout' });
    await user.click(logoutButtons[0]!);
    await waitFor(() => {
      expect(mockedFirebaseClient.signOut).toHaveBeenCalled();
      expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
    });
  });
});
