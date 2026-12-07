import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env, type EnvConfig } from '../config/env';
import { IntegrationNotConfiguredError, UnauthorizedError } from '../utils/appError';

const MAX_CLOCK_SKEW_SECONDS = 300;

function timingSafeEqualsUtf8(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(actual, 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function signN8nPayload(params: {
  timestamp: string;
  rawBody: string | Buffer;
  secret: string;
}): string {
  const bodyStr = Buffer.isBuffer(params.rawBody)
    ? params.rawBody.toString('utf8')
    : params.rawBody;
  return crypto
    .createHmac('sha256', params.secret)
    .update(`${params.timestamp}.${bodyStr}`)
    .digest('hex');
}

/**
 * Protects internal server-to-server n8n scheduling execution endpoints using BOTH
 * X-N8N-API-Key and a replay-resistant HMAC-SHA256 timestamped signature.
 */
export function createN8nAutomationAuthMiddleware(config: EnvConfig = env) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!config.N8N_DISPATCH_API_KEY || !config.N8N_WEBHOOK_SECRET) {
      next(new IntegrationNotConfiguredError('n8n automation dispatcher credentials'));
      return;
    }

    const apiKeyHeader = req.get('x-n8n-api-key');
    const timestampHeader = req.get('x-n8n-timestamp');
    const signatureHeader = req.get('x-n8n-signature');

    if (!apiKeyHeader || !timestampHeader || !signatureHeader) {
      next(new UnauthorizedError('Missing required n8n server authentication headers.'));
      return;
    }

    if (!timingSafeEqualsUtf8(config.N8N_DISPATCH_API_KEY, apiKeyHeader)) {
      next(new UnauthorizedError('Invalid n8n API key.'));
      return;
    }

    const tsNum = Number(timestampHeader);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > MAX_CLOCK_SKEW_SECONDS) {
      next(new UnauthorizedError('Expired or invalid n8n request timestamp.'));
      return;
    }

    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body ?? {});
    const expectedSig = signN8nPayload({
      timestamp: timestampHeader,
      rawBody,
      secret: config.N8N_WEBHOOK_SECRET,
    });

    const normalizedSig = signatureHeader.replace(/^sha256=/i, '').toLowerCase();
    if (!timingSafeEqualsUtf8(expectedSig.toLowerCase(), normalizedSig)) {
      next(new UnauthorizedError('Invalid n8n HMAC webhook signature.'));
      return;
    }

    next();
  };
}

/**
 * Verifies official Meta Cloud API webhook signatures (`X-Hub-Signature-256`) using META_APP_SECRET.
 */
export function createMetaWebhookSignatureMiddleware(config: EnvConfig = env) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!config.META_APP_SECRET) {
      next(new IntegrationNotConfiguredError('Meta App Secret for webhook verification'));
      return;
    }

    const sigHeader = req.get('x-hub-signature-256');
    if (!sigHeader || !sigHeader.startsWith('sha256=')) {
      next(new UnauthorizedError('Missing or malformed X-Hub-Signature-256 header.'));
      return;
    }

    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody ??
      Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const expectedDigest = `sha256=${crypto
      .createHmac('sha256', config.META_APP_SECRET)
      .update(rawBody)
      .digest('hex')}`;

    if (!timingSafeEqualsUtf8(expectedDigest.toLowerCase(), sigHeader.toLowerCase())) {
      next(new UnauthorizedError('Invalid Meta webhook HMAC signature.'));
      return;
    }

    next();
  };
}
