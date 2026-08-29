import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listClasses,
  createClass,
  updateClass,
  deleteClass,
  bookClass,
  markAttended,
  markClassNoShow,
  cancelClassBooking,
  TrainerPropertyMismatchError,
  ClassFullError,
  InvalidClassBookingTransitionError,
} from "./gymClassService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/classes",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.classes.view"),
  asyncHandler(async (req, res) => {
    res.json(await listClasses(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const createSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  trainerId: z.string().min(1).optional(),
  capacity: z.coerce.number().int().positive().optional(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  price: z.coerce.number().nonnegative().optional(),
});

router.post(
  "/gym/classes",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.classes.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      res.status(201).json(await createClass(req.auth!.tenantId, propertyId, parsed.data));
    } catch (error) {
      if (error instanceof TrainerPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/gym/classes/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.classes.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateClass(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Class not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/gym/classes/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.classes.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteClass(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Class not found" });
        return;
      }
      throw error;
    }
  }),
);

const bookSchema = z.object({
  memberId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
});

router.post(
  "/gym/classes/:id/book",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.classes.manage"),
  asyncHandler(async (req, res) => {
    const parsed = bookSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.status(201).json(await bookClass(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof ClassFullError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Class not found" });
        return;
      }
      throw error;
    }
  }),
);

function bookingTransitionRoute(path: string, action: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("gym.classes.manage"),
    asyncHandler(async (req, res) => {
      try {
        res.json(await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
      } catch (error) {
        if (error instanceof InvalidClassBookingTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Class booking not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

bookingTransitionRoute("/gym/class-bookings/:id/attended", markAttended);
bookingTransitionRoute("/gym/class-bookings/:id/no-show", markClassNoShow);
bookingTransitionRoute("/gym/class-bookings/:id/cancel", cancelClassBooking);

export default router;
