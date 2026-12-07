import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, MailCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout, GoogleAuthButton, PasswordInput } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { ADMIN_ROUTES, AUTH_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  authenticateWithFirebaseAndBackend,
  navigateForAccountStateError,
  signInWithGoogleAndBackend,
} from '../../integrations/firebaseAuthFlow';
import { loginFormSchema, type LoginFormValues } from '../../schemas/authSchemas';
import { authService } from '../../services/authService';
import type { AuthUser } from '../../types/auth';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setAuthenticatedSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  usePageMeta({
    title: 'Login — WhatsApp Scheduler',
    description: 'Welcome back. Sign in to your approved WhatsApp Scheduler workspace.',
  });

  const {
    register,
    handleSubmit,
    watch,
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

  const resolveDestination = (user: AuthUser): string => {
    const requestedFrom = (location.state as { from?: string } | null)?.from;
    const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    const defaultDestination = isAdmin ? ADMIN_ROUTES.DASHBOARD : USER_ROUTES.DASHBOARD;
    const isSafeDestination =
      Boolean(requestedFrom) &&
      (requestedFrom!.startsWith('/dashboard') || (isAdmin && requestedFrom!.startsWith('/admin')));

    return isSafeDestination ? requestedFrom! : defaultDestination;
  };

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);

    try {
      const response = await authenticateWithFirebaseAndBackend({
        email: values.email,
        password: values.password,
        rememberMe: values.rememberMe,
        backendLogin: (payload) => authService.login(payload),
      });

      setAuthenticatedSession(response.user, response.csrfToken);
      navigate(resolveDestination(response.user), { replace: true });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (navigateForAccountStateError(error, navigate, values.email)) {
          return;
        }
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
    setIsGoogleLoading(true);
    try {
      await signInWithGoogleAndBackend({
        rememberMe: rememberMeValue,
        onAuthenticated: setAuthenticatedSession,
        navigate,
        resolveAuthenticatedDestination: resolveDestination,
      });
    } catch (error) {
      setServerError(
        error instanceof Error && error.message
          ? error.message
          : 'Unable to complete Google sign-in right now. Please try again.',
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <AuthLayout
      badgeText="Welcome back"
      badgeIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
      title="Sign in to your account"
      subtitle="Welcome back. Access your private WhatsApp Business scheduling dashboard with Google or email."
      footer={
        <p>
          Don&apos;t have an account?{' '}
          <Link to={AUTH_ROUTES.REGISTER} className="font-semibold text-brand-700 hover:underline">
            Register
          </Link>
        </p>
      }
    >
      <div className="space-y-5">
        {serverError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
          >
            {serverError}
          </div>
        )}

        <GoogleAuthButton
          label="Continue with Google"
          isLoading={isGoogleLoading}
          disabled={isSubmitting}
          onClick={() => void handleGoogleLogin()}
        />

        <div className="relative flex items-center py-0.5">
          <div className="w-full border-t border-slate-200" />
          <span className="shrink-0 bg-white px-3 text-xs font-medium text-slate-400">
            or sign in with email
          </span>
          <div className="w-full border-t border-slate-200" />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="jane@company.com"
            error={errors.email?.message}
            {...register('email')}
          />

          <PasswordInput
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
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
              <span>Keep me signed in</span>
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
            size="lg"
            isLoading={isSubmitting}
            disabled={isGoogleLoading}
            className="w-full rounded-xl shadow-xs"
          >
            Login
          </Button>
        </form>

        <div className="rounded-xl border border-slate-200 bg-slate-50/85 p-3.5 text-xs text-slate-600">
          <div className="flex items-start gap-2.5">
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            <div className="space-y-2">
              <p className="font-semibold text-navy-900">Email verification &amp; OTP support</p>
              <p className="leading-relaxed">
                Email signups use a 6-digit email OTP verification code and administrator approval
                before workspace access.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 font-semibold text-brand-700">
                <Link
                  to={AUTH_ROUTES.VERIFY_EMAIL}
                  className="inline-flex items-center gap-1 hover:underline"
                >
                  <span>Verify email OTP</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
                <Link
                  to={AUTH_ROUTES.FORGOT_PASSWORD}
                  className="inline-flex items-center gap-1 hover:underline"
                >
                  <span>Reset password via OTP</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AuthLayout>
  );
}
