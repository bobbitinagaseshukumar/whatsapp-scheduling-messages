import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client';
import App from '../src/App';
import { metaEmbeddedSignupSdk } from '../src/integrations/metaSdk';
import { authService } from '../src/services/authService';
import { whatsappService } from '../src/services/whatsappService';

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

vi.mock('../src/services/whatsappService', () => ({
  whatsappService: {
    getConnectionState: vi.fn(),
    initiateConnection: vi.fn(),
    completeConnection: vi.fn(),
    refreshConnectionStatus: vi.fn(),
    disconnectConnection: vi.fn(),
  },
}));

vi.mock('../src/integrations/metaSdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/integrations/metaSdk')>();
  return {
    ...actual,
    metaEmbeddedSignupSdk: {
      launchWhatsAppEmbeddedSignup: vi.fn(),
    },
  };
});

const mockedAuthService = vi.mocked(authService);
const mockedWhatsAppService = vi.mocked(whatsappService);
const mockedMetaSdk = vi.mocked(metaEmbeddedSignupSdk);

function mockApprovedUser() {
  mockedAuthService.getMe.mockResolvedValue({
    authenticated: true,
    user: {
      id: 'user-101',
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      role: 'USER',
      accountStatus: 'APPROVED',
      emailVerified: true,
    },
    csrfToken: 'user-csrf-101',
  });
}

const SAMPLE_CONNECTED = {
  id: 'conn-101',
  wabaId: '111222333444',
  metaBusinessId: '555666777888',
  businessDisplayName: 'Acme Corp Verified',
  phoneNumberId: '999888777666',
  displayPhoneNumber: '+1 555-010-9988',
  verifiedName: 'Acme Support',
  codeVerificationStatus: 'VERIFIED',
  qualityRating: 'GREEN',
  connectionStatus: 'CONNECTED' as const,
  statusReason: null,
  tokenExpiresAt: '2026-12-31T00:00:00.000Z',
  lastVerifiedAt: '2026-06-01T12:00:00.000Z',
  connectedAt: '2026-06-01T10:00:00.000Z',
  disconnectedAt: null,
};

