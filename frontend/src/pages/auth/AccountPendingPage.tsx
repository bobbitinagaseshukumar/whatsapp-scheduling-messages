import { CheckCircle2, Clock, LogOut, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthStatusCard } from '../../components/auth';
import { Badge, Button } from '../../components/common';
import { AUTH_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAccountStatus } from '../../hooks/useAccountStatus';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AccountPendingPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, logout } = useAuth();
  const navState = (location.state as { emailMasked?: string } | null) ?? {};

  usePageMeta({
    title: 'Account Pending Approval — WhatsApp Scheduler',
    description: 'Your email is verified and your account is waiting for administrator approval.',
  });

  const { data: statusData, isFetching, isError, refetch } = useAccountStatus(true);

  useEffect(() => {
    if (statusData?.accountStatus === 'REJECTED') {
      navigate(AUTH_ROUTES.ACCOUNT_REJECTED, { replace: true });
    } else if (statusData?.accountStatus === 'SUSPENDED') {
      navigate(AUTH_ROUTES.ACCOUNT_SUSPENDED, { replace: true });
    }
  }, [statusData?.accountStatus, navigate]);

  const handleLogout = async () => {
    await logout();
    navigate(AUTH_ROUTES.LOGIN, { replace: true });
  };

  const isApproved = statusData?.accountStatus === 'APPROVED';
  const emailMasked = statusData?.emailMasked ?? navState.emailMasked;

  return (
    <AuthStatusCard
      icon={
        isApproved ? (
          <CheckCircle2 className="h-7 w-7 text-brand-600" />
        ) : (
          <Clock className="h-7 w-7 text-amber-600" />
        )
      }
      badgeText={isApproved ? 'Account Approved' : 'Approval Pending'}
      badgeTone={isApproved ? 'success' : 'warning'}
      title={isApproved ? 'Your account has been approved' : 'Waiting for Administrator Approval'}
      description={
        isApproved
          ? 'An administrator has approved your registration. You can now sign in to access your WhatsApp Scheduler dashboard.'
          : 'Your email has been verified. Your account is waiting for administrator approval.'
      }
      actions={
        <>
          {isApproved ? (
            <Link
              to={isAuthenticated ? USER_ROUTES.DASHBOARD : AUTH_ROUTES.LOGIN}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {isAuthenticated ? 'Open Dashboard' : 'Proceed to Login'}
            </Link>
          ) : (
            <Button
              type="button"
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={isFetching}
              onClick={() => void refetch()}
            >
              Refresh Status
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            leftIcon={<LogOut className="h-4 w-4" />}
            onClick={handleLogout}
          >
            Logout
          </Button>
        </>
      }
    >
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {emailMasked && (
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Registered email</span>
            <span className="font-medium text-navy-900">{emailMasked}</span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-slate-600">Email verification</span>
          <Badge tone="success">Completed</Badge>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-600">Administrator review</span>
          <Badge tone={isApproved ? 'success' : 'warning'}>
            {isApproved ? 'Approved' : 'Pending Review'}
          </Badge>
        </div>
        {isError && (
          <p className="border-t border-slate-200 pt-2 text-xs text-slate-500">
            Sign in with your credentials if you opened this page in a new session to check your
            live approval status.
          </p>
        )}
      </div>
    </AuthStatusCard>
  );
}
