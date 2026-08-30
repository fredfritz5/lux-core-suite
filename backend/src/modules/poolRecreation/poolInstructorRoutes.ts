import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listInstructors,
  createInstructor,
  updateInstructor,
  deleteInstructor,
  linkInstructorToStaff,
  StaffPropertyMismatchError,
} from "./poolInstructorService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/pool-recreation/instructors",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.instructors.view"),
  asyncHandler(async (req, res) => {
    const instructors = await listInstructors(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(instructors);
  }),
);

const createInstructorSchema = z.object({
  name: z.string().min(1),
  bio: z.string().optional(),
  specialties: z.array(z.string()).optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/pool-recreation/instructors",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.instructors.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createInstructorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const instructor = await createInstructor(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(instructor);
  }),
);

const updateInstructorSchema = z.object({
  name: z.string().min(1).optional(),
  bio: z.string().optional(),
  specialties: z.array(z.string()).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/pool-recreation/instructors/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.instructors.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateInstructorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const instructor = await updateInstructor(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(instructor);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Instructor not found" });
        return;
      }
      throw error;
    }
  }),
);

const linkStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/pool-recreation/instructors/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.instructors.manage"),
  asyncHandler(async (req, res) => {
    const parsed = linkStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const instructor = await linkInstructorToStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(instructor);
    } catch (error) {
      if (error instanceof StaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Instructor or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/instructors/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.instructors.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteInstructor(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Instructor not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
