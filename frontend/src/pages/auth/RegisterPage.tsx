import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import {
  AuthLayout,
  GoogleAuthButton,
  PasswordInput,
  PasswordStrengthIndicator,
} from '../../components/auth';
import { Button, Input } from '../../components/common';
import { ADMIN_ROUTES, AUTH_ROUTES, PUBLIC_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  completePendingGoogleRedirect,
  signInWithGoogleAndBackend,
} from '../../integrations/firebaseAuthFlow';
import { firebaseClient, type FirebaseRegistrationHandle } from '../../integrations/firebaseClient';
import {
  registerFormSchema,
  registerLiveEmailField,
  type RegisterFormValues,
} from '../../schemas/authSchemas';
import { authService, maskEmailDisplay } from '../../services/authService';

export function RegisterPage() {
  const navigate = useNavigate();
  const { setAuthenticatedSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);

  usePageMeta({
    title: 'Create Account — WhatsApp Scheduler',
    description:
      'Register for a WhatsApp Scheduler account. Email verification and administrator approval are required.',
  });

  const {
    register,
    handleSubmit,
    watch,
    trigger,
    clearErrors,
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
  const passwordField = register('password');

  useEffect(() => {
    let active = true;
    const pendingRedirect = Boolean(firebaseClient.hasPendingGoogleRedirect?.());
    if (pendingRedirect) {
      setIsGoogleLoading(true);
      setInfoMessage('Completing Google sign-up...');
    }

    completePendingGoogleRedirect({
      onAuthenticated: setAuthenticatedSession,
      navigate,
      resolveAuthenticatedDestination: (user) =>
        user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
          ? ADMIN_ROUTES.DASHBOARD
          : USER_ROUTES.DASHBOARD,
    })
      .catch((error) => {
        if (!active) return;
        setInfoMessage(null);
        setServerError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to complete Google sign-up right now.',
        );
      })
      .finally(() => {
        if (active && pendingRedirect) {
          setIsGoogleLoading(false);
          setInfoMessage(null);
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    setInfoMessage(null);
    setPendingVerificationEmail(null);

    let firebaseHandle: FirebaseRegistrationHandle | null = null;

    try {
      await firebaseClient.ensureInitialized?.();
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

      await firebaseClient.signOut();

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
        if (firebaseHandle && error.status !== 409) {
          await firebaseHandle.cleanupUnlinkedUser();
        }
        await firebaseClient.signOut();
        setServerError(error.message);
        if (error.code === 'ACCOUNT_VERIFICATION_PENDING') {
          setPendingVerificationEmail(values.email);
        }
      } else {
        if (firebaseHandle) {
          await firebaseHandle.cleanupUnlinkedUser();
        }
        await firebaseClient.signOut();
        setServerError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to create your account right now. Please try again.',
        );
      }
    }
  };

  const handleGoogleSignUp = async () => {
    setServerError(null);
    setInfoMessage(null);
    setPendingVerificationEmail(null);
    setIsGoogleLoading(true);
    let redirected = false;
    try {
      const result = await signInWithGoogleAndBackend({
        rememberMe: false,
        onAuthenticated: setAuthenticatedSession,
        navigate,
        resolveAuthenticatedDestination: (user) =>
          user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
            ? ADMIN_ROUTES.DASHBOARD
            : USER_ROUTES.DASHBOARD,
      });
      if (result.redirected) {
        redirected = true;
        setInfoMessage('Redirecting to Google Sign-In...');
      }
    } catch (error) {
      setServerError(
        error instanceof Error && error.message
          ? error.message
          : 'Unable to register with Google right now. Please try again.',
      );
    } finally {
      if (!redirected) {
        setIsGoogleLoading(false);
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
      <div className="space-y-5">
        {infoMessage && (
          <div
            role="status"
            className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm text-brand-900"
          >
            {infoMessage}
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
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
                className="mt-2 cursor-pointer text-xs font-semibold text-rose-900 underline"
              >
                Go to email verification
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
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
            {...registerLiveEmailField(register, trigger, clearErrors, Boolean(errors.email))}
          />

          <div className="space-y-2">
            <PasswordInput
              label="Password"
              autoComplete="new-password"
              placeholder="Create a strong password"
              error={errors.password?.message}
              {...passwordField}
              onFocus={() => setIsPasswordFocused(true)}
              onBlur={(event) => {
                void passwordField.onBlur(event);
                setIsPasswordFocused(false);
              }}
            />
            <PasswordStrengthIndicator
              password={passwordValue}
              visible={isPasswordFocused || passwordValue.length > 0}
            />
          </div>

          <PasswordInput
            label="Confirm password"
            autoComplete="new-password"
            placeholder="Re-enter your password"
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />

          <div className="space-y-1">
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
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

          <Button
            type="submit"
            size="lg"
            isLoading={isSubmitting}
            disabled={isGoogleLoading}
            className="w-full rounded-xl shadow-xs"
          >
            Create Account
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
          onClick={() => void handleGoogleSignUp()}
        />
      </div>
    </AuthLayout>
  );
}
