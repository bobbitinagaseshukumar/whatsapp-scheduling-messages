import { Ban } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthStatusCard } from '../../components/auth';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AccountSuspendedPage() {
  usePageMeta({
    title: 'Account Suspended — WhatsApp Scheduler',
    description: 'This account is currently suspended and cannot access scheduling features.',
  });

  return (
    <AuthStatusCard
      icon={<Ban className="h-7 w-7 text-rose-600" />}
      badgeText="Account Suspended"
      badgeTone="danger"
      title="Your Account Is Suspended"
      description="Access to your WhatsApp Scheduler workspace has been temporarily suspended by a platform administrator. You cannot log in or manage scheduled messages while suspended."
      actions={
        <>
          <Link
            to={PUBLIC_ROUTES.CONTACT}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800"
          >
            Contact Support
          </Link>
          <Link
            to={AUTH_ROUTES.LOGIN}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 hover:bg-slate-50"
          >
            Back to Login
          </Link>
        </>
      }
    />
  );
}
