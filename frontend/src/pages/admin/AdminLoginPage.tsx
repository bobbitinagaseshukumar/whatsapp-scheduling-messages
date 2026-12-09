import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, MailCheck, Shield } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout, GoogleAuthButton, OtpInput, PasswordInput } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { ADMIN_ROUTES, AUTH_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  authenticateWithFirebaseAndBackend,
  completePendingGoogleRedirect,
  signInWithGoogleAndBackend,
} from '../../integrations/firebaseAuthFlow';
import { firebaseClient } from '../../integrations/firebaseClient';
import {
  loginFormSchema,
  registerLiveEmailField,
  type LoginFormValues,
} from '../../schemas/authSchemas';
import { adminService } from '../../services/adminService';
import type { AdminLoginOtpChallengeResponse } from '../../types/auth';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, setAuthenticatedSession } = useAuth();
  const locationState = location.state as {
    from?: string;
    adminOtpChallenge?: AdminLoginOtpChallengeResponse;
  } | null;

  const [serverError, setServerError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [otpChallenge, setOtpChallenge] = useState<AdminLoginOtpChallengeResponse | null>(
    locationState?.adminOtpChallenge ?? null,
  );
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(
    locationState?.adminOtpChallenge?.cooldownSeconds ?? 0,
  );

  usePageMeta({
    title: 'Administrator Login — WhatsApp Scheduler',
    description: 'Secure OTP-verified sign-in for authorized platform administrators.',
  });

  useEffect(() => {
    if (
      user &&
      user.accountStatus === 'APPROVED' &&
      (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN')
    ) {
      navigate(ADMIN_ROUTES.DASHBOARD, { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownRemaining]);

  const {
    register,
    handleSubmit,
    watch,
    trigger,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: false,
    },
  });

  const rememberMeValue = watch('rememberMe');

  const navigateAfterAuth = () => {
    const requestedFrom = locationState?.from;
    const target =
      requestedFrom && requestedFrom.startsWith('/admin') && requestedFrom !== ADMIN_ROUTES.LOGIN
        ? requestedFrom
        : ADMIN_ROUTES.DASHBOARD;
    navigate(target, { replace: true });
  };

  const enterOtpChallenge = (challenge: AdminLoginOtpChallengeResponse) => {
    setOtpChallenge(challenge);
    setOtpCode('');
    setOtpError(null);
    setServerError(null);
    setInfoMessage(challenge.message);
    setCooldownRemaining(challenge.cooldownSeconds);
  };

  useEffect(() => {
    let active = true;
    const pendingRedirect = Boolean(firebaseClient.hasPendingGoogleRedirect?.());
    if (pendingRedirect) {
      setIsGoogleLoading(true);
      setInfoMessage('Completing Google administrator sign-in...');
    }

    completePendingGoogleRedirect({
      backendGoogleAuth: adminService.googleLogin,
      onAdminOtpRequired: enterOtpChallenge,
      onAuthenticated: setAuthenticatedSession,
      navigate,
      resolveAuthenticatedDestination: () => ADMIN_ROUTES.DASHBOARD,
    })
      .catch((error) => {
        if (!active) return;
        setInfoMessage(null);
        setServerError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to complete Google administrator sign-in right now.',
        );
      })
      .finally(() => {
        if (active && pendingRedirect) {
          setIsGoogleLoading(false);
          setInfoMessage((prev) =>
            prev === 'Completing Google administrator sign-in...' ? null : prev,
          );
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    setInfoMessage(null);

    try {
      const response = await authenticateWithFirebaseAndBackend({
        email: values.email,
        password: values.password,
        rememberMe: values.rememberMe,
        backendLogin: (payload) => adminService.login(payload),
      });

      if (!response.authenticated) {
        enterOtpChallenge(response);
        return;
      }

      setAuthenticatedSession(response.user, response.csrfToken);
      navigateAfterAuth();
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to sign in right now. Please try again.',
        );
      }
    }
  };

  const handleGoogleLogin = async () => {
    setServerError(null);
    setInfoMessage(null);
    setIsGoogleLoading(true);
    let redirected = false;
    try {
      const result = await signInWithGoogleAndBackend({
        rememberMe: rememberMeValue,
        backendGoogleAuth: adminService.googleLogin,
        onAdminOtpRequired: enterOtpChallenge,
        onAuthenticated: setAuthenticatedSession,
        navigate,
        resolveAuthenticatedDestination: () => ADMIN_ROUTES.DASHBOARD,
      });
      if (result.redirected) {
        redirected = true;
        setInfoMessage('Redirecting to Google Sign-In...');
      }
    } catch (error) {
      setServerError(
        error instanceof Error && error.message
          ? error.message
          : 'Unable to complete Google administrator sign-in right now.',
      );
    } finally {
      if (!redirected) {
        setIsGoogleLoading(false);
      }
    }
  };

  const handleVerifyOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!otpChallenge) return;

    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setOtpError('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setOtpError(null);
    setServerError(null);
    setIsVerifyingOtp(true);

    try {
      const verified = await adminService.verifyLoginOtp({
        challengeToken: otpChallenge.challengeToken,
        otp: cleanOtp,
      });
      setAuthenticatedSession(verified.user, verified.csrfToken);
      navigateAfterAuth();
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Unable to verify administrator code right now. Please try again.');
      }
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpChallenge || cooldownRemaining > 0 || isResendingOtp) return;

    setServerError(null);
    setIsResendingOtp(true);
    try {
      const refreshed = await adminService.resendLoginOtp({
        challengeToken: otpChallenge.challengeToken,
      });
      enterOtpChallenge(refreshed);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Unable to resend administrator verification code right now.');
      }
    } finally {
      setIsResendingOtp(false);
    }
  };

  return (
    <AuthLayout
      title={otpChallenge ? 'Verify Administrator Login' : 'Administrator Portal'}
      subtitle={
        otpChallenge
          ? 'Enter the mandatory 6-digit OTP code sent to your administrator email address.'
          : 'Sign in with an authorized administrator account and complete email OTP verification.'
      }
      footer={
        <p>
          Standard user account?{' '}
          <Link to={AUTH_ROUTES.LOGIN} className="font-semibold text-brand-700 hover:underline">
            Go to User Login
          </Link>
        </p>
      }
    >
      <div className="mb-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <Shield className="h-4 w-4 shrink-0 text-navy-900" />
        <span>
          Restricted access. Two-step email OTP verification is mandatory for every administrator
          sign-in.
        </span>
      </div>

      {otpChallenge ? (
        <form onSubmit={(e) => void handleVerifyOtp(e)} noValidate className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3 text-xs text-emerald-900">
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <p className="font-semibold">Code sent to {otpChallenge.emailMasked}</p>
              <p className="mt-0.5 text-emerald-800">
                {infoMessage || `Expires in ${otpChallenge.expiresInMinutes} minutes.`}
              </p>
            </div>
          </div>

          {serverError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
            >
              {serverError}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-sm font-medium text-navy-900">
              6-digit administrator OTP
            </label>
            <OtpInput
              value={otpCode}
              onChange={(next) => {
                setOtpCode(next);
                if (otpError) setOtpError(null);
              }}
              disabled={isVerifyingOtp}
              error={otpError ?? undefined}
            />
          </div>

          <Button
            type="submit"
            variant="secondary"
            size="lg"
            isLoading={isVerifyingOtp}
            className="w-full"
          >
            Verify OTP &amp; Open Admin Portal
          </Button>

          <div className="flex items-center justify-between pt-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setOtpChallenge(null);
                setOtpCode('');
                setOtpError(null);
                setServerError(null);
                setInfoMessage(null);
              }}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-navy-900 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Use different credentials</span>
            </button>

            <button
              type="button"
              disabled={cooldownRemaining > 0 || isResendingOtp}
              onClick={() => void handleResendOtp()}
              className="font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 cursor-pointer"
            >
              {isResendingOtp
                ? 'Sending...'
                : cooldownRemaining > 0
                  ? `Resend OTP (${cooldownRemaining}s)`
                  : 'Resend OTP'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {infoMessage && (
              <div
                role="status"
                className="rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm text-brand-900"
              >
                {infoMessage}
              </div>
            )}

            {serverError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
              >
                {serverError}
              </div>
            )}

            <Input
              label="Administrator email"
              type="email"
              autoComplete="email"
              placeholder="admin@company.com"
              error={errors.email?.message}
              {...registerLiveEmailField(register, trigger, clearErrors, Boolean(errors.email))}
            />

            <PasswordInput
              label="Password"
              autoComplete="current-password"
              placeholder="Enter administrator password"
              error={errors.password?.message}
              {...register('password')}
            />

            <div className="flex items-center justify-between text-sm">
              <label className="flex cursor-pointer items-center gap-2 text-slate-600">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  {...register('rememberMe')}
                />
                <span>Keep session active</span>
              </label>

              <Link
                to={AUTH_ROUTES.FORGOT_PASSWORD}
                className="font-medium text-brand-700 hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            <Button
              type="submit"
              variant="secondary"
              size="lg"
              isLoading={isSubmitting}
              disabled={isGoogleLoading}
              className="w-full"
            >
              Sign In to Admin Portal
            </Button>
          </form>

          <div className="relative flex items-center py-0.5">
            <div className="w-full border-t border-slate-200" />
            <span className="shrink-0 bg-white px-3 text-xs font-medium text-slate-400">or</span>
            <div className="w-full border-t border-slate-200" />
          </div>

          <GoogleAuthButton
            label="Continue with Google"
            isLoading={isGoogleLoading}
            disabled={isSubmitting}
            onClick={() => void handleGoogleLogin()}
          />
        </div>
      )}
    </AuthLayout>
  );
}
