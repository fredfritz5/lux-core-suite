import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listPromotions,
  createPromotion,
  updatePromotion,
  deletePromotion,
  PromotionScopeRequiresTargetError,
} from "./promotionService.js";

// Restaurant Business Unit Program — mounted with no path prefix like
// every other D2-era router, gated behind restaurant.promotions.view/
// .manage. Redeeming a code against a live order (PATCH
// /kitchen-orders/:id/apply-promo) lives in kitchenRoutes.ts instead —
// see promotionService.ts's own header comment for why.

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/restaurant/promotions",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.promotions.view"),
  asyncHandler(async (req, res) => {
    res.json(await listPromotions(req.auth!.tenantId, req.propertyContext?.propertyId, "restaurant"));
  }),
);

const createPromotionSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
  value: z.coerce.number().positive(),
  scope: z.enum(["ORDER", "CATEGORY", "ITEM"]).optional(),
  scopeCategoryId: z.string().min(1).optional(),
  scopeMenuItemId: z.string().min(1).optional(),
  minOrderAmount: z.coerce.number().nonnegative().optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
  usageLimit: z.coerce.number().int().positive().optional(),
  usageLimitPerGuest: z.coerce.number().int().positive().optional(),
});

router.post(
  "/restaurant/promotions",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.promotions.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createPromotionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const { scopeCategoryId, scopeMenuItemId, ...rest } = parsed.data;
    const scopeItemType = scopeCategoryId ? "menu_category" : scopeMenuItemId ? "menu_item" : undefined;
    const scopeItemId = scopeCategoryId ?? scopeMenuItemId;
    try {
      const promotion = await createPromotion(req.auth!.tenantId, propertyId, "restaurant", { ...rest, scopeItemType, scopeItemId });
      res.status(201).json(promotion);
    } catch (error) {
      if (error instanceof PromotionScopeRequiresTargetError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "A promotion with that code already exists." });
        return;
      }
      throw error;
    }
  }),
);

const updatePromotionSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  value: z.coerce.number().positive().optional(),
  minOrderAmount: z.coerce.number().nonnegative().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  usageLimit: z.coerce.number().int().positive().nullable().optional(),
  usageLimitPerGuest: z.coerce.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/restaurant/promotions/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.promotions.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updatePromotionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const promotion = await updatePromotion(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(promotion);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Promotion not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/restaurant/promotions/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.promotions.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deletePromotion(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Promotion not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
