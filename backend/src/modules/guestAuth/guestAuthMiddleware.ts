import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { env } from "../../config/env.js";

// A distinct cookie name from both the staff session (hc_session) and the
// super-admin session (hc_super_session) — a guest, a staff member, and a
// super admin can all be logged in on the same browser at once (e.g. an
// owner previewing their own guest site while still logged into /admin in
// another tab) without any of the three sessions colliding or overwriting
// each other.
export const GUEST_SESSION_COOKIE_NAME = "hc_guest_session";

export interface GuestAuthContext {
  guestId: string;
  tenantId: string;
}

declare global {
  namespace Express {
    interface Request {
      guestAuth?: GuestAuthContext;
    }
  }
}

export function requireGuestAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[GUEST_SESSION_COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: "Not logged in" });
    return;
  }

  try {
    // type: "guest" distinguishes this token's shape from a staff or
    // super-admin token even though all three are signed with the same
    // secret — neither of those tokens carries this claim, so they're
    // rejected here even if somehow presented under this cookie name.
    const payload = jwt.verify(token, env.jwtSecret) as { sub: string; tenantId: string; type: string };
    if (payload.type !== "guest") {
      res.status(401).json({ error: "Invalid session" });
      return;
    }
    req.guestAuth = { guestId: payload.sub, tenantId: payload.tenantId };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}
