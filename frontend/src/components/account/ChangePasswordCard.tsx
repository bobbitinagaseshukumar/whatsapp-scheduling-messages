import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, MailCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ApiClientError } from '../../api/client';
import { OtpInput, PasswordInput, PasswordStrengthIndicator } from '../auth';
import { Button, Card, CardHeader } from '../common';
import {
  useChangeUserPassword,
  useRequestChangePasswordOtp,
  useUserProfile,
} from '../../hooks/useUserDashboard';
import {
  type ChangePasswordFormValues,
  changePasswordSchema,
  changePasswordStepOneSchema,
  setPasswordSchema,
  setPasswordStepOneSchema,
} from '../../schemas/accountSchemas';
import type { RequestChangePasswordOtpResponse } from '../../types/userDashboard';

interface ChangePasswordCardProps {
  title?: string;
  description?: string;
}

export function ChangePasswordCard({ title, description }: ChangePasswordCardProps) {
  const { data: profile } = useUserProfile();
  const hasPassword = profile?.hasPassword ?? true;
  const resolvedTitle = title ?? (hasPassword ? 'Change Account Password' : 'Set Account Password');
  const resolvedDescription =
    description ??
    (hasPassword
      ? 'Verify your current password and confirm a 6-digit email OTP before updating your password.'
      : 'Your account signed in with Google. Confirm a 6-digit email OTP to set a password.');

  const requestChangeOtp = useRequestChangePasswordOtp();
  const changePassword = useChangeUserPassword();

  const [otpChallenge, setOtpChallenge] = useState<RequestChangePasswordOtpResponse | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isNewPasswordFocused, setIsNewPasswordFocused] = useState(false);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const activeSchema = otpChallenge
    ? hasPassword
      ? changePasswordSchema
      : setPasswordSchema
    : hasPassword
      ? changePasswordStepOneSchema
      : setPasswordStepOneSchema;

  const {
    control,
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(activeSchema) as never,
    defaultValues: {
      currentPassword: '',
      otp: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  const newPasswordValue = watch('newPassword', '');
  const newPasswordField = register('newPassword');
  const currentPasswordValue = watch('currentPassword', '');

  const handleRequestOtpStep = async (values: { currentPassword: string }) => {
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

  const onSubmit = async (values: ChangePasswordFormValues) => {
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

  return (
    <Card>
      <CardHeader title={resolvedTitle} description={resolvedDescription} />

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
        {passwordError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
          >
            {passwordError}
          </div>
        )}

        <div className="max-w-md space-y-4">
          {hasPassword ? (
            <PasswordInput
              label="Current password"
              autoComplete="current-password"
              placeholder="Enter your current password"
              disabled={Boolean(otpChallenge)}
              error={errors.currentPassword?.message}
              {...register('currentPassword')}
            />
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              Google Sign-In account detected: no existing password is required before email OTP
              verification.
            </div>
          )}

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
                  Enter the 6-digit code from your email (expires in {otpChallenge.expiresInMinutes}{' '}
                  minutes, single use).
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
          Updating your password automatically signs out all other active browser sessions and sends
          a security notification to your verified email address.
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
  );
}
