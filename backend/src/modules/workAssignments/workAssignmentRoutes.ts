import { Router } from "express";
import { z } from "zod";
import { Prisma, WorkAssignmentStatus } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { InvalidOwnTransitionError, NotYourWorkError, resolveActingStaffId, updateMyWorkAssignmentStatus } from "./ownWork.js";
import { listMyWorkAssignments, listWorkAssignments, updateWorkAssignmentStatus } from "./workAssignmentService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// "My work today" — the logged-in user's own open assignments across
// every Business Unit. 400s (not empty array) when the caller has no
// linked Staff record at all, since that's a real "this doesn't apply to
// you" case worth surfacing rather than a silent empty list.
router.get(
  "/work-assignments/mine",
  requireAuth,
  asyncHandler(async (req, res) => {
    const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
    if (!staffId) {
      res.status(400).json({ error: "Your account has no linked staff profile." });
      return;
    }
    res.json(await listMyWorkAssignments(req.auth!.tenantId, staffId));
  }),
);

// Manager/team view — branch-scoped via attachPropertyContext like every
// other list endpoint; businessUnitId/staffId/status are optional
// further filters.
router.get(
  "/work-assignments",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const staffId = typeof req.query.staffId === "string" ? req.query.staffId : undefined;
    const status = typeof req.query.status === "string" ? (req.query.status as WorkAssignmentStatus) : undefined;
    const items = await listWorkAssignments(req.auth!.tenantId, {
      propertyId: req.propertyContext?.propertyId,
      businessUnitId,
      staffId,
      status,
    });
    res.json(items);
  }),
);

const updateStatusSchema = z.object({ status: z.nativeEnum(WorkAssignmentStatus) });

router.patch(
  "/work-assignments/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await updateWorkAssignmentStatus(req.auth!.tenantId, req.params.id, parsed.data.status, req.propertyContext?.propertyId);
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Work assignment not found" });
        return;
      }
      throw error;
    }
  }),
);
// WP-8C — a worker moves THEIR OWN assignment forward (start, then finish).
// No permission key beyond a signed-in login linked to Staff: ownership of
// the record, resolved from the session, is the authorization. Supervisors
// keep PATCH /work-assignments/:id/status (needs `staff`) for anything else.
router.patch(
  "/work-assignments/:id/my-status",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const staffId = await resolveActingStaffId(req.auth!);
      res.json(await updateMyWorkAssignmentStatus(req.auth!.tenantId, req.params.id, staffId, parsed.data.status, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof NotYourWorkError) {
        res.status(404).json({ error: "Work assignment not found" });
        return;
      }
      if (error instanceof InvalidOwnTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
