import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent, recordDeniedAuditEvent } from "../../shared/audit/auditLog.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { lockTenantAuthorization } from "../permissions/permissionService.js";
import { effectiveResourcesAtBranchUncached, effectiveResourcesOfRoleAssignment } from "../permissions/authorityCeiling.js";
import { listCatalog } from "../businessUnits/businessUnitService.js";
import {
  GrantorAuthorityChangedError,
  RoleGrantExceedsAuthorityError,
  RoleNotAssignableError,
  RoleNotFoundError,
  SelfGrantNotAllowedError,
  StaffNotEligibleForAccessError,
} from "./staffService.js";

// WP-8C — role assignment lifecycle: add an extra branch-scoped role to a
// login, revoke one, change the primary role, and read the history. Reuses
// (not duplicates) the WP-8A1 safeguards: tenant authorization lock, grant
// ceiling, no self-grant, bypass roles never assignable, audit in the same
// transaction as the change.

export class AssignmentNotFoundError extends Error {}
export class AssignmentAlreadyExistsError extends Error {
  constructor() {
    super("That person already holds this role at this branch.");
  }
}
export class StaffHasNoAccountError extends Error {
  constructor() {
    super("This staff member has no login yet. Grant system access first.");
  }
}
export class InvalidBusinessUnitError extends Error {
  constructor(unit: string) {
    super(`"${unit}" is not a known business unit.`);
  }
}
export class RoleUnitMismatchError extends Error {
  constructor(roleName: string, unit: string) {
    super(`The "${roleName}" role is limited to a different business unit than "${unit}".`);
  }
}
export class BranchOutsideActorScopeError extends Error {
  constructor() {
    super("You can only manage access at branches you work in.");
  }
}

export interface AssignmentActor {
  userId: string;
  role: string;
  /** true only for bypass roles (Owner). */
  unrestricted: boolean;
}

function newTx<T>(tenantId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await withTenant(tenantId, (scoped) => lockTenantAuthorization(scoped, tenantId), tx);
    return fn(tx);
  });
}

// Shared pre-flight for add / change-primary: the target, the role, the
// actor's current (fresh, locked) authority.
async function loadActorAndTarget(tx: Prisma.TransactionClient, tenantId: string, actor: AssignmentActor, staffId: string) {
  const actorUser = await tx.user.findUnique({ where: { id: actor.userId }, select: { id: true, tenantId: true, role: true } });
  if (!actorUser || actorUser.tenantId !== tenantId || actorUser.role !== actor.role) throw new GrantorAuthorityChangedError();

  const staff = await withTenant(
    tenantId,
    (scoped) =>
      scoped.staff.findUniqueOrThrow({
        where: { id: staffId },
        select: { id: true, userId: true, fullName: true, employmentStatus: true, primaryPropertyId: true },
      }),
    tx,
  );
  if (!staff.userId) throw new StaffHasNoAccountError();
  if (staff.employmentStatus === "TERMINATED") throw new StaffNotEligibleForAccessError();
  if (staff.userId === actor.userId) throw new SelfGrantNotAllowedError();
  const targetUser = await tx.user.findUniqueOrThrow({ where: { id: staff.userId }, select: { id: true, role: true } });
  const targetRole = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key: targetUser.role } }, select: { bypassesPermissionChecks: true } });
  // An Owner's (bypass) login is not managed through assignments.
  if (targetRole?.bypassesPermissionChecks) throw new RoleNotAssignableError("Owner");
  return { actorUser, staff, targetUser };
}

async function loadAssignableRole(tx: Prisma.TransactionClient, tenantId: string, roleKey: string) {
  const role = await tx.role.findUnique({
    where: { tenantId_key: { tenantId, key: roleKey } },
    select: { key: true, name: true, scope: true, businessUnitId: true, bypassesPermissionChecks: true },
  });
  if (!role) throw new RoleNotFoundError(roleKey);
  if (role.bypassesPermissionChecks) throw new RoleNotAssignableError(role.name);
  return role;
}

async function assertCeiling(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actor: AssignmentActor,
  propertyId: string,
  wanted: Set<string>,
): Promise<void> {
  if (actor.unrestricted) return;
  const mine = await effectiveResourcesAtBranchUncached(tx, tenantId, { id: actor.userId, role: actor.role }, propertyId);
  if (!mine.has("staff")) throw new BranchOutsideActorScopeError();
  const missing = [...wanted].filter((r) => !mine.has(r)).sort();
  if (missing.length > 0) throw new RoleGrantExceedsAuthorityError(missing);
}

