import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../api/client';
import { AuthLayout } from '../../components/auth';
import { Button, Input } from '../../components/common';
import { AUTH_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';
import {
  forgotPasswordFormSchema,
  registerLiveEmailField,
  type ForgotPasswordFormValues,
} from '../../schemas/authSchemas';
import { authService } from '../../services/authService';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  usePageMeta({
    title: 'Forgot Password — WhatsApp Scheduler',
    description: 'Request a 6-digit password recovery code via email.',
  });

  const {
    register,
    handleSubmit,
    trigger,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordFormSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setServerError(null);
    setSuccessMessage(null);

    try {
      const response = await authService.forgotPassword({ email: values.email });
      setSubmittedEmail(values.email);
      setSuccessMessage(response.message);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
      } else {
        setServerError('Unable to process password recovery right now. Please try again.');
      }
    }
  };

  return (
    <AuthLayout
      title="Forgot your password?"
      subtitle="Enter your registered email address and we will send a 6-digit password reset code if an account matches."
      footer={
        <p>
          Remembered your password?{' '}
          <Link to={AUTH_ROUTES.LOGIN} className="font-semibold text-brand-700 hover:underline">
            Back to login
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

        {successMessage && (
          <div
            role="status"
            className="rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm text-brand-900"
          >
            <p>{successMessage}</p>
            <Button
              type="button"
              size="sm"
              className="mt-3"
              onClick={() =>
                navigate(AUTH_ROUTES.RESET_PASSWORD, {
                  state: { email: submittedEmail ?? '' },
                })
              }
            >
              Enter Reset Code
            </Button>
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

        <Button type="submit" size="lg" isLoading={isSubmitting} className="w-full">
          Send Recovery Code
        </Button>
      </form>
    </AuthLayout>
  );
}
