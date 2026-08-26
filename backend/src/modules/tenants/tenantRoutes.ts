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
import {
  createSubscription,
  checkBranchLimit,
  PlanEntitlementError,
  BranchLimitExceededError,
  SubscriptionPlanNotFoundError,
} from "../subscriptions/subscriptionService.js";

const router = Router();

const branchSchema = z.object({
  name: z.string().min(1),
  address: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  // Per-branch Business Unit selection — omitted means "everything the
  // signup selected overall" (falls back to the top-level businessUnitIds
  // below), so a caller that never mentions per-branch selection gets
  // identical behavior to before this field existed.
  businessUnitIds: z.array(z.string()).optional(),
});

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
  // Both new, both optional — omitting either preserves today's exact
  // behavior byte-for-byte (no Subscription created, Business Units
  // install tenant-wide) for every existing caller (Super Admin's own
  // tenant creation, this session's test scripts, any pre-onboarding
  // client). A real onboarding flow passes both.
  planId: z.string().optional(),
  // Kept for exact backward compatibility with every caller that predates
  // multi-branch onboarding — treated as a one-element `properties` array
  // internally. A caller that passes `properties` instead gets one Property
  // per array entry, each with its own Business Unit installs (Phase D2.5:
  // Branch-First Customer Experience).
  property: z
    .object({
      name: z.string().min(1),
      address: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email().optional(),
    })
    .optional(),
  properties: z.array(branchSchema).optional(),
});

