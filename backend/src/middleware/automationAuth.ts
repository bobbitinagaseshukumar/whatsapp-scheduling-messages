import crypto from 'node:crypto';
import net from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { env, type EnvConfig } from '../config/env';
import { IntegrationNotConfiguredError, UnauthorizedError } from '../utils/appError';
import { logger } from '../utils/logger';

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

function normalizeClientIpAddress(rawIp: string | undefined): string {
  if (!rawIp) return '';
  const trimmed = rawIp.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice('::ffff:'.length);
  }
  return trimmed;
}

function parseIpv4ToInt(ip: string): number | null {
  if (!net.isIPv4(ip)) return null;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function isIpInAllowedList(clientIpRaw: string | undefined, allowedCsv: string): boolean {
  const clientIp = normalizeClientIpAddress(clientIpRaw);
  if (!clientIp) return false;

  const entries = allowedCsv
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  if (entries.length === 0) return true;

  const clientV4 = parseIpv4ToInt(clientIp);
  for (const entry of entries) {
    if (entry.includes('/')) {
      const [cidrIpRaw, prefixStr] = entry.split('/');
      const cidrIp = normalizeClientIpAddress(cidrIpRaw);
      const prefix = Number(prefixStr);
      const cidrV4 = parseIpv4ToInt(cidrIp);
      if (
        clientV4 !== null &&
        cidrV4 !== null &&
        Number.isInteger(prefix) &&
        prefix >= 0 &&
        prefix <= 32
      ) {
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        if ((clientV4 & mask) === (cidrV4 & mask)) {
          return true;
        }
      }
      continue;
    }

    const normalizedEntry = normalizeClientIpAddress(entry);
    if (clientIp === normalizedEntry) {
      return true;
    }
  }
  return false;
}

function extractBrevoCandidateSecrets(req: Request): string[] {
  const candidates: string[] = [];
  const authHeader = req.get('authorization');
  if (authHeader) {
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (bearerMatch?.[1]) {
      candidates.push(bearerMatch[1].trim());
    }
    const basicMatch = /^Basic\s+(.+)$/i.exec(authHeader.trim());
    if (basicMatch?.[1]) {
      try {
        const decoded = Buffer.from(basicMatch[1].trim(), 'base64').toString('utf8');
        const colonIdx = decoded.indexOf(':');
        if (colonIdx !== -1) {
          candidates.push(decoded.slice(colonIdx + 1));
        } else {
          candidates.push(decoded);
        }
      } catch {
        // Ignore invalid base64
      }
    }
  }

  for (const headerName of ['x-brevo-webhook-token', 'x-webhook-secret', 'x-webhook-token']) {
    const headerVal = req.get(headerName);
    if (headerVal && headerVal.trim().length > 0) {
      candidates.push(headerVal.trim());
    }
  }

  return candidates;
}

/**
 * Verifies official Brevo Transactional Webhook authentication:
 * Brevo supports Bearer auth, Basic auth credentials, custom secret headers,
 * and source IP allowlisting (`BREVO_WEBHOOK_ALLOWED_IPS`) rather than payload HMAC.
 */
export function createBrevoWebhookAuthMiddleware(config: EnvConfig = env) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!config.BREVO_WEBHOOK_SECRET) {
      logger.warn('Brevo webhook request rejected because BREVO_WEBHOOK_SECRET is not configured', {
        requestId: req.requestId,
      });
      next(new IntegrationNotConfiguredError('Brevo webhook secret authentication'));
      return;
    }

    if (
      config.BREVO_WEBHOOK_ALLOWED_IPS &&
      !isIpInAllowedList(req.ip || req.socket.remoteAddress, config.BREVO_WEBHOOK_ALLOWED_IPS)
    ) {
      logger.warn('Brevo webhook request rejected from unauthorized source IP', {
        requestId: req.requestId,
        sourceIp: normalizeClientIpAddress(req.ip || req.socket.remoteAddress) || 'unknown',
      });
      next(new UnauthorizedError('Brevo webhook source IP is not in the allowlist.'));
      return;
    }

    const candidates = extractBrevoCandidateSecrets(req);
    if (candidates.length === 0) {
      logger.warn('Brevo webhook request rejected due to missing credentials', {
        requestId: req.requestId,
      });
      next(new UnauthorizedError('Missing Brevo webhook authentication credentials.'));
      return;
    }

    const expectedSecret = config.BREVO_WEBHOOK_SECRET;
    let matched = false;
    for (const candidate of candidates) {
      if (timingSafeEqualsUtf8(expectedSecret, candidate)) {
        matched = true;
      }
    }

    if (!matched) {
      logger.warn('Brevo webhook request rejected due to invalid credentials', {
        requestId: req.requestId,
      });
      next(new UnauthorizedError('Invalid Brevo webhook authentication credentials.'));
      return;
    }

    next();
  };
}
