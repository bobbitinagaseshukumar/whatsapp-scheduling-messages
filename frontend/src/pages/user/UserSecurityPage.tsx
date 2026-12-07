import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Laptop, Lock, MailCheck, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ApiClientError } from '../../api/client';
import { OtpInput, PasswordInput, PasswordStrengthIndicator } from '../../components/auth';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Modal,
  Skeleton,
} from '../../components/common';
import {
  useChangeUserPassword,
  useRequestChangePasswordOtp,
  useRevokeUserSession,
  useUserSessions,
} from '../../hooks/useUserDashboard';
import {
  type ChangePasswordFormValues,
  changePasswordSchema,
  changePasswordStepOneSchema,
} from '../../schemas/accountSchemas';
import type { RequestChangePasswordOtpResponse, UserSessionItem } from '../../types/userDashboard';

function formatSessionTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function UserSecurityPage() {
  const {
    data: sessionsData,
    isLoading: sessionsLoading,
    isError: sessionsError,
    refetch,
  } = useUserSessions();
  const requestChangeOtp = useRequestChangePasswordOtp();
  const changePassword = useChangeUserPassword();
  const revokeSession = useRevokeUserSession();

  const [sessionToRevoke, setSessionToRevoke] = useState<UserSessionItem | null>(null);
  const [otpChallenge, setOtpChallenge] = useState<RequestChangePasswordOtpResponse | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const {
    control,
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(
      otpChallenge ? changePasswordSchema : changePasswordStepOneSchema,
    ) as never,
    defaultValues: {
      currentPassword: '',
      otp: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  const [isNewPasswordFocused, setIsNewPasswordFocused] = useState(false);
  const newPasswordValue = watch('newPassword', '');
  const newPasswordField = register('newPassword');
  const currentPasswordValue = watch('currentPassword', '');

  const handleRequestOtpStep = async (values: {
    currentPassword: string;
    newPassword: string;
    confirmNewPassword: string;
  }) => {
    setPasswordError(null);
    try {
      const response = await requestChangeOtp.mutateAsync({
        currentPassword: values.currentPassword,
      });
      setOtpChallenge(response);
      setCooldownSeconds(response.cooldownSeconds);
      setValue('otp', '');
    } catch (error) {
      setPasswordError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not send verification code.',
      );
    }
  };

  const handleResendOtp = async () => {
    setPasswordError(null);
    try {
      const response = await requestChangeOtp.mutateAsync({
        currentPassword: currentPasswordValue,
      });
      setOtpChallenge(response);
      setCooldownSeconds(response.cooldownSeconds);
      setValue('otp', '');
    } catch (error) {
      setPasswordError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not resend verification code.',
      );
    }
  };

  const onChangePasswordSubmit = async (values: ChangePasswordFormValues) => {
    setPasswordError(null);
    if (!otpChallenge) {
      await handleRequestOtpStep(values);
      return;
    }

    try {
      await changePassword.mutateAsync(values);
      setOtpChallenge(null);
      setCooldownSeconds(0);
      reset();
    } catch (error) {
      setPasswordError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not update your password.',
      );
    }
  };

  const handleCancelOtpStep = () => {
    setOtpChallenge(null);
    setPasswordError(null);
    setCooldownSeconds(0);
    setValue('otp', '');
  };

  const handleConfirmRevoke = async () => {
    if (!sessionToRevoke) return;
    await revokeSession.mutateAsync(sessionToRevoke.id);
    setSessionToRevoke(null);
  };

  const sessions = sessionsData?.sessions ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Password Change Section (Two-Step OTP Verified) */}
      <Card>
        <CardHeader
          title="Change Account Password"
          description="Verify your current password and confirm a 6-digit email OTP before updating your password."
        />

        <form
          onSubmit={(e) => void handleSubmit(onChangePasswordSubmit)(e)}
          className="space-y-4"
          noValidate
        >
          {passwordError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
            >
              {passwordError}
            </div>
          )}

          <div className="max-w-md space-y-4">
            <PasswordInput
              label="Current password"
              autoComplete="current-password"
              placeholder="Enter your current password"
              disabled={Boolean(otpChallenge)}
              error={errors.currentPassword?.message}
              {...register('currentPassword')}
            />

            <div className="space-y-2">
              <PasswordInput
                label="New password"
                autoComplete="new-password"
                placeholder="Enter a strong new password"
                error={errors.newPassword?.message}
                {...newPasswordField}
                onFocus={() => setIsNewPasswordFocused(true)}
                onBlur={(event) => {
                  void newPasswordField.onBlur(event);
                  setIsNewPasswordFocused(false);
                }}
              />
              <PasswordStrengthIndicator
                password={newPasswordValue}
                visible={isNewPasswordFocused || newPasswordValue.length > 0}
              />
            </div>

            <PasswordInput
              label="Confirm new password"
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              error={errors.confirmNewPassword?.message}
              {...register('confirmNewPassword')}
            />
          </div>

          {otpChallenge && (
            <div className="max-w-md space-y-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4">
              <div className="flex items-start gap-3">
                <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                <div className="text-xs text-slate-700">
                  <p className="font-semibold text-navy-900">
                    Verification code sent to {otpChallenge.emailMasked}
                  </p>
                  <p className="mt-0.5">
                    Enter the 6-digit code from your email (expires in{' '}
                    {otpChallenge.expiresInMinutes} minutes, single use).
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-navy-900">
                  6-digit verification code
                </label>
                <Controller
                  name="otp"
                  control={control}
                  render={({ field }) => (
                    <OtpInput
                      value={field.value ?? ''}
                      onChange={field.onChange}
                      disabled={changePassword.isPending}
                      error={errors.otp?.message}
                    />
                  )}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => void handleResendOtp()}
                  disabled={cooldownSeconds > 0 || requestChangeOtp.isPending}
                  className="font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  {cooldownSeconds > 0 ? `Resend OTP (${cooldownSeconds}s)` : 'Resend OTP'}
                </button>
                <button
                  type="button"
                  onClick={handleCancelOtpStep}
                  className="font-medium text-slate-600 hover:text-navy-900 hover:underline"
                >
                  Edit current password
                </button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            Updating your password automatically signs out all other active browser sessions and
            sends a security notification to your verified email address.
          </div>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            {otpChallenge ? (
              <Button
                type="submit"
                isLoading={changePassword.isPending}
                leftIcon={<KeyRound className="h-4 w-4" />}
              >
                Verify OTP &amp; Update Password
              </Button>
            ) : (
              <Button
                type="submit"
                isLoading={requestChangeOtp.isPending}
                leftIcon={<MailCheck className="h-4 w-4" />}
              >
                Send Verification OTP
              </Button>
            )}
          </div>
        </form>
      </Card>

      {/* Active Sessions Management */}
      <Card>
        <CardHeader
          title="Active Login Sessions"
          description="Monitor devices currently signed in to your account and revoke any unrecognized sessions."
        />

        {sessionsLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        ) : sessionsError ? (
          <EmptyState
            title="Could not load active sessions"
            description="Please retry fetching your active sessions."
            action={<Button onClick={() => void refetch()}>Retry</Button>}
          />
        ) : sessions.length === 0 ? (
          <EmptyState
            title="No active sessions found"
            description="Your session details will appear here when signed in."
          />
        ) : (
          <div className="space-y-3">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <Laptop className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-navy-900">
                        {session.userAgent || 'Browser session'}
                      </p>
                      {session.isCurrent ? (
                        <Badge tone="success">Current Session</Badge>
                      ) : (
                        <Badge tone="neutral">Active</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      IP Address:{' '}
                      <span className="font-medium">{session.ipAddress || 'Unavailable'}</span>
                      {' · '}
                      Last active: {formatSessionTimestamp(session.lastSeenAt)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Started {formatSessionTimestamp(session.createdAt)} · Expires{' '}
                      {formatSessionTimestamp(session.expiresAt)}
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  {session.isCurrent ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <Lock className="h-3.5 w-3.5" />
                      Active browser
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash2 className="h-4 w-4 text-rose-600" />}
                      onClick={() => setSessionToRevoke(session)}
                    >
                      Revoke Session
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Account Security Summary */}
      <Card>
        <CardHeader title="Security Protections Enabled" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>Email Ownership</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">Verified via one-time passcode.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>CSRF &amp; HttpOnly Cookies</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">Protected server-side session storage.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>Security Alert Emails</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">Mandatory on critical security changes.</p>
          </div>
        </div>
      </Card>

      <Modal
        isOpen={Boolean(sessionToRevoke)}
        onClose={() => setSessionToRevoke(null)}
        title="Revoke active session?"
        description="That browser or device will be signed out immediately and must log in again."
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setSessionToRevoke(null)}
              disabled={revokeSession.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={revokeSession.isPending}
              onClick={() => void handleConfirmRevoke()}
            >
              Confirm Revoke
            </Button>
          </div>
        }
      >
        {sessionToRevoke && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-semibold text-navy-900">
              {sessionToRevoke.userAgent || 'Browser session'}
            </p>
            <p className="mt-1">IP: {sessionToRevoke.ipAddress || 'Unavailable'}</p>
            <p className="mt-0.5">
              Last seen: {formatSessionTimestamp(sessionToRevoke.lastSeenAt)}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