router.post(
  "/tenants",
  asyncHandler(async (req, res) => {
    const parsed = registerTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    // Normalize to one branches array up front — properties[] wins when
    // given; the singular property (or none at all) behaves exactly as
    // it always has, just expressed as a 0- or 1-element array.
    let branches: z.infer<typeof branchSchema>[] = [];
    if (parsed.data.properties) {
      branches = parsed.data.properties;
    } else if (parsed.data.property) {
      const singleProperty: z.infer<typeof branchSchema> = { ...parsed.data.property, businessUnitIds: undefined };
      branches = [singleProperty];
    }

    const registeredIds = new Set(BUSINESS_UNITS.map((u) => u.id));
    const allRequestedIds = new Set(parsed.data.businessUnitIds);
    for (const branch of branches) {
      for (const id of branch.businessUnitIds ?? []) allRequestedIds.add(id);
    }
    const unknownIds = [...allRequestedIds].filter((id) => !registeredIds.has(id));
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
      // Tenant+Owner creation, permission seeding, role seeding, Property
      // creation, Business Unit installs, and Subscription+entitlement
      // creation all happen inside one transaction — a tenant can never end
      // up half-initialized (created, but missing permissions, its
      // Property, its Business Units, or its Subscription) if a later step
      // throws. withTenant's existingTx param (see shared/db/tenantContext.ts)
      // is what makes composing installUnit/createSubscription in here
      // possible without nesting a nested $transaction inside this one.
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

        // A brand-new tenant has no Subscription row yet, so the branch
        // limit is checked against the plan it's about to subscribe to
        // (checkBranchLimit, a pure function) rather than assertBranchLimit
        // (which looks up an existing Subscription — for POST /properties
        // adding a branch to an already-provisioned tenant instead).
        if (parsed.data.planId && branches.length > 0) {
          const plan = await tx.subscriptionPlan.findUnique({ where: { id: parsed.data.planId } });
          if (!plan) throw new SubscriptionPlanNotFoundError(parsed.data.planId);
          checkBranchLimit(plan, 0, branches.length);
        }

        // Each branch is created before its own Business Unit installs so
        // its id is available to scope them — onboarding that creates a
        // specific Property prefers property-scoped installation over
        // tenant-wide (Section 14's documented rule). A branch with no
        // explicit businessUnitIds gets the signup's overall selection —
        // the exact one-property, tenant-wide-selection behavior every
        // pre-D2.5 caller already relies on.
        for (const branch of branches) {
          const { businessUnitIds: branchUnitIds, ...propertyFields } = branch;
          const property = await tx.property.create({ data: { tenantId: created.id, ...propertyFields } });
          for (const businessUnitId of branchUnitIds ?? parsed.data.businessUnitIds) {
            await installUnit(created.id, businessUnitId, "ACTIVE", tx, property.id);
          }
        }

        // No branch at all (an internal/Super-Admin tenant with no
        // Property yet) still gets its tenant-wide Business Unit installs,
        // exactly as before branches existed as a concept.
        if (branches.length === 0) {
          for (const businessUnitId of parsed.data.businessUnitIds) {
            await installUnit(created.id, businessUnitId, "ACTIVE", tx, undefined);
          }
        }

        if (parsed.data.planId) {
          await createSubscription(created.id, parsed.data.planId, [...allRequestedIds], tx);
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
      // Never silently trim the Business Unit selection to fit the plan —
      // report exactly why the request was rejected instead.
      if (error instanceof PlanEntitlementError) {
        res.status(400).json({ error: error.message });
        return;
      }
      // Same "explain, never trim" rule for branch count over the plan's
      // maxProperties — never silently create fewer branches than requested.
      if (error instanceof BranchLimitExceededError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof SubscriptionPlanNotFoundError) {
        res.status(400).json({ error: `No subscription plan found with id "${error.message}"` });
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
  // Phase D3 — staff profile fields, all optional at creation time (a
  // manager can create the login first and fill the rest in later via
  // PATCH /staff/:id, same as how a Property's address/phone/email are
  // all optional at creation).
  fullName: z.string().min(1).optional(),
  employeeNumber: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  hireDate: z.coerce.date().optional(),
  managerId: z.string().min(1).optional(),
  primaryPropertyId: z.string().min(1).optional(),
  primaryBusinessUnitId: z.string().min(1).optional(),
});

const staffSelect = {
  id: true,
  email: true,
  role: true,
  createdAt: true,
  fullName: true,
  employeeNumber: true,
  jobTitle: true,
  phone: true,
  hireDate: true,
  employmentStatus: true,
  managerId: true,
  primaryPropertyId: true,
  primaryBusinessUnitId: true,
} as const;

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
    const { email, password: _password, role: roleKey, ...profile } = parsed.data;

    try {
      const user = await prisma.user.create({
        data: { tenantId, email, passwordHash, role: roleKey, ...profile },
        select: staffSelect,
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
    // Phase D3 — optional ?propertyId= filters to staff primarily based
    // at that branch, same query-param convention used everywhere else
    // in this codebase; omitted returns every staff account tenant-wide,
    // unchanged from before this field existed.
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const staff = await prisma.user.findMany({
      where: { tenantId, primaryPropertyId: propertyId },
      select: staffSelect,
      orderBy: { createdAt: "asc" },
    });
    res.json(staff);
  }),
);

// Phase D3 — general profile edit, deliberately separate from email/
// password/role, which stay untouched here (no route changes any of
// those three today — email/role changes would need their own
// deliberate handling around uniqueness/permission re-seeding that's out
// of scope for this pass, and password reset already has its own flow
// elsewhere).
const updateStaffSchema = z.object({
  fullName: z.string().min(1).optional(),
  employeeNumber: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  hireDate: z.coerce.date().optional(),
  managerId: z.string().min(1).nullable().optional(),
  primaryPropertyId: z.string().min(1).nullable().optional(),
  primaryBusinessUnitId: z.string().min(1).nullable().optional(),
});

router.patch(
  "/staff/:id",
  requireAuth,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, tenantId }, select: { id: true } });
    if (!existing) {
      res.status(404).json({ error: "Staff member not found" });
      return;
    }
    const user = await prisma.user.update({ where: { id: req.params.id }, data: parsed.data, select: staffSelect });
    res.json(user);
  }),
);

const updateStaffStatusSchema = z.object({ employmentStatus: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]) });

router.patch(
  "/staff/:id/status",
  requireAuth,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStaffStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, tenantId }, select: { id: true } });
    if (!existing) {
      res.status(404).json({ error: "Staff member not found" });
      return;
    }
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { employmentStatus: parsed.data.employmentStatus },
      select: staffSelect,
    });
    res.json(user);
  }),
);

export default router;
