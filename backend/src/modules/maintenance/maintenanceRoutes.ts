import { Router } from "express";
import { z } from "zod";
import { MaintenanceCategory, MaintenancePriority, MaintenanceStatus } from "@prisma/client";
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

const router = Router();

router.get(
  "/maintenance-tasks",
  requireAuth,
  requirePermission("maintenance_report"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const status = typeof req.query.status === "string" ? (req.query.status as MaintenanceStatus) : undefined;
    const roomId = typeof req.query.roomId === "string" ? req.query.roomId : undefined;
    const tasks = await listMaintenanceTasks(tenantId, { propertyId, status, roomId });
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
  requirePermission("maintenance_report"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const task = await createMaintenanceTask(req.auth!.tenantId, {
      ...parsed.data,
      reportedByUserId: req.auth!.userId,
    });
    res.status(201).json(task);
  }),
);

router.patch(
  "/maintenance-tasks/:id/assign",
  requireAuth,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ userId: z.string() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const task = await assignMaintenanceTask(req.auth!.tenantId, req.params.id, parsed.data.userId);
    res.json(task);
  }),
);

router.patch(
  "/maintenance-tasks/:id/start",
  requireAuth,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    const task = await startMaintenanceTask(req.auth!.tenantId, req.params.id);
    res.json(task);
  }),
);

router.patch(
  "/maintenance-tasks/:id/complete",
  requireAuth,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ resolutionNotes: z.string().optional(), cost: z.coerce.number().nonnegative().optional() })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const task = await completeMaintenanceTask(req.auth!.tenantId, req.params.id, parsed.data);
    res.json(task);
  }),
);

router.patch(
  "/maintenance-tasks/:id/cancel",
  requireAuth,
  requirePermission("maintenance_manage"),
  asyncHandler(async (req, res) => {
    const task = await cancelMaintenanceTask(req.auth!.tenantId, req.params.id);
    res.json(task);
  }),
);

export default router;
