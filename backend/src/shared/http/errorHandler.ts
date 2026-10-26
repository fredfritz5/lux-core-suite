import type { NextFunction, Request, Response } from "express";
import { IntegrationDisabledError } from "../../config/runtimeMode.js";

// The last middleware in the chain (mounted by server.ts, and by the tests that need the real mapping).
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  // A deliberately disabled integration is not a crash: answer 503 with a plain explanation, and log it quietly.
  if (err instanceof IntegrationDisabledError) {
    res.status(err.status).json({ error: err.message, code: err.code, integration: err.integration });
    return;
  }
  console.error("[server] unhandled error", err);
  res.status(500).json({ error: "Internal server error" });
}
