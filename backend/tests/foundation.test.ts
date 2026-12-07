import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { getIntegrationReadiness, parseEnv } from '../src/config/env';
import { canTransitionJobStatus } from '../src/jobs/jobContracts';
import {
  requireApprovedAccount,
  requireAuth,
  requireRoles,
} from '../src/middleware/authMiddleware';
import { validateRequest } from '../src/middleware/validateRequest';
import { ACCOUNT_STATUSES, canAccessSchedulingFeatures } from '../src/types/accountStatus';
import { USER_ROLES, isAdminRole } from '../src/types/roles';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../src/utils/appError';

describe('Environment parsing & integration readiness', () => {
  it('parses minimal defaults safely without throwing on unconfigured external providers', () => {
    const parsed = parseEnv({});
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.PORT).toBe(4000);
    expect(parsed.API_PREFIX).toBe('/api/v1');

    const readiness = getIntegrationReadiness(parsed);
    expect(readiness.supabase).toBe('not_configured');
    expect(readiness.firebase).toBe('not_configured');
    expect(readiness.metaWhatsapp).toBe('not_configured');
    expect(readiness.brevo).toBe('not_configured');
    expect(readiness.n8n).toBe('not_configured');
  });

  it('rejects partial Firebase Admin credentials cleanly while reporting configured when complete', () => {
    expect(() => parseEnv({ FIREBASE_PROJECT_ID: 'demo-proj' })).toThrow(
      /FIREBASE_CLIENT_EMAIL|FIREBASE_PRIVATE_KEY/,
    );

    const configured = parseEnv({
      FIREBASE_PROJECT_ID: 'demo-proj',
      FIREBASE_CLIENT_EMAIL: 'firebase-admin@demo-proj.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----',
    });
    expect(getIntegrationReadiness(configured).firebase).toBe('configured');

    const configuredFromJson = parseEnv({
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: 'demo-json-proj',
        client_email: 'firebase-admin@demo-json-proj.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
      }),
    });
    expect(getIntegrationReadiness(configuredFromJson).firebase).toBe('configured');

    const normalizedOrigins = parseEnv({
      FRONTEND_URL: 'https://app.example.com/, https://preview.example.com/',
    });
    expect(normalizedOrigins.FRONTEND_URL).toBe(
      'https://app.example.com,https://preview.example.com',
    );
  });

  it('marks integrations as configured only when required variables exist', () => {
    const parsed = parseEnv({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/postgres',
    });

    const readiness = getIntegrationReadiness(parsed);
    expect(readiness.supabase).toBe('configured');
    expect(readiness.database).toBe('configured');
    expect(readiness.brevo).toBe('not_configured');
  });
});

function createNextSpy() {
  const spy = vi.fn();
  return {
    spy,
    next: spy as unknown as NextFunction,
  };
}

describe('Role and account status guards', () => {
  it('allows scheduling only for APPROVED accounts', () => {
    expect(canAccessSchedulingFeatures(ACCOUNT_STATUSES.APPROVED)).toBe(true);
    expect(canAccessSchedulingFeatures(ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING)).toBe(false);
    expect(canAccessSchedulingFeatures(ACCOUNT_STATUSES.PENDING_APPROVAL)).toBe(false);
    expect(canAccessSchedulingFeatures(ACCOUNT_STATUSES.REJECTED)).toBe(false);
    expect(canAccessSchedulingFeatures(ACCOUNT_STATUSES.SUSPENDED)).toBe(false);
  });

  it('identifies administrative roles strictly', () => {
    expect(isAdminRole(USER_ROLES.SUPER_ADMIN)).toBe(true);
    expect(isAdminRole(USER_ROLES.ADMIN)).toBe(true);
    expect(isAdminRole(USER_ROLES.USER)).toBe(false);
    expect(isAdminRole(USER_ROLES.SUPPORT)).toBe(false);
  });

  it('enforces auth, role, and approval middlewares properly', () => {
    const res = {} as Response;
    const unauth = createNextSpy();
    requireAuth({} as Request, res, unauth.next);
    expect(unauth.spy.mock.calls[0]?.[0]).toBeInstanceOf(UnauthorizedError);

    const forbiddenRole = createNextSpy();
    requireRoles(USER_ROLES.ADMIN)(
      {
        actor: {
          userId: 'u1',
          email: 'user@example.com',
          role: USER_ROLES.USER,
          accountStatus: ACCOUNT_STATUSES.APPROVED,
          sessionId: 's1',
        },
      } as Request,
      res,
      forbiddenRole.next,
    );
    expect(forbiddenRole.spy.mock.calls[0]?.[0]).toBeInstanceOf(ForbiddenError);

    const unapproved = createNextSpy();
    requireApprovedAccount(
      {
        actor: {
          userId: 'u1',
          email: 'user@example.com',
          role: USER_ROLES.USER,
          accountStatus: ACCOUNT_STATUSES.PENDING_APPROVAL,
          sessionId: 's1',
        },
      } as Request,
      res,
      unapproved.next,
    );
    expect(unapproved.spy.mock.calls[0]?.[0]).toBeInstanceOf(ForbiddenError);
  });
});

describe('Request validation and job state transitions', () => {
  it('validates body schemas and forwards BadRequestError on invalid payloads', () => {
    const middleware = validateRequest({
      body: z.object({ email: z.string().email() }),
    });

    const ok = createNextSpy();
    middleware({ body: { email: 'valid@example.com' } } as Request, {} as Response, ok.next);
    expect(ok.spy).toHaveBeenCalledWith();

    const invalid = createNextSpy();
    middleware({ body: { email: 'not-an-email' } } as Request, {} as Response, invalid.next);
    expect(invalid.spy.mock.calls[0]?.[0]).toBeInstanceOf(BadRequestError);
  });

  it('validates scheduled job state transitions', () => {
    expect(canTransitionJobStatus('SCHEDULED', 'CLAIMED')).toBe(true);
    expect(canTransitionJobStatus('SCHEDULED', 'CANCELLED')).toBe(true);
    expect(canTransitionJobStatus('CANCELLED', 'SENT')).toBe(false);
    expect(canTransitionJobStatus('DELIVERED', 'FAILED')).toBe(false);
  });
});
