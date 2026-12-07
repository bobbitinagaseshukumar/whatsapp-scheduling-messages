import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout, PasswordInput, PasswordStrengthIndicator } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';
import { firebaseClient, type FirebaseRegistrationHandle } from '../../integrations/firebaseClient';
import { registerFormSchema, type RegisterFormValues } from '../../schemas/authSchemas';
import { authService, maskEmailDisplay } from '../../services/authService';

export function RegisterPage() {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);

  usePageMeta({
    title: 'Create Account — WhatsApp Scheduler',
    description:
      'Register for a WhatsApp Scheduler account. Email verification and administrator approval are required.',
  });

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
    },
  });

  const passwordValue = watch('password', '');

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    setPendingVerificationEmail(null);

    let firebaseHandle: FirebaseRegistrationHandle | null = null;

    try {
      if (firebaseClient.isConfigured()) {
        firebaseHandle = await firebaseClient.registerWithEmailPassword({
          email: values.email,
          password: values.password,
          fullName: values.fullName,
        });
      }

      const response = await authService.register(
        firebaseHandle
          ? {
              fullName: values.fullName,
              email: values.email,
              firebaseIdToken: firebaseHandle.idToken,
              acceptTerms: values.acceptTerms,
            }
          : {
              fullName: values.fullName,
              email: values.email,
              password: values.password,
              confirmPassword: values.confirmPassword,
              acceptTerms: values.acceptTerms,
            },
      );

      navigate(AUTH_ROUTES.VERIFY_EMAIL, {
        state: {
          email: values.email,
          emailMasked: response.emailMasked,
          emailSent: response.emailSent,
          deliveryMessage: response.message,
        },
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (firebaseHandle && error.code !== 'ACCOUNT_VERIFICATION_PENDING') {
          await firebaseHandle.cleanupUnlinkedUser();
        }
        setServerError(error.message);
        if (error.code === 'ACCOUNT_VERIFICATION_PENDING') {
          setPendingVerificationEmail(values.email);
        }
      } else {
        if (firebaseHandle) {
          await firebaseHandle.cleanupUnlinkedUser();
        }
        setServerError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to create your account right now. Please try again.',
        );
      }
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Register with your email address. Email verification and administrator approval are required before access."
      footer={
        <p>
          Already have an account?{' '}
          <Link to={AUTH_ROUTES.LOGIN} className="font-semibold text-brand-700 hover:underline">
            Sign in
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
            <p>{serverError}</p>
            {pendingVerificationEmail && (
              <button
                type="button"
                onClick={() =>
                  navigate(AUTH_ROUTES.VERIFY_EMAIL, {
                    state: {
                      email: pendingVerificationEmail,
                      emailMasked: maskEmailDisplay(pendingVerificationEmail),
                      emailSent: true,
                    },
                  })
                }
                className="mt-2 text-xs font-semibold text-rose-900 underline cursor-pointer"
              >
                Go to email verification
              </button>
            )}
          </div>
        )}

        <Input
          label="Full name"
          type="text"
          autoComplete="name"
          placeholder="Jane Doe"
          error={errors.fullName?.message}
          {...register('fullName')}
        />

        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="jane@company.com"
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="space-y-2">
          <PasswordInput
            label="Password"
            autoComplete="new-password"
            placeholder="Create a strong password"
            error={errors.password?.message}
            {...register('password')}
          />
          <PasswordStrengthIndicator password={passwordValue} />
        </div>

        <PasswordInput
          label="Confirm password"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <div className="space-y-1">
          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              {...register('acceptTerms')}
            />
            <span>
              I agree to the{' '}
              <Link to={PUBLIC_ROUTES.TERMS} className="font-medium text-brand-700 underline">
                Terms of Service
              </Link>{' '}
              and{' '}
              <Link to={PUBLIC_ROUTES.PRIVACY} className="font-medium text-brand-700 underline">
                Privacy Policy
              </Link>
              .
            </span>
          </label>
          {errors.acceptTerms && (
            <p className="text-xs font-medium text-rose-600">{errors.acceptTerms.message}</p>
          )}
        </div>

        <Button type="submit" size="lg" isLoading={isSubmitting} className="w-full">
          Create Account
        </Button>
      </form>
    </AuthLayout>
  );
}
