import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { seedDefaultPermissionsForTenant } from "../permissions/permissionService.js";
import { installUnit } from "../businessUnits/businessUnitService.js";
import { BUSINESS_UNITS } from "../businessUnits/registry.js";
import { seedSystemRolesForTenant, getRole } from "../roles/roleService.js";
import { generateUniqueSlug } from "./slug.js";

const router = Router();

const registerTenantSchema = z.object({
  name: z.string().min(1),
  ownerEmail: z.string().email(),
  ownerPassword: z.string().min(8),
  // Which Business Units to install at signup — defaults to just
  // Accommodation, preserving today's exact behavior for any caller that
  // omits this (every tenant before this field existed WAS a hotel). This
  // is the "clean path for future onboarding" — the actual multi-step
  // "what does your business do" wizard UI is a separate, later piece of
  // work; this field is what it would call.
  businessUnitIds: z.array(z.string()).min(1).default(["accommodation"]),
});

router.post(
  "/tenants",
  asyncHandler(async (req, res) => {
    const parsed = registerTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const registeredIds = new Set(BUSINESS_UNITS.map((u) => u.id));
    const unknownIds = parsed.data.businessUnitIds.filter((id) => !registeredIds.has(id));
    if (unknownIds.length > 0) {
      res.status(400).json({ error: `Unknown business unit id(s): ${unknownIds.join(", ")}` });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.ownerPassword, 10);
    // Every tenant gets a working public site the instant they sign up —
    // no domain, no deployment, no developer step. The slug is what makes
    // that possible: {slug}.{platform domain} resolves straight to them.
    const slug = await generateUniqueSlug(parsed.data.name);

    try {
      // Tenant+Owner creation, permission seeding, role seeding, and every
      // requested Business Unit install all happen inside one transaction
      // now — previously these were 3 separate round-trips, so a tenant
      // could end up half-initialized (created, but with no permissions or
      // Business Units) if a later step threw. withTenant's existingTx
      // param (see shared/db/tenantContext.ts) is what makes this possible
      // without nesting a nested $transaction inside this one.
      const tenant = await prisma.$transaction(async (tx) => {
        const created = await tx.tenant.create({
          data: {
            name: parsed.data.name,
            slug,
            users: {
              create: {
                email: parsed.data.ownerEmail,
                passwordHash,
                role: "OWNER",
              },
            },
          },
        });
        await seedDefaultPermissionsForTenant(created.id, tx);
        await seedSystemRolesForTenant(created.id, tx);
        for (const businessUnitId of parsed.data.businessUnitIds) {
          await installUnit(created.id, businessUnitId, "ACTIVE", tx);
        }
        return created;
      });

      res.status(201).json(tenant);
    } catch (error) {
      // User.email is unique across the whole platform, not just within a
      // tenant — a staff member at an existing property signing up for a
      // brand-new one with the same email hits this constraint. Previously
      // unhandled, surfacing as a raw 500 with no real explanation.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "An account with this email already exists — sign in instead, or use a different email." });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/tenants/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenant = await prisma.tenant.findUniqueOrThrow({
      where: { id: req.auth!.tenantId },
      select: { id: true, name: true, slug: true, domain: true, enabledFacilityTypes: true },
    });
    res.json(tenant);
  }),
);

const updateTenantDomainSchema = z.object({
  domain: z
    .string()
    .min(1)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Enter a plain domain, e.g. barakasuites.co.ke")
    .transform((d) => d.toLowerCase()),
});

router.patch(
  "/tenants/me/domain",
  requireAuth,
  requirePermission("settings"),
  asyncHandler(async (req, res) => {
    const parsed = updateTenantDomainSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const tenant = await prisma.tenant.update({
        where: { id: req.auth!.tenantId },
        data: { domain: parsed.data.domain },
        select: { id: true, name: true, slug: true, domain: true },
      });
      res.json(tenant);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "That domain is already connected to another property" });
        return;
      }
      throw error;
    }
  }),
);

const facilityTypeSchema = z.enum(["EVENT_SPACE", "CONFERENCE_ROOM", "POOL", "GYM", "SPA", "RESTAURANT_TABLE", "OTHER"]);
const updateFacilityTypesSchema = z.object({ enabledFacilityTypes: z.array(facilityTypeSchema) });

// Previously a Super Admin-only lever (a plan-gating tool) — now that the
// Super Admin console is retired, an Owner enables whichever facility
// types their own property actually offers, directly.
router.patch(
  "/tenants/me/facility-types",
  requireAuth,
  requirePermission("settings"),
  asyncHandler(async (req, res) => {
    const parsed = updateFacilityTypesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenant = await prisma.tenant.update({
      where: { id: req.auth!.tenantId },
      data: { enabledFacilityTypes: parsed.data.enabledFacilityTypes },
      select: { id: true, name: true, slug: true, domain: true, enabledFacilityTypes: true },
    });
    res.json(tenant);
  }),
);

// role used to be a hardcoded 7-value zod enum (roles were a closed
// UserRole Postgres enum then) — now a plain string, validated at request
// time against this tenant's real Role rows (see below), same treatment as
// permissionRoutes.ts's PUT /role-permissions.
const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.string().min(1),
});

// Users has no RLS policy (login must look up an email before any tenant
// context exists — see prisma/schema.prisma), so every query here filters
// by tenantId explicitly instead of relying on withTenant.
router.post(
  "/staff",
  requireAuth,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = createStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;

    const role = await getRole(tenantId, parsed.data.role);
    if (!role) {
      res.status(400).json({ error: `No role "${parsed.data.role}" exists for this organization` });
      return;
    }
    // Can't provision a new Owner or the AI_SERVICE machine account via
    // staff creation — matches the original hardcoded enum's exclusion of
    // both from its literal list.
    if (role.bypassesPermissionChecks) {
      res.status(400).json({ error: `Staff can't be created with the "${role.name}" role` });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    try {
      const user = await prisma.user.create({
        data: { tenantId, email: parsed.data.email, passwordHash, role: parsed.data.role },
        select: { id: true, email: true, role: true, createdAt: true },
      });
      res.status(201).json(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "A user with this email already exists" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/staff",
  requireAuth,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const staff = await prisma.user.findMany({
      where: { tenantId },
      select: { id: true, email: true, role: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    res.json(staff);
  }),
);

export default router;
