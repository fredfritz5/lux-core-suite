import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma, AccommodationOperatingModel } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireVerifiedBusinessOwner } from "../auth/businessOwnerMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { hasPermission } from "../permissions/permissionService.js";
import { attachPropertyContext, getUserBranchScope, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { getModelConfiguration, MODELS_RETIRED_RESPONSE } from "./accommodationModelService.js";
import { getSetupStatus } from "./setupStatusService.js";
import { getPropertyModelReadiness } from "./modelReadiness.js";
import { getGuidedSetup } from "./guidedSetup.js";
import {
  BuildingCodeTakenError,
  BuildingHasCommitmentsError,
  createBuilding,
  listBuildings,
  presentBuilding,
  setBuildingActive,
  updateBuilding,
} from "./buildingService.js";
import { InventoryValidationError } from "./inventoryErrors.js";
import { formatDate } from "./stayDates.js";

// P2 Package 1 (A1 backend + A2) — Accommodation configuration routes.
// Mounted by the Accommodation Business Unit definition through
// gateRouter("accommodation", …), so every route here already runs
// requireAuth → attachPropertyContext → requireBusinessUnit (entitlement +
// active installation) before its own permission check. tenantId and
// propertyId always come from the verified session and the enforced
// property context — never from the request body.

const router = Router();

function isNotFound(error: unknown): boolean {
  return (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") || error instanceof PropertyMismatchError;
}

function describeCommitments(commitments: { kind: string; roomId: string; startDate: Date; endDate: Date | null }[]) {
  return commitments.slice(0, 20).map((c) => ({ kind: c.kind, roomId: c.roomId, startDate: formatDate(c.startDate), endDate: c.endDate ? formatDate(c.endDate) : null }));
}

// ------------------------------------------------------------------ models

// Any authenticated member of the property may read which models are
// active (navigation and labels depend on it); nothing here is sensitive.
router.get(
  "/accommodation/models",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    res.json(await getModelConfiguration(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

// Retired (AC-S2): models are no longer configurable. Kept as an explicit 410 so an old client gets a clear answer.
router.put("/accommodation/models", requireAuth, attachPropertyContext, requireVerifiedBusinessOwner, (_req, res) => {
  res.status(410).json(MODELS_RETIRED_RESPONSE);
});

router.delete("/accommodation/models/property-override", requireAuth, attachPropertyContext, requireVerifiedBusinessOwner, (_req, res) => {
  res.status(410).json(MODELS_RETIRED_RESPONSE);
});

router.get(
  "/accommodation/setup-status",
  requireAuth,
  attachPropertyContext,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    res.json(await getSetupStatus(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

// UX-3 — the guided setup: six plain-language steps derived from what is saved at this branch (so it is
// resumable by construction), ending in "open for bookings" which is true only when a model is READY.
router.get(
  "/accommodation/guided-setup",
  requireAuth,
  attachPropertyContext,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const propertyId = req.propertyContext?.propertyId;
    if (!propertyId) {
      res.status(400).json({ error: "Select a branch to see its setup.", code: "BRANCH_REQUIRED" });
      return;
    }
    res.json(await getGuidedSetup(req.auth!.tenantId, propertyId));
  }),
);

// UX-2 — which stage each enabled model has really reached at this branch (enabled / set up / ready),
// and exactly what is missing. Server-derived; read-only; same authority as setup-status.
router.get(
  "/accommodation/model-readiness",
  requireAuth,
  attachPropertyContext,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const propertyId = req.propertyContext?.propertyId;
    if (!propertyId) {
      res.status(400).json({ error: "Select a branch to see which models are ready.", code: "BRANCH_REQUIRED" });
      return;
    }
    res.json(await getPropertyModelReadiness(req.auth!.tenantId, propertyId));
  }),
);

// --------------------------------------------------------------- buildings

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const buildingFields = {
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  region: optionalText(100),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Use a two-letter ISO country code, e.g. KE").nullable().optional(),
  postalCode: optionalText(20),
  latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
  longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
  accessInstructions: z.string().max(2000).nullable().optional(),
};
const coordinatesPaired = (v: { latitude?: number | null; longitude?: number | null }) =>
  (v.latitude === undefined) === (v.longitude === undefined) && (v.latitude === null) === (v.longitude === null);

const createBuildingSchema = z
  .object({ propertyId: z.string().optional(), name: z.string().trim().min(1).max(120), code: z.string().trim().min(1).max(32), ...buildingFields })
  .refine(coordinatesPaired, { message: "Provide both latitude and longitude, or neither.", path: ["latitude"] });
const updateBuildingSchema = z
  .object({ name: z.string().trim().min(1).max(120).optional(), code: z.string().trim().min(1).max(32).optional(), ...buildingFields })
  .refine(coordinatesPaired, { message: "Provide both latitude and longitude, or neither.", path: ["latitude"] });

async function canSeeAccess(req: Request): Promise<boolean> {
  return hasPermission(req.auth!.tenantId, req.auth!.role, "accommodation.inventory.manage");
}

router.get(
  "/buildings",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const buildings = await listBuildings(req.auth!.tenantId, req.propertyContext?.propertyId);
    const canSee = await canSeeAccess(req);
    res.json(buildings.map((b) => presentBuilding(b, canSee)));
  }),
);

router.post(
  "/buildings",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createBuildingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = req.propertyContext?.propertyId;
    if (!propertyId) {
      res.status(400).json({ error: "Select a property before adding a building." });
      return;
    }
    const { propertyId: _ignored, ...input } = parsed.data;
    try {
      const building = await createBuilding(req.auth!.tenantId, propertyId, input);
      res.status(201).json(presentBuilding(building, true));
    } catch (error) {
      if (error instanceof BuildingCodeTakenError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/buildings/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateBuildingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const building = await updateBuilding(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId, parsed.data);
      res.json(presentBuilding(building, true));
    } catch (error) {
      if (isNotFound(error)) {
        res.status(404).json({ error: "Building not found" });
        return;
      }
      if (error instanceof BuildingCodeTakenError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

function buildingStatusHandler(active: boolean) {
  return asyncHandler(async (req: Request, res: Response) => {
    try {
      const building = await setBuildingActive(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId, active);
      res.json(presentBuilding(building, true));
    } catch (error) {
      if (isNotFound(error)) {
        res.status(404).json({ error: "Building not found" });
        return;
      }
      if (error instanceof BuildingHasCommitmentsError) {
        res.status(409).json({ error: error.message, code: "BUILDING_HAS_FUTURE_COMMITMENTS", commitments: describeCommitments(error.commitments) });
        return;
      }
      throw error;
    }
  });
}

router.patch("/buildings/:id/deactivate", requireAuth, attachPropertyContext, requirePermission("accommodation.inventory.manage"), buildingStatusHandler(false));
router.patch("/buildings/:id/reactivate", requireAuth, attachPropertyContext, requirePermission("accommodation.inventory.manage"), buildingStatusHandler(true));

// -------------------------------------------------------- unit eligibility

// Retired (AC-S2): unit eligibility no longer exists; every room is sellable. Explicit 410 for old clients.
router.put("/rooms/:id/eligibility", requireAuth, attachPropertyContext, requirePermission("accommodation.inventory.manage"), (_req, res) => {
  res.status(410).json(MODELS_RETIRED_RESPONSE);
});

export default router;
