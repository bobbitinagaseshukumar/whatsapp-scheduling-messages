import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, MailCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ApiClientError } from '../../api/client';
import { OtpInput, PasswordInput } from '../auth';
import { Button, Card, CardHeader, Input } from '../common';
import {
  useChangeUserEmail,
  useRequestChangeEmailOtp,
  useUserProfile,
} from '../../hooks/useUserDashboard';
import {
  type ChangeEmailFormValues,
  changeEmailPasswordlessSchema,
  changeEmailPasswordlessStepOneSchema,
  changeEmailSchema,
  changeEmailStepOneSchema,
} from '../../schemas/accountSchemas';
import { registerLiveEmailField } from '../../schemas/authSchemas';
import type { RequestChangeEmailOtpResponse } from '../../types/userDashboard';

interface ChangeEmailCardProps {
  currentEmail?: string;
  title?: string;
  description?: string;
}

export function ChangeEmailCard({
  currentEmail,
  title = 'Change Login Email Address',
  description,
}: ChangeEmailCardProps) {
  const { data: profile } = useUserProfile();
  const hasPassword = profile?.hasPassword ?? true;
  const resolvedDescription =
    description ??
    (hasPassword
      ? 'Confirm your password and verify a 6-digit OTP sent to your new email address before switching.'
      : 'Verify a 6-digit OTP sent to your new email address before switching your Google-linked login email.');

  const requestEmailOtp = useRequestChangeEmailOtp();
  const changeEmail = useChangeUserEmail();

  const [otpChallenge, setOtpChallenge] = useState<RequestChangeEmailOtpResponse | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [emailError, setEmailError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const activeSchema = otpChallenge
    ? hasPassword
      ? changeEmailSchema
      : changeEmailPasswordlessSchema
    : hasPassword
      ? changeEmailStepOneSchema
      : changeEmailPasswordlessStepOneSchema;

  const {
    control,
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    trigger,
    clearErrors,
    formState: { errors },
  } = useForm<ChangeEmailFormValues>({
    resolver: zodResolver(activeSchema) as never,
    defaultValues: {
      currentPassword: '',
      newEmail: '',
      otp: '',
    },
  });

  const currentPasswordValue = watch('currentPassword', '');
  const newEmailValue = watch('newEmail', '');

  const handleRequestOtp = async (values: { currentPassword: string; newEmail: string }) => {
    setEmailError(null);
    try {
      const response = await requestEmailOtp.mutateAsync({
        currentPassword: values.currentPassword,
        newEmail: values.newEmail,
      });
      setOtpChallenge(response);
      setCooldownSeconds(response.cooldownSeconds);
      setValue('otp', '');
    } catch (error) {
      setEmailError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not send email verification code.',
      );
    }
  };

  const handleResendOtp = async () => {
    setEmailError(null);
    try {
      const response = await requestEmailOtp.mutateAsync({
        currentPassword: currentPasswordValue,
        newEmail: newEmailValue,
      });
      setOtpChallenge(response);
      setCooldownSeconds(response.cooldownSeconds);
      setValue('otp', '');
    } catch (error) {
      setEmailError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not resend verification code.',
      );
    }
  };

  const onSubmit = async (values: ChangeEmailFormValues) => {
    setEmailError(null);
    if (!otpChallenge) {
      await handleRequestOtp(values);
      return;
    }

    try {
      await changeEmail.mutateAsync(values);
      setOtpChallenge(null);
      setCooldownSeconds(0);
      reset();
    } catch (error) {
      setEmailError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not update your email address.',
      );
    }
  };

  const handleCancelOtpStep = () => {
    setOtpChallenge(null);
    setEmailError(null);
    setCooldownSeconds(0);
    setValue('otp', '');
  };

  return (
    <Card>
      <CardHeader
        title={title}
        description={resolvedDescription}
        actions={
          currentEmail ? (
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
              Current: {currentEmail}
            </span>
          ) : undefined
        }
      />

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
        {emailError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
          >
            {emailError}
          </div>
        )}

        <div className="max-w-md space-y-4">
          <Input
            label="New email address"
            type="email"
            autoComplete="email"
            placeholder="name@company.com"
            disabled={Boolean(otpChallenge)}
            error={errors.newEmail?.message}
            {...registerLiveEmailField(
              register,
              trigger,
              clearErrors,
              Boolean(errors.newEmail),
              'newEmail',
            )}
          />

          {hasPassword ? (
            <PasswordInput
              label="Account password"
              autoComplete="current-password"
              placeholder="Confirm your current password"
              disabled={Boolean(otpChallenge)}
              error={errors.currentPassword?.message}
              {...register('currentPassword')}
            />
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              Google Sign-In account detected: email switch is confirmed via 6-digit OTP to the new
              inbox.
            </div>
          )}
        </div>

        {otpChallenge && (
          <div className="max-w-md space-y-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4">
            <div className="flex items-start gap-3">
              <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
              <div className="text-xs text-slate-700">
                <p className="font-semibold text-navy-900">
                  Email verification code sent to {otpChallenge.emailMasked}
                </p>
                <p className="mt-0.5">
                  Enter the 6-digit code sent to your new email address (expires in{' '}
                  {otpChallenge.expiresInMinutes} minutes, single use).
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-navy-900">
                6-digit email verification code
              </label>
              <Controller
                name="otp"
                control={control}
                render={({ field }) => (
                  <OtpInput
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    disabled={changeEmail.isPending}
                    error={errors.otp?.message}
                  />
                )}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => void handleResendOtp()}
                disabled={cooldownSeconds > 0 || requestEmailOtp.isPending}
                className="font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
              >
                {cooldownSeconds > 0 ? `Resend OTP (${cooldownSeconds}s)` : 'Resend OTP'}
              </button>
              <button
                type="button"
                onClick={handleCancelOtpStep}
                className="font-medium text-slate-600 hover:text-navy-900 hover:underline"
              >
                Edit email details
              </button>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
          Changing your login email verifies ownership of the new inbox, notifies your previous
          email address, and signs out all other active sessions automatically.
        </div>

        <div className="flex justify-end border-t border-slate-200 pt-4">
          {otpChallenge ? (
            <Button
              type="submit"
              isLoading={changeEmail.isPending}
              leftIcon={<Mail className="h-4 w-4" />}
            >
              Verify OTP &amp; Update Email
            </Button>
          ) : (
            <Button
              type="submit"
              isLoading={requestEmailOtp.isPending}
              leftIcon={<MailCheck className="h-4 w-4" />}
            >
              Send Email Verification OTP
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
