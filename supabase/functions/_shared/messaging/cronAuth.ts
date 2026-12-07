// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.

/**
 * Replay-resistant HMAC-SHA256 authentication for Supabase Cron (`pg_cron` + `pg_net`)
 * invoking the `dispatch-scheduled-messages` Edge Function.
 *
 * Signature canonical message: `${timestampSec}.${nonce}`
 * Headers: `X-Cron-Timestamp`, `X-Cron-Nonce`, `X-Cron-Signature: sha256=<hex>`
 */

export const MAX_CRON_CLOCK_SKEW_SECONDS = 300;
const NONCE_MAX_CACHE_SIZE = 500;

export type CronAuthResult =
  | { ok: true; timestampSec: number; nonce: string }
  | { ok: false; statusCode: number; message: string };

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function timingSafeEqualsAscii(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  if (bytesA.length !== bytesB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0;
}

export async function signCronDispatchHeaders(params: {
  secret: string;
  timestampSec: number;
  nonce: string;
}): Promise<{ timestamp: string; nonce: string; signature: string }> {
  const timestamp = String(params.timestampSec);
  const canonical = `${timestamp}.${params.nonce}`;
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(params.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(canonical));
  return {
    timestamp,
    nonce: params.nonce,
    signature: `sha256=${bytesToHex(new Uint8Array(mac))}`,
  };
}

export async function verifyCronDispatchHeaders(params: {
  secret: string | undefined;
  timestampHeader: string | null;
  nonceHeader: string | null;
  signatureHeader: string | null;
  seenNonces?: Map<string, number>;
  nowMs?: number;
}): Promise<CronAuthResult> {
  if (!params.secret || params.secret.trim().length < 16) {
    return {
      ok: false,
      statusCode: 503,
      message: 'Scheduler authentication secret is not configured.',
    };
  }

  if (!params.timestampHeader || !params.nonceHeader || !params.signatureHeader) {
    return { ok: false, statusCode: 401, message: 'Missing required cron authentication headers.' };
  }

  const tsNum = Number(params.timestampHeader);
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (
    !Number.isFinite(tsNum) ||
    !Number.isInteger(tsNum) ||
    Math.abs(nowSec - tsNum) > MAX_CRON_CLOCK_SKEW_SECONDS
  ) {
    return { ok: false, statusCode: 401, message: 'Expired or invalid cron timestamp.' };
  }

  const cleanNonce = params.nonceHeader.trim();
  if (cleanNonce.length < 8 || cleanNonce.length > 128) {
    return { ok: false, statusCode: 401, message: 'Invalid cron nonce.' };
  }

  const expected = await signCronDispatchHeaders({
    secret: params.secret,
    timestampSec: tsNum,
    nonce: cleanNonce,
  });

  const normalizedIncoming = params.signatureHeader.trim().toLowerCase();
  const normalizedIncomingFull = normalizedIncoming.startsWith('sha256=')
    ? normalizedIncoming
    : `sha256=${normalizedIncoming}`;

  if (!timingSafeEqualsAscii(expected.signature.toLowerCase(), normalizedIncomingFull)) {
    return { ok: false, statusCode: 401, message: 'Invalid cron HMAC signature.' };
  }

  if (params.seenNonces) {
    for (const [key, expiresAtSec] of params.seenNonces.entries()) {
      if (expiresAtSec < nowSec) {
        params.seenNonces.delete(key);
      }
    }
    if (params.seenNonces.has(cleanNonce)) {
      return {
        ok: false,
        statusCode: 401,
        message: 'Replay detected: cron nonce already consumed.',
      };
    }
    if (params.seenNonces.size >= NONCE_MAX_CACHE_SIZE) {
      const oldest = params.seenNonces.keys().next().value;
      if (oldest) params.seenNonces.delete(oldest);
    }
    params.seenNonces.set(cleanNonce, nowSec + MAX_CRON_CLOCK_SKEW_SECONDS);
  }

  return { ok: true, timestampSec: tsNum, nonce: cleanNonce };
}
