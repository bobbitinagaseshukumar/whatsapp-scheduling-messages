import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PUBLIC_ROUTES } from '../../constants/routes';
import { Card } from '../common';

export function AuthLayout({
  title,
  subtitle,
  badgeText = 'Protected Account Access',
  badgeIcon,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  badgeText?: string;
  badgeIcon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative isolate overflow-hidden bg-gradient-to-b from-brand-50/45 via-slate-50/60 to-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-64 bg-[radial-gradient(ellipse_at_top,_rgba(22,163,74,0.10),_transparent_70%)]"
      />
      <div className="mx-auto flex max-w-md flex-col px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/90 px-3.5 py-1 text-xs font-semibold text-brand-700 shadow-2xs backdrop-blur-xs">
            {badgeIcon ?? <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{badgeText}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">{subtitle}</p>
        </div>

        <Card className="animate-fade-slide-up rounded-2xl border-slate-200/90 bg-white/95 p-6 shadow-lg shadow-slate-200/45 sm:p-7">
          {children}
        </Card>

        {footer && <div className="mt-6 text-center text-sm text-slate-600">{footer}</div>}

        <p className="mt-4 text-center text-xs text-slate-500">
          <Link
            to={PUBLIC_ROUTES.HOME}
            className="hover:text-navy-900 underline underline-offset-2"
          >
            Return to WhatsApp Scheduler Home
          </Link>
        </p>
      </div>
    </div>
  );
}
