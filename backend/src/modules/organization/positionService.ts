import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// WP-6 — same branch-authorization shape as departmentService.ts.
// Position is deliberately NOT tied to Role anywhere in this file —
// creating or updating a Position never reads or writes User.role, or
// any permission/RBAC table. See the WP-6 report's own "Position does
// not grant authority" regression test for the explicit proof.

export class PositionNotFoundError extends Error {}
export class PositionBranchAccessDeniedError extends Error {}
export class PositionNameConflictError extends Error {
  constructor() {
    super("A position with this name already exists in this scope.");
  }
}
export class DepartmentNotFoundForPositionError extends Error {}
// A Position pinned to one property cannot point at a Department pinned
// to a different property — both non-null and different is the only
// case this rejects; a tenant-wide (null) Department or Position on
// either side is always compatible with the other.
export class PositionDepartmentPropertyMismatchError extends Error {}
export class ReportsToPositionNotFoundError extends Error {}

interface PositionInput {
  name: string;
  code?: string;
  description?: string;
  departmentId?: string | null;
  defaultBusinessUnitId?: string;
  reportsToPositionId?: string | null;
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
  const existing = await tx.position.findFirst({
    where: { tenantId, propertyId: propertyId ?? null, name, id: excludeId ? { not: excludeId } : undefined },
    select: { id: true },
  });
  if (existing) throw new PositionNameConflictError();
}

async function assertDepartmentCompatible(
  tx: Prisma.TransactionClient,
  tenantId: string,
  departmentId: string | null | undefined,
  positionPropertyId: string | null | undefined,
) {
  if (!departmentId) return;
  const department = await tx.department.findFirst({ where: { id: departmentId, tenantId }, select: { propertyId: true } });
  if (!department) throw new DepartmentNotFoundForPositionError();
  if (department.propertyId && positionPropertyId && department.propertyId !== positionPropertyId) {
    throw new PositionDepartmentPropertyMismatchError();
  }
}

async function assertReportsToExists(tx: Prisma.TransactionClient, tenantId: string, reportsToPositionId: string | null | undefined) {
  if (!reportsToPositionId) return;
  const target = await tx.position.findFirst({ where: { id: reportsToPositionId, tenantId }, select: { id: true } });
  if (!target) throw new ReportsToPositionNotFoundError();
}

export function listPositions(
  tenantId: string,
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
  filters?: { departmentId?: string; businessUnitId?: string },
) {
  return withTenant(tenantId, (tx) => {
    const scopeFilter =
      !actorUnrestricted && contextPropertyId ? { OR: [{ propertyId: contextPropertyId }, { propertyId: null }] } : {};
    return tx.position.findMany({
      where: { tenantId, departmentId: filters?.departmentId, defaultBusinessUnitId: filters?.businessUnitId, ...scopeFilter },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { department: { select: { id: true, name: true } } },
    });
  });
}

export function createPosition(tenantId: string, input: PositionInput, contextPropertyId: string | undefined, actorUnrestricted: boolean) {
  return withTenant(tenantId, async (tx) => {
    let propertyId = input.propertyId ?? null;
    if (!actorUnrestricted) {
      if (input.propertyId !== undefined && input.propertyId !== contextPropertyId) throw new PositionBranchAccessDeniedError();
      propertyId = contextPropertyId ?? null;
    }
    await assertNoNameConflict(tx, tenantId, propertyId, input.name);
    await assertDepartmentCompatible(tx, tenantId, input.departmentId, propertyId);
    await assertReportsToExists(tx, tenantId, input.reportsToPositionId);

    return tx.position.create({
      data: {
        tenantId,
        propertyId,
        departmentId: input.departmentId,
        defaultBusinessUnitId: input.defaultBusinessUnitId,
        reportsToPositionId: input.reportsToPositionId,
        name: input.name,
        code: input.code,
        description: input.description,
        sortOrder: input.sortOrder,
      },
    });
  });
}

export async function updatePosition(
  tenantId: string,
  id: string,
  input: Partial<PositionInput> & { isActive?: boolean },
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.position.findFirst({ where: { id, tenantId } });
    if (!existing) throw new PositionNotFoundError();
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);

    const nextPropertyId = input.propertyId === undefined ? existing.propertyId : input.propertyId;
    if (!actorUnrestricted && nextPropertyId !== contextPropertyId) {
      throw new PositionBranchAccessDeniedError();
    }

    if (input.name && input.name !== existing.name) {
      await assertNoNameConflict(tx, tenantId, nextPropertyId, input.name, id);
    }
    if (input.departmentId !== undefined) {
      await assertDepartmentCompatible(tx, tenantId, input.departmentId, nextPropertyId);
    }
    if (input.reportsToPositionId !== undefined) {
      if (input.reportsToPositionId === id) throw new ReportsToPositionNotFoundError();
      await assertReportsToExists(tx, tenantId, input.reportsToPositionId);
    }

    return tx.position.update({
      where: { id },
      data: {
        propertyId: input.propertyId === undefined ? undefined : input.propertyId,
        departmentId: input.departmentId === undefined ? undefined : input.departmentId,
        defaultBusinessUnitId: input.defaultBusinessUnitId,
        reportsToPositionId: input.reportsToPositionId === undefined ? undefined : input.reportsToPositionId,
        name: input.name,
        code: input.code,
        description: input.description,
        sortOrder: input.sortOrder,
        isActive: input.isActive,
      },
    });
  });
}
