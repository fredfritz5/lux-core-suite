import { Router } from "express";
import { z } from "zod";
import { AccommodationOperatingModel } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireVerifiedBusinessOwner } from "../auth/businessOwnerMiddleware.js";
import {
  clearAccommodationModelOverride,
  getModelConfiguration,
  ModelDeactivationBlockedError,
  NoActiveModelError,
  setAccommodationModels,
} from "./accommodationModelService.js";
import { getSetupStatus } from "./setupStatusService.js";
import { InvalidModelSettingsError } from "./accommodationModels.js";

const router = Router();
const modelInput = z.object({
  activeModels: z.array(z.nativeEnum(AccommodationOperatingModel)).min(1).max(5),
  settings: z.record(z.nativeEnum(AccommodationOperatingModel), z.unknown()).optional(),
});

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
router.put(
  "/owner/accommodation/models",
  requireAuth,
  requireVerifiedBusinessOwner,
  asyncHandler(async (req, res) => {
    const parsed = modelInput.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    if (propertyId && !(await accommodationProperty(tenantId, propertyId))) {
      res.status(404).json({ error: "Accommodation branch not found." });
      return;
    }
    try {
      const effective = await setAccommodationModels({
        tenantId,
        scope: propertyId ? "PROPERTY" : "TENANT_DEFAULT",
        propertyId,
        activeModels: parsed.data.activeModels,
        settings: parsed.data.settings as Partial<Record<AccommodationOperatingModel, unknown>> | undefined,
        actorStaffId: await resolveStaffIdForUser(tenantId, req.auth!.userId),
      });
      res.json({ scope: propertyId ? "PROPERTY" : "TENANT_DEFAULT", effective });
    } catch (error) {
      if (error instanceof NoActiveModelError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof InvalidModelSettingsError) {
        res.status(400).json({ error: error.message, model: error.model, issues: error.issues });
        return;
      }
      if (error instanceof ModelDeactivationBlockedError) {
        res.status(409).json({
          error: error.message,
          code: "MODEL_HAS_FUTURE_COMMITMENTS",
          propertyId: error.propertyId,
          commitments: error.commitments,
        });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/owner/accommodation/models/property-override",
  requireAuth,
  requireVerifiedBusinessOwner,
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    if (!propertyId) {
      res.status(400).json({ error: "Choose a branch before resetting its override." });
      return;
    }
    if (!(await accommodationProperty(req.auth!.tenantId, propertyId))) {
      res.status(404).json({ error: "Accommodation branch not found." });
      return;
    }
    try {
      const effective = await clearAccommodationModelOverride({ tenantId: req.auth!.tenantId, propertyId });
      res.json({ scope: "PROPERTY", effective });
    } catch (error) {
      if (error instanceof ModelDeactivationBlockedError) {
        res.status(409).json({ error: error.message, code: "MODEL_HAS_FUTURE_COMMITMENTS", propertyId, commitments: error.commitments });
        return;
      }
      throw error;
    }
  }),
);

export default router;
