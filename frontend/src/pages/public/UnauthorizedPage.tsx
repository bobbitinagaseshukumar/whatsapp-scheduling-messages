import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Card } from '../../components/common';
import { AUTH_ROUTES, PUBLIC_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';

export function UnauthorizedPage() {
  usePageMeta({
    title: 'Access Denied — WhatsApp Scheduler',
    description: 'You do not have permission to access this route.',
  });
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <Card className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold text-navy-900">Access Denied</h1>
        <p className="text-sm text-slate-600">
          Your current account permissions do not authorize access to this area.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link to={user ? USER_ROUTES.DASHBOARD : AUTH_ROUTES.LOGIN}>
            <Button>{user ? 'Go to Dashboard' : 'Sign In'}</Button>
          </Link>
          <Link to={PUBLIC_ROUTES.HOME}>
            <Button variant="outline">Back to Home</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
