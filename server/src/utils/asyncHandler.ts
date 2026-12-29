import type { RequestHandler, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';

/** Express 4 does not catch errors from async routes; this passes them to the error handler. */
export function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req as AuthenticatedRequest, res).catch(next);
  };
}
