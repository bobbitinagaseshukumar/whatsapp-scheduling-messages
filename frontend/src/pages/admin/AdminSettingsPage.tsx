import { Server, ShieldCheck } from 'lucide-react';
import { ActiveSessionsCard, ChangeEmailCard, ChangePasswordCard } from '../../components/account';
import { Badge, Card, CardHeader, Skeleton } from '../../components/common';
import { useApiHealth } from '../../hooks/useApiHealth';
import { useAuth } from '../../hooks/useAuth';
import { usePageMeta } from '../../hooks/usePageMeta';

export function AdminSettingsPage() {
  usePageMeta({
    title: 'Platform Settings — Admin Portal',
    description: 'Administrator credentials, OTP security, and readiness overview.',
  });

  const { user } = useAuth();
  const { data: health, isLoading } = useApiHealth();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader
          title="Administrator Session & Governance"
          description="Current authenticated administrator context and provisioning policy"
          actions={<ShieldCheck className="h-5 w-5 text-brand-600" />}
        />
        <dl className="divide-y divide-slate-100 text-sm">
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Signed-in Administrator</dt>
            <dd className="font-semibold text-navy-900">{user?.fullName}</dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Login Email</dt>
            <dd className="font-medium text-navy-900">{user?.email}</dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Role</dt>
            <dd>
              <Badge tone="info">{user?.role}</Badge>
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Initial SUPER_ADMIN Provisioning</dt>
            <dd className="font-mono text-xs text-slate-700">
              npm --workspace=backend run bootstrap:admin
            </dd>
          </div>
        </dl>
      </Card>

      <ChangeEmailCard
        currentEmail={user?.email}
        title="Change Administrator Email"
        description="Confirm your current password and verify a 6-digit OTP sent to your new email address."
      />

      <ChangePasswordCard
        title="Change Administrator Password"
        description="Verify your current password and confirm a 6-digit email OTP before updating your password."
      />

      <ActiveSessionsCard />

      <Card>
        <CardHeader
          title="Backend Integration Configuration Readiness"
          description="Read-only environment flags from GET /api/v1/health (credentials never exposed)"
          actions={<Server className="h-5 w-5 text-navy-800" />}
        />
        {isLoading && <Skeleton className="h-32 w-full" />}
        {health && (
          <dl className="divide-y divide-slate-100 text-sm">
            {Object.entries(health.integrations).map(([key, state]) => (
              <div key={key} className="flex items-center justify-between py-2.5">
                <dt className="capitalize text-slate-600">{key}</dt>
                <dd>
                  <Badge tone={state === 'configured' ? 'success' : 'warning'}>{state}</Badge>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Card>
    </div>
  );
}
