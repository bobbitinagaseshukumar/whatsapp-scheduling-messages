import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Loader2,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unplug,
} from 'lucide-react';
import { useState } from 'react';
import { ApiClientError } from '../../api/client';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Modal,
  Skeleton,
} from '../../components/common';
import { frontendEnv } from '../../config/env';
import {
  useCompleteWhatsAppConnection,
  useDisconnectWhatsAppConnection,
  useInitiateWhatsAppConnection,
  useRefreshWhatsAppConnection,
  useWhatsAppConnectionState,
} from '../../hooks/useWhatsAppConnection';
import { metaEmbeddedSignupSdk } from '../../integrations/metaSdk';

interface ConnectionFeedbackBanner {
  tone: 'warning' | 'error' | 'info';
  title: string;
  message: string;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Not verified yet';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

function getStatusBadgeProps(status: string): {
  label: string;
  tone: 'success' | 'warning' | 'danger';
} {
  if (status === 'CONNECTED') {
    return { label: 'Connected', tone: 'success' };
  }
  if (status === 'EXPIRED') {
    return { label: 'Authorization Expired', tone: 'warning' };
  }
  return { label: 'Verification Error', tone: 'danger' };
}

export function WhatsAppConnectionPage() {
  const { data: state, isLoading, isError, refetch } = useWhatsAppConnectionState();
  const initiateMutation = useInitiateWhatsAppConnection();
  const completeMutation = useCompleteWhatsAppConnection();
  const refreshMutation = useRefreshWhatsAppConnection();
  const disconnectMutation = useDisconnectWhatsAppConnection();

  const [connectingStage, setConnectingStage] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<ConnectionFeedbackBanner | null>(null);
  const [disconnectModalOpen, setDisconnectModalOpen] = useState(false);
  const [devSimulatedConnected, setDevSimulatedConnected] = useState(false);
  const isDevEnvironment = import.meta.env.DEV;

  const isConnecting =
    Boolean(connectingStage) || initiateMutation.isPending || completeMutation.isPending;

  const handleConnectClick = async () => {
    if (isConnecting || !state?.config.embeddedSignupReady) {
      return;
    }

    setFeedbackBanner(null);
    setConnectingStage('Preparing secure onboarding session...');

    try {
      const initiated = await initiateMutation.mutateAsync();
      const appId = initiated.metaSdkConfig.appId || frontendEnv.VITE_META_APP_ID;
      const configId = initiated.metaSdkConfig.configId || frontendEnv.VITE_META_CONFIG_ID;
      const graphApiVersion =
        initiated.metaSdkConfig.graphApiVersion || frontendEnv.VITE_META_GRAPH_API_VERSION;

      if (!appId || !configId) {
        setFeedbackBanner({
          tone: 'warning',
          title: 'Meta Embedded Signup Not Configured',
          message: 'Meta App ID or Embedded Signup Configuration ID is missing on the server.',
        });
        return;
      }

      setConnectingStage('Complete authorization in the official Meta Embedded Signup window...');
      const sdkOutcome = await metaEmbeddedSignupSdk.launchWhatsAppEmbeddedSignup({
        appId,
        configId,
        graphApiVersion,
      });

      if (sdkOutcome.status === 'CANCELLED') {
        setFeedbackBanner({
          tone: 'info',
          title: 'Authorization Cancelled',
          message: `${sdkOutcome.reason} No WhatsApp Business account was connected.`,
        });
        return;
      }

      if (sdkOutcome.status === 'FAILED') {
        setFeedbackBanner({
          tone: 'error',
          title:
            sdkOutcome.code === 'POPUP_BLOCKED'
              ? 'Meta Popup Blocked'
              : sdkOutcome.code === 'SDK_LOAD_FAILED'
                ? 'Meta SDK Failed to Load'
                : 'Meta Authorization Failed',
          message: sdkOutcome.message,
        });
        return;
      }

      setConnectingStage('Verifying your WhatsApp Business Account and phone number with Meta...');
      await completeMutation.mutateAsync({
        onboardingSessionId: initiated.onboardingSessionId,
        stateNonce: initiated.stateNonce,
        authorizationCode: sdkOutcome.authorizationCode,
        hintWabaId: sdkOutcome.hintWabaId,
        hintPhoneNumberId: sdkOutcome.hintPhoneNumberId,
        hintBusinessId: sdkOutcome.hintBusinessId,
      });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'A network or server error prevented completing your WhatsApp Business connection. Please try again.';
      setFeedbackBanner({
        tone: 'error',
        title: 'Connection Failed',
        message,
      });
    } finally {
      setConnectingStage(null);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!state?.connection) return;
    await disconnectMutation.mutateAsync(state.connection.id);
    setDisconnectModalOpen(false);
    setFeedbackBanner(null);
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6" aria-busy="true">
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !state) {
    return (
      <Card className="mx-auto max-w-4xl">
        <EmptyState
          title="Could not load WhatsApp connection status"
          description="We could not retrieve your current WhatsApp Business connection status."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      </Card>
    );
  }

  const { config, connection } = state;

  if (connection) {
    const statusBadge = getStatusBadgeProps(connection.connectionStatus);

    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Card>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Smartphone className="h-6 w-6" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold text-navy-900">
                    {connection.businessDisplayName}
                  </h2>
                  <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  Official Meta WhatsApp Business Platform integration verified for your workspace.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                isLoading={refreshMutation.isPending}
                disabled={disconnectMutation.isPending}
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => void refreshMutation.mutateAsync(connection.id)}
              >
                Refresh Connection Status
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={refreshMutation.isPending || disconnectMutation.isPending}
                leftIcon={<Unplug className="h-4 w-4" />}
                onClick={() => setDisconnectModalOpen(true)}
              >
                Disconnect Account
              </Button>
            </div>
          </div>

          {connection.connectionStatus !== 'CONNECTED' && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Reconnection Required</p>
                <p className="mt-1">
                  {connection.statusReason ||
                    'Your Meta authorization has expired or become invalid. Disconnect this connection and re-run Embedded Signup to re-authorize your WhatsApp Business account.'}
                </p>
              </div>
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">WhatsApp Business Account Name</p>
              <p className="mt-1 text-sm font-semibold text-navy-900">
                {connection.businessDisplayName}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Verified Name: {connection.verifiedName}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Business Account ID (WABA)</p>
              <p className="mt-1 font-mono text-sm font-semibold text-navy-900">
                {connection.wabaId}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Meta Business ID: {connection.metaBusinessId ?? 'Verified via WABA'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Display Phone Number</p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-navy-900">
                <Phone className="h-3.5 w-3.5 text-brand-600" />
                <span>{connection.displayPhoneNumber}</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Verification: {connection.codeVerificationStatus ?? 'Verified'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Phone Number ID</p>
              <p className="mt-1 font-mono text-sm font-semibold text-navy-900">
                {connection.phoneNumberId}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Quality Rating: {connection.qualityRating ?? 'Not reported'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Connection Date</p>
              <p className="mt-1 text-sm font-semibold text-navy-900">
                {formatDateTime(connection.connectedAt)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                1 active connection allowed per workspace
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Last Successful Status Check</p>
              <p className="mt-1 text-sm font-semibold text-navy-900">
                {formatDateTime(connection.lastVerifiedAt)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Credentials stored encrypted at rest (AES-256-GCM)
              </p>
            </div>
          </div>
        </Card>

        <Modal
          isOpen={disconnectModalOpen}
          onClose={() => setDisconnectModalOpen(false)}
          title="Disconnect WhatsApp Business account?"
          description="Disconnecting revokes stored encrypted credentials for this phone number from your workspace. You can reconnect an eligible WhatsApp Business account later."
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setDisconnectModalOpen(false)}
                disabled={disconnectMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                isLoading={disconnectMutation.isPending}
                onClick={() => void handleConfirmDisconnect()}
              >
                Confirm Disconnect
              </Button>
            </div>
          }
        >
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-semibold text-navy-900">{connection.businessDisplayName}</p>
            <p className="mt-1">Phone: {connection.displayPhoneNumber}</p>
            <p className="mt-0.5 font-mono">WABA ID: {connection.wabaId}</p>
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {isDevEnvironment && devSimulatedConnected && (
        <Card className="border-amber-300 bg-amber-50/70">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="warning">DEV SIMULATION — Not Real Meta Delivery</Badge>
                <Badge tone="neutral">Simulated Preview Only</Badge>
              </div>
              <h3 className="text-base font-bold text-navy-900">
                Simulated WhatsApp Business Preview (Development Only)
              </h3>
              <p className="text-xs text-amber-900">
                Sample Phone: <span className="font-mono font-semibold">+1 555 010 9988</span> ·
                Sample WABA: <span className="font-mono">SIM-DEV-WABA</span>. This development
                preview does not connect to Meta Cloud API and cannot send or simulate actual
                WhatsApp message deliveries.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setDevSimulatedConnected(false)}
            >
              Exit Dev Simulation
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Smartphone className="h-6 w-6" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="warning">Not Connected</Badge>
                <Badge tone="info">Official Meta Cloud API</Badge>
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-navy-900">
                Connect Your WhatsApp Business Account
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Authorize your eligible Meta WhatsApp Business Account and dedicated business phone
                number using Meta&apos;s official Embedded Signup flow. We never use WhatsApp Web QR
                scanning or unofficial automation.
              </p>
            </div>
          </div>
        </div>

        {!config.embeddedSignupReady && (
          <div
            role="status"
            className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Meta Integration Configuration Required</p>
              <p className="mt-1 leading-relaxed">
                This environment does not yet have live Meta WhatsApp Business Platform settings and
                server-side encryption configured by the platform administrator. Once configured,
                you can launch the official Meta Embedded Signup flow here.
              </p>
            </div>
          </div>
        )}

        {feedbackBanner && (
          <div
            role="alert"
            className={`mt-5 flex items-start gap-3 rounded-xl border p-4 text-xs ${
              feedbackBanner.tone === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : feedbackBanner.tone === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-sky-200 bg-sky-50 text-sky-900'
            }`}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{feedbackBanner.title}</p>
              <p className="mt-1">{feedbackBanner.message}</p>
            </div>
          </div>
        )}

        {connectingStage && (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900"
          >
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-brand-600" />
            <div>
              <p className="font-semibold">WhatsApp Connection in Progress</p>
              <p className="text-xs text-brand-800">{connectingStage}</p>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
          <p className="text-xs text-slate-500">
            Graph API Version:{' '}
            <span className="font-mono font-medium">{config.graphApiVersion}</span>
            {' · '}
            Policy: 1 active connection per approved account
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {isDevEnvironment && !config.embeddedSignupReady && !devSimulatedConnected && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDevSimulatedConnected(true)}
              >
                Preview Dev Simulation
              </Button>
            )}
            <Button
              type="button"
              isLoading={isConnecting}
              disabled={isConnecting || !config.embeddedSignupReady}
              onClick={() => void handleConnectClick()}
            >
              Connect WhatsApp Business
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader
            title="Eligibility Requirements"
            description="Ensure these Meta Business Platform prerequisites are ready before connecting."
          />
          <ul className="space-y-3 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Meta Business Portfolio Admin:</strong> You must sign in with a Meta account
                that has full control of your Meta Business Manager portfolio.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Eligible Dedicated Phone Number:</strong> Personal WhatsApp Messenger apps
                or existing active numbers on another tenant cannot be reused directly.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Required Permissions:</strong> Grant both{' '}
                <code>whatsapp_business_management</code> and{' '}
                <code>whatsapp_business_messaging</code> scopes during Meta authorization.
              </span>
            </li>
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Security & Troubleshooting"
            description="How credentials are protected and what to check if authorization fails."
          />
          <ul className="space-y-3 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Server-Side Token Verification &amp; AES-256-GCM:</strong> Authorization
                codes are exchanged strictly on the backend, independently verified against Meta
                Graph API, and encrypted before persistence.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <span>
                <strong>Popup blocked or SDK blocked?</strong> Allow popups for this domain and
                temporarily pause strict tracking/script blockers targeting{' '}
                <code>connect.facebook.net</code>.
              </span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
