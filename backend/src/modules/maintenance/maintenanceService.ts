import { MaintenanceCategory, MaintenancePriority, MaintenanceStatus, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidMaintenanceTransition } from "./maintenanceStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { syncWorkAssignmentForEntity, closeWorkAssignmentsForEntity } from "../workAssignments/workAssignmentService.js";

const MAINTENANCE_PRIORITY_TO_WORK_ASSIGNMENT: Record<MaintenancePriority, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> = {
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  URGENT: "URGENT",
};

export async function listMaintenanceTasks(
  tenantId: string,
  filters: { propertyId?: string; status?: MaintenanceStatus; roomId?: string } = {},
) {
  return withTenant(tenantId, (tx) =>
    tx.maintenanceTask.findMany({
      where: {
        propertyId: filters.propertyId,
        status: filters.status,
        roomId: filters.roomId,
      },
      include: {
        room: true,
        reportedBy: { select: { id: true, fullName: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    }),
  );
}

export async function createMaintenanceTask(
  tenantId: string,
  input: {
    propertyId: string;
    roomId?: string;
    category?: MaintenanceCategory;
    priority?: MaintenancePriority;
    description: string;
    reportedByStaffId?: string;
    isRecurring?: boolean;
    recurAfterDays?: number;
  },
  existingTx?: Prisma.TransactionClient,
) {
  if (existingTx) return existingTx.maintenanceTask.create({ data: { tenantId, ...input } });
  return withTenant(tenantId, (tx) => tx.maintenanceTask.create({ data: { tenantId, ...input } }));
}

async function runTransition(
  tx: Prisma.TransactionClient,
  taskId: string,
  to: MaintenanceStatus,
  extra: Prisma.MaintenanceTaskUncheckedUpdateInput = {},
  contextPropertyId?: string,
) {
  const task = await tx.maintenanceTask.findUniqueOrThrow({ where: { id: taskId } });
  assertPropertyContextMatch(task.propertyId, contextPropertyId);
  assertValidMaintenanceTransition(task.status, to);
  return tx.maintenanceTask.update({ where: { id: taskId }, data: { status: to, ...extra } });
}

export async function assignMaintenanceTask(
  tenantId: string,
  taskId: string,
  staffId: string,
  contextPropertyId?: string,
  assignedByStaffId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const task = await runTransition(tx, taskId, "ASSIGNED", { assignedToStaffId: staffId }, contextPropertyId);
    // Phase 3 (shared workforce foundation, 2026-08-31) — no
    // businessUnitId: MaintenanceTask itself is tenant-wide/cross-BU
    // (a broken generator or a leaking roof isn't any one Business
    // Unit's concern), so this stays unset rather than guessing one.
    await syncWorkAssignmentForEntity(tx, {
      tenantId,
      propertyId: task.propertyId,
      assignedEntityType: "maintenance_task",
      assignedEntityId: taskId,
      staffId,
      assignedByStaffId,
      priority: MAINTENANCE_PRIORITY_TO_WORK_ASSIGNMENT[task.priority],
    });
    return task;
  });
}

export async function startMaintenanceTask(tenantId: string, taskId: string, contextPropertyId?: string) {
  return withTenant(tenantId, (tx) => runTransition(tx, taskId, "IN_PROGRESS", {}, contextPropertyId));
}

// Completing a recurring task creates its own successor immediately,
// dated recurAfterDays out — a fixed AC service or fire-extinguisher
// check shouldn't depend on a person remembering to log the next one.
// The successor is a fresh REPORTED task, unassigned, so whoever owns
// scheduling actually assigns it when its time comes rather than it
// silently inheriting the previous task's assignee.
export async function completeMaintenanceTask(
  tenantId: string,
  taskId: string,
  extra: { resolutionNotes?: string; cost?: number } = {},
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const task = await runTransition(
      tx,
      taskId,
      "COMPLETED",
      {
        resolvedAt: new Date(),
        resolutionNotes: extra.resolutionNotes,
        cost: extra.cost,
      },
      contextPropertyId,
    );

    // Phase 3 (shared workforce foundation, 2026-08-31).
    await closeWorkAssignmentsForEntity(tx, tenantId, "maintenance_task", taskId, "COMPLETED");

    if (task.isRecurring && task.recurAfterDays) {
      const nextDueAt = new Date(Date.now() + task.recurAfterDays * 24 * 60 * 60 * 1000);
      await tx.maintenanceTask.create({
        data: {
          tenantId,
          propertyId: task.propertyId,
          roomId: task.roomId,
          category: task.category,
          priority: task.priority,
          description: task.description,
          isRecurring: true,
          recurAfterDays: task.recurAfterDays,
          nextDueAt,
        },
      });
    }

    return task;
  });
}

export async function cancelMaintenanceTask(tenantId: string, taskId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const task = await runTransition(tx, taskId, "CANCELLED", {}, contextPropertyId);
    // Phase 3 (shared workforce foundation, 2026-08-31).
    await closeWorkAssignmentsForEntity(tx, tenantId, "maintenance_task", taskId, "CANCELLED");
    return task;
  });
}
