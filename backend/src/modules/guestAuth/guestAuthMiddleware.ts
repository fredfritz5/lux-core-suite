import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { env } from "../../config/env.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { resolveRequestId, runWithRequestContext } from "../../shared/audit/requestContext.js";

// A distinct cookie name from both the staff session (hc_session) and the
// super-admin session (hc_super_session) — a guest, a staff member, and a
// super admin can all be logged in on the same browser at once (e.g. an
// owner previewing their own guest site while still logged into /admin in
// another tab) without any of the three sessions colliding or overwriting
// each other.
// The prefix is empty in production (name unchanged); staging sets e.g. "stg_" so the two environments can never read each other's cookie.
export const GUEST_SESSION_COOKIE_NAME = `${env.sessionCookiePrefix}hc_guest_session`;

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

export async function requireGuestAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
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

    // Checked live, not just trusted from the JWT's signature — a guest's
    // password is cleared the instant their stay checks out (see
    // checkoutPasswordExpirySubscriber.ts), and a session token issued
    // before that moment is still cryptographically valid on its own. This
    // lookup is what actually makes checkout an *immediate* lockout rather
    // than one that only takes effect the next time someone tries to log in.
    const guest = await withTenant(payload.tenantId, (tx) =>
      tx.guest.findUnique({ where: { id: payload.sub }, select: { passwordHash: true } }),
    );
    if (!guest || !guest.passwordHash) {
      res.status(401).json({ error: "Your session has expired. Please log in again." });
      return;
    }

    req.guestAuth = { guestId: payload.sub, tenantId: payload.tenantId };
    // WP-8B — guest self-service actions are audited as GUEST (never as a
    // staff member); see shared/audit/requestContext.ts.
    runWithRequestContext({ requestId: resolveRequestId(req), guest: { guestId: payload.sub, tenantId: payload.tenantId } }, () => next());
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}
