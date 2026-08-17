import { Router, type Response } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { sessionCookieOptions } from "../../shared/http/sessionCookieOptions.js";
import { publicTenantMiddleware } from "../../shared/http/publicTenant.js";
import {
  AccountAlreadyExistsError,
  EmailAlreadyInUseError,
  IncorrectCurrentPasswordError,
  InvalidCredentialsError,
  InvalidOrExpiredTokenError,
  NoGuestRecordError,
  changeGuestPassword,
  loginGuest,
  registerGuestAccount,
  setGuestPasswordFromToken,
  updateGuestProfile,
} from "./guestAuthService.js";
import { requestGuestPasswordReset } from "./guestPortalActivationService.js";
import { GUEST_SESSION_COOKIE_NAME, requireGuestAuth } from "./guestAuthMiddleware.js";
import { requireGuestPortalAccess, requirePublicPortalAccess } from "./guestPortalAccessMiddleware.js";

const router = Router();

// Same rationale as publicRoutes' writeLimiter — this is unauthenticated
// (or, for /me and /logout, cookie-only) surface reachable by anyone, so
// every write is bounded per IP regardless of what else protects it.
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days — a returning
// guest checking their upcoming stay shouldn't have to log in every visit
// the way staff do on an 8-hour shift session.
const SESSION_COOKIE_OPTIONS = sessionCookieOptions();

function issueGuestSession(res: Response, guestId: string, tenantId: string) {
  const token = jwt.sign({ sub: guestId, tenantId, type: "guest" }, env.jwtSecret, { expiresIn: "30d" });
  res.cookie(GUEST_SESSION_COOKIE_NAME, token, { ...SESSION_COOKIE_OPTIONS, maxAge: SESSION_MAX_AGE_MS });
}

// The one shape every route below sends back — never the raw Guest row,
// which also carries passwordHash/passwordResetToken.
function toGuestAuthPayload(guest: { id: string; name: string; email: string | null; phone: string | null; passwordIsTemporary: boolean }) {
  return { id: guest.id, name: guest.name, email: guest.email, phone: guest.phone, passwordIsTemporary: guest.passwordIsTemporary };
}

const registerSchema = z.object({
  phone: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

router.post(
  "/guest-auth/register",
  authLimiter,
  publicTenantMiddleware,
  requirePublicPortalAccess,
  asyncHandler(async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const guest = await registerGuestAccount(req.publicTenantId!, parsed.data);
      issueGuestSession(res, guest.id, req.publicTenantId!);
      res.status(201).json({ guest: toGuestAuthPayload(guest) });
    } catch (error) {
      if (
        error instanceof NoGuestRecordError ||
        error instanceof AccountAlreadyExistsError ||
        error instanceof EmailAlreadyInUseError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post(
  "/guest-auth/login",
  authLimiter,
  publicTenantMiddleware,
  requirePublicPortalAccess,
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const guest = await loginGuest(req.publicTenantId!, parsed.data);
      issueGuestSession(res, guest.id, req.publicTenantId!);
      res.json({ guest: toGuestAuthPayload(guest) });
    } catch (error) {
      if (error instanceof InvalidCredentialsError) {
        res.status(401).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const setPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

// Redeems a portal-activation (or future forgot-password) token — public
// and unauthenticated by definition, since the whole point is letting in
// someone who doesn't have a session yet. Logs them straight in afterward,
// same as register/login above, so the link is genuinely one click to a
// working session, not "set a password, now separately go log in."
router.post(
  "/guest-auth/set-password",
  authLimiter,
  publicTenantMiddleware,
  requirePublicPortalAccess,
  asyncHandler(async (req, res) => {
    const parsed = setPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const guest = await setGuestPasswordFromToken(req.publicTenantId!, parsed.data);
      issueGuestSession(res, guest.id, req.publicTenantId!);
      res.json({ guest: toGuestAuthPayload(guest) });
    } catch (error) {
      if (error instanceof InvalidOrExpiredTokenError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const forgotPasswordSchema = z.object({ email: z.string().email() });

// Deliberately the same JSON response whether or not the email matched a
// portal account — see requestGuestPasswordReset's comment. Never throws
// on a miss, so there's nothing here to catch/branch on either.
router.post(
  "/guest-auth/forgot-password",
  authLimiter,
  publicTenantMiddleware,
  requirePublicPortalAccess,
  asyncHandler(async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    await requestGuestPasswordReset(req.publicTenantId!, parsed.data.email, env.frontendUrl);
    res.json({ message: "If an account exists for that email, we've sent a password reset link." });
  }),
);

router.get(
  "/guest-auth/me",
  requireGuestAuth,
  requireGuestPortalAccess,
  asyncHandler(async (req, res) => {
    const guest = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.guest.findUnique({
        where: { id: req.guestAuth!.guestId },
        select: { id: true, name: true, email: true, phone: true, passwordIsTemporary: true },
      }),
    );
    if (!guest) {
      res.status(401).json({ error: "Session no longer valid" });
      return;
    }
    res.json({ guest: toGuestAuthPayload(guest) });
  }),
);

const updateProfileSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(1),
});

router.patch(
  "/guest-auth/me",
  requireGuestAuth,
  requireGuestPortalAccess,
  asyncHandler(async (req, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const guest = await updateGuestProfile(req.guestAuth!.tenantId, req.guestAuth!.guestId, parsed.data);
      res.json({ guest: toGuestAuthPayload(guest) });
    } catch (error) {
      if (error instanceof EmailAlreadyInUseError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

// The self-service counterpart to set-password/forgot-password — those
// two are for someone who can't log in yet at all (token-based); this is
// for an already-logged-in guest choosing their own password, current one
// verified rather than a token. Always clears passwordIsTemporary — see
// changeGuestPassword.
router.post(
  "/guest-auth/change-password",
  requireGuestAuth,
  requireGuestPortalAccess,
  asyncHandler(async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const guest = await changeGuestPassword(req.guestAuth!.tenantId, req.guestAuth!.guestId, parsed.data);
      res.json({ guest: toGuestAuthPayload(guest) });
    } catch (error) {
      if (error instanceof IncorrectCurrentPasswordError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/guest-auth/logout",
  asyncHandler(async (_req, res) => {
    res.clearCookie(GUEST_SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);
    res.status(204).send();
  }),
);

export default router;
