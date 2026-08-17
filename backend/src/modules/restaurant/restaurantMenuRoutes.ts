import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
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
} from "./restaurantMenuService.js";

const router = Router();

// --- Menu Categories ---

router.get(
  "/restaurant/menu-categories",
  requireAuth,
  requirePermission("restaurant.menu.view"),
  asyncHandler(async (req, res) => {
    const categories = await listMenuCategories(req.auth!.tenantId);
    res.json(categories);
  }),
);

const createMenuCategorySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/restaurant/menu-categories",
  requireAuth,
  requirePermission("restaurant.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createMenuCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const category = await createMenuCategory(req.auth!.tenantId, parsed.data);
    res.status(201).json(category);
  }),
);

const updateMenuCategorySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  isGuestVisible: z.boolean().optional(),
});

router.patch(
  "/restaurant/menu-categories/:id",
  requireAuth,
  requirePermission("restaurant.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateMenuCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const category = await updateMenuCategory(req.auth!.tenantId, req.params.id, parsed.data);
    res.json(category);
  }),
);

router.delete(
  "/restaurant/menu-categories/:id",
  requireAuth,
  requirePermission("restaurant.menu.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMenuCategory(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof MenuCategoryHasItemsError) {
        res.status(409).json({ error: "Remove or move this category's items first." });
        return;
      }
      throw error;
    }
  }),
);

// --- Menu Items ---

router.get(
  "/restaurant/menu-items",
  requireAuth,
  requirePermission("restaurant.menu.view"),
  asyncHandler(async (req, res) => {
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const items = await listMenuItems(req.auth!.tenantId, categoryId);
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
  "/restaurant/menu-items",
  requireAuth,
  requirePermission("restaurant.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await createMenuItem(req.auth!.tenantId, parsed.data);
    res.status(201).json(item);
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
  isGuestVisible: z.boolean().optional(),
});

router.patch(
  "/restaurant/menu-items/:id",
  requireAuth,
  requirePermission("restaurant.menu.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await updateMenuItem(req.auth!.tenantId, req.params.id, parsed.data);
    res.json(item);
  }),
);

router.delete(
  "/restaurant/menu-items/:id",
  requireAuth,
  requirePermission("restaurant.menu.manage"),
  asyncHandler(async (req, res) => {
    await deleteMenuItem(req.auth!.tenantId, req.params.id);
    res.status(204).end();
  }),
);

export default router;
