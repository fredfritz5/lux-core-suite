import { Router } from "express";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { attachPropertyContext, assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { NotYourWorkError, resolveActingStaffId } from "../workAssignments/ownWork.js";
import { InvalidRoomStatusTransitionError } from "./roomStatusStateMachine.js";
import { startCleaning, submitForInspection } from "./roomStatusService.js";

// WP-8C (compatibility strategy) — "my rooms" for a room attendant, ADDED
// BESIDE the existing housekeeping routes. Nothing existing is narrowed: the
// default HOUSEKEEPING role keeps its grants and the broad /rooms/:id/*
// transitions keep working exactly as before, so no production user loses
// access. These routes are the server-owned path a task-first attendant
// workspace (and a future opt-in "own rooms only" role) will use:
//   - the list returns ONLY rooms assigned to the signed-in staff member,
//     at the request's branch, with room facts only — no reservation, guest
//     identity, folio or payment data of any kind;
//   - the two updates (start cleaning, submit for inspection) re-verify
//     ownership on the server from the session; pass/fail inspection,
//     out-of-service and reassignment stay supervisory (no self-inspection).
// Gate: housekeeping.rooms.work (Phase 1(b); implied by the `housekeeping` key every existing attendant holds, so nobody loses access,
// while a strict Room Attendant role can be built from this key alone).

const router = Router();

function isNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/rooms/mine",
  requireAuth,
  attachPropertyContext,
  requirePermission("housekeeping.rooms.work"),
  asyncHandler(async (req, res) => {
    try {
      const staffId = await resolveActingStaffId(req.auth!);
      const rooms = await withTenant(req.auth!.tenantId, (tx) =>
        tx.room.findMany({
          where: { assignedToStaffId: staffId, ...(req.propertyContext?.propertyId ? { propertyId: req.propertyContext.propertyId } : {}) },
          select: { id: true, label: true, floor: true, status: true, propertyId: true },
          orderBy: [{ floor: "asc" }, { label: "asc" }],
        }),
      );
      res.json(rooms);
    } catch (error) {
      if (error instanceof NotYourWorkError) {
        res.status(400).json({ error: "Your account has no linked staff profile." });
        return;
      }
      throw error;
    }
  }),
);

function ownRoomTransition(path: string, transition: (tenantId: string, roomId: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("housekeeping.rooms.work"),
    asyncHandler(async (req, res) => {
      try {
        const staffId = await resolveActingStaffId(req.auth!);
        const room = await withTenant(req.auth!.tenantId, (tx) =>
          tx.room.findFirst({ where: { id: req.params.id }, select: { assignedToStaffId: true, propertyId: true } }),
        );
        if (!room || room.assignedToStaffId !== staffId) throw new NotYourWorkError();
        assertPropertyContextMatch(room.propertyId, req.propertyContext?.propertyId);
        res.json(await transition(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
      } catch (error) {
        if (error instanceof NotYourWorkError || error instanceof PropertyMismatchError || isNotFound(error)) {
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

ownRoomTransition("/rooms/:id/my/start-cleaning", startCleaning);
ownRoomTransition("/rooms/:id/my/submit-for-inspection", submitForInspection);

export default router;
