import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import {
  AuthLayout,
  OtpInput,
  PasswordInput,
  PasswordStrengthIndicator,
} from '../../components/auth';
import { Button, Input } from '../../components/common';
import { AUTH_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  registerLiveEmailField,
  resetPasswordFormSchema,
  type ResetPasswordFormValues,
} from '../../schemas/authSchemas';
import { authService } from '../../services/authService';

export function ResetPasswordPage() {
  const location = useLocation();
  const initialEmail = (location.state as { email?: string } | null)?.email ?? '';
  const [serverError, setServerError] = useState<string | null>(null);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);

  usePageMeta({
    title: 'Reset Password — WhatsApp Scheduler',
    description: 'Verify your 6-digit recovery code and choose a new password.',
  });

  const {
    control,
    register,
    handleSubmit,
    watch,
    trigger,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: {
      email: initialEmail,
      otp: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  const newPasswordValue = watch('newPassword', '');
  const newPasswordField = register('newPassword');

  const onSubmit = async (values: ResetPasswordFormValues) => {
    setServerError(null);
    setResetSuccessMessage(null);

    try {
      const response = await authService.resetPassword({
        email: values.email,
        otp: values.otp,
        newPassword: values.newPassword,
        confirmNewPassword: values.confirmNewPassword,
      });
      setResetSuccessMessage(response.message);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Could not reset your password. Check your code and try again.');
      }
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your email address, 6-digit recovery OTP, and a strong new password."
      footer={
        <p>
          Need a new code?{' '}
          <Link
            to={AUTH_ROUTES.FORGOT_PASSWORD}
            className="font-semibold text-brand-700 hover:underline"
          >
            Request another recovery OTP
          </Link>
        </p>
      }
    >
      {resetSuccessMessage ? (
        <div className="space-y-4 text-center">
          <div
            role="status"
            className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-4 text-sm text-brand-900"
          >
            {resetSuccessMessage}
          </div>
          <Link
            to={AUTH_ROUTES.LOGIN}
            className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Proceed to Login
          </Link>
        </div>
      ) : (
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
            {...registerLiveEmailField(register, trigger, clearErrors, Boolean(errors.email))}
          />

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-navy-900">6-digit recovery OTP</label>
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

          <div className="space-y-2">
            <PasswordInput
              label="New password"
              autoComplete="new-password"
              placeholder="Create a strong new password"
              error={errors.newPassword?.message}
              {...newPasswordField}
              onFocus={() => setIsPasswordFocused(true)}
              onBlur={(event) => {
                void newPasswordField.onBlur(event);
                setIsPasswordFocused(false);
              }}
            />
            <PasswordStrengthIndicator
              password={newPasswordValue}
              visible={isPasswordFocused || newPasswordValue.length > 0}
            />
          </div>

          <PasswordInput
            label="Confirm new password"
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            error={errors.confirmNewPassword?.message}
            {...register('confirmNewPassword')}
          />

          <Button type="submit" size="lg" isLoading={isSubmitting} className="w-full">
            Update Password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
