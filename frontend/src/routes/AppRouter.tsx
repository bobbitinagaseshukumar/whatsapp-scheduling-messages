import { Suspense, lazy, useLayoutEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ProtectedRoute } from '../components/auth';
import { ADMIN_ROUTES, AUTH_ROUTES, PUBLIC_ROUTES, USER_ROUTES } from '../constants/routes';
import { AdminShellLayout } from '../layouts/AdminShellLayout';
import { DashboardShellLayout } from '../layouts/DashboardShellLayout';
import { PublicShellLayout } from '../layouts/PublicShellLayout';
import {
  AccountPendingPage,
  AccountRejectedPage,
  AccountSuspendedPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from '../pages/auth';
import { AboutPage } from '../pages/public/AboutPage';
import { ContactPage } from '../pages/public/ContactPage';
import { FoundationStatusPage } from '../pages/public/FoundationStatusPage';
import { HomePage } from '../pages/public/HomePage';
import { NotFoundPage } from '../pages/public/NotFoundPage';
import { PrivacyPage } from '../pages/public/PrivacyPage';
import { TermsPage } from '../pages/public/TermsPage';
import { UnauthorizedPage } from '../pages/public/UnauthorizedPage';

const ContactsPage = lazy(() =>
  import('../pages/user/ContactsPage').then((m) => ({ default: m.ContactsPage })),
);
const MessagesPage = lazy(() =>
  import('../pages/user/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);
const UserAccountPage = lazy(() =>
  import('../pages/user/UserAccountPage').then((m) => ({ default: m.UserAccountPage })),
);
const UserCalendarPage = lazy(() =>
  import('../pages/user/UserCalendarPage').then((m) => ({ default: m.UserCalendarPage })),
);
const UserActivityPage = lazy(() =>
  import('../pages/user/UserActivityPage').then((m) => ({ default: m.UserActivityPage })),
);
const UserArchivedPage = lazy(() =>
  import('../pages/user/UserArchivedPage').then((m) => ({ default: m.UserArchivedPage })),
);
const UserHelpPage = lazy(() =>
  import('../pages/user/UserHelpPage').then((m) => ({ default: m.UserHelpPage })),
);
const UserNotificationsPage = lazy(() =>
  import('../pages/user/UserNotificationsPage').then((m) => ({
    default: m.UserNotificationsPage,
  })),
);
const UserOverviewPage = lazy(() =>
  import('../pages/user/UserOverviewPage').then((m) => ({ default: m.UserOverviewPage })),
);
const UserSecurityPage = lazy(() =>
  import('../pages/user/UserSecurityPage').then((m) => ({ default: m.UserSecurityPage })),
);
const UserSettingsPage = lazy(() =>
  import('../pages/user/UserSettingsPage').then((m) => ({ default: m.UserSettingsPage })),
);
const WhatsAppConnectionPage = lazy(() =>
  import('../pages/user/WhatsAppConnectionPage').then((m) => ({
    default: m.WhatsAppConnectionPage,
  })),
);

const AdminApprovalsPage = lazy(() =>
  import('../pages/admin/AdminApprovalsPage').then((m) => ({ default: m.AdminApprovalsPage })),
);
const AdminArchivedPage = lazy(() =>
  import('../pages/admin/AdminArchivedPage').then((m) => ({ default: m.AdminArchivedPage })),
);
const AdminAuditLogsPage = lazy(() =>
  import('../pages/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage })),
);
const AdminDashboardPage = lazy(() =>
  import('../pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const AdminLoginPage = lazy(() =>
  import('../pages/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })),
);
const AdminMessagesPage = lazy(() =>
  import('../pages/admin/AdminMessagesPage').then((m) => ({ default: m.AdminMessagesPage })),
);
const AdminNotificationsPage = lazy(() =>
  import('../pages/admin/AdminNotificationsPage').then((m) => ({
    default: m.AdminNotificationsPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import('../pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })),
);
const AdminUserDetailPage = lazy(() =>
  import('../pages/admin/AdminUserDetailPage').then((m) => ({ default: m.AdminUserDetailPage })),
);
const AdminUsersPage = lazy(() =>
  import('../pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })),
);

const LANDING_SECTION_ROUTES: Array<{ path: string; section: string }> = [
  { path: PUBLIC_ROUTES.FEATURES, section: 'features' },
  { path: PUBLIC_ROUTES.HOW_IT_WORKS, section: 'how-it-works' },
  { path: PUBLIC_ROUTES.PRICING, section: 'pricing' },
  { path: PUBLIC_ROUTES.FAQ, section: 'faq' },
];

const LANDING_SECTION_PATH_SET = new Set(LANDING_SECTION_ROUTES.map((route) => route.path));

function ScrollToTopOnRouteChange() {
  const { pathname, hash } = useLocation();

  useLayoutEffect(() => {
    if (hash || LANDING_SECTION_PATH_SET.has(pathname)) {
      return;
    }

    if (typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        window.scrollTo(0, 0);
      }
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [pathname, hash]);

  return null;
}

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center p-6 text-sm text-slate-500">
      Loading workspace...
    </div>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <ScrollToTopOnRouteChange />
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route element={<PublicShellLayout />}>
            <Route path={PUBLIC_ROUTES.HOME} element={<HomePage />} />
            {LANDING_SECTION_ROUTES.map((route) => (
              <Route
                key={route.path}
                path={route.path}
                element={<HomePage initialSection={route.section} />}
              />
            ))}
            <Route path={PUBLIC_ROUTES.ABOUT} element={<AboutPage />} />
            <Route path={PUBLIC_ROUTES.CONTACT} element={<ContactPage />} />
            <Route path={PUBLIC_ROUTES.PRIVACY} element={<PrivacyPage />} />
            <Route path={PUBLIC_ROUTES.TERMS} element={<TermsPage />} />
            <Route path={PUBLIC_ROUTES.UNAUTHORIZED} element={<UnauthorizedPage />} />
            <Route path="/platform-status" element={<FoundationStatusPage />} />

            {/* Authentication & Account Lifecycle Routes */}
            <Route path={AUTH_ROUTES.REGISTER} element={<RegisterPage />} />
            <Route path={AUTH_ROUTES.VERIFY_EMAIL} element={<VerifyEmailPage />} />
            <Route path={AUTH_ROUTES.LOGIN} element={<LoginPage />} />
            <Route path={AUTH_ROUTES.FORGOT_PASSWORD} element={<ForgotPasswordPage />} />
            <Route path={AUTH_ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />
            <Route path={AUTH_ROUTES.ACCOUNT_PENDING} element={<AccountPendingPage />} />
            <Route path={AUTH_ROUTES.ACCOUNT_REJECTED} element={<AccountRejectedPage />} />
            <Route path={AUTH_ROUTES.ACCOUNT_SUSPENDED} element={<AccountSuspendedPage />} />

            {/* Dedicated Administrator Login */}
            <Route path={ADMIN_ROUTES.LOGIN} element={<AdminLoginPage />} />
          </Route>

          {/* Protected User Dashboard Shell */}
          <Route
            path={USER_ROUTES.DASHBOARD}
            element={
              <ProtectedRoute>
                <DashboardShellLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<UserOverviewPage />} />
            <Route path="overview" element={<UserOverviewPage />} />
            <Route path="whatsapp" element={<WhatsAppConnectionPage />} />
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="messages" element={<MessagesPage initialTab="compose" />} />
            <Route path="messages/compose" element={<MessagesPage initialTab="compose" />} />
            <Route path="messages/scheduled" element={<MessagesPage initialTab="scheduled" />} />
            <Route path="messages/drafts" element={<MessagesPage initialTab="drafts" />} />
            <Route path="messages/sent" element={<MessagesPage initialTab="sent" />} />
            <Route path="messages/failed" element={<MessagesPage initialTab="failed" />} />
            <Route path="messages/history" element={<MessagesPage initialTab="history" />} />
            <Route
              path="schedule"
              element={<Navigate to={USER_ROUTES.MESSAGES_COMPOSE} replace />}
            />
            <Route
              path="scheduled"
              element={<Navigate to={USER_ROUTES.MESSAGES_SCHEDULED} replace />}
            />
            <Route path="sent" element={<Navigate to={USER_ROUTES.MESSAGES_SENT} replace />} />
            <Route path="failed" element={<Navigate to={USER_ROUTES.MESSAGES_FAILED} replace />} />
            <Route path="calendar" element={<UserCalendarPage />} />
            <Route path="groups" element={<Navigate to={USER_ROUTES.CONTACTS} replace />} />
            <Route
              path="templates"
              element={<Navigate to={USER_ROUTES.MESSAGES_COMPOSE} replace />}
            />
            <Route path="account" element={<UserAccountPage />} />
            <Route path="security" element={<UserSecurityPage />} />
            <Route path="notifications" element={<UserNotificationsPage />} />
            <Route path="help" element={<UserHelpPage />} />
            <Route path="activity" element={<UserActivityPage />} />
            <Route path="archived" element={<UserArchivedPage />} />
            <Route path="settings" element={<UserSettingsPage />} />
            <Route path="*" element={<Navigate to={USER_ROUTES.OVERVIEW} replace />} />
          </Route>

          {/* Protected Administrator Portal */}
          <Route
            element={
              <ProtectedRoute
                allowedRoles={['ADMIN', 'SUPER_ADMIN']}
                loginRedirectTo={ADMIN_ROUTES.LOGIN}
              >
                <AdminShellLayout />
              </ProtectedRoute>
            }
          >
            <Route path={ADMIN_ROUTES.DASHBOARD} element={<AdminDashboardPage />} />
            <Route path={ADMIN_ROUTES.APPROVALS} element={<AdminApprovalsPage />} />
            <Route path={ADMIN_ROUTES.USERS} element={<AdminUsersPage />} />
            <Route path={ADMIN_ROUTES.USER_DETAIL_PATTERN} element={<AdminUserDetailPage />} />
            <Route path={ADMIN_ROUTES.AUDIT_LOGS} element={<AdminAuditLogsPage />} />
            <Route path={ADMIN_ROUTES.MESSAGES} element={<AdminMessagesPage />} />
            <Route path={ADMIN_ROUTES.NOTIFICATIONS} element={<AdminNotificationsPage />} />
            <Route path={ADMIN_ROUTES.ARCHIVED} element={<AdminArchivedPage />} />
            <Route
              path={ADMIN_ROUTES.ACTIVITY}
              element={<Navigate to={ADMIN_ROUTES.AUDIT_LOGS} replace />}
            />
            <Route path={ADMIN_ROUTES.SETTINGS} element={<AdminSettingsPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
