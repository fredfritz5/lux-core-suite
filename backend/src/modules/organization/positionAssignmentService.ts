import type { PositionAssignmentType } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// WP-6 — the link between a real Staff record and organizational
// responsibility. Deliberately never touches User.role, Role,
// RolePermission, or any permission table — see the WP-6 report's
// "Position does not grant authority" / "Department does not grant
// authority" regression tests for the explicit proof this file's own
// functions never reach into authorization at all.

export class StaffNotFoundError extends Error {}
export class PositionNotFoundError extends Error {}
export class PositionInactiveError extends Error {
  constructor() {
    super("This position is inactive and cannot receive new assignments.");
  }
}
export class AssignmentNotFoundError extends Error {}
export class AssignmentAlreadyEndedError extends Error {}

interface AssignPositionInput {
  staffId: string;
  positionId: string;
  assignmentType?: PositionAssignmentType;
  propertyId?: string;
  businessUnitId?: string;
  effectiveFrom?: Date;
}

// Loads Staff and Position, verifying both are real tenant-owned rows
// and that a restricted actor's own branch covers the target Staff
// member — the same assertPropertyContextMatch check
// grantSystemAccess/updateStaffStatus already use, reused rather than
// reinvented. Position itself may be tenant-wide (no propertyId) or
// property-specific; when property-specific and the actor is
// restricted, it must match the actor's own branch too.
export async function assignPosition(tenantId: string, input: AssignPositionInput, contextPropertyId: string | undefined) {
  return withTenant(tenantId, async (tx) => {
    const staff = await tx.staff.findFirst({ where: { id: input.staffId, tenantId }, select: { id: true, primaryPropertyId: true } });
    if (!staff) throw new StaffNotFoundError();
    assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);

    const position = await tx.position.findFirst({ where: { id: input.positionId, tenantId }, select: { id: true, isActive: true, propertyId: true } });
    if (!position) throw new PositionNotFoundError();
    if (!position.isActive) throw new PositionInactiveError();
    assertPropertyContextMatch(position.propertyId, contextPropertyId);

    const assignmentType = input.assignmentType ?? "PRIMARY";
    const effectiveFrom = input.effectiveFrom ?? new Date();

    if (assignmentType === "PRIMARY") {
      // History-preserving replace: close whatever PRIMARY assignment
      // is currently open for this Staff member before opening the new
      // one — Phase 2 §13.4's "transfers close the old assignment and
      // create a new one," done atomically in the same transaction so
      // a Staff member is never left with zero or two concurrently-open
      // PRIMARY rows.
      await tx.positionAssignment.updateMany({
        where: { tenantId, staffId: input.staffId, assignmentType: "PRIMARY", effectiveTo: null },
        data: { effectiveTo: effectiveFrom },
      });
    }
    // ADDITIONAL/ACTING rows never auto-close each other or the current
    // PRIMARY — a Staff member holding several concurrently is the
    // entire point of the Phase 2 §7 multi-position requirement (D5).

    return tx.positionAssignment.create({
      data: {
        tenantId,
        staffId: input.staffId,
        positionId: input.positionId,
        assignmentType,
        propertyId: input.propertyId,
        businessUnitId: input.businessUnitId,
        effectiveFrom,
      },
    });
  });
}

export async function endAssignment(tenantId: string, assignmentId: string, contextPropertyId: string | undefined, effectiveTo?: Date) {
  return withTenant(tenantId, async (tx) => {
    const assignment = await tx.positionAssignment.findFirst({ where: { id: assignmentId, tenantId } });
    if (!assignment) throw new AssignmentNotFoundError();
    if (assignment.effectiveTo) throw new AssignmentAlreadyEndedError();

    const staff = await tx.staff.findFirst({ where: { id: assignment.staffId, tenantId }, select: { primaryPropertyId: true } });
    assertPropertyContextMatch(staff?.primaryPropertyId, contextPropertyId);

    return tx.positionAssignment.update({ where: { id: assignmentId }, data: { effectiveTo: effectiveTo ?? new Date() } });
  });
}

// Only currently-open rows (effectiveTo: null) — what the Staff member
// holds right now, potentially several (PRIMARY + ADDITIONAL/ACTING).
export function listCurrentAssignments(tenantId: string, staffId: string, contextPropertyId: string | undefined) {
  return withTenant(tenantId, async (tx) => {
    const staff = await tx.staff.findFirst({ where: { id: staffId, tenantId }, select: { primaryPropertyId: true } });
    if (!staff) throw new StaffNotFoundError();
    assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);

    return tx.positionAssignment.findMany({
      where: { tenantId, staffId, effectiveTo: null },
      include: { position: { select: { id: true, name: true, departmentId: true } } },
      orderBy: { effectiveFrom: "desc" },
    });
  });
}

// Every row, ended or current — the full history Phase 2 §13.4 requires
// never be overwritten.
export function listAssignmentHistory(tenantId: string, staffId: string, contextPropertyId: string | undefined) {
  return withTenant(tenantId, async (tx) => {
    const staff = await tx.staff.findFirst({ where: { id: staffId, tenantId }, select: { primaryPropertyId: true } });
    if (!staff) throw new StaffNotFoundError();
    assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);

    return tx.positionAssignment.findMany({
      where: { tenantId, staffId },
      include: { position: { select: { id: true, name: true, departmentId: true } } },
      orderBy: { effectiveFrom: "desc" },
    });
  });
}
