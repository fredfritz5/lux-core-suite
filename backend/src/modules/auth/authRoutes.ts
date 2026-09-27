import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { prisma } from "../../shared/db/prisma.js";
import { env } from "../../config/env.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { sessionCookieOptions } from "../../shared/http/sessionCookieOptions.js";
import { SESSION_COOKIE_NAME, requireAuth } from "./authMiddleware.js";
import { authenticate, revokeSession, InvalidCredentialsError, TenantSuspendedError, SESSION_MAX_AGE_MS } from "./authService.js";

const router = Router();

// clearCookie must be given the exact same options used to set it, or the
// browser won't recognize it as the same cookie to remove.
const SESSION_COOKIE_OPTIONS = sessionCookieOptions();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post(
  "/auth/login",
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    let result;
    try {
      result = await authenticate(parsed.data.email, parsed.data.password);
    } catch (error) {
      if (error instanceof InvalidCredentialsError) {
        res.status(401).json({ error: "Invalid email or password" });
        return;
      }
      if (error instanceof TenantSuspendedError) {
        res.status(403).json({ error: "This account has been suspended. Contact support for details." });
        return;
      }
      throw error;
    }

    // WP-1 (session/token revocation) — the token now carries `sid`, the
    // Session row requireAuth checks on every subsequent request (see
    // authService.ts/authMiddleware.ts). Everything else about the token
    // is unchanged.
    const token = jwt.sign(
      { sub: result.user.id, tenantId: result.user.tenantId, role: result.user.role, sid: result.sessionId },
      env.jwtSecret,
      { expiresIn: "8h" },
    );

    res.cookie(SESSION_COOKIE_NAME, token, {
      ...SESSION_COOKIE_OPTIONS,
      maxAge: SESSION_MAX_AGE_MS,
    });

    // The token itself lives only in the httpOnly cookie set above — never
    // echoed in the JSON body, so there's nothing for client-side JS to lift
    // into localStorage even by accident.
    res.json({ user: { id: result.user.id, email: result.user.email, role: result.user.role } });
  }),
);

// Lets the frontend hydrate "who is logged in" from the httpOnly cookie on
// page load, without ever having stored the token itself client-side.
router.get(
  "/auth/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: { id: true, email: true, role: true, tenantId: true },
    });
    if (!user) {
      res.status(401).json({ error: "Session no longer valid" });
      return;
    }
    res.json({ user });
  }),
);

router.post(
  "/auth/logout",
  asyncHandler(async (req, res) => {
    // WP-1 (session/token revocation) — logout must now revoke the
    // server-side Session, not just clear the browser's cookie: once
    // sessions are independently checkable (see requireAuth), a cookie
    // deletion alone leaves the underlying token fully valid if a copy of
    // it survives anywhere else (a proxy log, a captured request, a
    // second browser it was also set in). Best-effort and tolerant of a
    // missing/expired/already-invalid token — logout must still succeed
    // and still clear the cookie even then, the same as it always did.
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (token) {
      try {
        const payload = jwt.verify(token, env.jwtSecret) as { tenantId: string; sid?: string };
        if (payload.sid) {
          await revokeSession(payload.tenantId, payload.sid, "logout");
        }
      } catch {
        // Invalid/expired token — nothing to revoke; fall through to the
        // cookie clear below exactly as before this change.
      }
    }
    res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);
    res.status(204).send();
  }),
);

export default router;
