import {
  Activity,
  Bell,
  CalendarDays,
  ChevronRight,
  HelpCircle,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquarePlus,
  Settings,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Badge, Dropdown } from '../components/common';
import { BrandLogo } from '../components/navigation/BrandLogo';
import { AUTH_ROUTES, USER_ROUTES } from '../constants/routes';
import { useAuth } from '../hooks/useAuth';
import { cn } from '../utils/cn';

interface NavLinkItem {
  label: string;
  to: string;
  icon: ReactNode;
  match: (pathname: string) => boolean;
}

interface UpcomingFeatureItem {
  label: string;
  icon: ReactNode;
}

const WORKSPACE_NAV_ITEMS: NavLinkItem[] = [
  {
    label: 'Overview',
    to: USER_ROUTES.OVERVIEW,
    icon: <LayoutDashboard className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.DASHBOARD || pathname === USER_ROUTES.OVERVIEW,
  },
  {
    label: 'WhatsApp Connection',
    to: USER_ROUTES.WHATSAPP,
    icon: <Smartphone className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.WHATSAPP,
  },
  {
    label: 'Contacts',
    to: USER_ROUTES.CONTACTS,
    icon: <Users className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.CONTACTS,
  },
  {
    label: 'Messages',
    to: USER_ROUTES.MESSAGES,
    icon: <MessageSquarePlus className="h-4 w-4" />,
    match: (pathname) => pathname.startsWith(USER_ROUTES.MESSAGES),
  },
  {
    label: 'Activity Log',
    to: USER_ROUTES.ACTIVITY,
    icon: <Activity className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.ACTIVITY,
  },
];

const ACCOUNT_NAV_ITEMS: NavLinkItem[] = [
  {
    label: 'Account Settings',
    to: USER_ROUTES.ACCOUNT,
    icon: <Settings className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.ACCOUNT || pathname === USER_ROUTES.SETTINGS,
  },
  {
    label: 'Security',
    to: USER_ROUTES.SECURITY,
    icon: <ShieldCheck className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.SECURITY,
  },
  {
    label: 'Notifications',
    to: USER_ROUTES.NOTIFICATIONS,
    icon: <Bell className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.NOTIFICATIONS,
  },
  {
    label: 'Help & Support',
    to: USER_ROUTES.HELP,
    icon: <HelpCircle className="h-4 w-4" />,
    match: (pathname) => pathname === USER_ROUTES.HELP,
  },
];

const UPCOMING_MODULE_ITEMS: UpcomingFeatureItem[] = [
  {
    label: 'Calendar',
    icon: <CalendarDays className="h-4 w-4" />,
  },
];

function getUserPageHeaderMeta(pathname: string): { title: string; crumbs: string[] } {
  if (pathname === USER_ROUTES.DASHBOARD || pathname === USER_ROUTES.OVERVIEW) {
    return { title: 'User Dashboard Overview', crumbs: ['Dashboard', 'Overview'] };
  }
  if (pathname === USER_ROUTES.WHATSAPP) {
    return { title: 'WhatsApp Business Connection', crumbs: ['Dashboard', 'WhatsApp Connection'] };
  }
  if (pathname === USER_ROUTES.CONTACTS) {
    return { title: 'Contacts & Messaging Consent', crumbs: ['Dashboard', 'Contacts'] };
  }
  if (pathname.startsWith(USER_ROUTES.MESSAGES)) {
    return { title: 'Messages & Scheduling', crumbs: ['Dashboard', 'Messages'] };
  }
  if (pathname === USER_ROUTES.ACCOUNT || pathname === USER_ROUTES.SETTINGS) {
    return { title: 'Account Settings', crumbs: ['Dashboard', 'Account Settings'] };
  }
  if (pathname === USER_ROUTES.SECURITY) {
    return { title: 'Security & Active Sessions', crumbs: ['Dashboard', 'Security'] };
  }
  if (pathname === USER_ROUTES.NOTIFICATIONS) {
    return { title: 'Notification Preferences', crumbs: ['Dashboard', 'Notifications'] };
  }
  if (pathname === USER_ROUTES.ACTIVITY) {
    return { title: 'Account Activity Log', crumbs: ['Dashboard', 'Activity Log'] };
  }
  if (pathname === USER_ROUTES.HELP) {
    return { title: 'Help & Support', crumbs: ['Dashboard', 'Help & Support'] };
  }
  return { title: 'User Dashboard Overview', crumbs: ['Dashboard'] };
}

function SidebarNavContent({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  const renderSectionLinks = (items: NavLinkItem[]) =>
    items.map((item) => {
      const active = item.match(pathname);
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
            active
              ? 'bg-brand-50 text-brand-700'
              : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900',
          )}
        >
          {item.icon}
          <span>{item.label}</span>
        </Link>
      );
    });

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Workspace
        </p>
        <div className="space-y-1">{renderSectionLinks(WORKSPACE_NAV_ITEMS)}</div>
      </div>

      <div>
        <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Account &amp; Security
        </p>
        <div className="space-y-1">{renderSectionLinks(ACCOUNT_NAV_ITEMS)}</div>
      </div>

      <div>
        <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          WhatsApp Modules
        </p>
        <div className="space-y-1">
          {UPCOMING_MODULE_ITEMS.map((item) => (
            <div
              key={item.label}
              aria-disabled="true"
              title="Available in upcoming WhatsApp onboarding release"
              className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-400 select-none"
            >
              <span className="flex items-center gap-3 truncate">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                <Lock className="h-2.5 w-2.5" />
                Soon
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DashboardShellLayout() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const headerMeta = getUserPageHeaderMeta(location.pathname);

  const handleLogout = async () => {
    await logout();
    navigate(AUTH_ROUTES.LOGIN, { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-navy-900">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:flex lg:flex-col">
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <BrandLogo to={USER_ROUTES.OVERVIEW} />
        </div>

        <nav aria-label="User dashboard navigation" className="flex-1 overflow-y-auto px-3 py-5">
          <SidebarNavContent pathname={location.pathname} />
        </nav>

        <div className="border-t border-slate-200 p-3">
          <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2">
            <p className="truncate text-xs font-semibold text-navy-900">
              {user?.fullName || 'Approved User'}
            </p>
            <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
          </div>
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
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <BrandLogo to={USER_ROUTES.OVERVIEW} />
              <button
                type="button"
                aria-label="Close dashboard navigation"
                onClick={() => setMobileSidebarOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav
              aria-label="Mobile dashboard navigation"
              className="flex-1 overflow-y-auto px-3 py-5"
            >
              <SidebarNavContent
                pathname={location.pathname}
                onNavigate={() => setMobileSidebarOpen(false)}
              />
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

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open dashboard navigation"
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
            <Badge tone="success" className="hidden sm:inline-flex">
              Approved Account
            </Badge>
            <Dropdown
              triggerLabel={user?.fullName || 'Account'}
              items={[
                {
                  id: 'account-settings',
                  label: 'Account Settings',
                  icon: <Settings className="h-4 w-4" />,
                  onSelect: () => navigate(USER_ROUTES.ACCOUNT),
                },
                {
                  id: 'security',
                  label: 'Security & Sessions',
                  icon: <ShieldCheck className="h-4 w-4" />,
                  onSelect: () => navigate(USER_ROUTES.SECURITY),
                },
                {
                  id: 'notifications',
                  label: 'Notifications',
                  icon: <Bell className="h-4 w-4" />,
                  onSelect: () => navigate(USER_ROUTES.NOTIFICATIONS),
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

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
