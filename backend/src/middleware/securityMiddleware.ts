import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Express, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from '../config/env';

export function createApiRateLimiter(maxRequests = env.RATE_LIMIT_MAX_REQUESTS): RequestHandler {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      },
    },
  });
}

export function getAllowedCorsOrigins(frontendUrl: string = env.FRONTEND_URL): string[] {
  return frontendUrl
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function applySecurityMiddleware(app: Express): void {
  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  const allowedOrigins = new Set(getAllowedCorsOrigins(env.FRONTEND_URL));

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin || allowedOrigins.has(requestOrigin.replace(/\/+$/, ''))) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id'],
    }),
  );
  app.use(cookieParser());
}
