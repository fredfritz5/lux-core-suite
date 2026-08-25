import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listActivityCategories,
  createActivityCategory,
  updateActivityCategory,
  deleteActivityCategory,
  ActivityCategoryHasActivitiesError,
  listActivities,
  createActivity,
  updateActivity,
  deleteActivity,
  ParentPropertyMismatchError,
} from "./poolActivityService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Activity Categories ---

router.get(
  "/pool-recreation/activity-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.view"),
  asyncHandler(async (req, res) => {
    const categories = await listActivityCategories(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(categories);
  }),
);

const createActivityCategorySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/pool-recreation/activity-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createActivityCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const category = await createActivityCategory(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(category);
  }),
);

const updateActivityCategorySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/pool-recreation/activity-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateActivityCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const category = await updateActivityCategory(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(category);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Activity category not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/activity-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteActivityCategory(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof ActivityCategoryHasActivitiesError) {
        res.status(409).json({ error: "Remove or move this category's activities first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Activity category not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Activities ---

router.get(
  "/pool-recreation/activities",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.view"),
  asyncHandler(async (req, res) => {
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const activities = await listActivities(req.auth!.tenantId, categoryId, req.propertyContext?.propertyId);
    res.json(activities);
  }),
);

const createActivitySchema = z.object({
  categoryId: z.string().min(1),
  poolId: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  durationMinutes: z.coerce.number().int().positive().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/pool-recreation/activities",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createActivitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const activity = await createActivity(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(activity);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category or pool does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateActivitySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  durationMinutes: z.coerce.number().int().positive().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  categoryId: z.string().min(1).optional(),
  poolId: z.string().nullable().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

router.patch(
  "/pool-recreation/activities/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateActivitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const activity = await updateActivity(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(activity);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category or pool does not belong to the current property." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Activity not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/activities/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.activities.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteActivity(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Activity not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
