import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getIntegrationReadiness, parseEnv } from '../src/config/env';
import {
  clearGooglePublicCertsCache,
  FirebaseAdminAuthClient,
  hasFirebaseAdminSdk,
} from '../src/integrations/firebase/firebaseAdminClient';
import {
  syncFirebaseUserEmail,
  syncFirebaseUserPassword,
} from '../src/integrations/firebase/firebaseUserSync';
import { type AppError, UnauthorizedError } from '../src/utils/appError';

function encodeBase64Url(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function signTestJwt(params: {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  privateKey: string;
}): string {
  const encodedHeader = encodeBase64Url(JSON.stringify(params.header));
  const encodedPayload = encodeBase64Url(JSON.stringify(params.payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(signingInput)
    .end()
    .sign(params.privateKey);
  return `${signingInput}.${encodeBase64Url(signature)}`;
}

describe('Firebase Web-Config-only env and token verification', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const { publicKey: secondPublicKey, privateKey: secondPrivateKey } = crypto.generateKeyPairSync(
    'rsa',
    {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    },
  );

  beforeEach(() => {
    clearGooglePublicCertsCache();
  });

  afterEach(() => {
    clearGooglePublicCertsCache();
    vi.unstubAllGlobals();
  });

  it('validates Web-Config-only Firebase environment variables without Service Account keys', () => {
    const parsed = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:pass@db.example.supabase.co:5432/postgres',
      FRONTEND_URL: 'https://whatsapp-scheduling.vercel.app',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef',
      CSRF_SECRET: 'fedcba9876543210fedcba9876543210',
      WHATSAPP_TOKEN_ENCRYPTION_KEY:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      FIREBASE_PROJECT_ID: 'wataspp-scheduling',
      FIREBASE_WEB_API_KEY: 'AIzaTestWebKeyOnly',
      FIREBASE_AUTH_DOMAIN: 'wataspp-scheduling.firebaseapp.com',
      FIREBASE_APP_ID: '1:685102967147:web:046e7c9c008dabf339042e',
    });

    expect(getIntegrationReadiness(parsed).firebase).toBe('configured');

    expect(() =>
      parseEnv({
        FIREBASE_PROJECT_ID: 'wataspp-scheduling',
      }),
    ).toThrow(/FIREBASE_WEB_API_KEY|FIREBASE_CLIENT_EMAIL/);

    expect(() =>
      parseEnv({
        FIREBASE_PROJECT_ID: 'wataspp-scheduling',
        FIREBASE_WEB_API_KEY: 'AIzaTestWebKeyOnly',
        FIREBASE_CLIENT_EMAIL: 'sa@wataspp-scheduling.iam.gserviceaccount.com',
      }),
    ).toThrow(/FIREBASE_PRIVATE_KEY/);
  });

  it('verifies valid RS256 Firebase ID tokens using Google SecureToken certs and accounts:lookup', async () => {
    const config = parseEnv({
      FIREBASE_PROJECT_ID: 'wataspp-scheduling',
      FIREBASE_WEB_API_KEY: 'AIzaTestWebKeyOnly',
    });
    const client = new FirebaseAdminAuthClient(config, { retryDelayMs: 1 });

    expect(client.isConfigured()).toBe(true);
    expect(client.hasPasswordVerificationSupport()).toBe(true);
    expect(client.hasAdminSdk()).toBe(false);
    expect(hasFirebaseAdminSdk(client)).toBe(false);

    const nowSec = Math.floor(Date.now() / 1000);
    const idToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
      payload: {
        aud: 'wataspp-scheduling',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'firebase-uid-123',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        email: 'User@Example.com',
        email_verified: true,
        name: 'Jane Doe',
      },
      privateKey,
    });

    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ 'kid-1': publicKey }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'max-age=300' },
        });
      }
      if (target.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
        return new Response(
          JSON.stringify({
            users: [
              {
                localId: 'firebase-uid-123',
                email: 'user@example.com',
                emailVerified: true,
                displayName: 'Jane Doe',
                disabled: false,
                validSince: String(nowSec - 60),
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const decoded = await client.verifyIdToken(idToken, true);
    expect(decoded).toEqual({
      uid: 'firebase-uid-123',
      email: 'user@example.com',
      emailVerified: true,
      name: 'Jane Doe',
      authTimeSeconds: nowSec - 10,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes Google public certs cache when encountering a rotated key id (kid)', async () => {
    const config = parseEnv({
      FIREBASE_PROJECT_ID: 'wataspp-scheduling',
      FIREBASE_WEB_API_KEY: 'AIzaTestWebKeyOnly',
    });
    const client = new FirebaseAdminAuthClient(config, { retryDelayMs: 1 });

    const nowSec = Math.floor(Date.now() / 1000);
    const firstToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-1' },
      payload: {
        aud: 'wataspp-scheduling',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'uid-1',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        email: 'a@example.com',
      },
      privateKey,
    });
    const rotatedToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-2' },
      payload: {
        aud: 'wataspp-scheduling',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'uid-1',
        iat: nowSec - 5,
        auth_time: nowSec - 5,
        exp: nowSec + 3600,
        email: 'a@example.com',
      },
      privateKey: secondPrivateKey,
    });

    let certFetchCount = 0;
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.includes('securetoken@system.gserviceaccount.com')) {
        certFetchCount += 1;
        const certs =
          certFetchCount === 1
            ? { 'kid-1': publicKey }
            : { 'kid-1': publicKey, 'kid-2': secondPublicKey };
        return new Response(JSON.stringify(certs), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' },
        });
      }
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-1', email: 'a@example.com', emailVerified: true }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    await client.verifyIdToken(firstToken);
    const rotatedDecoded = await client.verifyIdToken(rotatedToken);
    expect(rotatedDecoded.uid).toBe('uid-1');
    expect(certFetchCount).toBe(2);
  });

  it('rejects expired, tampered, wrong-audience, disabled, and revoked tokens cleanly', async () => {
    const config = parseEnv({
      FIREBASE_PROJECT_ID: 'wataspp-scheduling',
      FIREBASE_WEB_API_KEY: 'AIzaTestWebKeyOnly',
    });
    const client = new FirebaseAdminAuthClient(config, { retryDelayMs: 1 });
    const nowSec = Math.floor(Date.now() / 1000);

    const expiredToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-1' },
      payload: {
        aud: 'wataspp-scheduling',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'uid-1',
        iat: nowSec - 120,
        auth_time: nowSec - 120,
        exp: nowSec - 10,
        email: 'a@example.com',
      },
      privateKey,
    });
    await expect(client.verifyIdToken(expiredToken)).rejects.toThrow(
      'Authentication token has expired. Please sign in again.',
    );

    const wrongAudToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-1' },
      payload: {
        aud: 'other-project',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'uid-1',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        email: 'a@example.com',
      },
      privateKey,
    });
    await expect(client.verifyIdToken(wrongAudToken)).rejects.toBeInstanceOf(UnauthorizedError);

    const tamperedToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-1' },
      payload: {
        aud: 'wataspp-scheduling',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'uid-1',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        email: 'a@example.com',
      },
      privateKey: secondPrivateKey, // Signed with key NOT matching kid-1 cert
    });

    let lookupMode: 'disabled' | 'revoked' = 'disabled';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const target = String(url);
        if (target.includes('securetoken@system.gserviceaccount.com')) {
          return new Response(JSON.stringify({ 'kid-1': publicKey }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (lookupMode === 'disabled') {
          return new Response(
            JSON.stringify({
              users: [{ localId: 'uid-1', email: 'a@example.com', disabled: true }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            users: [
              {
                localId: 'uid-1',
                email: 'a@example.com',
                disabled: false,
                validSince: String(nowSec + 100),
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    await expect(client.verifyIdToken(tamperedToken)).rejects.toBeInstanceOf(UnauthorizedError);

    const validSignedToken = signTestJwt({
      header: { alg: 'RS256', kid: 'kid-1' },
      payload: {
        aud: 'wataspp-scheduling',
        iss: 'https://securetoken.google.com/wataspp-scheduling',
        sub: 'uid-1',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        email: 'a@example.com',
      },
      privateKey,
    });

    lookupMode = 'disabled';
    await expect(client.verifyIdToken(validSignedToken)).rejects.toMatchObject({
      statusCode: 403,
      code: 'ACCOUNT_DISABLED',
    } satisfies Partial<AppError>);

    lookupMode = 'revoked';
    await expect(client.verifyIdToken(validSignedToken, true)).rejects.toThrow(
      'Your session has been revoked. Please sign in again.',
    );

    const nonRevokedCheck = await client.verifyIdToken(validSignedToken, false);
    expect(nonRevokedCheck.uid).toBe('uid-1');
  });

  it('skips Admin SDK sync helpers gracefully when operating in Web-Config-only mode', async () => {
    const config = parseEnv({
      FIREBASE_PROJECT_ID: 'wataspp-scheduling',
      FIREBASE_WEB_API_KEY: 'AIzaTestWebKeyOnly',
    });
    const client = new FirebaseAdminAuthClient(config, { retryDelayMs: 1 });

    await expect(
      syncFirebaseUserPassword({
        firebaseAuth: client,
        userId: 'user-uuid-1',
        email: 'user@example.com',
        fullName: 'User One',
        emailVerified: true,
        firebaseUid: 'fb-uid-1',
        newPassword: 'NewStrongPassword123!',
      }),
    ).resolves.toBeUndefined();

    await expect(
      syncFirebaseUserEmail({
        firebaseAuth: client,
        userId: 'user-uuid-1',
        currentEmail: 'old@example.com',
        newEmail: 'new@example.com',
        firebaseUid: 'fb-uid-1',
      }),
    ).resolves.toBeUndefined();
  });
});
