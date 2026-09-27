import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, getUserBranchScope, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listDepartments,
  createDepartment,
  updateDepartment,
  DepartmentNotFoundError,
  DepartmentBranchAccessDeniedError,
  DepartmentNameConflictError,
} from "./departmentService.js";
import {
  listPositions,
  createPosition,
  updatePosition,
  PositionNotFoundError,
  PositionBranchAccessDeniedError,
  PositionNameConflictError,
  DepartmentNotFoundForPositionError,
  PositionDepartmentPropertyMismatchError,
  ReportsToPositionNotFoundError,
} from "./positionService.js";
import {
  assignPosition,
  endAssignment,
  listCurrentAssignments,
  listAssignmentHistory,
  StaffNotFoundError,
  PositionNotFoundError as AssignmentPositionNotFoundError,
  PositionInactiveError,
  AssignmentNotFoundError,
  AssignmentAlreadyEndedError,
} from "./positionAssignmentService.js";

// WP-6 (Department/Position organizational foundation, 2026-09-27) —
// reuses the existing "staff" permission resource for every route below
// (same permission staffRoutes.ts already gates Staff CRUD on), per the
// brief's own instruction to use the nearest existing HR-management
// permission rather than inventing new keys. Every route also carries
// attachPropertyContext, the same Phase 1.1 mechanism every other
// branch-scoped module reuses — no second authorization framework.

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

const departmentInputSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  description: z.string().optional(),
  businessUnitId: z.string().optional(),
  propertyId: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

router.get(
  "/departments",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const scope = await getUserBranchScope(req.auth!);
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const departments = await listDepartments(req.auth!.tenantId, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED", businessUnitId);
    res.json(departments);
  }),
);

router.post(
  "/departments",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = departmentInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      const department = await createDepartment(req.auth!.tenantId, parsed.data, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED");
      res.status(201).json(department);
    } catch (error) {
      if (error instanceof DepartmentBranchAccessDeniedError) {
        res.status(403).json({ error: "You can't create a department outside your own branch." });
        return;
      }
      if (error instanceof DepartmentNameConflictError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/departments/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = departmentInputSchema.partial().extend({ isActive: z.boolean().optional(), headStaffId: z.string().nullable().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      const department = await updateDepartment(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED");
      res.json(department);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof DepartmentNotFoundError || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Department not found" });
        return;
      }
      if (error instanceof DepartmentBranchAccessDeniedError) {
        res.status(403).json({ error: "You can't move a department outside your own branch." });
        return;
      }
      if (error instanceof DepartmentNameConflictError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const positionInputSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  description: z.string().optional(),
  departmentId: z.string().nullable().optional(),
  defaultBusinessUnitId: z.string().optional(),
  reportsToPositionId: z.string().nullable().optional(),
  propertyId: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

router.get(
  "/positions",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const scope = await getUserBranchScope(req.auth!);
    const departmentId = typeof req.query.departmentId === "string" ? req.query.departmentId : undefined;
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const positions = await listPositions(req.auth!.tenantId, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED", { departmentId, businessUnitId });
    res.json(positions);
  }),
);

router.post(
  "/positions",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = positionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      const position = await createPosition(req.auth!.tenantId, parsed.data, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED");
      res.status(201).json(position);
    } catch (error) {
      if (error instanceof PositionBranchAccessDeniedError) {
        res.status(403).json({ error: "You can't create a position outside your own branch." });
        return;
      }
      if (error instanceof PositionNameConflictError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof DepartmentNotFoundForPositionError || error instanceof ReportsToPositionNotFoundError) {
        res.status(400).json({ error: error.message || "Referenced department or reporting position was not found." });
        return;
      }
      if (error instanceof PositionDepartmentPropertyMismatchError) {
        res.status(400).json({ error: "This position's branch doesn't match its department's branch." });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/positions/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = positionInputSchema.partial().extend({ isActive: z.boolean().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      const position = await updatePosition(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED");
      res.json(position);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PositionNotFoundError || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Position not found" });
        return;
      }
      if (error instanceof PositionBranchAccessDeniedError) {
        res.status(403).json({ error: "You can't move a position outside your own branch." });
        return;
      }
      if (error instanceof PositionNameConflictError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof DepartmentNotFoundForPositionError || error instanceof ReportsToPositionNotFoundError) {
        res.status(400).json({ error: error.message || "Referenced department or reporting position was not found." });
        return;
      }
      if (error instanceof PositionDepartmentPropertyMismatchError) {
        res.status(400).json({ error: "This position's branch doesn't match its department's branch." });
        return;
      }
      throw error;
    }
  }),
);

const assignPositionSchema = z.object({
  positionId: z.string().min(1),
  assignmentType: z.enum(["PRIMARY", "ADDITIONAL", "ACTING"]).optional(),
  propertyId: z.string().optional(),
  businessUnitId: z.string().optional(),
  effectiveFrom: z.coerce.date().optional(),
});

router.get(
  "/staff/:staffId/positions",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      const current = req.query.history === "true";
      const assignments = current
        ? await listAssignmentHistory(req.auth!.tenantId, req.params.staffId, req.propertyContext?.propertyId)
        : await listCurrentAssignments(req.auth!.tenantId, req.params.staffId, req.propertyContext?.propertyId);
      res.json(assignments);
    } catch (error) {
      if (error instanceof StaffNotFoundError || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/staff/:staffId/positions",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = assignPositionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const assignment = await assignPosition(
        req.auth!.tenantId,
        { staffId: req.params.staffId, ...parsed.data },
        req.propertyContext?.propertyId,
      );
      res.status(201).json(assignment);
    } catch (error) {
      if (error instanceof StaffNotFoundError || error instanceof AssignmentPositionNotFoundError || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member or position not found" });
        return;
      }
      if (error instanceof PositionInactiveError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/staff/:staffId/positions/:assignmentId/end",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      const assignment = await endAssignment(req.auth!.tenantId, req.params.assignmentId, req.propertyContext?.propertyId);
      res.json(assignment);
    } catch (error) {
      if (error instanceof AssignmentNotFoundError || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Assignment not found" });
        return;
      }
      if (error instanceof AssignmentAlreadyEndedError) {
        res.status(409).json({ error: "This assignment has already ended." });
        return;
      }
      throw error;
    }
  }),
);

export default router;
