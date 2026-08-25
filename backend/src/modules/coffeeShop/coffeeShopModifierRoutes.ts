import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listModifierGroups,
  createModifierGroup,
  updateModifierGroup,
  deleteModifierGroup,
  ModifierGroupInUseError,
  addModifier,
  updateModifier,
  removeModifier,
  linkModifierGroupToItem,
  unlinkModifierGroupFromItem,
  ParentPropertyMismatchError,
} from "./coffeeShopModifierService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Modifier Groups ---

router.get(
  "/coffee-shop/modifier-groups",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.view"),
  asyncHandler(async (req, res) => {
    const groups = await listModifierGroups(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(groups);
  }),
);

const createModifierGroupSchema = z.object({
  name: z.string().min(1),
  minSelect: z.coerce.number().int().min(0).optional(),
  maxSelect: z.coerce.number().int().min(1).optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/coffee-shop/modifier-groups",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createModifierGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const group = await createModifierGroup(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(group);
  }),
);

const updateModifierGroupSchema = z.object({
  name: z.string().min(1).optional(),
  minSelect: z.coerce.number().int().min(0).optional(),
  maxSelect: z.coerce.number().int().min(1).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/coffee-shop/modifier-groups/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateModifierGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const group = await updateModifierGroup(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(group);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Modifier group not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/coffee-shop/modifier-groups/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteModifierGroup(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof ModifierGroupInUseError) {
        res.status(409).json({ error: "Unlink this modifier group from every menu item first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Modifier group not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Modifiers (options within a group) ---

const addModifierSchema = z.object({
  name: z.string().min(1),
  priceDelta: z.coerce.number().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/coffee-shop/modifier-groups/:id/modifiers",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = addModifierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const modifier = await addModifier(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(modifier);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Modifier group not found" });
        return;
      }
      throw error;
    }
  }),
);

const updateModifierSchema = z.object({
  name: z.string().min(1).optional(),
  priceDelta: z.coerce.number().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/coffee-shop/modifiers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateModifierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const modifier = await updateModifier(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(modifier);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Modifier not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/coffee-shop/modifier-groups/:id/modifiers/:modifierId",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    try {
      await removeModifier(req.auth!.tenantId, req.params.id, req.params.modifierId, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Modifier group not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Menu Item <-> Modifier Group links ---

const linkSchema = z.object({ modifierGroupId: z.string().min(1) });

router.post(
  "/coffee-shop/menu-items/:id/modifier-groups",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = linkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const link = await linkModifierGroupToItem(req.auth!.tenantId, req.params.id, parsed.data.modifierGroupId, req.propertyContext?.propertyId);
      res.status(201).json(link);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That modifier group does not belong to the current property." });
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
  "/coffee-shop/menu-items/:id/modifier-groups/:groupId",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.modifiers.manage"),
  asyncHandler(async (req, res) => {
    try {
      await unlinkModifierGroupFromItem(req.auth!.tenantId, req.params.id, req.params.groupId, req.propertyContext?.propertyId);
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
