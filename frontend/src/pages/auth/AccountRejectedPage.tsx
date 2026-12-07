import { XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthStatusCard } from '../../components/auth';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AccountRejectedPage() {
  usePageMeta({
    title: 'Account Not Approved — WhatsApp Scheduler',
    description: 'Your registration request was not approved by an administrator.',
  });

  return (
    <AuthStatusCard
      icon={<XCircle className="h-7 w-7 text-rose-600" />}
      badgeText="Registration Declined"
      badgeTone="danger"
      title="Account Application Not Approved"
      description="Your registration request was reviewed and was not approved for platform access. Dashboard and WhatsApp scheduling features remain disabled for this account."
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
            Return to Login
          </Link>
        </>
      }
    />
  );
}
