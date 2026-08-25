import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireSuperAdmin } from "./superAdminMiddleware.js";
import {
  listCatalog,
  listAllInstallationsForSuperAdmin,
  installUnit,
  setStatus,
  getConfig,
  setConfig,
  BusinessUnitNotFoundError,
  BusinessUnitAlreadyInstalledError,
} from "../businessUnits/businessUnitService.js";
import {
  listPlans,
  getSubscriptionForSuperAdmin,
  listAllSubscriptionsForSuperAdmin,
  changePlan,
  setSubscriptionStatus,
  DowngradeBlockedError,
  SubscriptionPlanNotFoundError,
  SubscriptionNotFoundError,
} from "../subscriptions/subscriptionService.js";

const router = Router();

// tenants has no RLS (same reasoning as users/event_log — something has to
// be able to see across tenants, and this is that one deliberate place),
// so the list itself is a plain query. But every OTHER table a tenant owns
// (rooms, reservations, payments...) still has real RLS with no bypass for
// anyone, super admin included — so per-tenant stats have to go through
// withTenant() once per tenant, exactly like the OTA sync poller already
// does for the same structural reason. Small tenant counts today make the
// per-tenant round trip cheap; nothing here runs on a hot path.
router.get(
  "/super-admin/tenants",
  requireSuperAdmin,
  asyncHandler(async (_req, res) => {
    const tenants = await prisma.tenant.findMany({ orderBy: { createdAt: "desc" } });

    const withStats = await Promise.all(
      tenants.map(async (tenant) => {
        const stats = await withTenant(tenant.id, async (tx) => {
          const [propertyCount, roomCount, reservationCount, revenue] = await Promise.all([
            tx.property.count(),
            tx.room.count(),
            tx.reservation.count(),
            tx.payment.aggregate({ _sum: { amount: true }, where: { status: "COMPLETED" } }),
          ]);
          return {
            propertyCount,
            roomCount,
            reservationCount,
            revenue: revenue._sum.amount ?? 0,
          };
        });

        return {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          domain: tenant.domain,
          createdAt: tenant.createdAt,
          suspendedAt: tenant.suspendedAt,
          enabledFacilityTypes: tenant.enabledFacilityTypes,
          ...stats,
        };
      }),
    );

    res.json(withStats);
  }),
);

router.patch(
  "/super-admin/tenants/:id/suspend",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const tenant = await prisma.tenant.update({
      where: { id: req.params.id },
      data: { suspendedAt: new Date() },
    });
    res.json(tenant);
  }),
);

router.patch(
  "/super-admin/tenants/:id/reactivate",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const tenant = await prisma.tenant.update({
      where: { id: req.params.id },
      data: { suspendedAt: null },
    });
    res.json(tenant);
  }),
);

const facilityTypesSchema = z.object({
  enabledFacilityTypes: z.array(
    z.enum(["EVENT_SPACE", "CONFERENCE_ROOM", "POOL", "GYM", "SPA", "RESTAURANT_TABLE", "OTHER"]),
  ),
});

// The plan/tier-gating lever: which facility types a tenant is even allowed
// to use. Setting the whole list at once (rather than one toggle-single-type
// endpoint) keeps this simple — the frontend just adds/removes one type from
// the array it already has and PATCHes the result.
router.patch(
  "/super-admin/tenants/:id/facility-types",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const parsed = facilityTypesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenant = await prisma.tenant.update({
      where: { id: req.params.id },
      data: { enabledFacilityTypes: parsed.data.enabledFacilityTypes },
    });
    res.json(tenant);
  }),
);

// Shows the full registry plus which tenants have which unit installed and
// its lifecycle status. Platform Consolidation Phase B: a unit can now be
// installed tenant-wide (propertyId null) or scoped to one property
// (propertyId set) — both still attach to the Organization row-wise, a
// property-scoped install is just an additional filter on the same table,
// not a different attachment point.
router.get(
  "/super-admin/business-units",
  requireSuperAdmin,
  asyncHandler(async (_req, res) => {
    const catalog = listCatalog().map(({ routers: _routers, ...metadata }) => metadata);
    const installations = (await listAllInstallationsForSuperAdmin()).map((row) => ({
      tenantId: row.tenant.id,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      businessUnitId: row.businessUnitId,
      propertyId: row.propertyId,
      status: row.status,
      installedAt: row.installedAt,
    }));
    res.json({ catalog, installations });
  }),
);

// A tenant's properties, for the property-scoped-install dropdown below —
// didn't exist before Phase B since Super Admin never needed to reason
// about individual properties, only tenants.
router.get(
  "/super-admin/tenants/:tenantId/properties",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const properties = await withTenant(req.params.tenantId, (tx) =>
      tx.property.findMany({ where: { tenantId: req.params.tenantId }, orderBy: { createdAt: "asc" } }),
    );
    res.json(properties);
  }),
);

