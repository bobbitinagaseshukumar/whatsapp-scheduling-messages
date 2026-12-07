import { ShieldCheck } from 'lucide-react';
import { ActiveSessionsCard, ChangeEmailCard, ChangePasswordCard } from '../../components/account';
import { Card, CardHeader } from '../../components/common';
import { useAuth } from '../../hooks/useAuth';

export function UserSecurityPage() {
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <ChangePasswordCard />

      <ChangeEmailCard currentEmail={user?.email} />

      <ActiveSessionsCard />

      <Card>
        <CardHeader title="Security Protections Enabled" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>Email Ownership</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">Verified via one-time passcode.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>CSRF &amp; HttpOnly Cookies</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">Protected server-side session storage.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>Security Alert Emails</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">Mandatory on critical security changes.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
