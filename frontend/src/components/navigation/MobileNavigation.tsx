import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ADMIN_ROUTES, AUTH_ROUTES, USER_ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';

export interface PublicNavLink {
  label: string;
  sectionId: string;
  to: string;
}

export interface MobileNavigationProps {
  isOpen: boolean;
  onClose: () => void;
  navLinks: PublicNavLink[];
  onSectionNavigate: (sectionId: string) => void;
}

export function MobileNavigation({
  isOpen,
  onClose,
  navLinks,
  onSectionNavigate,
}: MobileNavigationProps) {
  const { user, isAuthenticated, logout } = useAuth();
  const dashboardRoute =
    user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN'
      ? ADMIN_ROUTES.DASHBOARD
      : USER_ROUTES.DASHBOARD;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      id="mobile-navigation-menu"
      aria-label="Mobile Navigation"
      className="animate-fade-slide-up border-t border-slate-200 bg-white px-4 py-4 shadow-md md:hidden"
    >
      <nav aria-label="Mobile sections" className="flex flex-col gap-1">
        {navLinks.map((link) => (
          <a
            key={link.sectionId}
            href={`/#${link.sectionId}`}
            onClick={(event) => {
              event.preventDefault();
              onClose();
              onSectionNavigate(link.sectionId);
            }}
            className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            {link.label}
          </a>
        ))}
      </nav>

      <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3">
        {isAuthenticated && user?.accountStatus === 'APPROVED' ? (
          <>
            <Link
              to={dashboardRoute}
              onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              Dashboard
            </Link>
            <button
              type="button"
              onClick={() => {
                onClose();
                void logout();
              }}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              Logout
            </button>
          </>
        ) : (
          <>
            <Link
              to={AUTH_ROUTES.LOGIN}
              onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy-900 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              Login
            </Link>
            <Link
              to={AUTH_ROUTES.REGISTER}
              onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              Get Started
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
