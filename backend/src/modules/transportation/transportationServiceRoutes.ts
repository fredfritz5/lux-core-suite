import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listServiceCategories,
  createServiceCategory,
  updateServiceCategory,
  deleteServiceCategory,
  TransferServiceCategoryHasServicesError,
  listServices,
  createService,
  updateService,
  deleteService,
  ParentPropertyMismatchError,
} from "./transportationServiceService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Service Categories ---

router.get(
  "/transportation/service-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.view"),
  asyncHandler(async (req, res) => {
    const categories = await listServiceCategories(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(categories);
  }),
);

const createServiceCategorySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/transportation/service-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createServiceCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const category = await createServiceCategory(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(category);
  }),
);

const updateServiceCategorySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/transportation/service-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateServiceCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const category = await updateServiceCategory(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(category);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Service category not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/transportation/service-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteServiceCategory(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof TransferServiceCategoryHasServicesError) {
        res.status(409).json({ error: "Remove or move this category's services first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Service category not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Transfer Services ---

router.get(
  "/transportation/services",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.view"),
  asyncHandler(async (req, res) => {
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const services = await listServices(req.auth!.tenantId, categoryId, req.propertyContext?.propertyId);
    res.json(services);
  }),
);

const createServiceSchema = z.object({
  categoryId: z.string().min(1),
  pickupLocationId: z.string().optional(),
  dropoffLocationId: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  estimatedDurationMinutes: z.coerce.number().int().positive().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/transportation/services",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const service = await createService(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(service);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category or location does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateServiceSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  estimatedDurationMinutes: z.coerce.number().int().positive().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  categoryId: z.string().min(1).optional(),
  pickupLocationId: z.string().nullable().optional(),
  dropoffLocationId: z.string().nullable().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

router.patch(
  "/transportation/services/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const service = await updateService(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(service);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category or location does not belong to the current property." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Service not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/transportation/services/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.services.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteService(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Service not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
