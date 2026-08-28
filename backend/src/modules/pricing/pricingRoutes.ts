import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireAnyPermission } from "../permissions/permissionMiddleware.js";
import { hasPermission } from "../permissions/permissionService.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listItemVariants, createItemVariant, updateItemVariant, deleteItemVariant } from "./itemVariantService.js";
import { listCombos, createCombo, updateCombo, deleteCombo } from "./comboService.js";

// Restaurant Business Unit Program, Phase 2 — mounted platform-level,
// ungated by any single Business Unit (see server.ts), since ItemVariant/
// Combo are deliberately generic, polymorphic tables any BU's catalog
// can adopt (see their own schema comments) — Bar & Lounge (Phase 3) and
// Coffee Shop/Cafeteria (Phase 4) are the second and third adopters,
// proving that promise. Every route below resolves its permission
// dynamically from the item's own itemType rather than a single
// hardcoded resource, so a Bar- or Coffee-Shop-only tenant (no
// Restaurant installed at all) can manage its own item variants without
// ever touching restaurant.menu.* permissions, and vice versa.

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// One entry per Business Unit that has adopted the shared pricing
// tables — add a line here, not a new router, when the next unit does.
const ITEM_TYPE_RESOURCE_PREFIX: Record<string, string> = {
  menu_item: "restaurant.menu",
  bar_drink: "bar.drinks",
  coffee_shop_menu_item: "coffeeShop.menu",
};

// Every resource this file's update/delete routes could possibly need,
// across every adopting Business Unit — see requireAnyPermission's own
// comment for why an exact per-record check isn't used here (the
// record's itemType isn't known until the handler's own DB lookup).
const ANY_CATALOG_VIEW: Resource[] = ["restaurant.menu.view", "bar.drinks.view", "coffeeShop.menu.view"];
const ANY_CATALOG_MANAGE: Resource[] = ["restaurant.menu.manage", "bar.drinks.manage", "coffeeShop.menu.manage"];

// Create-time IS itemType-exact (it's right there in the body), so this
// checks the one real resource that itemType maps to rather than
// falling back to requireAnyPermission's wider net.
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
  "/item-variants",
  requireAuth,
  requireAnyPermission(...ANY_CATALOG_VIEW),
  asyncHandler(async (req, res) => {
    const itemType = typeof req.query.itemType === "string" ? req.query.itemType : "";
    const itemId = typeof req.query.itemId === "string" ? req.query.itemId : "";
    if (!itemType || !itemId) {
      res.status(400).json({ error: "itemType and itemId are required" });
      return;
    }
    res.json(await listItemVariants(req.auth!.tenantId, itemType, itemId));
  }),
);

const createItemVariantSchema = z.object({
  itemType: z.string().min(1),
  itemId: z.string().min(1),
  name: z.string().min(1),
  priceOverride: z.coerce.number().nonnegative(),
  costOverride: z.coerce.number().nonnegative().optional(),
  sku: z.string().optional(),
  prepTimeMinutes: z.coerce.number().int().nonnegative().optional(),
  isDefault: z.boolean().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/item-variants",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const parsed = createItemVariantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!(await assertCreatePermission(req, res, parsed.data.itemType))) return;
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const variant = await createItemVariant(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(variant);
  }),
);

const updateItemVariantSchema = z.object({
  name: z.string().min(1).optional(),
  priceOverride: z.coerce.number().nonnegative().optional(),
  costOverride: z.coerce.number().nonnegative().optional(),
  sku: z.string().optional(),
  prepTimeMinutes: z.coerce.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.patch(
  "/item-variants/:id",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_CATALOG_MANAGE),
  asyncHandler(async (req, res) => {
    const parsed = updateItemVariantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const variant = await updateItemVariant(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(variant);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Variant not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/item-variants/:id",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_CATALOG_MANAGE),
  asyncHandler(async (req, res) => {
    try {
      await deleteItemVariant(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Variant not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/combos",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_CATALOG_VIEW),
  asyncHandler(async (req, res) => {
    res.json(await listCombos(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const comboComponentSchema = z.object({
  itemType: z.string().min(1),
  itemId: z.string().min(1),
  variantId: z.string().optional(),
  quantity: z.coerce.number().int().positive().optional(),
  choiceGroupId: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

const createComboSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  displayOrder: z.coerce.number().int().optional(),
  components: z.array(comboComponentSchema).min(1),
  // Which Business Unit owns this combo — defaults to "restaurant" so
  // every pre-existing caller keeps working unchanged; a Bar combo
  // (e.g. a bottle-service bundle) would pass "bar" here.
  businessUnitId: z.string().min(1).default("restaurant"),
});

// A combo's own permission follows whichever component's itemType is
// first in the array — a combo genuinely mixing itemTypes across
// Business Units isn't supported (matches this codebase's own "per-BU
// order model" convention: a combo belongs to one unit's catalog).
router.post(
  "/combos",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const parsed = createComboSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!(await assertCreatePermission(req, res, parsed.data.components[0]?.itemType))) return;
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const { businessUnitId, ...comboInput } = parsed.data;
    const combo = await createCombo(req.auth!.tenantId, propertyId, businessUnitId, comboInput);
    res.status(201).json(combo);
  }),
);

const updateComboSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  isActive: z.boolean().optional(),
  isGuestVisible: z.boolean().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.patch(
  "/combos/:id",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_CATALOG_MANAGE),
  asyncHandler(async (req, res) => {
    const parsed = updateComboSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const combo = await updateCombo(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(combo);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Combo not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/combos/:id",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...ANY_CATALOG_MANAGE),
  asyncHandler(async (req, res) => {
    try {
      await deleteCombo(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Combo not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
