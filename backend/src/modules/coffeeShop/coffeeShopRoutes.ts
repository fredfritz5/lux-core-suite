import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listCounters,
  createCounter,
  updateCounter,
  deleteCounter,
  assignCounterStaff,
  StationStaffPropertyMismatchError,
  listSeatingAreas,
  createSeatingArea,
  updateSeatingArea,
  deleteSeatingArea,
  getDashboardStats,
} from "./coffeeShopService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/coffee-shop/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Counters ---

router.get(
  "/coffee-shop/counters",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.counters.view"),
  asyncHandler(async (req, res) => {
    const counters = await listCounters(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(counters);
  }),
);

const createCounterSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/coffee-shop/counters",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.counters.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createCounterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const counter = await createCounter(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(counter);
  }),
);

const updateCounterSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/coffee-shop/counters/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.counters.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateCounterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const counter = await updateCounter(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(counter);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Counter not found" });
        return;
      }
      throw error;
    }
  }),
);

const assignCounterStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/coffee-shop/counters/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.counters.manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignCounterStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const counter = await assignCounterStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(counter);
    } catch (error) {
      if (error instanceof StationStaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Counter or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/coffee-shop/counters/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.counters.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteCounter(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Counter not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Seating Areas ---

router.get(
  "/coffee-shop/seating-areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.seatingAreas.view"),
  asyncHandler(async (req, res) => {
    const areas = await listSeatingAreas(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(areas);
  }),
);

const createSeatingAreaSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/coffee-shop/seating-areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.seatingAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSeatingAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const area = await createSeatingArea(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(area);
  }),
);

const updateSeatingAreaSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/coffee-shop/seating-areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.seatingAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateSeatingAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const area = await updateSeatingArea(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(area);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Seating area not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/coffee-shop/seating-areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.seatingAreas.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteSeatingArea(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Seating area not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
