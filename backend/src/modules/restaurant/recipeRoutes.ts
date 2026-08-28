import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireAnyPermission } from "../permissions/permissionMiddleware.js";
import { hasPermission } from "../permissions/permissionService.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listRecipeIngredients,
  createRecipeIngredient,
  updateRecipeIngredient,
  deleteRecipeIngredient,
  RecipeIngredientPropertyMismatchError,
} from "./recipeService.js";

// Restaurant Business Unit Program, Phase 11 — mounted platform-level,
// ungated by any single Business Unit (see server.ts and
// pricingRoutes.ts's identical reasoning), since RecipeIngredient is
// deliberately generic/polymorphic (any catalog item can link to
// inventory consumption — see its own schema comment). Bar & Lounge
// (Phase 3, itemType "bar_drink") and Coffee Shop/Cafeteria (Phase 4,
// itemType "coffee_shop_menu_item") are the second and third adopters,
// proving that promise the same way pricingRoutes.ts's ItemVariant/Combo
// already did. Neither Bar nor Coffee Shop has a dedicated recipes.*
// resource of its own — a recipe line is treated as catalog data, gated
// on that unit's own menu/drinks manage/view permission, rather than
// standing up a whole new resource pair + permission backfill for one
// narrow slice of each unit's catalog.

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

const ITEM_TYPE_RESOURCE_PREFIX: Record<string, string> = {
  menu_item: "restaurant.recipes",
  bar_drink: "bar.drinks",
  coffee_shop_menu_item: "coffeeShop.menu",
};

const ANY_RECIPE_VIEW: Resource[] = ["restaurant.recipes.view", "bar.drinks.view", "coffeeShop.menu.view"];
const ANY_RECIPE_MANAGE: Resource[] = ["restaurant.recipes.manage", "bar.drinks.manage", "coffeeShop.menu.manage"];

async function assertCreatePermission(req: Request, res: Response, itemType: unknown): Promise<boolean> {
  const prefix = typeof itemType === "string" ? ITEM_TYPE_RESOURCE_PREFIX[itemType] : undefined;
  if (!prefix) {
    res.status(400).json({ error: `Unrecognized itemType${typeof itemType === "string" ? ` "${itemType}"` : ""}.` });
    return false;
  }
  const resource = `${prefix}.manage` as Resource;
  if (!(await hasPermission(req.auth!.tenantId, req.auth!.role, resource))) {
    res.status(403).json({ error: "Your role doesn't have access to this — ask an Owner to grant it." });
    return false;
  }
  return true;
}

router.get(
  "/recipe-ingredients",
  requireAuth,
  requireAnyPermission(...ANY_RECIPE_VIEW),
  asyncHandler(async (req, res) => {
    const itemType = typeof req.query.itemType === "string" ? req.query.itemType : "";
    const itemId = typeof req.query.itemId === "string" ? req.query.itemId : "";
    if (!itemType || !itemId) {
      res.status(400).json({ error: "itemType and itemId are required" });
      return;
    }
    res.json(await listRecipeIngredients(req.auth!.tenantId, itemType, itemId));
  }),
);

const createRecipeIngredientSchema = z.object({
  itemType: z.string().min(1),
  itemId: z.string().min(1),
  inventoryItemId: z.string().min(1),
  quantityPerUnit: z.coerce.number().positive(),
});

router.post(
  "/recipe-ingredients",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const parsed = createRecipeIngredientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!(await assertCreatePermission(req, res, parsed.data.itemType))) return;
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const ingredient = await createRecipeIngredient(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(ingredient);
    } catch (error) {
      if (error instanceof RecipeIngredientPropertyMismatchError) {
        res.status(400).json({ error: "That inventory item does not belong to the current property." });
        return;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "This item already has a recipe line for that ingredient." });
        return;
      }
      throw error;
    }
  }),
);

const updateRecipeIngredientSchema = z.object({
  quantityPerUnit: z.coerce.number().positive(),
});

router.patch(
  "/recipe-ingredients/:id",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_RECIPE_MANAGE),
  asyncHandler(async (req, res) => {
    const parsed = updateRecipeIngredientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const ingredient = await updateRecipeIngredient(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(ingredient);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Recipe ingredient not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/recipe-ingredients/:id",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_RECIPE_MANAGE),
  asyncHandler(async (req, res) => {
    try {
      await deleteRecipeIngredient(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Recipe ingredient not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
