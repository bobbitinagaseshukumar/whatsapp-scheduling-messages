import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { Badge, Card } from '../common';

interface PlannedTier {
  name: string;
  summary: string;
  highlights: string[];
  ctaLabel: string;
  ctaTo: string;
  highlighted?: boolean;
}

const PLANNED_TIERS: PlannedTier[] = [
  {
    name: 'Starter',
    summary: 'Planned for solo operators starting with scheduled WhatsApp Business messages.',
    highlights: [
      'Private approved user workspace',
      'Contact organization & consent records',
      'Timezone-aware message scheduling',
      'Official Meta WABA connection support',
    ],
    ctaLabel: 'Register for Access',
    ctaTo: AUTH_ROUTES.REGISTER,
  },
  {
    name: 'Professional',
    summary: 'Planned for growing teams managing recurring client notifications and templates.',
    highlights: [
      'Multi-recipient & group scheduling',
      'Template management & status tracking',
      'Calendar views & message history',
      'Email notifications & failure alerts',
    ],
    ctaLabel: 'Request Early Access',
    ctaTo: AUTH_ROUTES.REGISTER,
    highlighted: true,
  },
  {
    name: 'Business',
    summary: 'Planned for higher-volume organizations with dedicated operational oversight.',
    highlights: [
      'Multiple eligible business phone numbers',
      'Priority queue & operational monitoring',
      'Detailed delivery & audit reporting',
      'Dedicated onboarding coordination',
    ],
    ctaLabel: 'Contact Platform Team',
    ctaTo: PUBLIC_ROUTES.CONTACT,
  },
];

export function PricingSection() {
  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className="border-b border-slate-200/80 bg-slate-50/70 py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Badge tone="info">Pricing Coming Soon</Badge>
          <h2
            id="pricing-heading"
            className="mt-3 text-2xl font-bold tracking-tight text-navy-900 sm:text-4xl"
          >
            Transparent Plans Coming Soon
          </h2>
          <p className="mt-4 text-base text-slate-600">
            Final commercial pricing and billing terms have not been published yet. Below is the
            planned tier structure that will be finalized prior to general billing launch.
          </p>
        </div>

        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {PLANNED_TIERS.map((tier) => (
            <Card
              key={tier.name}
              className={
                tier.highlighted
                  ? 'flex flex-col justify-between border-brand-500 ring-1 ring-brand-500/30 shadow-md'
                  : 'flex flex-col justify-between'
              }
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-navy-900">{tier.name}</h3>
                  <Badge tone={tier.highlighted ? 'success' : 'neutral'}>Planned Tier</Badge>
                </div>

                <p className="mt-4 text-xl font-semibold text-navy-900">Pricing to be announced</p>
                <p className="mt-2 text-sm text-slate-600">{tier.summary}</p>

                <ul className="mt-6 space-y-2.5 border-t border-slate-100 pt-5">
                  {tier.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8">
                <Link
                  to={tier.ctaTo}
                  className={
                    tier.highlighted
                      ? 'inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600'
                      : 'inline-flex h-10 w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600'
                  }
                >
                  {tier.ctaLabel}
                </Link>
              </div>
            </Card>
          ))}
        </div>

        <p className="mt-8 text-center text-xs text-slate-500">
          No online checkout or billing is active during early platform stages. Account access
          requires registration, email verification, and administrator approval.
        </p>
      </div>
    </section>
  );
}
