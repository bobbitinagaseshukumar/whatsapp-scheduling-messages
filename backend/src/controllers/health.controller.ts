import type { NextFunction, Request, Response } from 'express';
import { getLivenessStatus, getReadinessStatus } from '../services/health.service';
import type { ApiSuccessResponse } from '../types/api';

export function handleGetHealth(
  _req: Request,
  res: Response<ApiSuccessResponse<ReturnType<typeof getLivenessStatus>>>,
): void {
  res.status(200).json({
    success: true,
    data: getLivenessStatus(),
  });
}

export async function handleGetReadiness(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const readiness = await getReadinessStatus();
    const statusCode = readiness.status === 'ready' ? 200 : 503;

    res.status(statusCode).json({
      success: readiness.status === 'ready',
      data: readiness,
    });
  } catch (error) {
    next(error);
  }
}
