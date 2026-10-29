import { withTenant } from "../../shared/db/tenantContext.js";
import { Router } from "express";
import { z } from "zod";
import { MaintenanceCategory, MaintenancePriority, MaintenanceStatus, Prisma } from "@prisma/client";
import {
  listMaintenanceTasks,
  createMaintenanceTask,
  assignMaintenanceTask,
  startMaintenanceTask,
  completeMaintenanceTask,
  cancelMaintenanceTask,
} from "./maintenanceService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { assertMaintenanceTaskAssignedTo, NotYourWorkError, resolveActingStaffId } from "../workAssignments/ownWork.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/maintenance-tasks",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance_report"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const status = typeof req.query.status === "string" ? (req.query.status as MaintenanceStatus) : undefined;
    const roomId = typeof req.query.roomId === "string" ? req.query.roomId : undefined;
    const tasks = await listMaintenanceTasks(tenantId, { propertyId: req.propertyContext?.propertyId, status, roomId });
    res.json(tasks);
  }),
);

const createSchema = z.object({
  propertyId: z.string(),
  roomId: z.string().optional(),
  category: z.nativeEnum(MaintenanceCategory).optional(),
  priority: z.nativeEnum(MaintenancePriority).optional(),
  description: z.string().min(1),
  isRecurring: z.boolean().optional(),
  recurAfterDays: z.coerce.number().int().positive().optional(),
});

// Reporting an issue is deliberately the low-bar action here — anyone
// with maintenance_report can log one; only maintenance_manage can assign,
// progress, or resolve it (see the routes below).
router.post(
  "/maintenance-tasks",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance_report"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const reportedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
    const task = await createMaintenanceTask(req.auth!.tenantId, {
      ...parsed.data,
      reportedByStaffId,
    });
    res.status(201).json(task);
  }),
);

router.patch(
  "/maintenance-tasks/:id/assign",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ staffId: z.string() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const assignedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const task = await assignMaintenanceTask(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.staffId,
        req.propertyContext?.propertyId,
        assignedByStaffId,
      );
      res.json(task);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Maintenance task not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/maintenance-tasks/:id/start",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    try {
      const task = await startMaintenanceTask(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(task);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Maintenance task not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/maintenance-tasks/:id/complete",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ resolutionNotes: z.string().optional(), cost: z.coerce.number().nonnegative().optional() })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const task = await completeMaintenanceTask(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(task);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Maintenance task not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/maintenance-tasks/:id/cancel",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    try {
      const task = await cancelMaintenanceTask(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(task);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Maintenance task not found" });
        return;
      }
      throw error;
    }
  }),
);
// WP-8C — a technician advances a task ASSIGNED TO THEM. Gate: the same
// `maintenance_report` key every reporter already holds + ownership resolved
// from the session. It can never touch another person's task, cancel, or
// assign; those stay `maintenance_manage`.
// Only the signed-in technician's own tasks, with the facts needed to do the job (room label, category, priority, description).
// No guest, folio or payment data; "mine" is decided by the session, never by an id the client sends.
router.get(
  "/maintenance-tasks/mine",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance.tasks.work"),
  asyncHandler(async (req, res) => {
    try {
      const staffId = await resolveActingStaffId(req.auth!);
      const tasks = await withTenant(req.auth!.tenantId, (tx) =>
        tx.maintenanceTask.findMany({
          where: { assignedToStaffId: staffId, status: { in: ["ASSIGNED", "IN_PROGRESS"] }, ...(req.propertyContext?.propertyId ? { propertyId: req.propertyContext.propertyId } : {}) },
          select: { id: true, propertyId: true, category: true, priority: true, status: true, description: true, createdAt: true, blockedReason: true, blockedAt: true, room: { select: { id: true, label: true, floor: true } } },
          orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
        }),
      );
      res.json(tasks);
    } catch (error) {
      if (error instanceof NotYourWorkError) {
        res.status(400).json({ error: "Your account has no linked staff profile." });
        return;
      }
      throw error;
    }
  }),
);

// Report (or clear) a blocker on MY task: the job stays assigned to me, the supervisor can see why it is stuck.
for (const mode of ["block", "unblock"] as const) {
  router.patch(
    `/maintenance-tasks/:id/my/${mode}`,
    requireAuth,
    attachPropertyContext,
    requirePermission("maintenance.tasks.work"),
    asyncHandler(async (req, res) => {
      const parsed = z.object({ reason: mode === "block" ? z.string().trim().min(3).max(300) : z.string().optional() }).safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Say what is blocking the job (3-300 characters).", code: "REASON_REQUIRED" });
        return;
      }
      try {
        const staffId = await resolveActingStaffId(req.auth!);
        await assertMaintenanceTaskAssignedTo(req.auth!.tenantId, req.params.id, staffId, req.propertyContext?.propertyId);
        const task = await withTenant(req.auth!.tenantId, async (tx) => {
          const t = await tx.maintenanceTask.findUniqueOrThrow({ where: { id: req.params.id } });
          if (t.status !== "ASSIGNED" && t.status !== "IN_PROGRESS") return null;
          return tx.maintenanceTask.update({
            where: { id: req.params.id },
            data: mode === "block" ? { blockedReason: (parsed.data.reason as string).trim(), blockedAt: new Date() } : { blockedReason: null, blockedAt: null },
          });
        });
        if (!task) {
          res.status(409).json({ error: "This job is no longer open.", code: "TASK_NOT_OPEN" });
          return;
        }
        res.json({ id: task.id, blockedReason: task.blockedReason, blockedAt: task.blockedAt });
      } catch (error) {
        if (error instanceof NotYourWorkError || isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Maintenance task not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

router.patch(
  "/maintenance-tasks/:id/my/start",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance.tasks.work"),
  asyncHandler(async (req, res) => {
    try {
      const staffId = await resolveActingStaffId(req.auth!);
      await assertMaintenanceTaskAssignedTo(req.auth!.tenantId, req.params.id, staffId, req.propertyContext?.propertyId);
      res.json(await startMaintenanceTask(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof NotYourWorkError || isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Maintenance task not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/maintenance-tasks/:id/my/complete",
  requireAuth,
  attachPropertyContext,
  requirePermission("maintenance.tasks.work"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ resolutionNotes: z.string().optional(), cost: z.coerce.number().nonnegative().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const staffId = await resolveActingStaffId(req.auth!);
      await assertMaintenanceTaskAssignedTo(req.auth!.tenantId, req.params.id, staffId, req.propertyContext?.propertyId);
      res.json(await completeMaintenanceTask(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof NotYourWorkError || isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Maintenance task not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
