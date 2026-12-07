import { MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, EmptyState } from '../../components/common';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function ContactPage() {
  usePageMeta({
    title: 'Contact — WhatsApp Scheduler',
    description:
      'Contact placeholder page for WhatsApp Scheduler. Support intake and ticket submission will be connected in Prompt 10.',
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <Badge tone="info">Contact Placeholder — Prompt 10/10</Badge>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
        Contact &amp; Platform Inquiries
      </h1>
      <p className="mt-3 text-base text-slate-600">
        Live support intake and contact submission endpoints will be connected in the Support and
        Final Integration stage (Prompt 10).
      </p>

      <Card className="mt-8">
        <EmptyState
          icon={<MessageSquare className="h-6 w-6" />}
          title="Support Portal Coming in Prompt 10"
          description="No contact form submission is active yet. Existing and prospective users can review onboarding steps on the homepage or register once authentication is enabled."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to={AUTH_ROUTES.REGISTER}
                className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
              >
                Go to Registration Route
              </Link>
              <Link
                to={PUBLIC_ROUTES.HOME}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 hover:bg-slate-50"
              >
                Back to Home
              </Link>
            </div>
          }
        />
      </Card>
    </div>
  );
}
