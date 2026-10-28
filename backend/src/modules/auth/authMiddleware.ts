import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { env } from "../../config/env.js";
import { loadSessionPrincipal } from "./authService.js";
import { resolveRequestId, runWithRequestContext } from "../../shared/audit/requestContext.js";

// The prefix is empty in production (name unchanged); staging sets e.g. "stg_" so the two environments can never read each other's cookie.
export const SESSION_COOKIE_NAME = `${env.sessionCookiePrefix}hc_session`;

export interface AuthContext {
  userId: string;
  tenantId: string;
  // A plain string matching a Role.key for this user's tenant — was the
  // UserRole Postgres enum before roles became data-driven (see
  // modules/roles/roleService.ts). Not validated against Role here; the
  // JWT is trusted for the life of the session the same way it always was
  // (role changes take effect on next login, a pre-existing property of
  // this system, not new risk from this change).
  role: string;
  // WP-8B — the verified Session row id (the JWT's `sid`), recorded on audit
  // entries so an action can be tied to the exact login session. Optional so
  // every existing construction of an AuthContext (tests, internal callers)
  // stays valid.
  sessionId?: string;
}

// WP-1 (session/token revocation) — the JWT's own payload shape. `sid`
// identifies the Session row this token belongs to (see
// schema.prisma's Session model and authService.ts). Optional because a
// token issued before WP-1 shipped has none — see the legacy-token
// branch below for what that means.
interface StaffTokenPayload {
  sub: string;
  tenantId: string;
  role: string;
  sid?: string;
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

// WP-1 (session/token revocation, 2026-09-24) — before this change,
// requireAuth was pure JWT-signature verification: cryptographically
// valid until its 8h expiry, full stop, no matter what happened to the
// account afterward. That's what let a terminated employee's browser
// keep working for up to 8 more hours (Phase 1 finding R3, confirmed
// still live by Phase 3's gap analysis, §6). This now additionally
// requires a live, non-revoked, non-expired Session row (validateSession,
// authService.ts), which also re-checks the linked Staff record's
// current employment status directly, as defense in depth alongside
// updateStaffStatus's own revoke-on-termination.
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: "Missing session cookie or bearer token" });
    return;
  }

  let payload: StaffTokenPayload;
  try {
    payload = jwt.verify(token, env.jwtSecret) as StaffTokenPayload;
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  // Legacy-token compatibility rule (deliberate, not an oversight — see
  // the WP-1 report): a token with no `sid` claim predates this change
  // and has no Session row anything here could check revocation against.
  // Trusting it anyway for the rest of its natural life would silently
  // reopen the exact gap this work closes, so it's rejected outright — a
  // one-time forced re-login for whoever holds one, not a standing
  // exception carved out of the new guarantee.
  if (!payload.sid) {
    res.status(401).json({ error: "Your session has expired. Please log in again." });
    return;
  }

  loadSessionPrincipal(payload.tenantId, payload.sid, payload.sub)
    .then((principal) => {
      if (!principal) {
        res.status(401).json({ error: "Session no longer valid" });
        return;
      }
      // WP-8C — the role is the User row's CURRENT role, not the token's
      // claim (which only ever reflected the role at login). A role change
      // therefore takes effect on the next request without a re-login.
      const role = principal.role;
      req.auth = { userId: payload.sub, tenantId: payload.tenantId, role, sessionId: payload.sid };
      // WP-8B — the rest of this request (every later middleware and the
      // handler, including their async continuations) runs inside a request
      // context carrying this VERIFIED identity, so audit entries written
      // deep inside services are attributed to it without trusting anything
      // the client sent.
      runWithRequestContext(
        {
          requestId: resolveRequestId(req),
          staff: { userId: payload.sub, tenantId: payload.tenantId, role, sessionId: payload.sid },
        },
        () => next(),
      );
    })
    .catch(next);
}

export function requireRole(...roles: string[]) {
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
