import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import {
  listInventoryTransfers,
  requestTransfer,
  respondToTransfer,
  issueTransfer,
  receiveTransfer,
  cancelTransfer,
  InvalidTransferTransitionError,
  TransferItemBusinessUnitMismatchError,
} from "./inventoryTransferService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

function handleTransferError(error: unknown, res: import("express").Response): boolean {
  if (error instanceof InvalidTransferTransitionError) {
    res.status(409).json({ error: error.message });
    return true;
  }
  if (error instanceof TransferItemBusinessUnitMismatchError) {
    res.status(400).json({ error: error.message });
    return true;
  }
  if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
    res.status(404).json({ error: "Transfer or item not found" });
    return true;
  }
  return false;
}

router.get(
  "/inventory-transfers",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    res.json(await listInventoryTransfers(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, businessUnitId, status }));
  }),
);

const requestSchema = z.object({
  fromBusinessUnitId: z.string().min(1),
  toBusinessUnitId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  notes: z.string().optional(),
});

router.post(
  "/inventory-transfers",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const requestedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const transfer = await requestTransfer(req.auth!.tenantId, { propertyId, ...parsed.data }, requestedByStaffId);
      res.status(201).json(transfer);
    } catch (error) {
      if (handleTransferError(error, res)) return;
      throw error;
    }
  }),
);

const respondSchema = z.object({ accept: z.boolean() });

router.post(
  "/inventory-transfers/:id/respond",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = respondSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const respondedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const transfer = await respondToTransfer(req.auth!.tenantId, req.params.id, parsed.data.accept, respondedByStaffId, req.propertyContext?.propertyId);
      res.json(transfer);
    } catch (error) {
      if (handleTransferError(error, res)) return;
      throw error;
    }
  }),
);

router.post(
  "/inventory-transfers/:id/issue",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await issueTransfer(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (handleTransferError(error, res)) return;
      throw error;
    }
  }),
);

const receiveSchema = z.object({ toItemId: z.string().min(1) });

router.post(
  "/inventory-transfers/:id/receive",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = receiveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const transfer = await receiveTransfer(req.auth!.tenantId, req.params.id, parsed.data.toItemId, req.propertyContext?.propertyId);
      res.json(transfer);
    } catch (error) {
      if (handleTransferError(error, res)) return;
      throw error;
    }
  }),
);

router.post(
  "/inventory-transfers/:id/cancel",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await cancelTransfer(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (handleTransferError(error, res)) return;
      throw error;
    }
  }),
);

export default router;
