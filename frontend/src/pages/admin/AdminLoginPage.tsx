import { zodResolver } from '@hookform/resolvers/zod';
import { Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout, PasswordInput } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { ADMIN_ROUTES, AUTH_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';
import { authenticateWithFirebaseAndBackend } from '../../integrations/firebaseAuthFlow';
import {
  loginFormSchema,
  registerLiveEmailField,
  type LoginFormValues,
} from '../../schemas/authSchemas';
import { adminService } from '../../services/adminService';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, setAuthenticatedSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  usePageMeta({
    title: 'Administrator Login — WhatsApp Scheduler',
    description: 'Secure sign-in for authorized platform administrators.',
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

  const {
    register,
    handleSubmit,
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

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);

    try {
      const response = await authenticateWithFirebaseAndBackend({
        email: values.email,
        password: values.password,
        rememberMe: values.rememberMe,
        backendLogin: (payload) => adminService.login(payload),
      });

      setAuthenticatedSession(response.user, response.csrfToken);

      const requestedFrom = (location.state as { from?: string } | null)?.from;
      const target =
        requestedFrom && requestedFrom.startsWith('/admin') && requestedFrom !== ADMIN_ROUTES.LOGIN
          ? requestedFrom
          : ADMIN_ROUTES.DASHBOARD;
      navigate(target, { replace: true });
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

  return (
    <AuthLayout
      title="Administrator Portal"
      subtitle="Sign in with an authorized administrator account to manage approvals, users, and audit logs."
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
        <span>Restricted access. All login attempts and administrative actions are audited.</span>
      </div>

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
          className="w-full"
        >
          Sign In to Admin Portal
        </Button>
      </form>
    </AuthLayout>
  );
}
