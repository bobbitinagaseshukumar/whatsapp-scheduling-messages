import crypto from 'node:crypto';
import argon2 from 'argon2';
import { getRuntimeCsrfSecret, getRuntimeSessionSecret } from '../config/env';

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plainPassword: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  return crypto.randomInt(0, max).toString().padStart(digits, '0');
}

export function hashOtp(userId: string, purpose: string, otp: string): string {
  return crypto
    .createHmac('sha256', getRuntimeSessionSecret())
    .update(`otp:${purpose}:${userId}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(
  expectedHash: string,
  userId: string,
  purpose: string,
  candidateOtp: string,
): boolean {
  const candidateHash = hashOtp(userId, purpose, candidateOtp);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const candidateBuf = Buffer.from(candidateHash, 'hex');

  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashCsrfToken(token: string): string {
  return crypto.createHmac('sha256', getRuntimeCsrfSecret()).update(token).digest('hex');
}

export function verifyCsrfTokenHash(expectedHash: string, candidateToken: string): boolean {
  const candidateHash = hashCsrfToken(candidateToken);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

export interface AuthContextTokenPayload {
  userId: string;
  purpose: 'STATUS_CONTEXT';
  exp: number;
}

export interface AdminLoginChallengePayload {
  userId: string;
  challengeId: string;
  rememberMe: boolean;
  authMethod: 'password' | 'firebase' | 'google';
  migratedToFirebase?: boolean;
  purpose: 'ADMIN_LOGIN_OTP';
  exp: number;
}

function signHmacTokenPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getRuntimeSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyHmacTokenPayload<T extends { purpose?: unknown; exp?: unknown }>(
  token: string,
  expectedPurpose: string,
): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getRuntimeSessionSecret())
    .update(encoded)
    .digest('base64url');

  const expectedBuf = Buffer.from(expectedSig);
  const providedBuf = Buffer.from(providedSig);
  if (expectedBuf.length !== providedBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (
      parsed.purpose !== expectedPurpose ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signAuthContextToken(userId: string, ttlSeconds = 3600): string {
  const payload: AuthContextTokenPayload = {
    userId,
    purpose: 'STATUS_CONTEXT',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  return signHmacTokenPayload(payload);
}

export function verifyAuthContextToken(token: string): AuthContextTokenPayload | null {
  const parsed = verifyHmacTokenPayload<AuthContextTokenPayload>(token, 'STATUS_CONTEXT');
  if (!parsed || typeof parsed.userId !== 'string') {
    return null;
  }
  return parsed;
}

export function signAdminLoginChallengeToken(
  params: {
    userId: string;
    challengeId: string;
    rememberMe: boolean;
    authMethod: 'password' | 'firebase' | 'google';
    migratedToFirebase?: boolean;
  },
  ttlSeconds = 600,
): string {
  const payload: AdminLoginChallengePayload = {
    ...params,
    purpose: 'ADMIN_LOGIN_OTP',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  return signHmacTokenPayload(payload);
}

export function verifyAdminLoginChallengeToken(token: string): AdminLoginChallengePayload | null {
  const parsed = verifyHmacTokenPayload<AdminLoginChallengePayload>(token, 'ADMIN_LOGIN_OTP');
  if (
    !parsed ||
    typeof parsed.userId !== 'string' ||
    typeof parsed.challengeId !== 'string' ||
    typeof parsed.rememberMe !== 'boolean'
  ) {
    return null;
  }
  return parsed;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  if (local.length <= 2) {
    return `${local[0] ?? '*'}***@${domain}`;
  }
  return `${local.slice(0, 2)}***@${domain}`;
}
