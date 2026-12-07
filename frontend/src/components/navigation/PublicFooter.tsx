import { Link } from 'react-router-dom';
import { AUTH_ROUTES, PUBLIC_ROUTES } from '../../constants/routes';
import { BrandLogo } from './BrandLogo';

export function PublicFooter() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-slate-200 bg-slate-50 text-slate-600">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <BrandLogo />
            <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-600">
              A multi-user WhatsApp Business message scheduling platform built for organized,
              consent-based communication using the official Meta WhatsApp Business Platform.
            </p>
            <p className="mt-3 max-w-md text-xs text-slate-500">
              Ordinary personal WhatsApp accounts are not supported. Message delivery depends on
              official Meta eligibility, template approval, and recipient opt-in compliance.
            </p>
          </div>

          <div>
            <h2 className="text-xs font-semibold tracking-wider text-navy-900 uppercase">
              Platform
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link
                  to={PUBLIC_ROUTES.HOME}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Home
                </Link>
              </li>
              <li>
                <Link
                  to={{ pathname: PUBLIC_ROUTES.HOME, hash: '#features' }}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Features
                </Link>
              </li>
              <li>
                <Link
                  to={{ pathname: PUBLIC_ROUTES.HOME, hash: '#how-it-works' }}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  How It Works
                </Link>
              </li>
              <li>
                <Link
                  to={{ pathname: PUBLIC_ROUTES.HOME, hash: '#pricing' }}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Pricing
                </Link>
              </li>
              <li>
                <Link
                  to={{ pathname: PUBLIC_ROUTES.HOME, hash: '#faq' }}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-semibold tracking-wider text-navy-900 uppercase">
              Account &amp; Legal
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link
                  to={AUTH_ROUTES.LOGIN}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Login
                </Link>
              </li>
              <li>
                <Link
                  to={AUTH_ROUTES.REGISTER}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Register
                </Link>
              </li>
              <li>
                <Link
                  to={PUBLIC_ROUTES.ABOUT}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  About
                </Link>
              </li>
              <li>
                <Link
                  to={PUBLIC_ROUTES.CONTACT}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Contact
                </Link>
              </li>
              <li>
                <Link
                  to={PUBLIC_ROUTES.PRIVACY}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to={PUBLIC_ROUTES.TERMS}
                  className="transition-colors hover:text-navy-900 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                >
                  Terms of Service
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-slate-200 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>&copy; {currentYear} WhatsApp Scheduler. All rights reserved.</p>
          <p>Built for Official Meta WhatsApp Business Cloud API Workflows</p>
        </div>
      </div>
    </footer>
  );
}
