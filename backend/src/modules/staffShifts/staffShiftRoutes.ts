import { Router } from "express";
import { z } from "zod";
import { Prisma, ShiftAttendanceStatus, ShiftPeriod } from "@prisma/client";
import {
  listStaffShifts,
  createStaffShift,
  markShiftAttendance,
  deleteStaffShift,
} from "./staffShiftService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

router.get(
  "/staff-shifts",
  requireAuth,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const date = typeof req.query.date === "string" ? req.query.date : undefined;
    if (!date) {
      res.status(400).json({ error: "date is required" });
      return;
    }
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const shifts = await listStaffShifts(req.auth!.tenantId, { propertyId, date });
    res.json(shifts);
  }),
);

const createSchema = z.object({
  propertyId: z.string(),
  userId: z.string(),
  date: z.string(),
  period: z.nativeEnum(ShiftPeriod),
  note: z.string().optional(),
});

router.post(
  "/staff-shifts",
  requireAuth,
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
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ status: z.nativeEnum(ShiftAttendanceStatus) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const shift = await markShiftAttendance(req.auth!.tenantId, req.params.id, parsed.data.status);
    res.json(shift);
  }),
);

router.delete(
  "/staff-shifts/:id",
  requireAuth,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    await deleteStaffShift(req.auth!.tenantId, req.params.id);
    res.status(204).end();
  }),
);

export default router;
