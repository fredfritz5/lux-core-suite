import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listLocations, createLocation, updateLocation, deleteLocation, TransferLocationInUseError } from "./transportationLocationService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/transportation/locations",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.locations.view"),
  asyncHandler(async (req, res) => {
    const locations = await listLocations(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(locations);
  }),
);

const locationTypeEnum = z.enum(["PICKUP", "DROPOFF", "AIRPORT", "OTHER"]);

const createLocationSchema = z.object({
  name: z.string().min(1),
  address: z.string().optional(),
  type: locationTypeEnum.optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/transportation/locations",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.locations.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createLocationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const location = await createLocation(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(location);
  }),
);

const updateLocationSchema = z.object({
  name: z.string().min(1).optional(),
  address: z.string().optional(),
  type: locationTypeEnum.optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/transportation/locations/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.locations.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateLocationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const location = await updateLocation(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(location);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Location not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/transportation/locations/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.locations.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteLocation(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof TransferLocationInUseError) {
        res.status(409).json({ error: "This location is used as a pickup or dropoff point by one or more services. Update or remove those first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Location not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
