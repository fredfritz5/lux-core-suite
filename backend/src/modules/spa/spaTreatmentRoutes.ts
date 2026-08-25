import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listTreatmentCategories,
  createTreatmentCategory,
  updateTreatmentCategory,
  deleteTreatmentCategory,
  TreatmentCategoryHasTreatmentsError,
  listTreatments,
  createTreatment,
  updateTreatment,
  deleteTreatment,
  TreatmentInPackageError,
  ParentPropertyMismatchError,
} from "./spaTreatmentService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Treatment Categories ---

router.get(
  "/spa/treatment-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.view"),
  asyncHandler(async (req, res) => {
    const categories = await listTreatmentCategories(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(categories);
  }),
);

const createTreatmentCategorySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/spa/treatment-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTreatmentCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const category = await createTreatmentCategory(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(category);
  }),
);

const updateTreatmentCategorySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/spa/treatment-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTreatmentCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const category = await updateTreatmentCategory(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(category);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Treatment category not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/spa/treatment-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteTreatmentCategory(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof TreatmentCategoryHasTreatmentsError) {
        res.status(409).json({ error: "Remove or move this category's treatments first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Treatment category not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Treatments ---

router.get(
  "/spa/treatments",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.view"),
  asyncHandler(async (req, res) => {
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const treatments = await listTreatments(req.auth!.tenantId, categoryId, req.propertyContext?.propertyId);
    res.json(treatments);
  }),
);

const createTreatmentSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  durationMinutes: z.coerce.number().int().positive(),
  price: z.coerce.number().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/spa/treatments",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTreatmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const treatment = await createTreatment(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(treatment);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateTreatmentSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  durationMinutes: z.coerce.number().int().positive().optional(),
  price: z.coerce.number().positive().optional(),
  categoryId: z.string().min(1).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/spa/treatments/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTreatmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const treatment = await updateTreatment(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(treatment);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Treatment not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/spa/treatments/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatments.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteTreatment(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof TreatmentInPackageError) {
        res.status(409).json({ error: "Remove this treatment from its package(s) first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Treatment not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
