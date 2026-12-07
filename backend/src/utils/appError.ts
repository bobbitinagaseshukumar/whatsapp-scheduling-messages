import type { ApiErrorDetail } from '../types/api';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];
  public readonly isOperational: boolean;

  constructor(options: {
    statusCode: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    isOperational?: boolean;
  }) {
    super(options.message);
    this.name = new.target.name;
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
    Error.captureStackTrace(this, new.target);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Invalid request payload', details?: ApiErrorDetail[]) {
    super({ statusCode: 400, code: 'BAD_REQUEST', message, details });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super({ statusCode: 401, code: 'UNAUTHORIZED', message });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action') {
    super({ statusCode: 403, code: 'FORBIDDEN', message });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found') {
    super({ statusCode: 404, code: 'NOT_FOUND', message });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource state conflict') {
    super({ statusCode: 409, code: 'CONFLICT', message });
  }
}

export class TooManyRequestsError extends AppError {
  public readonly retryAfterSeconds?: number;

  constructor(
    message = 'Too many requests. Please wait before trying again.',
    retryAfterSeconds?: number,
  ) {
    super({ statusCode: 429, code: 'RATE_LIMIT_EXCEEDED', message });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class IntegrationNotConfiguredError extends AppError {
  constructor(integrationName: string) {
    super({
      statusCode: 503,
      code: 'INTEGRATION_NOT_CONFIGURED',
      message: `${integrationName} integration is not configured in environment settings.`,
    });
  }
}
