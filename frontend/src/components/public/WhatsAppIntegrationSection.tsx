import { AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { Badge } from '../common';

const OFFICIAL_REQUIREMENTS = [
  'A phone number alone cannot authorize message sending.',
  'Users must connect an eligible WhatsApp Business account through Meta.',
  'Authorization requires the supported official Meta connection process.',
  'All business messaging must follow Meta WhatsApp Business policies.',
  'Recipient consent and opt-in records must be respected before scheduling.',
  'Approved message templates may be required depending on message category and conversation rules.',
  'Feature availability depends on Meta account eligibility and configuration.',
];

export function WhatsAppIntegrationSection() {
  return (
    <section
      id="whatsapp-integration"
      aria-labelledby="whatsapp-integration-heading"
      className="border-b border-slate-200/80 bg-white py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-navy-900 p-6 text-white shadow-lg sm:p-10 lg:p-12">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-5">
              <Badge tone="success" className="bg-brand-600/20 text-brand-100 border-brand-500/40">
                Official Meta Integration Standard
              </Badge>
              <h2
                id="whatsapp-integration-heading"
                className="mt-4 text-2xl font-bold tracking-tight text-white sm:text-3xl"
              >
                Built Strictly on the Official Meta WhatsApp Business Platform
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
                WhatsApp Scheduler integrates with supported WhatsApp Business Cloud API workflows.
                We do not use unofficial personal WhatsApp Web automation, QR-session scraping, or
                browser-based personal-account sending.
              </p>

              <div className="mt-6 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-100">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <p>
                    <strong className="font-semibold text-white">Important Limitation:</strong>{' '}
                    Ordinary personal WhatsApp accounts are not supported. You must authorize an
                    eligible WhatsApp Business account through Meta to send scheduled business
                    messages.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-xl border border-slate-700/80 bg-navy-800/80 p-6">
                <h3 className="flex items-center gap-2 text-sm font-semibold tracking-wide text-brand-100 uppercase">
                  <AlertCircle className="h-4 w-4 text-brand-500" />
                  Connection &amp; Messaging Requirements
                </h3>
                <ul className="mt-5 space-y-3.5">
                  {OFFICIAL_REQUIREMENTS.map((requirement) => (
                    <li
                      key={requirement}
                      className="flex items-start gap-3 text-sm leading-relaxed text-slate-200"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                      <span>{requirement}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
