import crypto from 'node:crypto';
import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import { createLogger } from '../utils/logger';

const log = createLogger('http');

export function requestLogger(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const start = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const status = res.statusCode;
    const meta = {
      requestId,
      method: req.method,
      path: req.originalUrl,
      status,
      durationMs,
      ip: req.ip,
      userId: req.user?.userId,
    };

    if (status >= 500) {
      log.error(`${req.method} ${req.originalUrl} -> ${status}`, meta);
    } else if (status >= 400) {
      log.warn(`${req.method} ${req.originalUrl} -> ${status}`, meta);
    } else {
      log.info(`${req.method} ${req.originalUrl} -> ${status}`, meta);
    }
  });

  next();
}
