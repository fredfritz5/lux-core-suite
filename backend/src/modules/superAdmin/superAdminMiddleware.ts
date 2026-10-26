import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { env } from "../../config/env.js";

// A distinct cookie name from the staff session (hc_session), so a staff
// login and a super-admin login can coexist in the same browser without
// either overwriting the other, and so a leaked staff token can never be
// replayed here even by accident.
// The prefix is empty in production (name unchanged); staging sets e.g. "stg_" so the two environments can never read each other's cookie.
export const SUPER_SESSION_COOKIE_NAME = `${env.sessionCookiePrefix}hc_super_session`;

export interface SuperAdminContext {
  superAdminId: string;
}

declare global {
  namespace Express {
    interface Request {
      superAdmin?: SuperAdminContext;
    }
  }
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[SUPER_SESSION_COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: "Missing super-admin session" });
    return;
  }

  try {
    // type: "super_admin" distinguishes this token's shape from a staff
    // token even though they're signed with the same secret — a staff JWT
    // has no such claim, so it's rejected here even if somehow presented
    // under this cookie name.
    const payload = jwt.verify(token, env.jwtSecret) as { sub: string; type: string };
    if (payload.type !== "super_admin") {
      res.status(401).json({ error: "Invalid session" });
      return;
    }
    req.superAdmin = { superAdminId: payload.sub };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}
