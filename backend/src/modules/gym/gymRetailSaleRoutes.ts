import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond } from "../../shared/http/propertyContext.js";
import { listRetailSales, sellRetailProduct, RetailItemPropertyMismatchError } from "./gymRetailSaleService.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

router.get(
  "/gym/retail-sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.retail.view"),
  asyncHandler(async (req, res) => {
    res.json(await listRetailSales(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const sellSchema = z.object({
  inventoryItemId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unitPrice: z.coerce.number().positive(),
  memberId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  method: z.enum(["CASH", "CARD"]),
});

router.post(
  "/gym/retail-sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.retail.manage"),
  asyncHandler(async (req, res) => {
    const parsed = sellSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const sale = await sellRetailProduct(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(sale);
    } catch (error) {
      if (error instanceof RetailItemPropertyMismatchError) {
        res.status(400).json({ error: "That product does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

export default router;
