import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PUBLIC_ROUTES } from '../../constants/routes';
import { Card } from '../common';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Protected Account Access</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">{title}</h1>
        <p className="mt-2 text-sm text-slate-600">{subtitle}</p>
      </div>

      <Card className="animate-fade-slide-up border-slate-200 shadow-sm">{children}</Card>

      {footer && <div className="mt-6 text-center text-sm text-slate-600">{footer}</div>}

      <p className="mt-4 text-center text-xs text-slate-500">
        <Link to={PUBLIC_ROUTES.HOME} className="hover:text-navy-900 underline underline-offset-2">
          Return to WhatsApp Scheduler Home
        </Link>
      </p>
    </div>
  );
}