export async function assignRole(
  tenantId: string,
  actor: AssignmentActor,
  staffId: string,
  input: { roleKey: string; propertyId: string; businessUnitId?: string | null; reason?: string | null },
  contextPropertyId: string | undefined,
) {
  return newTx(tenantId, async (tx) => {
    const { staff, targetUser } = await loadActorAndTarget(tx, tenantId, actor, staffId);
    const role = await loadAssignableRole(tx, tenantId, input.roleKey);

    // The branch must exist for this tenant (RLS) and sit inside the actor's own branch context.
    const property = await withTenant(tenantId, (scoped) => scoped.property.findFirst({ where: { id: input.propertyId, tenantId }, select: { id: true } }), tx);
    if (!property) throw new PropertyMismatchError();
    assertPropertyContextMatch(property.id, contextPropertyId);

    // Business unit: a unit-limited role carries its own unit; an explicit unit must be real and must not contradict it.
    let businessUnitId: string | null = input.businessUnitId ?? null;
    if (role.scope === "BUSINESS_UNIT") {
      if (businessUnitId && businessUnitId !== role.businessUnitId) throw new RoleUnitMismatchError(role.name, businessUnitId);
      businessUnitId = role.businessUnitId;
    }
    if (businessUnitId && !listCatalog().some((u) => u.id === businessUnitId)) throw new InvalidBusinessUnitError(businessUnitId);

    const wanted = await effectiveResourcesOfRoleAssignment(tx, tenantId, role.key, businessUnitId);
    await assertCeiling(tx, tenantId, actor, property.id, wanted);

    let row;
    try {
      row = await withTenant(
        tenantId,
        (scoped) =>
          scoped.userRoleAssignment.create({
            data: {
              tenantId,
              userId: targetUser.id,
              roleKey: role.key,
              propertyId: property.id,
              businessUnitId,
              source: "MANUAL",
              reason: input.reason ?? null,
              grantedByUserId: actor.userId,
            },
          }),
        tx,
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new AssignmentAlreadyExistsError();
      throw error;
    }

    await withTenant(
      tenantId,
      (scoped) =>
        recordAuditEvent(scoped, tenantId, {
          action: "staff.role.assigned",
          resourceType: "staff",
          resourceId: staff.id,
          propertyId: property.id,
          businessUnitId,
          actor: { type: "STAFF_USER", userId: actor.userId, role: actor.role },
          changes: [{ field: "roleAssignment", from: null, to: role.key }],
          metadata: { assignmentId: row.id, roleName: role.name, branch: property.id, businessUnit: businessUnitId, reason: input.reason ?? null },
        }),
      tx,
    );
    return row;
  });
}

export async function revokeAssignment(
  tenantId: string,
  actor: AssignmentActor,
  assignmentId: string,
  reason: string | null,
  contextPropertyId: string | undefined,
) {
  return newTx(tenantId, async (tx) => {
    const actorUser = await tx.user.findUnique({ where: { id: actor.userId }, select: { tenantId: true, role: true } });
    if (!actorUser || actorUser.tenantId !== tenantId || actorUser.role !== actor.role) throw new GrantorAuthorityChangedError();

    const row = await tx.userRoleAssignment.findFirst({ where: { id: assignmentId, tenantId } });
    if (!row) throw new AssignmentNotFoundError();
    // A branch the actor is confined away from is "not found", never "forbidden" (no existence leak).
    try {
      assertPropertyContextMatch(row.propertyId, contextPropertyId);
    } catch {
      throw new AssignmentNotFoundError();
    }
    if (row.status === "REVOKED") throw new AssignmentNotFoundError();

    // Dropping your OWN extra role only ever reduces authority: always allowed. Revoking someone else's needs
    // staff authority at that branch AND an authority at least as wide as the role being removed, so a
    // low-level staff manager cannot strip a General Manager's assignment.
    if (row.userId !== actor.userId) {
      const wanted = await effectiveResourcesOfRoleAssignment(tx, tenantId, row.roleKey, row.businessUnitId);
      await assertCeiling(tx, tenantId, actor, row.propertyId, wanted);
    }

    const now = new Date();
    const updated = await tx.userRoleAssignment.update({
      where: { id: row.id },
      data: { status: "REVOKED", revokedAt: now, revokedByUserId: actor.userId, revokeReason: reason },
    });
    const staff = await tx.staff.findFirst({ where: { userId: row.userId }, select: { id: true } });
    await withTenant(
      tenantId,
      (scoped) =>
        recordAuditEvent(scoped, tenantId, {
          action: "staff.role.revoked",
          resourceType: "staff",
          resourceId: staff?.id ?? row.userId,
          propertyId: row.propertyId,
          businessUnitId: row.businessUnitId,
          actor: { type: "STAFF_USER", userId: actor.userId, role: actor.role },
          changes: [{ field: "roleAssignment", from: row.roleKey, to: null }],
          metadata: { assignmentId: row.id, reason },
        }),
      tx,
    );
    return updated;
  });
}

// Replace the login's PRIMARY role (User.role). Takes effect on the very next
// request because requireAuth now reads the role from the User row.
export async function changePrimaryRole(
  tenantId: string,
  actor: AssignmentActor,
  staffId: string,
  roleKey: string,
  contextPropertyId: string | undefined,
) {
  return newTx(tenantId, async (tx) => {
    const { staff, targetUser } = await loadActorAndTarget(tx, tenantId, actor, staffId);
    const role = await loadAssignableRole(tx, tenantId, roleKey);
    assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);
    if (!actor.unrestricted) {
      // The primary role applies at the person's own branch (or the tenant's only branch).
      let branch = staff.primaryPropertyId;
      if (!branch) {
        const properties = await withTenant(tenantId, (scoped) => scoped.property.findMany({ select: { id: true } }), tx);
        branch = properties.length === 1 ? properties[0].id : null;
      }
      if (!branch) throw new BranchOutsideActorScopeError();
      const wanted = await effectiveResourcesOfRoleAssignment(tx, tenantId, role.key, null);
      await assertCeiling(tx, tenantId, actor, branch, wanted);
      // Changing someone's role also removes the authority they hold today, so
      // the CURRENT role must be within the actor's authority too — otherwise a
      // low-level staff manager could demote (lock out) a General Manager.
      const current = await effectiveResourcesOfRoleAssignment(tx, tenantId, targetUser.role, null);
      await assertCeiling(tx, tenantId, actor, branch, current);
    }
    if (targetUser.role === role.key) return { userId: targetUser.id, role: role.key };
    await tx.user.update({ where: { id: targetUser.id }, data: { role: role.key } });
    await withTenant(
      tenantId,
      (scoped) =>
        recordAuditEvent(scoped, tenantId, {
          action: "staff.role.primary_changed",
          resourceType: "staff",
          resourceId: staff.id,
          propertyId: staff.primaryPropertyId ?? contextPropertyId ?? null,
          actor: { type: "STAFF_USER", userId: actor.userId, role: actor.role },
          changes: [{ field: "role", from: targetUser.role, to: role.key }],
          metadata: { roleName: role.name },
        }),
      tx,
    );
    return { userId: targetUser.id, role: role.key };
  });
}

