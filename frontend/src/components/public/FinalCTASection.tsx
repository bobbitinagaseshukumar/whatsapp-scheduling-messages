import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AUTH_ROUTES } from '../../constants/routes';

export function FinalCTASection() {
  return (
    <section aria-labelledby="final-cta-heading" className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 via-white to-slate-50 px-6 py-12 text-center shadow-xs sm:px-12 sm:py-16">
          <h2
            id="final-cta-heading"
            className="text-2xl font-bold tracking-tight text-navy-900 sm:text-4xl"
          >
            Make Your WhatsApp Communication Smarter.
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base text-slate-600">
            Plan your business communication ahead of time and manage scheduled messages from one
            organized workspace.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Link
              to={AUTH_ROUTES.REGISTER}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
            >
              <span>Create Your Account</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to={AUTH_ROUTES.LOGIN}
              className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 text-base font-semibold text-navy-900 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
            >
              Existing User Login
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
