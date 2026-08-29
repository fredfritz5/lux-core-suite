import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listAttendance, checkIn, checkOut, MemberPropertyMismatchError, MemberNotActiveError } from "./gymAttendanceService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/attendance",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.attendance.view"),
  asyncHandler(async (req, res) => {
    res.json(await listAttendance(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const checkInSchema = z.object({ memberId: z.string().min(1) });

router.post(
  "/gym/attendance/check-in",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.attendance.manage"),
  asyncHandler(async (req, res) => {
    const parsed = checkInSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      res.status(201).json(await checkIn(req.auth!.tenantId, propertyId, parsed.data.memberId));
    } catch (error) {
      if (error instanceof MemberPropertyMismatchError || error instanceof MemberNotActiveError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/gym/attendance/:id/check-out",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.attendance.manage"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await checkOut(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Attendance record not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
