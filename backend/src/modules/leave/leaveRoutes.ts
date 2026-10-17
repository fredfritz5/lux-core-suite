import { Router } from "express";
import { z } from "zod";
import { Prisma, LeaveStatus, LeaveType } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listLeaveRequests, createLeaveRequest, decideLeaveRequest, LeaveRequestAlreadyDecidedError, LeaveSelfDecisionError } from "./leaveService.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/leave-requests",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const staffId = typeof req.query.staffId === "string" ? req.query.staffId : undefined;
    const status = typeof req.query.status === "string" ? (req.query.status as LeaveStatus) : undefined;
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const requests = await listLeaveRequests(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, staffId, status, businessUnitId });
    res.json(requests);
  }),
);

const createLeaveRequestSchema = z.object({
  staffId: z.string().min(1),
  type: z.nativeEnum(LeaveType),
  startDate: z.string(),
  endDate: z.string(),
  reason: z.string().optional(),
});

router.post(
  "/leave-requests",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = createLeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const request = await createLeaveRequest(req.auth!.tenantId, { propertyId, ...parsed.data });
    res.status(201).json(request);
  }),
);

const decideLeaveRequestSchema = z.object({ status: z.enum(["APPROVED", "REJECTED"]) });

router.patch(
  "/leave-requests/:id/decide",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = decideLeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const approvedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      if (!approvedByStaffId) {
        res.status(400).json({ error: "Your account has no linked staff profile to approve as." });
        return;
      }
      const request = await decideLeaveRequest(
        req.auth!.tenantId,
        req.params.id,
        { status: parsed.data.status, approvedByStaffId },
        req.propertyContext?.propertyId,
      );
      res.json(request);
    } catch (error) {
      if (error instanceof LeaveSelfDecisionError) {
        res.status(403).json({ error: error.message });
        return;
      }
      if (error instanceof LeaveRequestAlreadyDecidedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Leave request not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
