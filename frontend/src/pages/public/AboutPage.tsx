import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card } from '../../components/common';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AboutPage() {
  usePageMeta({
    title: 'About — WhatsApp Scheduler',
    description:
      'Learn about WhatsApp Scheduler, a multi-user platform designed around official Meta WhatsApp Business Platform compliance.',
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <Badge tone="success">About the Platform</Badge>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
        Built for Compliant, Multi-User WhatsApp Business Scheduling
      </h1>
      <p className="mt-4 text-base leading-relaxed text-slate-600">
        WhatsApp Scheduler is designed to help approved organizations and operators plan business
        WhatsApp messages ahead of time while maintaining strict user isolation, consent tracking,
        and adherence to Meta platform policies.
      </p>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <Card>
          <ShieldCheck className="h-6 w-6 text-brand-600" />
          <h2 className="mt-3 text-lg font-semibold text-navy-900">Official API Alignment</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            The platform connects exclusively through official Meta WhatsApp Business authorization
            and Cloud API standards. Ordinary personal WhatsApp accounts are not supported.
          </p>
        </Card>
        <Card>
          <ShieldCheck className="h-6 w-6 text-brand-600" />
          <h2 className="mt-3 text-lg font-semibold text-navy-900">Account Isolation</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Every approved user receives an isolated dashboard for personal contacts, WhatsApp
            Business connections, schedules, and message logs.
          </p>
        </Card>
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link
          to={AUTH_ROUTES.REGISTER}
          className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
        >
          Get Started
        </Link>
        <Link
          to={PUBLIC_ROUTES.HOME}
          className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 hover:bg-slate-50"
        >
          Back to Home
        </Link>
      </div>
    </div>
  );
}
