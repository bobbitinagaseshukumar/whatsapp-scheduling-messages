import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, MailCheck, Phone, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiClientError } from '../../api/client';
import { ChangeEmailCard } from '../../components/account';
import { OtpInput } from '../../components/auth';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Select,
  Skeleton,
} from '../../components/common';
import {
  useRequestProfileChangeOtp,
  useUpdateUserProfile,
  useUserProfile,
  useVerifyProfileChangeOtp,
} from '../../hooks/useUserDashboard';
import {
  buildTimezoneOptions,
  type UpdateProfileFormValues,
  updateProfileSchema,
} from '../../schemas/accountSchemas';
import type { RequestProfileChangeOtpResponse } from '../../types/userDashboard';

function formatDateValue(value: string | null): string {
  if (!value) return 'Not available';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
}

export function UserAccountPage() {
  const { data: profile, isLoading, isError, refetch } = useUserProfile();
  const updateProfile = useUpdateUserProfile();
  const requestProfileOtp = useRequestProfileChangeOtp();
  const verifyProfileOtp = useVerifyProfileChangeOtp();

  const [otpChallenge, setOtpChallenge] = useState<RequestProfileChangeOtpResponse | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [pendingOtpPayload, setPendingOtpPayload] = useState<{
    fullName: string;
    displayName: string | null;
    countryCode: string | null;
    phoneNumber: string | null;
    timezone: string;
  } | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const timezoneOptions = useMemo(
    () => buildTimezoneOptions(profile?.timezone),
    [profile?.timezone],
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<UpdateProfileFormValues>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      fullName: '',
      displayName: '',
      countryCode: '',
      phoneNumber: '',
      timezone: 'UTC',
    },
  });

  useEffect(() => {
    if (profile) {
      reset({
        fullName: profile.fullName,
        displayName: profile.displayName ?? '',
        countryCode: profile.countryCode ?? '',
        phoneNumber: profile.phoneNumber ?? '',
        timezone: profile.timezone,
      });
    }
  }, [profile, reset]);

  const onSubmit = async (values: UpdateProfileFormValues) => {
    if (!profile) return;
    setProfileError(null);

    const nextFullName = values.fullName.trim();
    const nextDisplayName = values.displayName.trim() === '' ? null : values.displayName.trim();
    const nextCountryCode = values.countryCode.trim() === '' ? null : values.countryCode.trim();
    const nextPhoneNumber = values.phoneNumber.trim() === '' ? null : values.phoneNumber.trim();

    const nameChanged = nextFullName !== profile.fullName;
    const phoneChanged =
      (nextPhoneNumber ?? '') !== (profile.phoneNumber ?? '') ||
      (nextPhoneNumber ? (nextCountryCode ?? '') !== (profile.countryCode ?? '') : false);

    if (nameChanged || phoneChanged) {
      const payload = {
        fullName: nextFullName,
        displayName: nextDisplayName,
        countryCode: nextCountryCode,
        phoneNumber: nextPhoneNumber,
        timezone: values.timezone,
      };
      try {
        const res = await requestProfileOtp.mutateAsync(payload);
        setPendingOtpPayload(payload);
        setOtpChallenge(res);
        setCooldownSeconds(res.cooldownSeconds);
        setOtpCode('');
      } catch (error) {
        setProfileError(
          error instanceof ApiClientError || error instanceof Error
            ? error.message
            : 'Could not request profile verification OTP.',
        );
      }
      return;
    }

    await updateProfile.mutateAsync({
      fullName: nextFullName,
      displayName: nextDisplayName,
      timezone: values.timezone,
    });
  };

  const handleConfirmProfileOtp = async () => {
    if (!/^\d{6}$/.test(otpCode)) {
      setProfileError('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setProfileError(null);
    try {
      await verifyProfileOtp.mutateAsync({ otp: otpCode });
      setOtpChallenge(null);
      setPendingOtpPayload(null);
      setOtpCode('');
      setCooldownSeconds(0);
    } catch (error) {
      setProfileError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not verify profile OTP.',
      );
    }
  };

  const handleResendProfileOtp = async () => {
    if (!pendingOtpPayload) return;
    setProfileError(null);
    try {
      const res = await requestProfileOtp.mutateAsync(pendingOtpPayload);
      setOtpChallenge(res);
      setCooldownSeconds(res.cooldownSeconds);
      setOtpCode('');
    } catch (error) {
      setProfileError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Could not resend verification code.',
      );
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <Card>
        <EmptyState
          title="Could not load account profile"
          description="Your profile information could not be retrieved right now."
          action={<Button onClick={() => void refetch()}>Retry</Button>}
        />
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader
          title="Account Identity & Status"
          description="Core account verification status and registration metadata managed by platform administrators."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">Email Address</p>
            <p className="mt-1 truncate text-sm font-semibold text-navy-900">{profile.email}</p>
            <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-brand-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verified email
            </span>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">Verified Phone Number</p>
            <p className="mt-1 truncate text-sm font-semibold text-navy-900">
              {profile.phoneE164 ?? 'Not set'}
            </p>
            <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-600">
              <Phone className="h-3.5 w-3.5 text-brand-700" />
              {profile.phoneVerified ? 'OTP verified' : 'Add below with email OTP'}
            </span>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">Account Approval Status</p>
            <div className="mt-1.5 flex items-center gap-2">
              <Badge tone="success">{profile.accountStatus}</Badge>
              <Badge tone="neutral">{profile.role}</Badge>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Member since {formatDateValue(profile.createdAt)}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">Last Sign-In</p>
            <p className="mt-1 text-sm font-semibold text-navy-900">
              {formatDateValue(profile.lastLoginAt)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Profile updated {formatDateValue(profile.updatedAt)}
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Profile & Scheduling Timezone"
          description="Full name and phone number updates require email OTP verification; display name and timezone save immediately."
        />

        {profileError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
          >
            {profileError}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Input
              label="Full name"
              placeholder="Enter your full name"
              disabled={Boolean(otpChallenge)}
              error={errors.fullName?.message}
              {...register('fullName')}
            />

            <Input
              label="Display name (optional)"
              placeholder="e.g. Ops Team or Alex M."
              helperText="Used as your greeting name on the dashboard overview."
              disabled={Boolean(otpChallenge)}
              error={errors.displayName?.message}
              {...register('displayName')}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <Input
              label="Country calling code (optional)"
              placeholder="+1 or +91"
              disabled={Boolean(otpChallenge)}
              error={errors.countryCode?.message}
              {...register('countryCode')}
            />

            <Input
              label="Phone number (optional)"
              placeholder="e.g. +14155552671 or local digits"
              helperText="Changes trigger email OTP verification."
              disabled={Boolean(otpChallenge)}
              error={errors.phoneNumber?.message}
              {...register('phoneNumber')}
            />

            <Select
              label="Preferred timezone"
              options={timezoneOptions}
              helperText="Used for displaying activity timestamps and future WhatsApp scheduling."
              disabled={Boolean(otpChallenge)}
              error={errors.timezone?.message}
              {...register('timezone')}
            />
          </div>

          {otpChallenge && (
            <div className="max-w-md space-y-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4">
              <div className="flex items-start gap-3">
                <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                <div className="text-xs text-slate-700">
                  <p className="font-semibold text-navy-900">
                    Verification code sent to {otpChallenge.emailMasked}
                  </p>
                  <p className="mt-0.5">
                    Enter the 6-digit OTP to confirm your full name or phone number update (expires
                    in {otpChallenge.expiresInMinutes} minutes).
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-navy-900">
                  6-digit profile verification code
                </label>
                <OtpInput
                  value={otpCode}
                  onChange={setOtpCode}
                  disabled={verifyProfileOtp.isPending}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => void handleResendProfileOtp()}
                  disabled={cooldownSeconds > 0 || requestProfileOtp.isPending}
                  className="font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  {cooldownSeconds > 0 ? `Resend OTP (${cooldownSeconds}s)` : 'Resend OTP'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpChallenge(null);
                    setPendingOtpPayload(null);
                    setOtpCode('');
                    setProfileError(null);
                  }}
                  className="font-medium text-slate-600 hover:text-navy-900 hover:underline"
                >
                  Edit profile details
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={!isDirty || updateProfile.isPending || requestProfileOtp.isPending}
              onClick={() => {
                setOtpChallenge(null);
                setPendingOtpPayload(null);
                setOtpCode('');
                setProfileError(null);
                reset({
                  fullName: profile.fullName,
                  displayName: profile.displayName ?? '',
                  countryCode: profile.countryCode ?? '',
                  phoneNumber: profile.phoneNumber ?? '',
                  timezone: profile.timezone,
                });
              }}
            >
              Reset
            </Button>
            {otpChallenge ? (
              <Button
                type="button"
                isLoading={verifyProfileOtp.isPending}
                onClick={() => void handleConfirmProfileOtp()}
                leftIcon={<MailCheck className="h-4 w-4" />}
              >
                Verify OTP &amp; Save Profile
              </Button>
            ) : (
              <Button
                type="submit"
                isLoading={updateProfile.isPending || requestProfileOtp.isPending}
                disabled={!isDirty}
                leftIcon={<Save className="h-4 w-4" />}
              >
                Save Profile Changes
              </Button>
            )}
          </div>
        </form>
      </Card>

      <ChangeEmailCard currentEmail={profile.email} />
    </div>
  );
}
