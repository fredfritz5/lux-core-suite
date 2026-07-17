import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { env } from "../../config/env.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { SUPER_SESSION_COOKIE_NAME, requireSuperAdmin } from "./superAdminMiddleware.js";

const router = Router();

const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

const SUPER_SESSION_COOKIE_OPTIONS = {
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
  "/super-admin/login",
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const account = await prisma.superAdminUser.findUnique({ where: { email: parsed.data.email } });
    const valid = account ? await bcrypt.compare(parsed.data.password, account.passwordHash) : false;

    if (!account || !valid) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const token = jwt.sign({ sub: account.id, type: "super_admin" }, env.jwtSecret, { expiresIn: "8h" });

    res.cookie(SUPER_SESSION_COOKIE_NAME, token, {
      ...SUPER_SESSION_COOKIE_OPTIONS,
      maxAge: SESSION_MAX_AGE_MS,
    });

    res.json({ superAdmin: { id: account.id, email: account.email } });
  }),
);

router.get(
  "/super-admin/me",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const account = await prisma.superAdminUser.findUnique({
      where: { id: req.superAdmin!.superAdminId },
      select: { id: true, email: true },
    });
    if (!account) {
      res.status(401).json({ error: "Session no longer valid" });
      return;
    }
    res.json({ superAdmin: account });
  }),
);

router.post(
  "/super-admin/logout",
  asyncHandler(async (_req, res) => {
    res.clearCookie(SUPER_SESSION_COOKIE_NAME, SUPER_SESSION_COOKIE_OPTIONS);
    res.status(204).send();
  }),
);

export default router;
