import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import type { UserRole } from "@prisma/client";
import { env } from "../../config/env.js";

export const SESSION_COOKIE_NAME = "hc_session";

export interface AuthContext {
  userId: string;
  tenantId: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function extractToken(req: Request): string | undefined {
  // Browser clients (Server Components fetching server-to-server, or the
  // client fetching the API directly) send the httpOnly cookie set by
  // /auth/login. Non-browser callers (e.g. the AI_SERVICE role hitting the
  // API directly) have no cookie jar, so we still accept a Bearer header.
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken) return cookieToken;

  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length);

  return undefined;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: "Missing session cookie or bearer token" });
    return;
  }

  try {
    const payload = jwt.verify(token, env.jwtSecret) as {
      sub: string;
      tenantId: string;
      role: UserRole;
    };
    req.auth = { userId: payload.sub, tenantId: payload.tenantId, role: payload.role };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: "Insufficient role for this action" });
      return;
    }
    next();
  };
}