describe('WhatsApp Business Connection UI & Embedded Signup Flow (Prompt 06/10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApprovedUser();
    mockedWhatsAppService.getConnectionState.mockResolvedValue({
      config: {
        embeddedSignupReady: true,
        encryptionReady: true,
        appId: '1234567890',
        configId: '0987654321',
        graphApiVersion: 'v22.0',
      },
      connection: null,
      connectionPolicy: { maxActiveConnectionsPerUser: 1 },
    });
  });

  it('displays honest configuration-not-ready state when Meta credentials are not configured', async () => {
    mockedWhatsAppService.getConnectionState.mockResolvedValueOnce({
      config: {
        embeddedSignupReady: false,
        encryptionReady: false,
        appId: null,
        configId: null,
        graphApiVersion: 'v22.0',
      },
      connection: null,
      connectionPolicy: { maxActiveConnectionsPerUser: 1 },
    });

    window.history.pushState({}, '', '/dashboard/whatsapp');
    render(<App />);

    expect(await screen.findByText('Meta Integration Configuration Required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect WhatsApp Business' })).toBeDisabled();
  });

  it('completes official Meta Embedded Signup flow, shows connecting state, and displays verified connected details without secrets', async () => {
    const user = userEvent.setup();
    let resolvePopup!: (
      value: Awaited<ReturnType<typeof metaEmbeddedSignupSdk.launchWhatsAppEmbeddedSignup>>,
    ) => void;

    mockedWhatsAppService.initiateConnection.mockResolvedValue({
      onboardingSessionId: 'onb-1',
      stateNonce: 'nonce-1234567890abcdef',
      expiresAt: '2026-06-01T10:30:00.000Z',
      metaSdkConfig: {
        appId: '1234567890',
        configId: '0987654321',
        graphApiVersion: 'v22.0',
      },
    });

    mockedMetaSdk.launchWhatsAppEmbeddedSignup.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePopup = resolve;
        }),
    );

    mockedWhatsAppService.completeConnection.mockResolvedValue({
      connection: SAMPLE_CONNECTED,
    });

    window.history.pushState({}, '', '/dashboard/whatsapp');
    render(<App />);

    const connectBtn = await screen.findByRole('button', { name: 'Connect WhatsApp Business' });
    expect(connectBtn).toBeEnabled();

    await user.click(connectBtn);

    // Connecting state shown and duplicate click prevented
    expect(await screen.findByText('WhatsApp Connection in Progress')).toBeInTheDocument();
    expect(connectBtn).toBeDisabled();

    mockedWhatsAppService.getConnectionState.mockResolvedValueOnce({
      config: {
        embeddedSignupReady: true,
        encryptionReady: true,
        appId: '1234567890',
        configId: '0987654321',
        graphApiVersion: 'v22.0',
      },
      connection: SAMPLE_CONNECTED,
      connectionPolicy: { maxActiveConnectionsPerUser: 1 },
    });

    resolvePopup({
      status: 'CODE_RECEIVED',
      authorizationCode: 'meta-auth-code-999',
      hintWabaId: '111222333444',
      hintPhoneNumberId: '999888777666',
      hintBusinessId: '555666777888',
    });

    expect(await screen.findByRole('heading', { name: 'Acme Corp Verified' })).toBeInTheDocument();
    expect(screen.getByText('+1 555-010-9988')).toBeInTheDocument();
    expect(screen.getByText('111222333444')).toBeInTheDocument();
    expect(screen.getByText('999888777666')).toBeInTheDocument();
    expect(mockedWhatsAppService.completeConnection).toHaveBeenCalledWith(
      {
        onboardingSessionId: 'onb-1',
        stateNonce: 'nonce-1234567890abcdef',
        authorizationCode: 'meta-auth-code-999',
        hintWabaId: '111222333444',
        hintPhoneNumberId: '999888777666',
        hintBusinessId: '555666777888',
      },
      'user-csrf-101',
    );
  });

  it('handles popup cancellation, SDK loading failures, and backend authorization errors honestly', async () => {
    const user = userEvent.setup();
    mockedWhatsAppService.initiateConnection.mockResolvedValue({
      onboardingSessionId: 'onb-1',
      stateNonce: 'nonce-1234567890abcdef',
      expiresAt: '2026-06-01T10:30:00.000Z',
      metaSdkConfig: {
        appId: '1234567890',
        configId: '0987654321',
        graphApiVersion: 'v22.0',
      },
    });

    window.history.pushState({}, '', '/dashboard/whatsapp');
    render(<App />);

    // 1. User cancellation
    mockedMetaSdk.launchWhatsAppEmbeddedSignup.mockResolvedValueOnce({
      status: 'CANCELLED',
      reason: 'Meta authorization popup was closed before completing setup.',
    });
    await user.click(await screen.findByRole('button', { name: 'Connect WhatsApp Business' }));
    expect(await screen.findByText('Authorization Cancelled')).toBeInTheDocument();

    // 2. SDK load error
    mockedMetaSdk.launchWhatsAppEmbeddedSignup.mockResolvedValueOnce({
      status: 'FAILED',
      code: 'SDK_LOAD_FAILED',
      message: 'Unable to load the official Meta SDK.',
    });
    await user.click(screen.getByRole('button', { name: 'Connect WhatsApp Business' }));
    expect(await screen.findByText('Meta SDK Failed to Load')).toBeInTheDocument();

    // 3. Backend API failure (duplicate phone number)
    mockedMetaSdk.launchWhatsAppEmbeddedSignup.mockResolvedValueOnce({
      status: 'CODE_RECEIVED',
      authorizationCode: 'dup-code-123',
    });
    mockedWhatsAppService.completeConnection.mockRejectedValueOnce(
      new ApiClientError({
        status: 409,
        code: 'DUPLICATE_PHONE_NUMBER',
        message: 'This WhatsApp phone number is already connected to another workspace account.',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Connect WhatsApp Business' }));
    expect(
      await screen.findByText(
        'This WhatsApp phone number is already connected to another workspace account.',
      ),
    ).toBeInTheDocument();
  });

  it('supports refreshing connection status, shows reconnect guidance when expired, and confirms disconnect via modal', async () => {
    const user = userEvent.setup();
    mockedWhatsAppService.getConnectionState.mockResolvedValue({
      config: {
        embeddedSignupReady: true,
        encryptionReady: true,
        appId: '1234567890',
        configId: '0987654321',
        graphApiVersion: 'v22.0',
      },
      connection: {
        ...SAMPLE_CONNECTED,
        connectionStatus: 'EXPIRED',
        statusReason: 'Meta authorization has expired or been revoked.',
      },
      connectionPolicy: { maxActiveConnectionsPerUser: 1 },
    });

    mockedWhatsAppService.refreshConnectionStatus.mockResolvedValue({
      connection: SAMPLE_CONNECTED,
    });
    mockedWhatsAppService.disconnectConnection.mockResolvedValue({
      disconnected: true,
      connection: { ...SAMPLE_CONNECTED, connectionStatus: 'DISCONNECTED' },
    });

    window.history.pushState({}, '', '/dashboard/whatsapp');
    render(<App />);

    expect(await screen.findByText('Reconnection Required')).toBeInTheDocument();

    // Refresh status
    await user.click(screen.getByRole('button', { name: 'Refresh Connection Status' }));
    await waitFor(() => {
      expect(mockedWhatsAppService.refreshConnectionStatus).toHaveBeenCalledWith(
        'conn-101',
        'user-csrf-101',
      );
    });

    // Disconnect confirmation modal
    await user.click(screen.getByRole('button', { name: 'Disconnect Account' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Disconnect' }));

    await waitFor(() => {
      expect(mockedWhatsAppService.disconnectConnection).toHaveBeenCalledWith(
        'conn-101',
        'user-csrf-101',
      );
    });
  });

  it('allows navigating to /dashboard/whatsapp from the responsive user sidebar with clear Not Connected badge', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/dashboard/account');
    render(<App />);

    const sidebarNav = await screen.findByLabelText('User dashboard navigation');
    await user.click(within(sidebarNav).getByRole('link', { name: 'WhatsApp Connection' }));

    expect(
      await screen.findByRole('heading', { name: 'Connect Your WhatsApp Business Account' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Not Connected')).toBeInTheDocument();
  });

  it('allows toggling clearly labeled development-only WhatsApp simulation preview without fake deliveries', async () => {
    const user = userEvent.setup();
    mockedWhatsAppService.getConnectionState.mockResolvedValue({
      config: {
        embeddedSignupReady: false,
        encryptionReady: false,
        appId: null,
        configId: null,
        graphApiVersion: 'v22.0',
      },
      connection: null,
      connectionPolicy: { maxActiveConnectionsPerUser: 1 },
    });

    window.history.pushState({}, '', '/dashboard/whatsapp');
    render(<App />);

    const simBtn = await screen.findByRole('button', { name: 'Preview Dev Simulation' });
    await user.click(simBtn);
    expect(await screen.findByText('DEV SIMULATION — Not Real Meta Delivery')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Exit Dev Simulation' }));
    expect(screen.queryByText('DEV SIMULATION — Not Real Meta Delivery')).not.toBeInTheDocument();
  });
});
