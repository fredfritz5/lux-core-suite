import type { Request, Response, NextFunction, RequestHandler } from "express";

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

// Phase 5 - Express 4 does not look at the promise an async middleware returns, so a database error thrown inside one (a pool
// timeout, an expired transaction) became an UNHANDLED REJECTION and terminated the whole process. Wrapping routes them to the
// error handler like any other failure. Use this for every async middleware, not only route handlers.
export const safeMiddleware = asyncHandler;
