import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AUTH_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import type { UserRole } from '../../types/common';
import { Card, Skeleton } from '../common';

export function ProtectedRoute({
  children,
  allowedRoles,
  requireApproved = true,
  loginRedirectTo = AUTH_ROUTES.LOGIN,
}: {
  children: ReactNode;
  allowedRoles?: UserRole[];
  requireApproved?: boolean;
  loginRedirectTo?: string;
}) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 space-y-4" aria-label="Checking session">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to={loginRedirectTo} state={{ from: location.pathname }} replace />;
  }

  if (requireApproved && user.accountStatus !== 'APPROVED') {
    if (user.accountStatus === 'EMAIL_VERIFICATION_PENDING') {
      return <Navigate to={AUTH_ROUTES.VERIFY_EMAIL} replace />;
    }
    if (user.accountStatus === 'PENDING_APPROVAL') {
      return <Navigate to={AUTH_ROUTES.ACCOUNT_PENDING} replace />;
    }
    if (user.accountStatus === 'REJECTED') {
      return <Navigate to={AUTH_ROUTES.ACCOUNT_REJECTED} replace />;
    }
    if (user.accountStatus === 'SUSPENDED') {
      return <Navigate to={AUTH_ROUTES.ACCOUNT_SUSPENDED} replace />;
    }
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-lg px-4 py-14">
        <Card className="text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-xl font-bold text-navy-900">Access Denied</h1>
          <p className="mt-2 text-sm text-slate-600">
            Your account role does not have permission to view this area.
          </p>
          <div className="mt-6">
            <Link
              to={USER_ROUTES.DASHBOARD}
              className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
            >
              Go to User Dashboard
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
