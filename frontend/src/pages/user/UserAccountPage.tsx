import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Info, Save } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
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
import { useUpdateUserProfile, useUserProfile } from '../../hooks/useUserDashboard';
import {
  buildTimezoneOptions,
  type UpdateProfileFormValues,
  updateProfileSchema,
} from '../../schemas/accountSchemas';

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
      timezone: 'UTC',
    },
  });

  useEffect(() => {
    if (profile) {
      reset({
        fullName: profile.fullName,
        displayName: profile.displayName ?? '',
        timezone: profile.timezone,
      });
    }
  }, [profile, reset]);

  const onSubmit = async (values: UpdateProfileFormValues) => {
    await updateProfile.mutateAsync({
      fullName: values.fullName.trim(),
      displayName: values.displayName.trim() === '' ? null : values.displayName.trim(),
      timezone: values.timezone,
    });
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-medium text-slate-500">Email Address</p>
            <p className="mt-1 truncate text-sm font-semibold text-navy-900">{profile.email}</p>
            <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-brand-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verified email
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

        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <p>
            Your login email address is read-only here because changing an account email requires
            re-verification and security review.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Profile & Scheduling Timezone"
          description="Update how your name appears across the workspace and choose the default timezone for future message schedules."
        />

        <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Input
              label="Full name"
              placeholder="Enter your full name"
              error={errors.fullName?.message}
              {...register('fullName')}
            />

            <Input
              label="Display name (optional)"
              placeholder="e.g. Ops Team or Alex M."
              helperText="Used as your greeting name on the dashboard overview."
              error={errors.displayName?.message}
              {...register('displayName')}
            />
          </div>

          <div className="max-w-md">
            <Select
              label="Preferred timezone"
              options={timezoneOptions}
              helperText="Used for displaying activity timestamps and future WhatsApp scheduling."
              error={errors.timezone?.message}
              {...register('timezone')}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={!isDirty || updateProfile.isPending}
              onClick={() =>
                reset({
                  fullName: profile.fullName,
                  displayName: profile.displayName ?? '',
                  timezone: profile.timezone,
                })
              }
            >
              Reset
            </Button>
            <Button
              type="submit"
              isLoading={updateProfile.isPending}
              disabled={!isDirty}
              leftIcon={<Save className="h-4 w-4" />}
            >
              Save Profile Changes
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
