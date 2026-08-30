import { Router } from "express";
import { z } from "zod";
import { Prisma, ConferenceVenueAmenity } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listVenues,
  createVenue,
  updateVenue,
  deleteVenue,
  addSeatingConfiguration,
  removeSeatingConfiguration,
  getDashboardStats,
} from "./conferenceEventsService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/conference-events/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Venues ---

router.get(
  "/conference-events/venues",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.venues.view"),
  asyncHandler(async (req, res) => {
    const venues = await listVenues(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(venues);
  }),
);

const createVenueSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive(),
  displayOrder: z.coerce.number().int().optional(),
  amenities: z.array(z.nativeEnum(ConferenceVenueAmenity)).optional(),
});

router.post(
  "/conference-events/venues",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.venues.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createVenueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const venue = await createVenue(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(venue);
  }),
);

const updateVenueSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  amenities: z.array(z.nativeEnum(ConferenceVenueAmenity)).optional(),
});

router.patch(
  "/conference-events/venues/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.venues.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateVenueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const venue = await updateVenue(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(venue);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Venue not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/conference-events/venues/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.venues.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteVenue(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Venue not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Seating Configurations ---

const addSeatingConfigurationSchema = z.object({
  name: z.string().min(1),
  capacity: z.coerce.number().int().positive(),
});

router.post(
  "/conference-events/venues/:id/seating-configurations",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.venues.manage"),
  asyncHandler(async (req, res) => {
    const parsed = addSeatingConfigurationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const config = await addSeatingConfiguration(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(config);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Venue not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/conference-events/venues/:id/seating-configurations/:configId",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.venues.manage"),
  asyncHandler(async (req, res) => {
    try {
      await removeSeatingConfiguration(req.auth!.tenantId, req.params.id, req.params.configId, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Venue not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
