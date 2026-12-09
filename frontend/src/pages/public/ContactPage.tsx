import { HelpCircle, MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, EmptyState } from '../../components/common';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { useApiHealth } from '../../hooks/useApiHealth';
import { usePageMeta } from '../../hooks/usePageMeta';

export function ContactPage() {
  const { data: health } = useApiHealth();

  usePageMeta({
    title: 'Contact — WhatsApp Scheduler',
    description:
      'Contact & Platform Inquiries for WhatsApp Scheduler — onboarding help, Meta compliance questions, and account support.',
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">Support &amp; Onboarding</Badge>
        {health && <Badge tone="success">API Status: {health.status.toUpperCase()}</Badge>}
      </div>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
        Contact &amp; Platform Inquiries
      </h1>
      <p className="mt-3 text-base text-slate-600">
        Need help setting up your WhatsApp Business Account or reviewing administrator approval
        status? Existing users can view live account status after signing in, or consult our
        platform FAQ.
      </p>

      <Card className="mt-8">
        <EmptyState
          icon={<MessageSquare className="h-6 w-6" />}
          title="Account &amp; Onboarding Assistance"
          description="Use the authenticated Help &amp; Support section inside your workspace dashboard after account approval, or browse FAQ guidance before registering."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to={AUTH_ROUTES.LOGIN}
                className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
              >
                Sign In to Support
              </Link>
              <Link
                to={AUTH_ROUTES.REGISTER}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 hover:bg-slate-50"
              >
                Create Account
              </Link>
              <Link
                to={PUBLIC_ROUTES.FAQ}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 hover:bg-slate-50"
              >
                <HelpCircle className="h-4 w-4" />
                <span>View FAQ</span>
              </Link>
            </div>
          }
        />
      </Card>
    </div>
  );
}
