import { Link } from 'react-router-dom';
import { Badge, Card } from '../../components/common';
import { PUBLIC_ROUTES } from '../../constants/routes';
import { usePageMeta } from '../../hooks/usePageMeta';

export function PrivacyPage() {
  usePageMeta({
    title: 'Privacy Policy — WhatsApp Scheduler',
    description:
      'Privacy Policy overview for WhatsApp Scheduler covering account isolation, credential security, and data handling.',
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <Badge tone="info">Privacy &amp; Data Protection</Badge>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
        Privacy Policy
      </h1>
      <p className="mt-3 text-sm text-slate-500">
        Core privacy standards governing tenant data isolation, encrypted WhatsApp credentials, and
        recipient consent records across the WhatsApp Scheduler platform.
      </p>

      <div className="mt-8 space-y-5">
        <Card>
          <h2 className="text-lg font-semibold text-navy-900">1. Account &amp; Data Isolation</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            User accounts, contacts, consent histories, scheduled messages, and WhatsApp Business
            connection records are strictly scoped to the authenticated account owner.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-navy-900">
            2. Credential &amp; Token Security
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Authentication passwords are hashed server-side, sensitive WhatsApp Business credentials
            are encrypted at rest on the backend, and tokens are never stored in browser local
            storage.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-navy-900">3. Recipient Consent</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Account holders are responsible for obtaining and recording verifiable recipient opt-in
            consent before scheduling WhatsApp Business communications.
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
