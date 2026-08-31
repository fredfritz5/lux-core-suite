import { Router } from "express";
import { z } from "zod";
import { Prisma, StockCountStatus } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import {
  listStockCounts,
  getStockCount,
  startStockCount,
  recordCountedQuantity,
  completeStockCount,
  cancelStockCount,
  VarianceReasonRequiredError,
  StockCountAlreadyFinalizedError,
} from "./stockCountService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/stock-counts",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const status = typeof req.query.status === "string" ? (req.query.status as StockCountStatus) : undefined;
    res.json(await listStockCounts(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, businessUnitId, status }));
  }),
);

router.get(
  "/stock-counts/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await getStockCount(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Stock count not found" });
        return;
      }
      throw error;
    }
  }),
);

const startSchema = z.object({ businessUnitId: z.string().optional(), notes: z.string().optional() });

router.post(
  "/stock-counts",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const countedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
    const count = await startStockCount(req.auth!.tenantId, { propertyId, ...parsed.data, countedByStaffId });
    res.status(201).json(count);
  }),
);

const recordLineSchema = z.object({ itemId: z.string().min(1), actualQuantity: z.coerce.number().nonnegative(), varianceReason: z.string().optional() });

router.post(
  "/stock-counts/:id/lines",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = recordLineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const line = await recordCountedQuantity(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.itemId,
        parsed.data.actualQuantity,
        parsed.data.varianceReason,
        req.propertyContext?.propertyId,
      );
      res.json(line);
    } catch (error) {
      if (error instanceof VarianceReasonRequiredError || error instanceof StockCountAlreadyFinalizedError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Stock count or item not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/stock-counts/:id/complete",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await completeStockCount(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof StockCountAlreadyFinalizedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Stock count not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/stock-counts/:id/cancel",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await cancelStockCount(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof StockCountAlreadyFinalizedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Stock count not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
