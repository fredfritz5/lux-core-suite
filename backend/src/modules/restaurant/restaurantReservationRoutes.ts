import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listTableReservations,
  createTableReservation,
  markSeated,
  markCompleted,
  cancelTableReservation,
  markNoShow,
  TableReservationPropertyMismatchError,
  TableNotAvailableError,
  InvalidReservationStatusTransitionError,
} from "./restaurantReservationService.js";

// Restaurant Business Unit Program, Phase 12 — mounted with no path
// prefix like every other D2-era router, gated behind
// restaurant.reservations.view/.manage.

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/restaurant/table-reservations",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.reservations.view"),
  asyncHandler(async (req, res) => {
    res.json(await listTableReservations(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const createTableReservationSchema = z.object({
  tableId: z.string().min(1),
  guestName: z.string().min(1),
  phone: z.string().min(1).optional(),
  partySize: z.coerce.number().int().positive(),
  startsAt: z.coerce.date(),
  durationMinutes: z.coerce.number().int().positive().optional(),
  notes: z.string().optional(),
});

router.post(
  "/restaurant/table-reservations",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.reservations.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTableReservationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const reservation = await createTableReservation(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(reservation);
    } catch (error) {
      if (error instanceof TableReservationPropertyMismatchError) {
        res.status(400).json({ error: "That table does not belong to the current property." });
        return;
      }
      if (error instanceof TableNotAvailableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

function registerTransitionRoute(path: string, transition: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("restaurant.reservations.manage"),
    asyncHandler(async (req, res) => {
      try {
        const reservation = await transition(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(reservation);
      } catch (error) {
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Reservation not found" });
          return;
        }
        if (error instanceof InvalidReservationStatusTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        throw error;
      }
    }),
  );
}

registerTransitionRoute("/restaurant/table-reservations/:id/seat", markSeated);
registerTransitionRoute("/restaurant/table-reservations/:id/complete", markCompleted);
registerTransitionRoute("/restaurant/table-reservations/:id/cancel", cancelTableReservation);
registerTransitionRoute("/restaurant/table-reservations/:id/no-show", markNoShow);

export default router;
