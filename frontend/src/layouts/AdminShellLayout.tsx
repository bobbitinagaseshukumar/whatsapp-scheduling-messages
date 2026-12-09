import {
  Archive,
  Ban,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Settings,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Badge, Dropdown } from '../components/common';
import { BrandLogo } from '../components/navigation/BrandLogo';
import { ADMIN_ROUTES } from '../constants/routes';
import { useAdminDashboardStats } from '../hooks/useAdmin';
import { useAuth } from '../hooks/useAuth';
import { cn } from '../utils/cn';

interface AdminNavItem {
  label: string;
  to: string;
  icon: ReactNode;
  match: (pathname: string, search: string) => boolean;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    label: 'Dashboard',
    to: ADMIN_ROUTES.DASHBOARD,
    icon: <LayoutDashboard className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.DASHBOARD,
  },
  {
    label: 'Pending Approvals',
    to: ADMIN_ROUTES.APPROVALS,
    icon: <Clock className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.APPROVALS,
  },
  {
    label: 'All Users',
    to: ADMIN_ROUTES.USERS,
    icon: <Users className="h-4 w-4" />,
    match: (path, search) =>
      path === ADMIN_ROUTES.USERS && !new URLSearchParams(search).get('status'),
  },
  {
    label: 'Approved Users',
    to: `${ADMIN_ROUTES.USERS}?status=APPROVED`,
    icon: <CheckCircle2 className="h-4 w-4" />,
    match: (path, search) =>
      path === ADMIN_ROUTES.USERS && new URLSearchParams(search).get('status') === 'APPROVED',
  },
  {
    label: 'Rejected Users',
    to: `${ADMIN_ROUTES.USERS}?status=REJECTED`,
    icon: <XCircle className="h-4 w-4" />,
    match: (path, search) =>
      path === ADMIN_ROUTES.USERS && new URLSearchParams(search).get('status') === 'REJECTED',
  },
  {
    label: 'Suspended Users',
    to: `${ADMIN_ROUTES.USERS}?status=SUSPENDED`,
    icon: <Ban className="h-4 w-4" />,
    match: (path, search) =>
      path === ADMIN_ROUTES.USERS && new URLSearchParams(search).get('status') === 'SUSPENDED',
  },
  {
    label: 'Unverified Users',
    to: `${ADMIN_ROUTES.USERS}?status=EMAIL_VERIFICATION_PENDING`,
    icon: <Clock className="h-4 w-4" />,
    match: (path, search) =>
      path === ADMIN_ROUTES.USERS &&
      new URLSearchParams(search).get('status') === 'EMAIL_VERIFICATION_PENDING',
  },
  {
    label: 'Audit Logs',
    to: ADMIN_ROUTES.AUDIT_LOGS,
    icon: <FileSearch className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.AUDIT_LOGS || path === ADMIN_ROUTES.ACTIVITY,
  },
  {
    label: 'Scheduled Messages',
    to: ADMIN_ROUTES.MESSAGES,
    icon: <MessageSquareText className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.MESSAGES,
  },
  {
    label: 'Notifications',
    to: ADMIN_ROUTES.NOTIFICATIONS,
    icon: <Bell className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.NOTIFICATIONS,
  },
  {
    label: 'Archived Records',
    to: ADMIN_ROUTES.ARCHIVED,
    icon: <Archive className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.ARCHIVED,
  },
  {
    label: 'Settings',
    to: ADMIN_ROUTES.SETTINGS,
    icon: <Settings className="h-4 w-4" />,
    match: (path) => path === ADMIN_ROUTES.SETTINGS,
  },
];

