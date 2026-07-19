import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { env } from "../../config/env.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { SESSION_COOKIE_NAME, requireAuth } from "./authMiddleware.js";

const router = Router();

const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

// A leading dot on the cookie's Domain scopes it to the site's root domain
// *and every subdomain of it* — this is what lets one login work across
// the bare platform domain, frontdesk.{domain}, and super.{domain} instead
// of each needing its own separate sign-in. clearCookie must be given the
// exact same options used to set it, or the browser won't recognize it as
// the same cookie to remove.
const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  domain: `.${env.siteDomain}`,
};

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

    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      include: { tenant: true },
    });
    const valid = user ? await bcrypt.compare(parsed.data.password, user.passwordHash) : false;

    if (!user || !valid) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    // Suspension is a Super Admin action (non-payment, offboarding, etc.) —
    // block the login itself rather than letting staff in and failing
    // later on some other check.
    if (user.tenant.suspendedAt) {
      res.status(403).json({ error: "This account has been suspended. Contact support for details." });
      return;
    }

    const token = jwt.sign(
      { sub: user.id, tenantId: user.tenantId, role: user.role },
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
    res.json({ user: { id: user.id, email: user.email, role: user.role } });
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
  asyncHandler(async (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);
    res.status(204).send();
  }),
);

export default router;
