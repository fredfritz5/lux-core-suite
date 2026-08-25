import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listDrinkCategories,
  createDrinkCategory,
  updateDrinkCategory,
  deleteDrinkCategory,
  DrinkCategoryHasDrinksError,
  listDrinks,
  createDrink,
  updateDrink,
  deleteDrink,
  ParentPropertyMismatchError,
} from "./barDrinkService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Drink Categories ---

router.get(
  "/bar/drink-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.view"),
  asyncHandler(async (req, res) => {
    const categories = await listDrinkCategories(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(categories);
  }),
);

const createDrinkCategorySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/bar/drink-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createDrinkCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const category = await createDrinkCategory(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(category);
  }),
);

const updateDrinkCategorySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/bar/drink-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateDrinkCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const category = await updateDrinkCategory(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(category);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Drink category not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/bar/drink-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteDrinkCategory(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof DrinkCategoryHasDrinksError) {
        res.status(409).json({ error: "Remove or move this category's drinks first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Drink category not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Drinks ---

router.get(
  "/bar/drinks",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.view"),
  asyncHandler(async (req, res) => {
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const drinks = await listDrinks(req.auth!.tenantId, categoryId, req.propertyContext?.propertyId);
    res.json(drinks);
  }),
);

const createDrinkSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  isAlcoholic: z.boolean().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/bar/drinks",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createDrinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const drink = await createDrink(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(drink);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateDrinkSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  categoryId: z.string().min(1).optional(),
  isAlcoholic: z.boolean().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

router.patch(
  "/bar/drinks/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateDrinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const drink = await updateDrink(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(drink);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category does not belong to the current property." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Drink not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/bar/drinks/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.drinks.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteDrink(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Drink not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
