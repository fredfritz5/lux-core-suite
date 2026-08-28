import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listTherapists,
  createTherapist,
  updateTherapist,
  deleteTherapist,
  setTherapistAvailability,
  linkTherapistToStaff,
  StaffPropertyMismatchError,
} from "./spaTherapistService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/spa/therapists",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.therapists.view"),
  asyncHandler(async (req, res) => {
    const therapists = await listTherapists(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(therapists);
  }),
);

const createTherapistSchema = z.object({
  name: z.string().min(1),
  bio: z.string().optional(),
  specialties: z.array(z.string()).optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/spa/therapists",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.therapists.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTherapistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const therapist = await createTherapist(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(therapist);
  }),
);

const updateTherapistSchema = z.object({
  name: z.string().min(1).optional(),
  bio: z.string().optional(),
  specialties: z.array(z.string()).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/spa/therapists/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.therapists.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTherapistSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const therapist = await updateTherapist(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(therapist);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Therapist not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/spa/therapists/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.therapists.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteTherapist(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Therapist not found" });
        return;
      }
      throw error;
    }
  }),
);

const setAvailabilitySchema = z.object({
  days: z.array(
    z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
    }),
  ),
});

router.put(
  "/spa/therapists/:id/availability",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.therapists.manage"),
  asyncHandler(async (req, res) => {
    const parsed = setAvailabilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const availability = await setTherapistAvailability(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.days,
        req.propertyContext?.propertyId,
      );
      res.json(availability);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Therapist not found" });
        return;
      }
      throw error;
    }
  }),
);

const linkStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/spa/therapists/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.therapists.manage"),
  asyncHandler(async (req, res) => {
    const parsed = linkStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const therapist = await linkTherapistToStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(therapist);
    } catch (error) {
      if (error instanceof StaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Therapist or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
