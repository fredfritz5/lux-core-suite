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
      const rooms = await withTenant(req.auth!.tenantId, async (tx) => {
        const base = await tx.room.findMany({
          where: { assignedToStaffId: staffId, ...(req.propertyContext?.propertyId ? { propertyId: req.propertyContext.propertyId } : {}) },
          select: { id: true, label: true, floor: true, status: true, propertyId: true },
          orderBy: [{ floor: "asc" }, { label: "asc" }],
        });
        // Additive, work-only facts: the task's priority / due time / supervisor note and how many repairs are open for the room.
        // Still no reservation, guest, folio or payment data of any kind.
        const ids = base.map((r) => r.id);
        const tasks = ids.length
          ? await tx.workAssignment.findMany({ where: { staffId, assignedEntityType: "room", assignedEntityId: { in: ids }, status: { in: ["PENDING", "IN_PROGRESS"] } }, select: { assignedEntityId: true, priority: true, dueAt: true, notes: true } })
          : [];
        const issues = ids.length ? await tx.maintenanceTask.groupBy({ by: ["roomId"], where: { roomId: { in: ids }, status: { in: ["REPORTED", "ASSIGNED", "IN_PROGRESS"] } }, _count: { _all: true } }) : [];
        return base.map((r) => {
          const t = tasks.find((x) => x.assignedEntityId === r.id);
          return { ...r, priority: t?.priority ?? null, dueAt: t?.dueAt ?? null, supervisorNote: t?.notes ?? null, openIssues: issues.find((i) => i.roomId === r.id)?._count._all ?? 0 };
        });
      });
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

// What this attendant finished in the last 24 hours (their own completed room tasks; room facts only).
router.get(
  "/rooms/mine/completed",
  requireAuth,
  attachPropertyContext,
  requirePermission("housekeeping.rooms.work"),
  asyncHandler(async (req, res) => {
    try {
      const staffId = await resolveActingStaffId(req.auth!);
      const since = new Date(Date.now() - 24 * 3_600_000);
      const done = await withTenant(req.auth!.tenantId, async (tx) => {
        const rows = await tx.workAssignment.findMany({
          where: { staffId, assignedEntityType: "room", status: "COMPLETED", completedAt: { gte: since }, ...(req.propertyContext?.propertyId ? { propertyId: req.propertyContext.propertyId } : {}) },
          select: { assignedEntityId: true, completedAt: true },
          orderBy: { completedAt: "desc" },
          take: 50,
        });
        const rooms = await tx.room.findMany({ where: { id: { in: rows.map((r) => r.assignedEntityId) } }, select: { id: true, label: true, floor: true } });
        return rows.map((r) => ({ roomId: r.assignedEntityId, label: rooms.find((x) => x.id === r.assignedEntityId)?.label ?? "", floor: rooms.find((x) => x.id === r.assignedEntityId)?.floor ?? null, completedAt: r.completedAt }));
      });
      res.json(done);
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
