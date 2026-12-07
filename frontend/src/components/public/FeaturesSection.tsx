import {
  Activity,
  CalendarClock,
  FolderKanban,
  LayoutDashboard,
  Lock,
  SlidersHorizontal,
  Users,
  Workflow,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '../common';

interface FeatureItem {
  title: string;
  description: string;
  icon: ReactNode;
}

const FEATURES: FeatureItem[] = [
  {
    title: 'Schedule Messages',
    description:
      'Plan messages for a future date and time with UTC storage and clear timezone display.',
    icon: <CalendarClock className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Multiple Recipients',
    description:
      'Organize opted-in recipients and schedule messages across individual contacts or saved groups.',
    icon: <Users className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Message Management',
    description:
      'View, edit, cancel, and manage scheduled messages, subject to their current delivery state.',
    icon: <SlidersHorizontal className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Private User Dashboard',
    description:
      'Each approved account receives an isolated workspace for personal contacts, connections, and history.',
    icon: <LayoutDashboard className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Delivery Tracking',
    description:
      'View supported message statuses and delivery events received through official Meta webhooks.',
    icon: <Activity className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Contact Organization',
    description:
      'Manage contact details, tags, groups, and explicit opt-in consent records in one place.',
    icon: <FolderKanban className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Account Security',
    description:
      'Protected authentication, administrator approval gating, and encrypted WhatsApp connection storage.',
    icon: <Lock className="h-5 w-5 text-brand-600" />,
  },
  {
    title: 'Automated Processing',
    description:
      'Scheduled jobs are processed through the platform backend and automation dispatcher when due.',
    icon: <Workflow className="h-5 w-5 text-brand-600" />,
  },
];

export function FeaturesSection() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="border-b border-slate-200/80 bg-white py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold tracking-wider text-brand-700 uppercase">
            Platform Capabilities
          </p>
          <h2
            id="features-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy-900 sm:text-4xl"
          >
            Built for Organized WhatsApp Business Scheduling
          </h2>
          <p className="mt-4 text-base text-slate-600">
            Planned platform capabilities designed for multi-user isolation, compliance, and
            dependable scheduled communication.
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature) => (
            <Card
              key={feature.title}
              className="flex flex-col justify-between border-slate-200/90 hover:border-brand-200 hover:shadow-md"
            >
              <div>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 border border-brand-100">
                  {feature.icon}
                </div>
                <h3 className="mt-4 text-base font-semibold text-navy-900">{feature.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{feature.description}</p>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
