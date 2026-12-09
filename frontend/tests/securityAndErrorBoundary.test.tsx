import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import vercelConfig from '../vercel.json';
import { AppErrorBoundary } from '../src/components/common';

function ExplodingComponent(): never {
  throw new Error('Simulated UI Crash');
}

describe('Frontend Security Headers & ErrorBoundary (Phase H)', () => {
  it('renders safe ErrorBoundary fallback with support reference ID instead of crashing', () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <AppErrorBoundary>
        <ExplodingComponent />
      </AppErrorBoundary>,
    );

    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText(/Reference ID: UI-/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reload Page/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Return Home/i })).toHaveAttribute('href', '/');

    consoleErr.mockRestore();
  });

  it('configures hardened CSP and security headers in vercel.json without unsafe-eval while allowing Firebase, Google, Meta, and Render API', () => {
    const rootHeaders = vercelConfig.headers[0]?.headers ?? [];
    const headerMap = new Map(rootHeaders.map((h) => [h.key, h.value]));

    expect(headerMap.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('Permissions-Policy')).toContain('camera=()');

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain('https://whatsapp-scheduling-messages.onrender.com');
    expect(csp).toContain('https://identitytoolkit.googleapis.com');
    expect(csp).toContain('https://accounts.google.com');
    expect(csp).toContain('https://connect.facebook.net');
    expect(csp).toContain('https://graph.facebook.com');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
});
