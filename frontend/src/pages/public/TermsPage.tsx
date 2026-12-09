import { Link } from 'react-router-dom';
import { Badge, Card } from '../../components/common';
import { PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function TermsPage() {
  usePageMeta({
    title: 'Terms of Service — WhatsApp Scheduler',
    description:
      'Terms of Service outlining official WhatsApp Business eligibility, administrator approval, and messaging compliance rules.',
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <Badge tone="info">Platform Terms &amp; Compliance</Badge>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
        Terms of Service
      </h1>
      <p className="mt-3 text-sm text-slate-500">
        Key terms governing account approval, Official Meta WhatsApp Business Platform usage, and
        recipient consent obligations.
      </p>

      <div className="mt-8 space-y-5">
        <Card>
          <h2 className="text-lg font-semibold text-navy-900">1. Account Approval Requirement</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            New registrations require email verification followed by administrator approval before
            dashboard scheduling capabilities are enabled.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-navy-900">
            2. Official WhatsApp Business Compliance
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Only eligible WhatsApp Business accounts connected through Meta&apos;s official
            authorization process may be used. Unofficial personal WhatsApp automation is
            prohibited.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-navy-900">3. Delivery Disclaimers</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Scheduled message acceptance and delivery depend on Meta platform policies, approved
            templates, recipient opt-in consent, and network availability. Delivery is not
            guaranteed.
          </p>
        </Card>
      </div>

      <div className="mt-8">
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
