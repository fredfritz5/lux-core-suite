import type { Prisma, WorkAssignmentPriority, WorkAssignmentStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { notifyWorkAssigned, notifyWorkReassignedAway } from "../notifications/operationalNotificationService.js";

// Phase 3 (shared workforce foundation, 2026-08-31) — see the schema
// comment on WorkAssignment for the full rationale. The two functions
// below (syncWorkAssignmentForEntity/closeWorkAssignmentsForEntity) are
// the internal choke points every domain's own assignment/completion
// code calls into, INSIDE the same transaction as its own write (they
// take `tx` directly, not tenantId+withTenant, for exactly that reason
// — same shape as inventoryService.recordMovement). The rest of this
// file is the read/manage API those internal writes feed.

interface SyncWorkAssignmentInput {
  tenantId: string;
  propertyId: string;
  businessUnitId?: string;
  assignedEntityType: string;
  assignedEntityId: string;
  staffId: string | null;
  assignedByStaffId?: string;
  priority?: WorkAssignmentPriority;
  dueAt?: Date;
  notes?: string;
}

// Called whenever a domain assigns (or reassigns, or unassigns) one of
// its own entities to a Staff member. Supersedes (cancels) any still-open
// WorkAssignment row for that entity first, then — unless staffId is
// null (unassigning) — creates a fresh PENDING row. This keeps a real
// audit trail of every assignment/reassignment instead of mutating one
// row in place.
export async function syncWorkAssignmentForEntity(tx: Prisma.TransactionClient, input: SyncWorkAssignmentInput) {
  const previouslyOpen = await tx.workAssignment.findMany({
    where: { tenantId: input.tenantId, assignedEntityType: input.assignedEntityType, assignedEntityId: input.assignedEntityId, status: { in: ["PENDING", "IN_PROGRESS"] } },
    select: { id: true, staffId: true },
  });
  await tx.workAssignment.updateMany({
    where: {
      tenantId: input.tenantId,
      assignedEntityType: input.assignedEntityType,
      assignedEntityId: input.assignedEntityId,
      status: { in: ["PENDING", "IN_PROGRESS"] },
    },
    data: { status: "CANCELLED" },
  });

  // P2-05: whoever held the open task and no longer does is told (a re-sync for the SAME person is an update, not news).
  for (const old of previouslyOpen) {
    if (old.staffId !== input.staffId) {
      await notifyWorkReassignedAway(tx, { tenantId: input.tenantId, propertyId: input.propertyId, businessUnitId: input.businessUnitId, staffId: old.staffId, assignmentId: old.id, entityType: input.assignedEntityType });
    }
  }

  if (!input.staffId) return null;

  const created = await tx.workAssignment.create({
    data: {
      tenantId: input.tenantId,
      propertyId: input.propertyId,
      businessUnitId: input.businessUnitId,
      staffId: input.staffId,
      assignedEntityType: input.assignedEntityType,
      assignedEntityId: input.assignedEntityId,
      priority: input.priority,
      dueAt: input.dueAt,
      assignedByStaffId: input.assignedByStaffId,
      notes: input.notes,
    },
  });
  if (!previouslyOpen.some((o) => o.staffId === input.staffId)) {
    await notifyWorkAssigned(tx, { tenantId: input.tenantId, propertyId: input.propertyId, businessUnitId: input.businessUnitId, staffId: input.staffId, assignmentId: created.id, entityType: input.assignedEntityType, priority: created.priority });
  }
  return created;
}

// Called whenever a domain's own entity reaches a terminal state (a room
// passes inspection, a maintenance task is completed, a guest service
// request is marked done) — closes out whatever WorkAssignment row is
// still open for it. `outcome` lets a cancelled domain entity (e.g. a
// cancelled maintenance task) cancel its WorkAssignment instead of
// marking it falsely "completed."
export async function closeWorkAssignmentsForEntity(
  tx: Prisma.TransactionClient,
  tenantId: string,
  assignedEntityType: string,
  assignedEntityId: string,
  outcome: "COMPLETED" | "CANCELLED" = "COMPLETED",
) {
  await tx.workAssignment.updateMany({
    where: {
      tenantId,
      assignedEntityType,
      assignedEntityId,
      status: { in: ["PENDING", "IN_PROGRESS"] },
    },
    data: { status: outcome, ...(outcome === "COMPLETED" ? { completedAt: new Date() } : {}) },
  });
}

// "My work today" — every open (PENDING/IN_PROGRESS) assignment across
// every Business Unit for one staff member, the actual point of this
// whole model: a manager or the staff member themselves can see this
// without checking Housekeeping/Maintenance/Guest Services separately.
export function listMyWorkAssignments(tenantId: string, staffId: string) {
  return withTenant(tenantId, (tx) =>
    tx.workAssignment.findMany({
      where: { tenantId, staffId, status: { in: ["PENDING", "IN_PROGRESS"] } },
      include: { staff: { select: { id: true, fullName: true } }, assignedBy: { select: { id: true, fullName: true } } },
      orderBy: [{ priority: "desc" }, { dueAt: "asc" }, { createdAt: "asc" }],
    }),
  );
}

// Manager/team view — filterable by branch, Business Unit, staff member,
// status. Branch-scoped by construction (propertyId filter), same as
// every other list endpoint in this codebase.
export function listWorkAssignments(
  tenantId: string,
  filters: { propertyId?: string; businessUnitId?: string; staffId?: string; status?: WorkAssignmentStatus } = {},
) {
  return withTenant(tenantId, (tx) =>
    tx.workAssignment.findMany({
      where: {
        tenantId,
        propertyId: filters.propertyId,
        businessUnitId: filters.businessUnitId,
        staffId: filters.staffId,
        status: filters.status,
      },
      include: { staff: { select: { id: true, fullName: true } }, assignedBy: { select: { id: true, fullName: true } } },
      orderBy: [{ priority: "desc" }, { dueAt: "asc" }, { createdAt: "asc" }],
    }),
  );
}

// A manual status change made directly against the WorkAssignment row
// itself (e.g. a staff member marking their own item "in progress")
// rather than through the domain entity's own transition. Deliberately
// does NOT reach back to mutate the domain entity's own status — a
// WorkAssignment reflects the assignment, not the underlying work
// itself; the domain's own state machine (MaintenanceTask.status,
// GuestServiceRequest.status, Room.status) stays the single source of
// truth for "what actually happened."
export async function updateWorkAssignmentStatus(tenantId: string, id: string, status: WorkAssignmentStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.workAssignment.findFirstOrThrow({ where: { id, tenantId }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.workAssignment.update({
      where: { id },
      data: { status, ...(status === "COMPLETED" ? { completedAt: new Date() } : {}) },
    });
  });
}