// "Review effective access + inspect history" for one staff member.
export async function getStaffAccess(tenantId: string, staffId: string) {
  return withTenant(tenantId, async (tx) => {
    const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { id: true, userId: true, primaryPropertyId: true } });
    if (!staff.userId) return { staffId, hasLogin: false, primaryRole: null, assignments: [] };
    const user = await tx.user.findUniqueOrThrow({ where: { id: staff.userId }, select: { role: true } });
    const rows = await tx.userRoleAssignment.findMany({ where: { tenantId, userId: staff.userId }, orderBy: { grantedAt: "asc" } });
    return {
      staffId,
      hasLogin: true,
      primaryRole: { roleKey: user.role, branch: staff.primaryPropertyId },
      assignments: rows.map((r) => ({
        id: r.id,
        roleKey: r.roleKey,
        propertyId: r.propertyId,
        businessUnitId: r.businessUnitId,
        status: r.status,
        source: r.source,
        reason: r.reason,
        grantedByUserId: r.grantedByUserId,
        grantedAt: r.grantedAt,
        revokedAt: r.revokedAt,
        revokedByUserId: r.revokedByUserId,
        revokeReason: r.revokeReason,
      })),
    };
  });
}

export async function recordAssignmentDenied(tenantId: string, input: { staffId: string; propertyId: string | null; reason: string; roleKey?: string; missing?: string[] }) {
  await recordDeniedAuditEvent(tenantId, {
    action: "staff.role.assign_denied",
    resourceType: "staff",
    resourceId: input.staffId,
    propertyId: input.propertyId,
    metadata: { reason: input.reason, requestedRole: input.roleKey, ...(input.missing ? { missingPermissions: input.missing } : {}) },
  });
}
