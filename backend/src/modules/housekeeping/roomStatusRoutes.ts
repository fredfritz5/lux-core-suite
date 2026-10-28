import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  startCleaning,
  submitForInspection,
  passInspection,
  failInspection,
  flagOutOfService,
  flagOutOfOrder,
  markBackInService,
  assignRoom,
  RoomAssigneePropertyMismatchError,
} from "./roomStatusService.js";
import { InvalidRoomStatusTransitionError } from "./roomStatusStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission, requestHasPermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import type { NextFunction, Request, Response } from "express";
import type { Resource } from "../permissions/permissionCatalog.js";

// Phase 1(b) / DEC-13 — every route in this file now establishes the branch ITSELF (attachPropertyContext), instead of
// relying on the Accommodation gateRouter that wraps it in production. The router stays correct if it is ever mounted
// without that wrapper, and the services below refuse any room that belongs to another branch.

// A room attendant must not inspect a room they were assigned to clean. Supervisors (housekeeping_assign) and bypass
// roles are exempt, which keeps the small-hotel case (one person cleans and inspects) working under an explicit,
// supervisor-level authority rather than by default.
async function refuseSelfInspection(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await refuseSelfInspectionUnsafe(req, res, next);
  } catch (error) {
    next(error);
  }
}
async function refuseSelfInspectionUnsafe(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (await requestHasPermission(req, "housekeeping_assign")) {
    next();
    return;
  }
  const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
  const room = await withTenant(req.auth!.tenantId, (tx) => tx.room.findFirst({ where: { id: req.params.id }, select: { assignedToStaffId: true } }));
  if (staffId && room?.assignedToStaffId === staffId) {
    res.status(403).json({ error: "You can't inspect a room you were assigned to clean. Ask a supervisor to inspect it." });
    return;
  }
  next();
}
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

function registerTransitionRoute(
  path: string,
  transition: (tenantId: string, roomId: string, contextPropertyId?: string) => Promise<unknown>,
  inspection = false,
) {
  const key: Resource = inspection ? "housekeeping.rooms.inspect" : "housekeeping";
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission(key),
    ...(inspection ? [refuseSelfInspection] : []),
    asyncHandler(async (req, res) => {
      try {
        const room = await transition(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(room);
      } catch (error) {
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Room not found" });
          return;
        }
        if (error instanceof InvalidRoomStatusTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        throw error;
      }
    }),
  );
}

registerTransitionRoute("/rooms/:id/start-cleaning", startCleaning);
registerTransitionRoute("/rooms/:id/submit-for-inspection", submitForInspection);
registerTransitionRoute("/rooms/:id/pass-inspection", passInspection, true);
registerTransitionRoute("/rooms/:id/fail-inspection", failInspection, true);
registerTransitionRoute("/rooms/:id/flag-out-of-service", flagOutOfService);
registerTransitionRoute("/rooms/:id/mark-back-in-service", markBackInService);

const flagOutOfOrderSchema = z.object({ reason: z.string().min(1) });

// Its own route, not the generic registerTransitionRoute — flagging a
// room OUT_OF_ORDER always requires a reason and always opens a real
// maintenance task from it (see roomStatusService.ts), unlike every
// other plain status transition above.
router.patch(
  "/rooms/:id/flag-out-of-order",
  requireAuth,
  attachPropertyContext,
  requirePermission("housekeeping"),
  asyncHandler(async (req, res) => {
    const parsed = flagOutOfOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const reportedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const room = await flagOutOfOrder(req.auth!.tenantId, req.params.id, parsed.data.reason, reportedByStaffId, req.propertyContext?.propertyId);
      res.json(room);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Room not found" });
        return;
      }
      if (error instanceof InvalidRoomStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// Phase 2 (staff-linking pattern extension, 2026-08-31) — staffId, not
// userId, so a housekeeper with no login account can be assigned.
const assignRoomSchema = z.object({ staffId: z.string().nullable() });

// Assigning a task is a supervisor action, not something housekeeping
// staff do to themselves — deliberately excludes the HOUSEKEEPING role.
router.patch(
  "/rooms/:id/assign",
  requireAuth,
  attachPropertyContext,
  requirePermission("housekeeping_assign"),
  asyncHandler(async (req, res) => {
    const parsed = assignRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const assignedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const room = await assignRoom(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId, assignedByStaffId);
      res.json(room);
    } catch (error) {
      if (error instanceof RoomAssigneePropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Room not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
