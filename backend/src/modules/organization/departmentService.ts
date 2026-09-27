import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// WP-6 (Department/Position organizational foundation, 2026-09-27) — see
// schema.prisma's own Department comment for the tenant/property/BU
// scoping rationale. This service is deliberately the only place a
// Department row is created or mutated — every branch-authorization
// decision below mirrors the exact pattern Phase 1.1's C2 fix already
// established for Staff (createStaff/updateStaff in staffService.ts),
// reused rather than reinvented.

export class DepartmentNotFoundError extends Error {}

// Thrown whenever a restricted (branch-limited) actor tries to create or
// move a Department to/at a property that isn't their own, OR tries to
// create/move one to tenant-wide (propertyId: null) at all. Mirrors
// staffService.ts's BranchReassignmentDeniedError and mediaService.ts's
// MediaBranchAccessDeniedError — always a 403, never a 404, since this
// isn't "does this record exist in your scope," it's "you may not grant
// this scope to anyone, including yourself."
export class DepartmentBranchAccessDeniedError extends Error {}

export class DepartmentNameConflictError extends Error {
  constructor() {
    super("A department with this name already exists in this scope.");
  }
}

interface DepartmentInput {
  name: string;
  code?: string;
  description?: string;
  businessUnitId?: string;
  propertyId?: string | null;
  sortOrder?: number;
}

async function assertNoNameConflict(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string | null | undefined,
  name: string,
  excludeId?: string,
) {
  const existing = await tx.department.findFirst({
    where: { tenantId, propertyId: propertyId ?? null, name, id: excludeId ? { not: excludeId } : undefined },
    select: { id: true },
  });
  if (existing) throw new DepartmentNameConflictError();
}

export function listDepartments(tenantId: string, contextPropertyId: string | undefined, actorUnrestricted: boolean, businessUnitId?: string) {
  return withTenant(tenantId, (tx) => {
    // A restricted actor sees their own property's departments plus
    // every tenant-wide (shared) one — Finance/HR/Security are
    // deliberately visible everywhere per the Phase 2 blueprint's own
    // "shared, cross-BU, property-level function" description; an
    // unrestricted actor (or one with no explicit property filter) sees
    // everything, matching every other list endpoint's own convention.
    const where =
      !actorUnrestricted && contextPropertyId
        ? { tenantId, businessUnitId, OR: [{ propertyId: contextPropertyId }, { propertyId: null }] }
        : { tenantId, businessUnitId };
    return tx.department.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  });
}

export function createDepartment(tenantId: string, input: DepartmentInput, contextPropertyId: string | undefined, actorUnrestricted: boolean) {
  return withTenant(tenantId, async (tx) => {
    let propertyId = input.propertyId ?? null;
    if (!actorUnrestricted) {
      // A restricted actor may only ever create a department scoped to
      // their own property — never tenant-wide, never another property.
      // input.propertyId left unset (undefined, not explicitly null) is
      // auto-filled to the actor's own branch, the same createStaff
      // convention this codebase already established — only an
      // explicit, different value is rejected outright.
      if (input.propertyId !== undefined && input.propertyId !== contextPropertyId) throw new DepartmentBranchAccessDeniedError();
      propertyId = contextPropertyId ?? null;
    }
    await assertNoNameConflict(tx, tenantId, propertyId, input.name);
    return tx.department.create({
      data: {
        tenantId,
        propertyId,
        businessUnitId: input.businessUnitId,
        name: input.name,
        code: input.code,
        description: input.description,
        sortOrder: input.sortOrder,
      },
    });
  });
}

export async function updateDepartment(
  tenantId: string,
  id: string,
  input: Partial<DepartmentInput> & { isActive?: boolean; headStaffId?: string | null },
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.department.findFirst({ where: { id, tenantId } });
    if (!existing) throw new DepartmentNotFoundError();
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);

    const nextPropertyId = input.propertyId === undefined ? existing.propertyId : input.propertyId;
    if (!actorUnrestricted && nextPropertyId !== contextPropertyId) {
      // Covers both "move it to another property" and "make it
      // tenant-wide" (nextPropertyId: null) — neither is something a
      // restricted actor may do, including to their own department.
      throw new DepartmentBranchAccessDeniedError();
    }

    if (input.name && input.name !== existing.name) {
      await assertNoNameConflict(tx, tenantId, nextPropertyId, input.name, id);
    }

    if (input.headStaffId) {
      const head = await tx.staff.findFirst({ where: { id: input.headStaffId, tenantId }, select: { primaryPropertyId: true } });
      if (!head) throw new DepartmentNotFoundError();
    }

    return tx.department.update({
      where: { id },
      data: {
        propertyId: input.propertyId === undefined ? undefined : input.propertyId,
        businessUnitId: input.businessUnitId,
        name: input.name,
        code: input.code,
        description: input.description,
        sortOrder: input.sortOrder,
        isActive: input.isActive,
        headStaffId: input.headStaffId,
      },
    });
  });
}
