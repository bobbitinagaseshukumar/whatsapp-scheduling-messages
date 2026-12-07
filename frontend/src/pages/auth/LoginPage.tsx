import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout, PasswordInput } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { ADMIN_ROUTES, AUTH_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';
import { authenticateWithFirebaseAndBackend } from '../../integrations/firebaseAuthFlow';
import { loginFormSchema, type LoginFormValues } from '../../schemas/authSchemas';
import { authService, maskEmailDisplay } from '../../services/authService';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setAuthenticatedSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  usePageMeta({
    title: 'Login — WhatsApp Scheduler',
    description: 'Sign in to your approved WhatsApp Scheduler workspace.',
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: false,
    },
  });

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

      const requestedFrom = (location.state as { from?: string } | null)?.from;
      const isAdmin = response.user.role === 'ADMIN' || response.user.role === 'SUPER_ADMIN';
      const defaultDestination = isAdmin ? ADMIN_ROUTES.DASHBOARD : USER_ROUTES.DASHBOARD;
      const isSafeDestination =
        Boolean(requestedFrom) &&
        (requestedFrom!.startsWith('/dashboard') ||
          (isAdmin && requestedFrom!.startsWith('/admin')));

      navigate(isSafeDestination ? requestedFrom! : defaultDestination, { replace: true });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === 'EMAIL_NOT_VERIFIED') {
          navigate(AUTH_ROUTES.VERIFY_EMAIL, {
            state: {
              email: values.email,
              emailMasked: maskEmailDisplay(values.email),
              emailSent: false,
              deliveryMessage:
                'Your email address has not been verified yet. Enter your code or request a new OTP.',
            },
          });
          return;
        }

        if (error.code === 'ACCOUNT_PENDING_APPROVAL') {
          navigate(AUTH_ROUTES.ACCOUNT_PENDING, {
            state: { emailMasked: maskEmailDisplay(values.email) },
          });
          return;
        }

        if (error.code === 'ACCOUNT_REJECTED') {
          navigate(AUTH_ROUTES.ACCOUNT_REJECTED);
          return;
        }

        if (error.code === 'ACCOUNT_SUSPENDED') {
          navigate(AUTH_ROUTES.ACCOUNT_SUSPENDED);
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

  return (
    <AuthLayout
      title="Sign in to your account"
      subtitle="Access your private WhatsApp Business scheduling dashboard."
      footer={
        <p>
          Don&apos;t have an account?{' '}
          <Link to={AUTH_ROUTES.REGISTER} className="font-semibold text-brand-700 hover:underline">
            Register
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
          >
            {serverError}
          </div>
        )}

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
          <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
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

        <Button type="submit" size="lg" isLoading={isSubmitting} className="w-full">
          Login
        </Button>
      </form>
    </AuthLayout>
  );
}