function getPageHeaderMeta(pathname: string, search: string): { title: string; crumbs: string[] } {
  if (pathname === ADMIN_ROUTES.DASHBOARD) {
    return { title: 'Administrator Dashboard', crumbs: ['Admin', 'Dashboard'] };
  }
  if (pathname === ADMIN_ROUTES.APPROVALS) {
    return { title: 'Pending Approvals', crumbs: ['Admin', 'Pending Approvals'] };
  }
  if (pathname.startsWith('/admin/users/')) {
    return { title: 'User Account Details', crumbs: ['Admin', 'Users', 'Details'] };
  }
  if (pathname === ADMIN_ROUTES.USERS) {
    const status = new URLSearchParams(search).get('status');
    const label = status ? `Users (${status.replaceAll('_', ' ')})` : 'All Users';
    return { title: label, crumbs: ['Admin', label] };
  }
  if (pathname === ADMIN_ROUTES.AUDIT_LOGS || pathname === ADMIN_ROUTES.ACTIVITY) {
    return { title: 'Audit Logs', crumbs: ['Admin', 'Audit Logs'] };
  }
  if (pathname === ADMIN_ROUTES.MESSAGES) {
    return { title: 'Scheduled Messages', crumbs: ['Admin', 'Scheduled Messages'] };
  }
  if (pathname === ADMIN_ROUTES.NOTIFICATIONS) {
    return { title: 'Notification Delivery History', crumbs: ['Admin', 'Notifications'] };
  }
  if (pathname === ADMIN_ROUTES.ARCHIVED) {
    return { title: 'Archived Records & Restore', crumbs: ['Admin', 'Archived Records'] };
  }
  if (pathname === ADMIN_ROUTES.SETTINGS) {
    return { title: 'Platform Settings', crumbs: ['Admin', 'Settings'] };
  }
  return { title: 'Admin Portal', crumbs: ['Admin'] };
}

export function AdminShellLayout() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { data: stats } = useAdminDashboardStats();

  const headerMeta = getPageHeaderMeta(location.pathname, location.search);

  const handleLogout = async () => {
    await logout();
    navigate(ADMIN_ROUTES.LOGIN, { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-navy-900">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:flex lg:flex-col">
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <BrandLogo to={ADMIN_ROUTES.DASHBOARD} />
          <Badge tone="info">Admin</Badge>
        </div>

        <nav
          aria-label="Administrator navigation"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        >
          {ADMIN_NAV_ITEMS.map((item) => {
            const active = item.match(location.pathname, location.search);
            return (
              <Link
                key={item.label}
                to={item.to}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900',
                )}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.to === ADMIN_ROUTES.APPROVALS && stats && stats.pendingApproval > 0 && (
                  <Badge tone="warning">{stats.pendingApproval}</Badge>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileSidebarOpen(false)}
            className="fixed inset-0 bg-navy-900/40"
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <BrandLogo to={ADMIN_ROUTES.DASHBOARD} />
              <button
                type="button"
                aria-label="Close admin sidebar"
                onClick={() => setMobileSidebarOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav
              aria-label="Mobile admin navigation"
              className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
            >
              {ADMIN_NAV_ITEMS.map((item) => {
                const active = item.match(location.pathname, location.search);
                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    onClick={() => setMobileSidebarOpen(false)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium',
                      active ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100',
                    )}
                  >
                    <span className="flex items-center gap-3">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-3">
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  void handleLogout();
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open admin sidebar"
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <nav
                aria-label="Breadcrumb"
                className="hidden items-center gap-1 text-xs text-slate-500 sm:flex"
              >
                {headerMeta.crumbs.map((crumb, idx) => (
                  <span key={crumb} className="inline-flex items-center gap-1">
                    {idx > 0 && <ChevronRight className="h-3 w-3" />}
                    <span>{crumb}</span>
                  </span>
                ))}
              </nav>
              <h1 className="truncate text-base font-semibold text-navy-900">{headerMeta.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to={ADMIN_ROUTES.APPROVALS}
              aria-label="Pending approvals notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-navy-900"
            >
              <Bell className="h-4 w-4" />
              {stats && stats.pendingApproval > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                  {stats.pendingApproval}
                </span>
              )}
            </Link>

            <Dropdown
              triggerLabel={user?.fullName || 'Administrator'}
              items={[
                {
                  id: 'security-settings',
                  label: 'Email & Password Security',
                  icon: <Settings className="h-4 w-4" />,
                  onSelect: () => navigate(ADMIN_ROUTES.SETTINGS),
                },
                {
                  id: 'role-info',
                  label: `Role: ${user?.role ?? 'ADMIN'}`,
                  onSelect: () => navigate(ADMIN_ROUTES.SETTINGS),
                },
                {
                  id: 'logout',
                  label: 'Logout',
                  icon: <LogOut className="h-4 w-4" />,
                  danger: true,
                  onSelect: () => void handleLogout(),
                },
              ]}
            />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
