import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { seedDefaultPermissionsForTenant } from "../permissions/permissionService.js";
import { generateUniqueSlug } from "./slug.js";
import { deleteProperty, PropertyHasHistoryError } from "./propertyService.js";

const router = Router();

const registerTenantSchema = z.object({
  name: z.string().min(1),
  ownerEmail: z.string().email(),
  ownerPassword: z.string().min(8),
});

router.post(
  "/tenants",
  asyncHandler(async (req, res) => {
    const parsed = registerTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.ownerPassword, 10);
    // Every tenant gets a working public site the instant they sign up —
    // no domain, no deployment, no developer step. The slug is what makes
    // that possible: {slug}.{platform domain} resolves straight to them.
    const slug = await generateUniqueSlug(parsed.data.name);

    try {
      const tenant = await prisma.tenant.create({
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
      await seedDefaultPermissionsForTenant(tenant.id);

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

router.post(
  "/properties",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ name: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const property = await withTenant(tenantId, (tx) =>
      tx.property.create({ data: { tenantId, name: parsed.data.name } }),
    );
    res.status(201).json(property);
  }),
);

router.get(
  "/properties",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const properties = await withTenant(tenantId, (tx) =>
      tx.property.findMany({ orderBy: { createdAt: "asc" } }),
    );
    res.json(properties);
  }),
);

router.delete(
  "/properties/:id",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    try {
      await deleteProperty(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof PropertyHasHistoryError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/room-types",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        propertyId: z.string(),
        name: z.string().min(1),
        basePrice: z.coerce.number().positive(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const roomType = await withTenant(tenantId, (tx) =>
      tx.roomType.create({ data: { tenantId, ...parsed.data } }),
    );
    res.status(201).json(roomType);
  }),
);

router.get(
  "/room-types",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const roomTypes = await withTenant(tenantId, (tx) =>
      tx.roomType.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { createdAt: "asc" } }),
    );
    res.json(roomTypes);
  }),
);

router.post(
  "/rooms",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ propertyId: z.string(), roomTypeId: z.string(), label: z.string().min(1) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const room = await withTenant(tenantId, (tx) =>
      tx.room.create({ data: { tenantId, ...parsed.data } }),
    );
    res.status(201).json(room);
  }),
);

router.get(
  "/rooms",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const rooms = await withTenant(tenantId, (tx) =>
      tx.room.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: {
          roomType: true,
          property: true,
          assignedTo: { select: { id: true, email: true } },
        },
        orderBy: { label: "asc" },
      }),
    );
    res.json(rooms);
  }),
);

const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"]),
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
