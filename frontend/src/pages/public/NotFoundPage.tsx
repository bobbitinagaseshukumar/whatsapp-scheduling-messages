import { FileQuestion } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Card } from '../../components/common';
import { PUBLIC_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';

export function NotFoundPage() {
  usePageMeta({
    title: 'Page Not Found — WhatsApp Scheduler',
    description: 'The requested page does not exist.',
  });
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-lg px-4 py-20">
      <Card className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
          <FileQuestion className="h-6 w-6" />
        </div>
        <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">Error 404</p>
        <h1 className="text-2xl font-bold text-navy-900">Page Not Found</h1>
        <p className="text-sm text-slate-600">
          The page you requested could not be found or may have moved.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link to={PUBLIC_ROUTES.HOME}>
            <Button>Return Home</Button>
          </Link>
          {user && (
            <Link to={USER_ROUTES.DASHBOARD}>
              <Button variant="outline">Open Dashboard</Button>
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
