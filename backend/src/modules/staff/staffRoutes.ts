import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listStaff,
  createStaff,
  updateStaff,
  updateStaffStatus,
  grantSystemAccess,
  RoleNotFoundError,
  RoleNotAssignableError,
  StaffAlreadyHasAccountError,
  EmailAlreadyInUseError,
} from "./staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const staff = await listStaff(req.auth!.tenantId, req.propertyContext?.propertyId, businessUnitId);
    res.json(staff);
  }),
);

const createStaffSchema = z.object({
  fullName: z.string().min(1),
  employeeNumber: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
  hireDate: z.coerce.date().optional(),
  managerId: z.string().min(1).optional(),
  primaryPropertyId: z.string().min(1).optional(),
  primaryBusinessUnitId: z.string().min(1).optional(),
  responsibilities: z.array(z.string()).optional(),
});

// Phase D3.1 — deliberately no email/password here. A staff record is a
// complete workforce fact on its own; login is a separate, optional step
// via POST /staff/:id/grant-access below.
router.post(
  "/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = createStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const staff = await createStaff(req.auth!.tenantId, parsed.data);
    res.status(201).json(staff);
  }),
);

const updateStaffSchema = z.object({
  fullName: z.string().min(1).optional(),
  employeeNumber: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
  hireDate: z.coerce.date().optional(),
  managerId: z.string().min(1).nullable().optional(),
  primaryPropertyId: z.string().min(1).nullable().optional(),
  primaryBusinessUnitId: z.string().min(1).nullable().optional(),
  responsibilities: z.array(z.string()).optional(),
});

router.patch(
  "/staff/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const staff = await updateStaff(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(staff);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const updateStaffStatusSchema = z.object({ employmentStatus: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]) });

router.patch(
  "/staff/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStaffStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const staff = await updateStaffStatus(req.auth!.tenantId, req.params.id, parsed.data.employmentStatus, req.propertyContext?.propertyId);
      res.json(staff);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const grantAccessSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.string().min(1),
});

// The reverse of how staff creation used to work: an existing Staff
// record gets a User linked to it, rather than a User being how the
// Staff record came to exist in the first place.
router.post(
  "/staff/:id/grant-access",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = grantAccessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const user = await grantSystemAccess(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(user);
    } catch (error) {
      if (error instanceof StaffAlreadyHasAccountError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof RoleNotFoundError || error instanceof RoleNotAssignableError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof EmailAlreadyInUseError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
