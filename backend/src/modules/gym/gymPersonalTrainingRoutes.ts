import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listAppointments,
  createAppointment,
  completeAppointment,
  cancelAppointment,
  markNoShow,
  payAppointment,
  TrainerPropertyMismatchError,
  RoomPropertyMismatchError,
  AppointmentOverlapError,
  AppointmentNotCompletedForPaymentError,
  AppointmentNotPayableError,
} from "./gymPersonalTrainingService.js";
import { InvalidAppointmentTransitionError } from "./gymPersonalTrainingService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/personal-training",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.personalTraining.view"),
  asyncHandler(async (req, res) => {
    const appointments = await listAppointments(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(appointments);
  }),
);

const createSchema = z.object({
  trainerId: z.string().min(1),
  memberId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  startTime: z.string().min(1),
  durationMinutes: z.coerce.number().int().positive(),
  price: z.coerce.number().nonnegative(),
  notes: z.string().optional(),
  roomId: z.string().min(1).optional(),
});

router.post(
  "/gym/personal-training",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.personalTraining.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const appointment = await createAppointment(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(appointment);
    } catch (error) {
      if (error instanceof TrainerPropertyMismatchError || error instanceof RoomPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof AppointmentOverlapError) {
        res.status(409).json({ error: error.message });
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
    requirePermission("gym.personalTraining.manage"),
    asyncHandler(async (req, res) => {
      try {
        const appointment = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(appointment);
      } catch (error) {
        if (error instanceof InvalidAppointmentTransitionError) {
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

transitionRoute("/gym/personal-training/:id/complete", completeAppointment);
transitionRoute("/gym/personal-training/:id/cancel", cancelAppointment);
transitionRoute("/gym/personal-training/:id/no-show", markNoShow);

const paySchema = z.object({ method: z.enum(["CASH", "CARD"]) });

router.patch(
  "/gym/personal-training/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.personalTraining.manage"),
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
      if (error instanceof AppointmentNotCompletedForPaymentError || error instanceof AppointmentNotPayableError) {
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
