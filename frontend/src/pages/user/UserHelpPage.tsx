import { ArrowRight, CheckCircle2, HelpCircle, Lock, Mail, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, CardHeader } from '../../components/common';
import { PUBLIC_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useUserOverview } from '../../hooks/useUserDashboard';

export function UserHelpPage() {
  const { data: overview } = useUserOverview();
  const supportEmail = overview?.supportContactEmail ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader
          title="Help, Approval Guide & WhatsApp Onboarding Readiness"
          description="Guidance for managing your workspace account and preparing for official Meta WhatsApp Business Platform connectivity."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-navy-900">Your Account Status</h4>
              <Badge tone="success">{overview?.profile.accountStatus ?? 'APPROVED'}</Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Your email has been verified and an administrator has approved your workspace access.
              You can manage your profile, timezone, active sessions, password, and notification
              preferences at any time.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-navy-900">WhatsApp Business Integration</h4>
              <Badge
                tone={
                  overview?.workspaceMetrics.whatsappConnectionStatus === 'CONNECTED'
                    ? 'success'
                    : 'warning'
                }
              >
                {overview?.workspaceMetrics.whatsappConnectionStatus === 'CONNECTED'
                  ? 'Connected'
                  : 'Not Connected'}
              </Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Official Meta Embedded Signup and WhatsApp Business messaging are available directly
              from{' '}
              <Link
                to={USER_ROUTES.WHATSAPP}
                className="font-semibold text-brand-700 hover:underline"
              >
                WhatsApp Connection
              </Link>
              . Ensure you have an active Meta Business portfolio and an eligible dedicated phone
              number.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Preparing an Eligible WhatsApp Business Account"
          description="Review these official Meta prerequisites before WhatsApp onboarding becomes active."
        />
        <ul className="space-y-3 text-sm text-slate-700">
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <span>
              <strong>Verified Meta Business Manager:</strong> Ensure you have admin permissions on
              your organization&apos;s Meta Business portfolio.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <span>
              <strong>Dedicated Phone Number:</strong> Prepare a valid phone number capable of
              receiving SMS or voice verification codes from Meta.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <span>
              <strong>Accurate Workspace Timezone:</strong> Verify your scheduling timezone in{' '}
              <Link
                to={USER_ROUTES.ACCOUNT}
                className="font-semibold text-brand-700 hover:underline"
              >
                Account Settings
              </Link>{' '}
              so future scheduled broadcasts run at the exact expected local time.
            </span>
          </li>
        </ul>
      </Card>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Card>
          <CardHeader title="Security & Session Troubleshooting" />
          <ul className="space-y-2.5 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Unrecognized session:</strong> Visit{' '}
                <Link
                  to={USER_ROUTES.SECURITY}
                  className="font-semibold text-brand-700 hover:underline"
                >
                  Security &amp; Sessions
                </Link>{' '}
                to revoke unfamiliar sessions or change your password.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Password policy:</strong> Password changes invalidate all other active
                sessions automatically and notify your email.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Public documentation:</strong> Review the{' '}
                <Link
                  to={PUBLIC_ROUTES.FAQ}
                  className="font-semibold text-brand-700 hover:underline"
                >
                  FAQ
                </Link>{' '}
                or{' '}
                <Link
                  to={PUBLIC_ROUTES.HOW_IT_WORKS}
                  className="font-semibold text-brand-700 hover:underline"
                >
                  How It Works
                </Link>{' '}
                pages for platform overview details.
              </span>
            </li>
          </ul>
        </Card>

        <Card>
          <CardHeader title="Support Contact" />
          <div className="space-y-3 text-sm text-slate-700">
            {supportEmail ? (
              <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
                <p className="text-xs font-medium text-brand-800">Configured Support Channel</p>
                <a
                  href={`mailto:${supportEmail}`}
                  className="mt-1 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
                >
                  <Mail className="h-4 w-4" />
                  <span>{supportEmail}</span>
                </a>
                <p className="mt-2 text-xs text-brand-800/80">
                  Include your registered account email when contacting platform support. Never
                  share your password or recovery codes.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-navy-900">
                  Support email channel not configured yet
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  The platform operator has not configured a direct support email address yet. You
                  can continue managing account security and reviewing status changes in your{' '}
                  <Link
                    to={USER_ROUTES.ACTIVITY}
                    className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
                  >
                    Activity Log <ArrowRight className="h-3 w-3" />
                  </Link>
                  .
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