// Cross-organization lifecycle control — Phase 2 expands the panel from
// read-only to real control, reusing the exact same service functions the
// Owner-facing routes use, just keyed by a URL :tenantId instead of
// req.auth.tenantId. Deliberately no hotel-operational controls added
// anywhere in this file: Super Admin controls the platform (which units
// exist, who has what installed, at what status), Organization users
// operate the business (what Front Desk/Reservations/etc. actually do).
const superAdminInstallSchema = z.object({ propertyId: z.string().optional() });

router.post(
  "/super-admin/tenants/:tenantId/business-units/:businessUnitId/install",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const parsed = superAdminInstallSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      // propertyId omitted = tenant-wide install (unchanged default);
      // provided = scoped to exactly that property. See
      // businessUnitService.ts's isBusinessUnitActive comment for the
      // strict two-mode model this follows.
      await installUnit(req.params.tenantId, req.params.businessUnitId, "ACTIVE", undefined, parsed.data.propertyId);
      res.status(201).json({ installed: true });
    } catch (error) {
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.businessUnitId}"` });
        return;
      }
      if (error instanceof BusinessUnitAlreadyInstalledError) {
        res.status(409).json({ error: "Already installed" });
        return;
      }
      throw error;
    }
  }),
);

const superAdminSetStatusSchema = z.object({ status: z.enum(["ACTIVE", "SUSPENDED", "DISABLED"]), propertyId: z.string().optional() });

router.patch(
  "/super-admin/tenants/:tenantId/business-units/:businessUnitId",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const parsed = superAdminSetStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      // propertyId matters here: a tenant with both a tenant-wide and a
      // property-scoped install of the same unit has two distinct rows —
      // omitting propertyId would always target the tenant-wide one, even
      // when the caller means to change the property-scoped row.
      await setStatus(req.params.tenantId, req.params.businessUnitId, parsed.data.status, parsed.data.propertyId);
      res.json({ status: parsed.data.status });
    } catch (error) {
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.businessUnitId}"` });
        return;
      }
      throw error;
    }
  }),
);

const superAdminSetConfigSchema = z.object({ settings: z.record(z.string(), z.unknown()) });

router.patch(
  "/super-admin/tenants/:tenantId/business-units/:businessUnitId/config",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const parsed = superAdminSetConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      await setConfig(req.params.tenantId, req.params.businessUnitId, parsed.data.settings);
      res.json({ settings: parsed.data.settings });
    } catch (error) {
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.businessUnitId}"` });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/super-admin/tenants/:tenantId/business-units/:businessUnitId/config",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    try {
      const settings = await getConfig(req.params.tenantId, req.params.businessUnitId);
      res.json({ settings });
    } catch (error) {
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.businessUnitId}"` });
        return;
      }
      throw error;
    }
  }),
);

// --- Subscription visibility/control (Subscription/Entitlement foundation) ---
// Same cross-organization-lifecycle-control reasoning as the Business Unit
// section above: reuses subscriptionService.ts's own functions, keyed by a
// URL :tenantId instead of req.auth.tenantId, RLS-safe via withTenant
// inside those functions.

router.get(
  "/super-admin/subscription-plans",
  requireSuperAdmin,
  asyncHandler(async (_req, res) => {
    const plans = await listPlans();
    res.json(plans);
  }),
);

router.get(
  "/super-admin/subscriptions",
  requireSuperAdmin,
  asyncHandler(async (_req, res) => {
    const subscriptions = await listAllSubscriptionsForSuperAdmin();
    res.json(subscriptions);
  }),
);

router.get(
  "/super-admin/tenants/:tenantId/subscription",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const subscription = await getSubscriptionForSuperAdmin(req.params.tenantId);
    res.json(subscription);
  }),
);

const superAdminChangePlanSchema = z.object({ planId: z.string().min(1) });

router.patch(
  "/super-admin/tenants/:tenantId/subscription/plan",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const parsed = superAdminChangePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const result = await changePlan(req.params.tenantId, parsed.data.planId);
      res.json(result);
    } catch (error) {
      if (error instanceof DowngradeBlockedError) {
        res.status(409).json({ error: error.message, unitsRequiringDeselection: error.unitsRequiringDeselection });
        return;
      }
      if (error instanceof SubscriptionPlanNotFoundError || error instanceof SubscriptionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const superAdminSetSubscriptionStatusSchema = z.object({
  status: z.enum(["TRIAL", "PENDING", "ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELLED", "EXPIRED"]),
});

router.patch(
  "/super-admin/tenants/:tenantId/subscription/status",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const parsed = superAdminSetSubscriptionStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      await setSubscriptionStatus(req.params.tenantId, parsed.data.status);
      res.json({ status: parsed.data.status });
    } catch (error) {
      if (error instanceof SubscriptionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
