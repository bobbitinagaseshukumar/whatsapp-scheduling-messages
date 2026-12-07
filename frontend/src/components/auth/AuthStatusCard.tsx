import type { ReactNode } from 'react';
import { Badge, Card, type BadgeTone } from '../common';

export function AuthStatusCard({
  icon,
  badgeText,
  badgeTone,
  title,
  description,
  children,
  actions,
}: {
  icon: ReactNode;
  badgeText: string;
  badgeTone: BadgeTone;
  title: string;
  description: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6 sm:py-16">
      <Card className="animate-fade-slide-up text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-navy-900">
          {icon}
        </div>
        <div className="mb-3 flex justify-center">
          <Badge tone={badgeTone}>{badgeText}</Badge>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-900">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">{description}</p>
        {children && <div className="mt-5 text-left">{children}</div>}
        {actions && <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>}
      </Card>
    </div>
  );
}
