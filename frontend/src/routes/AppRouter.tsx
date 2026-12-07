import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../components/auth';
import { ADMIN_ROUTES, AUTH_ROUTES, PUBLIC_ROUTES, USER_ROUTES } from '../constants/routes';
import { AdminShellLayout } from '../layouts/AdminShellLayout';
import { DashboardShellLayout } from '../layouts/DashboardShellLayout';
import { PublicShellLayout } from '../layouts/PublicShellLayout';
import {
  ContactsPage,
  MessagesPage,
  UserAccountPage,
  UserActivityPage,
  UserHelpPage,
  UserNotificationsPage,
  UserOverviewPage,
  UserSecurityPage,
  WhatsAppConnectionPage,
} from '../pages/user';
import {
  AdminApprovalsPage,
  AdminAuditLogsPage,
  AdminDashboardPage,
  AdminLoginPage,
  AdminMessagesPage,
  AdminSettingsPage,
  AdminUserDetailPage,
  AdminUsersPage,
} from '../pages/admin';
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
import { PlannedModulePage } from '../pages/public/PlannedModulePage';
import { PrivacyPage } from '../pages/public/PrivacyPage';
import { TermsPage } from '../pages/public/TermsPage';

const LANDING_SECTION_ROUTES: Array<{ path: string; section: string }> = [
  { path: PUBLIC_ROUTES.FEATURES, section: 'features' },
  { path: PUBLIC_ROUTES.HOW_IT_WORKS, section: 'how-it-works' },
  { path: PUBLIC_ROUTES.PRICING, section: 'pricing' },
  { path: PUBLIC_ROUTES.FAQ, section: 'faq' },
];

export function AppRouter() {
  return (
    <BrowserRouter>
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
          <Route path="schedule" element={<Navigate to={USER_ROUTES.MESSAGES_COMPOSE} replace />} />
          <Route
            path="scheduled"
            element={<Navigate to={USER_ROUTES.MESSAGES_SCHEDULED} replace />}
          />
          <Route path="sent" element={<Navigate to={USER_ROUTES.MESSAGES_SENT} replace />} />
          <Route path="failed" element={<Navigate to={USER_ROUTES.MESSAGES_FAILED} replace />} />
          <Route path="account" element={<UserAccountPage />} />
          <Route path="security" element={<UserSecurityPage />} />
          <Route path="notifications" element={<UserNotificationsPage />} />
          <Route path="help" element={<UserHelpPage />} />
          <Route path="activity" element={<UserActivityPage />} />
          <Route path="settings" element={<Navigate to={USER_ROUTES.ACCOUNT} replace />} />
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
          <Route
            path={ADMIN_ROUTES.ACTIVITY}
            element={<Navigate to={ADMIN_ROUTES.AUDIT_LOGS} replace />}
          />
          <Route path={ADMIN_ROUTES.SETTINGS} element={<AdminSettingsPage />} />
        </Route>

        <Route
          path="*"
          element={
            <PlannedModulePage
              title="Page Not Found"
              promptStage="404"
              description="The requested route does not exist in the planned application map."
            />
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
