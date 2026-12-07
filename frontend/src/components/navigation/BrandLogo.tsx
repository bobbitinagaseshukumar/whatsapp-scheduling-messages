import { CalendarClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PUBLIC_ROUTES } from '../../constants/routes';

export function BrandLogo({ to = PUBLIC_ROUTES.HOME }: { to?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 text-navy-900 no-underline">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-xs">
        <CalendarClock className="h-5 w-5" />
      </span>
      <span className="text-base font-bold tracking-tight text-navy-900">
        WhatsApp <span className="text-brand-600">Scheduler</span>
      </span>
    </Link>
  );
}
