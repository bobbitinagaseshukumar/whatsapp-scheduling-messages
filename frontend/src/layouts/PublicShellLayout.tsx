import { Outlet } from 'react-router-dom';
import { PublicFooter } from '../components/navigation/PublicFooter';
import { PublicNavbar } from '../components/navigation/PublicNavbar';

export function PublicShellLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-white text-navy-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-navy-900 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>
      <PublicNavbar />
      <main id="main-content" className="flex-1">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}
