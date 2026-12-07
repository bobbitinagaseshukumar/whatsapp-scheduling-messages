import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AUTH_ROUTES } from '../../constants/routes';
import { ProductPreview } from './ProductPreview';

export function HeroSection() {
  return (
    <section
      id="home"
      aria-labelledby="hero-heading"
      className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-b from-slate-50/90 via-white to-white"
    >
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-xs font-semibold text-brand-800">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>Official Meta WhatsApp Business Platform</span>
            </div>

            <h1
              id="hero-heading"
              className="mt-5 text-3xl font-bold tracking-tight text-navy-900 sm:text-5xl sm:leading-[1.12]"
            >
              Schedule WhatsApp Messages. <span className="text-brand-600">Stay Connected.</span>{' '}
              Save Time.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Plan your WhatsApp Business messages in advance, organize recipients, and manage
              scheduled communication from one secure dashboard.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link
                to={AUTH_ROUTES.REGISTER}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#features"
                className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 text-base font-semibold text-navy-900 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                Explore Features
              </a>
            </div>

            <p className="mt-5 text-xs leading-relaxed text-slate-500">
              Designed for eligible WhatsApp Business accounts using the official Meta WhatsApp
              Business Platform.
            </p>
          </div>

          <div className="lg:col-span-6 min-w-0">
            <ProductPreview />
          </div>
        </div>
      </div>
    </section>
  );
}
