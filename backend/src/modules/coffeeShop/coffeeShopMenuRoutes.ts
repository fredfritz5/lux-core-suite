import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listMenuCategories,
  createMenuCategory,
  updateMenuCategory,
  deleteMenuCategory,
  MenuCategoryHasItemsError,
  listMenuItems,
  createMenuItem,
  updateMenuItem,
  deleteMenuItem,
  ParentPropertyMismatchError,
} from "./coffeeShopMenuService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Menu Categories ---

router.get(
  "/coffee-shop/menu-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.view"),
  asyncHandler(async (req, res) => {
    const categories = await listMenuCategories(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(categories);
  }),
);

const createMenuCategorySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/coffee-shop/menu-categories",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createMenuCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const category = await createMenuCategory(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(category);
  }),
);

const updateMenuCategorySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/coffee-shop/menu-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateMenuCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const category = await updateMenuCategory(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(category);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Menu category not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/coffee-shop/menu-categories/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMenuCategory(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof MenuCategoryHasItemsError) {
        res.status(409).json({ error: "Remove or move this category's items first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Menu category not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Menu Items ---

router.get(
  "/coffee-shop/menu-items",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.view"),
  asyncHandler(async (req, res) => {
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const items = await listMenuItems(req.auth!.tenantId, categoryId, req.propertyContext?.propertyId);
    res.json(items);
  }),
);

const createMenuItemSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/coffee-shop/menu-items",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const item = await createMenuItem(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(item);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateMenuItemSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  categoryId: z.string().min(1).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

router.patch(
  "/coffee-shop/menu-items/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await updateMenuItem(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(item);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That category does not belong to the current property." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Menu item not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/coffee-shop/menu-items/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.menu.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMenuItem(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Menu item not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
