import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listPackages,
  createPackage,
  updatePackage,
  deletePackage,
  addPackageItem,
  removePackageItem,
  ParentPropertyMismatchError,
} from "./spaPackageService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/spa/packages",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.view"),
  asyncHandler(async (req, res) => {
    const packages = await listPackages(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(packages);
  }),
);

const createPackageSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/spa/packages",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createPackageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const pkg = await createPackage(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(pkg);
  }),
);

const updatePackageSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  price: z.coerce.number().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/spa/packages/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updatePackageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const pkg = await updatePackage(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(pkg);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Package not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/spa/packages/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deletePackage(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Package not found" });
        return;
      }
      throw error;
    }
  }),
);

const addPackageItemSchema = z.object({
  treatmentId: z.string().min(1),
  quantity: z.coerce.number().int().positive().optional(),
});

router.post(
  "/spa/packages/:id/items",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.manage"),
  asyncHandler(async (req, res) => {
    const parsed = addPackageItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await addPackageItem(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(item);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That treatment does not belong to the current property." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Package not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/spa/packages/:id/items/:itemId",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.packages.manage"),
  asyncHandler(async (req, res) => {
    try {
      await removePackageItem(req.auth!.tenantId, req.params.id, req.params.itemId, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Package not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
