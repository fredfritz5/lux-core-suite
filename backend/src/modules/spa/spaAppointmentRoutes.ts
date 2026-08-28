import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listAppointments,
  createSpaAppointment,
  startAppointment,
  completeAppointment,
  cancelAppointment,
  markNoShow,
  payAppointment,
  TherapistOrRoomPropertyMismatchError,
  AppointmentNotCompletedForPaymentError,
} from "./spaAppointmentService.js";
import { InvalidSpaAppointmentTransitionError } from "./spaAppointmentStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/spa/appointments",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.appointments.view"),
  asyncHandler(async (req, res) => {
    const appointments = await listAppointments(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(appointments);
  }),
);

const createSchema = z.object({
  treatmentId: z.string().min(1),
  therapistId: z.string().min(1).optional(),
  roomId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  startTime: z.string().min(1),
  notes: z.string().optional(),
});

router.post(
  "/spa/appointments",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.appointments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const appointment = await createSpaAppointment(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(appointment);
    } catch (error) {
      if (error instanceof TherapistOrRoomPropertyMismatchError) {
        res.status(400).json({ error: "That treatment, therapist, or room does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

function transitionRoute(path: string, action: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("spa.appointments.manage"),
    asyncHandler(async (req, res) => {
      try {
        const appointment = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(appointment);
      } catch (error) {
        if (error instanceof InvalidSpaAppointmentTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Appointment not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

transitionRoute("/spa/appointments/:id/start", startAppointment);
transitionRoute("/spa/appointments/:id/complete", completeAppointment);
transitionRoute("/spa/appointments/:id/cancel", cancelAppointment);
transitionRoute("/spa/appointments/:id/no-show", markNoShow);

const paySchema = z.object({ method: z.enum(["CASH", "CARD"]) });

router.patch(
  "/spa/appointments/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.appointments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = paySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const appointment = await payAppointment(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(appointment);
    } catch (error) {
      if (error instanceof AppointmentNotCompletedForPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Appointment not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
