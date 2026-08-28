import { Router } from "express";
import { z } from "zod";
import { Prisma, ShiftAttendanceStatus, ShiftPeriod } from "@prisma/client";
import {
  listStaffShifts,
  createStaffShift,
  markShiftAttendance,
  deleteStaffShift,
  clockIn,
  clockOut,
} from "./staffShiftService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/staff-shifts",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const date = typeof req.query.date === "string" ? req.query.date : undefined;
    if (!date) {
      res.status(400).json({ error: "date is required" });
      return;
    }
    const shifts = await listStaffShifts(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, date });
    res.json(shifts);
  }),
);

const createSchema = z.object({
  propertyId: z.string(),
  staffId: z.string(),
  date: z.string(),
  period: z.nativeEnum(ShiftPeriod),
  note: z.string().optional(),
  scheduledStart: z.string().optional(),
  scheduledEnd: z.string().optional(),
});

router.post(
  "/staff-shifts",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const shift = await createStaffShift(req.auth!.tenantId, parsed.data);
      res.status(201).json(shift);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "That person is already scheduled for this period on this date" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/staff-shifts/:id/attendance",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ status: z.nativeEnum(ShiftAttendanceStatus) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const shift = await markShiftAttendance(req.auth!.tenantId, req.params.id, parsed.data.status, req.propertyContext?.propertyId);
      res.json(shift);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Shift not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/staff-shifts/:id/clock-in",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      const shift = await clockIn(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(shift);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Shift not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/staff-shifts/:id/clock-out",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      const shift = await clockOut(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(shift);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Shift not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/staff-shifts/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      await deleteStaffShift(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Shift not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
