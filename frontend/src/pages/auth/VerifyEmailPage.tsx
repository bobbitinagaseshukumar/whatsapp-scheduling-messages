import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout, OtpInput } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { AUTH_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  registerLiveEmailField,
  verifyEmailFormSchema,
  type VerifyEmailFormValues,
} from '../../schemas/authSchemas';
import { authService, maskEmailDisplay } from '../../services/authService';

interface VerifyLocationState {
  email?: string;
  emailMasked?: string;
  emailSent?: boolean;
  deliveryMessage?: string;
}

export function VerifyEmailPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navState = (location.state as VerifyLocationState | null) ?? {};

  const [serverError, setServerError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(
    navState.deliveryMessage ??
      (navState.emailSent === false
        ? 'Your account was created, but we could not deliver the verification email yet. Click Resend OTP below.'
        : null),
  );
  const [emailSentWarning, setEmailSentWarning] = useState(navState.emailSent === false);
  const [cooldownSeconds, setCooldownSeconds] = useState(navState.emailSent ? 60 : 0);
  const [isResending, setIsResending] = useState(false);

  usePageMeta({
    title: 'Verify Email — WhatsApp Scheduler',
    description: 'Enter the 6-digit OTP code sent to your email address to verify your account.',
  });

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
    trigger,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<VerifyEmailFormValues>({
    resolver: zodResolver(verifyEmailFormSchema),
    defaultValues: {
      email: navState.email ?? '',
      otp: '',
    },
  });

  const currentEmail = watch('email');
  const maskedDisplay =
    navState.emailMasked ?? (currentEmail ? maskEmailDisplay(currentEmail) : null);

  const onSubmit = async (values: VerifyEmailFormValues) => {
    setServerError(null);
    setStatusNotice(null);

    try {
      const result = await authService.verifyEmail({
        email: values.email,
        otp: values.otp,
      });

      navigate(AUTH_ROUTES.ACCOUNT_PENDING, {
        replace: true,
        state: {
          emailMasked: result.emailMasked,
          message: result.message,
        },
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Verification failed. Please check the code and try again.');
      }
    }
  };

  const handleResendOtp = async () => {
    setServerError(null);
    setStatusNotice(null);

    if (!currentEmail.trim()) {
      setServerError('Enter your registered email address first to resend the verification code.');
      return;
    }

    setIsResending(true);
    try {
      const response = await authService.resendVerification(currentEmail.trim().toLowerCase());
      setEmailSentWarning(!response.emailSent);
      setStatusNotice(response.message);
      if (response.emailSent) {
        setCooldownSeconds(response.cooldownSeconds);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Could not resend verification code. Please try again shortly.');
      }
    } finally {
      setIsResending(false);
    }
  };

  return (
    <AuthLayout
      title="Verify your email"
      subtitle="Enter the 6-digit verification code sent to your email address."
      footer={
        <p>
          Already verified?{' '}
          <Link to={AUTH_ROUTES.LOGIN} className="font-semibold text-brand-700 hover:underline">
            Return to login
          </Link>
        </p>
      }
    >
      <div className="mb-5 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
        <MailCheck className="h-5 w-5 shrink-0 text-brand-600" />
        <div className="min-w-0 text-xs text-slate-600">
          <p className="font-semibold text-navy-900">
            {maskedDisplay
              ? `Verification target: ${maskedDisplay}`
              : 'Enter your registered email'}
          </p>
          <p>Codes expire after 10 minutes and have a limited number of attempts.</p>
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          className={
            emailSentWarning
              ? 'mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900'
              : 'mb-4 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm text-brand-800'
          }
        >
          {statusNotice}
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
        >
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {!navState.email && (
          <Input
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="jane@company.com"
            error={errors.email?.message}
            {...registerLiveEmailField(register, trigger, clearErrors, Boolean(errors.email))}
          />
        )}

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-navy-900">
            6-digit verification code
          </label>
          <Controller
            name="otp"
            control={control}
            render={({ field }) => (
              <OtpInput
                value={field.value}
                onChange={field.onChange}
                disabled={isSubmitting}
                error={errors.otp?.message}
              />
            )}
          />
        </div>

        <Button type="submit" size="lg" isLoading={isSubmitting} className="w-full">
          Verify Email
        </Button>

        <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
          <span className="text-slate-500">
            {cooldownSeconds > 0
              ? `Resend available in ${cooldownSeconds}s`
              : "Didn't receive a code?"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={cooldownSeconds > 0 || isResending}
            isLoading={isResending}
            onClick={handleResendOtp}
          >
            Resend OTP
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
