import { Activity, Database, Lock, Mail, Server, ShieldCheck, Workflow } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, CardHeader, Skeleton } from '../../components/common';
import { ADMIN_ROUTES, AUTH_ROUTES, USER_ROUTES } from '../../constants/routes';
import { applyRuntimeFirebaseConfig } from '../../config/env';
import { useApiHealth } from '../../hooks/useApiHealth';
import { firebaseClient } from '../../integrations/firebaseClient';

export function FoundationStatusPage() {
  const { data: health, isLoading, isError } = useApiHealth();
  if (health?.authConfig?.firebaseWebConfig && !firebaseClient.isConfigured()) {
    applyRuntimeFirebaseConfig(health.authConfig.firebaseWebConfig);
  }
  const isFrontendFirebaseConfigured = firebaseClient.isConfigured();

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="animate-fade-slide-up space-y-8">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="success">Platform Architecture &amp; Health</Badge>
            <Badge tone="neutral">Live Service Status</Badge>
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
            WhatsApp Scheduler Platform Foundation
          </h1>
          <p className="mt-3 max-w-3xl text-base text-slate-600">
            Real-time health and configuration overview for the React + Vite + TypeScript frontend,
            Express + TypeScript backend API, Supabase PostgreSQL database, Firebase Authentication,
            Brevo email delivery, and Official Meta WhatsApp Cloud API integration.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to={AUTH_ROUTES.REGISTER}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-700"
            >
              Create Account
            </Link>
            <Link
              to={USER_ROUTES.DASHBOARD}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50"
            >
              User Dashboard
            </Link>
            <Link
              to={ADMIN_ROUTES.DASHBOARD}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50"
            >
              Admin Portal
            </Link>
          </div>
        </section>

        <section className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader
              title="Backend API Health & Integration Status"
              description="Live status from GET /api/v1/health without exposing credentials"
              actions={<Activity className="h-5 w-5 text-brand-600" />}
            />
            {isLoading && (
              <div className="space-y-2.5">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-5/6" />
                <Skeleton className="h-8 w-2/3" />
              </div>
            )}
            {isError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Backend API is not currently reachable at the configured API base URL. Start the
                backend server (`npm run dev:backend`) to inspect live readiness.
              </div>
            )}
            {health && (
              <dl className="divide-y divide-slate-100 text-sm">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="flex items-center gap-2 text-slate-600">
                    <Server className="h-4 w-4" /> API Service
                  </dt>
                  <dd>
                    <Badge tone="success">{health.status.toUpperCase()}</Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="flex items-center gap-2 text-slate-600">
                    <Database className="h-4 w-4" /> Supabase / PostgreSQL
                  </dt>
                  <dd>
                    <Badge
                      tone={health.integrations.supabase === 'configured' ? 'success' : 'warning'}
                    >
                      {health.integrations.supabase}
                    </Badge>
                  </dd>
                </div>
                {health.integrations.firebase && (
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="flex items-center gap-2 text-slate-600">
                      <Lock className="h-4 w-4" /> Firebase Authentication
                    </dt>
                    <dd>
                      <Badge
                        tone={health.integrations.firebase === 'configured' ? 'success' : 'warning'}
                      >
                        {health.integrations.firebase}
                      </Badge>
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between py-2.5">
                  <dt className="flex items-center gap-2 text-slate-600">
                    <Mail className="h-4 w-4" /> Brevo Email
                  </dt>
                  <dd>
                    <Badge
                      tone={health.integrations.brevo === 'configured' ? 'success' : 'warning'}
                    >
                      {health.integrations.brevo}
                    </Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="flex items-center gap-2 text-slate-600">
                    <ShieldCheck className="h-4 w-4" /> Meta WhatsApp Cloud API
                  </dt>
                  <dd>
                    <Badge
                      tone={
                        health.integrations.metaWhatsapp === 'configured' ? 'success' : 'warning'
                      }
                    >
                      {health.integrations.metaWhatsapp}
                    </Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="flex items-center gap-2 text-slate-600">
                    <Workflow className="h-4 w-4" /> n8n Dispatcher
                  </dt>
                  <dd>
                    <Badge tone={health.integrations.n8n === 'configured' ? 'success' : 'warning'}>
                      {health.integrations.n8n}
                    </Badge>
                  </dd>
                </div>
              </dl>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Architectural Guardrails"
              description="Enforced across Prompts 01–10"
              actions={<Lock className="h-5 w-5 text-navy-800" />}
            />
            <ul className="space-y-3 text-sm text-slate-600">
              <li className="rounded-lg bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-navy-900">
                    Frontend Firebase Authentication (Browser SDK)
                  </span>
                  <Badge tone={isFrontendFirebaseConfigured ? 'success' : 'warning'}>
                    {isFrontendFirebaseConfigured ? 'configured' : 'not_configured'}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {isFrontendFirebaseConfigured
                    ? 'Firebase Web SDK client configuration is active for browser and Google authentication.'
                    : 'Firebase Web configuration is not present yet; browser auth falls back to backend endpoints.'}
                </p>
              </li>
              <li className="rounded-lg bg-slate-50 p-3">
                <span className="font-semibold text-navy-900">Strict Multi-Tenant Isolation:</span>{' '}
                Every private contact, WhatsApp connection, and scheduled job is owned by a single
                authenticated user and enforced server-side plus via Supabase RLS.
              </li>
              <li className="rounded-lg bg-slate-50 p-3">
                <span className="font-semibold text-navy-900">Official Meta Platform Only:</span>{' '}
                Supported WhatsApp Business authorization and Cloud API templates; zero personal
                WhatsApp Web automation or simulated deliveries.
              </li>
              <li className="rounded-lg bg-slate-50 p-3">
                <span className="font-semibold text-navy-900">Admin Approval Gate:</span> Email
                verification precedes mandatory administrator approval before scheduling access is
                granted.
              </li>
            </ul>
          </Card>
        </section>
      </div>
    </div>
  );
}
