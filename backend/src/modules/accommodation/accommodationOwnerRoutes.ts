import { Router } from "express";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireVerifiedBusinessOwner } from "../auth/businessOwnerMiddleware.js";
import { getModelConfiguration, MODELS_RETIRED_RESPONSE } from "./accommodationModelService.js";
import { getSetupStatus } from "./setupStatusService.js";

const router = Router();

async function accommodationProperty(tenantId: string, propertyId: string) {
  return withTenant(tenantId, async (tx) =>
    tx.property.findFirst({
      where: {
        id: propertyId,
        businessUnitInstallations: {
          some: { businessUnitId: "accommodation", status: "ACTIVE" },
        },
      },
      select: { id: true },
    }),
  );
}

router.get(
  "/owner/accommodation/portfolio",
  requireAuth,
  requireVerifiedBusinessOwner,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const properties = await withTenant(tenantId, (tx) =>
      tx.property.findMany({
        where: {
          businessUnitInstallations: {
            some: { businessUnitId: "accommodation", status: "ACTIVE" },
          },
        },
        select: { id: true, name: true, status: true },
        orderBy: { createdAt: "asc" },
      }),
    );
    const [organizationModels, branches] = await Promise.all([
      getModelConfiguration(tenantId, undefined),
      Promise.all(
        properties.map(async (property) => {
          const [setup] = (await getSetupStatus(tenantId, property.id)).properties;
          const models = await getModelConfiguration(tenantId, property.id);
          return { property, setup, models };
        }),
      ),
    ]);
    res.json({ organizationModels, branches });
  }),
);

// A missing propertyId changes only the organization default. A supplied
// propertyId may change only that same-tenant branch's complete override.
// Retired (AC-S2): models are no longer configurable. Kept as an explicit 410 so an old client gets a clear answer.
router.put("/owner/accommodation/models", requireAuth, requireVerifiedBusinessOwner, (_req, res) => {
  res.status(410).json(MODELS_RETIRED_RESPONSE);
});

router.delete("/owner/accommodation/models/property-override", requireAuth, requireVerifiedBusinessOwner, (_req, res) => {
  res.status(410).json(MODELS_RETIRED_RESPONSE);
});

export default router;
