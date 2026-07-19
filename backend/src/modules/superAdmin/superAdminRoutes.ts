import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireSuperAdmin } from "./superAdminMiddleware.js";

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

export default router;
