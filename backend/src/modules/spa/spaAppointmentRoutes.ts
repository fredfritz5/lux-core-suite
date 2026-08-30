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
  confirmAppointment,
  checkInAppointment,
  startAppointment,
  completeAppointment,
  cancelAppointment,
  markNoShow,
  payAppointment,
  voidAppointment,
  listPackagePurchases,
  sellPackage,
  listRetailSales,
  sellRetailProduct,
  TherapistOrRoomPropertyMismatchError,
  AccommodationRoomPropertyMismatchError,
  AppointmentNotCompletedForPaymentError,
  AppointmentNotPayableError,
  AppointmentNotVoidableError,
  AppointmentOverlapError,
  PackagePropertyMismatchError,
  RetailItemPropertyMismatchError,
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
  accommodationRoomId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  startTime: z.string().min(1),
  notes: z.string().optional(),
  specialRequests: z.string().optional(),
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
      if (error instanceof AccommodationRoomPropertyMismatchError) {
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

transitionRoute("/spa/appointments/:id/confirm", confirmAppointment);
transitionRoute("/spa/appointments/:id/check-in", checkInAppointment);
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

const voidSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/spa/appointments/:id/void",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.appointments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = voidSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const appointment = await voidAppointment(req.auth!.tenantId, req.params.id, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(appointment);
    } catch (error) {
      if (error instanceof AppointmentNotVoidableError) {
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

// --- Package purchases ---

router.get(
  "/spa/package-purchases",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.view"),
  asyncHandler(async (req, res) => {
    res.json(await listPackagePurchases(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const sellPackageSchema = z.object({
  packageId: z.string().min(1),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  method: z.enum(["CASH", "CARD"]),
  expiresAt: z.string().optional(),
});

router.post(
  "/spa/package-purchases",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.manage"),
  asyncHandler(async (req, res) => {
    const parsed = sellPackageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const purchase = await sellPackage(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(purchase);
    } catch (error) {
      if (error instanceof PackagePropertyMismatchError) {
        res.status(400).json({ error: "That package does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

// --- Retail sales ---

router.get(
  "/spa/retail-sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.retail.view"),
  asyncHandler(async (req, res) => {
    res.json(await listRetailSales(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const sellRetailSchema = z.object({
  inventoryItemId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unitPrice: z.coerce.number().positive(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  method: z.enum(["CASH", "CARD"]),
});

router.post(
  "/spa/retail-sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.retail.manage"),
  asyncHandler(async (req, res) => {
    const parsed = sellRetailSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const sale = await sellRetailProduct(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(sale);
    } catch (error) {
      if (error instanceof RetailItemPropertyMismatchError) {
        res.status(400).json({ error: "That product does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

export default router;
