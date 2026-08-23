/**
 * src/routes/asyncRoute.ts
 * Wraps an async handler so rejections reach the error middleware.
 */

import type { NextFunction, Request, Response } from 'express';

export function asyncRoute(
  fn: (req: Request, res: Response) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res).catch(next);
  };
}
