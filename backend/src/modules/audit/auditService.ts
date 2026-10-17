import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import type { AuditActorType, AuditOutcome } from "../../shared/audit/auditLog.js";
import { AUDIT_ACTIONS } from "../../shared/audit/auditLog.js";

// WP-8B — read side of the audit log. There is deliberately no update or
// delete function anywhere in this module (or any other): the table is
// append-only at the database level and the API exposes reads only.

// Who may see which rows — always derived server-side by the route from the
// session (getUserBranchScope + attachPropertyContext), never from a client
// parameter:
//   - TENANT: a bypass role (Owner). Every row of the tenant, optionally
//     narrowed to one property the Owner selected.
//   - PROPERTY: a branch-restricted manager holding audit.view. Only rows
//     recorded against that one property. Tenant-level rows (propertyId
//     null — role and permission administration, Owner-wide guest edits)
//     are never visible to them.
export type AuditReadScope = { kind: "TENANT"; propertyId?: string } | { kind: "PROPERTY"; propertyId: string };

export interface AuditLogFilters {
  from?: Date;
  to?: Date;
  action?: string;
  category?: string;
  resourceType?: string;
  resourceId?: string;
  actorUserId?: string;
  actorType?: AuditActorType;
  outcome?: AuditOutcome;
}

export const MAX_AUDIT_PAGE_SIZE = 100;

interface Cursor {
  createdAt: Date;
  id: string;
}

export function encodeCursor(c: Cursor): string {
  return Buffer.from(`${c.createdAt.toISOString()}|${c.id}`, "utf8").toString("base64url");
}

export function decodeCursor(raw: string): Cursor | null {
  try {
    const [iso, id] = Buffer.from(raw, "base64url").toString("utf8").split("|");
    const createdAt = new Date(iso);
    if (!id || Number.isNaN(createdAt.getTime()) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

function actionsInCategory(category: string): string[] {
  return Object.entries(AUDIT_ACTIONS)
    .filter(([, meta]) => meta.category === category)
    .map(([action]) => action);
}

export async function listAuditLogs(
  tenantId: string,
  scope: AuditReadScope,
  filters: AuditLogFilters,
  page: { limit: number; cursor?: Cursor },
) {
  const limit = Math.min(Math.max(page.limit, 1), MAX_AUDIT_PAGE_SIZE);
  const and: Prisma.AuditLogWhereInput[] = [{ tenantId }];
  // Scope first: a PROPERTY reader is pinned to exactly one property id.
  if (scope.kind === "PROPERTY") and.push({ propertyId: scope.propertyId });
  else if (scope.propertyId) and.push({ propertyId: scope.propertyId });

  if (filters.from || filters.to) and.push({ createdAt: { gte: filters.from, lte: filters.to } });
  if (filters.action) and.push({ action: filters.action });
  if (filters.category) and.push({ action: { in: actionsInCategory(filters.category) } });
  if (filters.resourceType) and.push({ resourceType: filters.resourceType });
  if (filters.resourceId) and.push({ resourceId: filters.resourceId });
  if (filters.actorUserId) and.push({ actorUserId: filters.actorUserId });
  if (filters.actorType) and.push({ actorType: filters.actorType });
  if (filters.outcome) and.push({ outcome: filters.outcome });
  if (page.cursor) {
    and.push({
      OR: [{ createdAt: { lt: page.cursor.createdAt } }, { createdAt: page.cursor.createdAt, id: { lt: page.cursor.id } }],
    });
  }

  return withTenant(tenantId, async (tx) => {
    const rows = await tx.auditLog.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;

    // Display names, resolved inside the same tenant-scoped transaction (RLS):
    // staff full names for staff actors and property names. Guest actors are
    // shown by category only — no guest name or contact detail leaves here.
    const staffIds = [...new Set(items.map((r) => r.actorStaffId).filter((v): v is string => Boolean(v)))];
    const propertyIds = [...new Set(items.map((r) => r.propertyId).filter((v): v is string => Boolean(v)))];
    const [staff, properties] = await Promise.all([
      staffIds.length ? tx.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, fullName: true } }) : [],
      propertyIds.length ? tx.property.findMany({ where: { id: { in: propertyIds } }, select: { id: true, name: true } }) : [],
    ]);
    const staffName = new Map(staff.map((s) => [s.id, s.fullName]));
    const propertyName = new Map(properties.map((p) => [p.id, p.name]));

    return {
      items: items.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        action: r.action,
        actionLabel: (AUDIT_ACTIONS as Record<string, { label: string }>)[r.action]?.label ?? r.action,
        outcome: r.outcome,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        propertyId: r.propertyId,
        propertyName: r.propertyId ? (propertyName.get(r.propertyId) ?? null) : null,
        businessUnitId: r.businessUnitId,
        actor: {
          type: r.actorType,
          userId: r.actorUserId,
          staffId: r.actorStaffId,
          name: r.actorStaffId ? (staffName.get(r.actorStaffId) ?? null) : null,
          role: r.actorRole,
          label: r.actorLabel,
        },
        changes: r.changes,
        metadata: r.metadata,
        reason: r.reason,
        requestId: r.requestId,
      })),
      nextCursor: hasMore ? encodeCursor({ createdAt: items[items.length - 1].createdAt, id: items[items.length - 1].id }) : null,
    };
  });
}
