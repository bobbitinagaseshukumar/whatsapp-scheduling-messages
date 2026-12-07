import { Menu, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ADMIN_ROUTES, AUTH_ROUTES, PUBLIC_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { BrandLogo } from './BrandLogo';
import { MobileNavigation, type PublicNavLink } from './MobileNavigation';

const PUBLIC_NAV_LINKS: PublicNavLink[] = [
  { label: 'Home', sectionId: 'home', to: PUBLIC_ROUTES.HOME },
  { label: 'Features', sectionId: 'features', to: PUBLIC_ROUTES.FEATURES },
  { label: 'How It Works', sectionId: 'how-it-works', to: PUBLIC_ROUTES.HOW_IT_WORKS },
  { label: 'Pricing', sectionId: 'pricing', to: PUBLIC_ROUTES.PRICING },
  { label: 'FAQ', sectionId: 'faq', to: PUBLIC_ROUTES.FAQ },
];

const LANDING_PATHS = new Set<string>([
  PUBLIC_ROUTES.HOME,
  PUBLIC_ROUTES.FEATURES,
  PUBLIC_ROUTES.HOW_IT_WORKS,
  PUBLIC_ROUTES.PRICING,
  PUBLIC_ROUTES.FAQ,
]);

export function PublicNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();

  const dashboardRoute =
    user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN'
      ? ADMIN_ROUTES.DASHBOARD
      : USER_ROUTES.DASHBOARD;

  const handleSectionNavigate = useCallback(
    (sectionId: string) => {
      if (LANDING_PATHS.has(location.pathname)) {
        if (sectionId === 'home') {
          if (typeof window.scrollTo === 'function') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
          navigate(PUBLIC_ROUTES.HOME, { replace: true });
          return;
        }
        const element = document.getElementById(sectionId);
        if (element) {
          if (typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
      }

      navigate(sectionId === 'home' ? PUBLIC_ROUTES.HOME : `/#${sectionId}`);
    },
    [location.pathname, navigate],
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <BrandLogo />

        <nav aria-label="Primary Navigation" className="hidden items-center gap-7 md:flex">
          {PUBLIC_NAV_LINKS.map((link) => (
            <a
              key={link.sectionId}
              href={link.sectionId === 'home' ? '/' : `/#${link.sectionId}`}
              onClick={(event) => {
                event.preventDefault();
                handleSectionNavigate(link.sectionId);
              }}
              className="text-sm font-medium text-slate-600 transition-colors hover:text-navy-900 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {isAuthenticated && user?.accountStatus === 'APPROVED' ? (
            <>
              <Link
                to={dashboardRoute}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                Dashboard
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 px-3.5 text-sm font-medium text-navy-800 transition-colors hover:bg-slate-100 cursor-pointer"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to={AUTH_ROUTES.LOGIN}
                className="inline-flex h-9 items-center justify-center rounded-lg px-3.5 text-sm font-medium text-navy-800 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                Login
              </Link>
              <Link
                to={AUTH_ROUTES.REGISTER}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                Get Started
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation-menu"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 md:hidden cursor-pointer"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <MobileNavigation
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        navLinks={PUBLIC_NAV_LINKS}
        onSectionNavigate={handleSectionNavigate}
      />
    </header>
  );
}
