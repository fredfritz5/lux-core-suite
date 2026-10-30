import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { APPROVAL_OPERATIONS } from "../approvals/approvalOperations.js";

// P2-05 - one reusable infrastructure for OPERATIONAL notifications: a recipient-addressed in-app inbox for work that matters.
// (The older property-wide staff feed and guest messages in the `notifications` table are untouched.)
//
// How a notification comes to exist - two honest paths, both atomic with the thing they announce:
//   1. DIRECT, in the same database transaction as the business change, when the recipient is known (a task assigned to
//      one person; an approval decided -> its requester). If the transaction rolls back the notification never existed.
//   2. VIA THE OUTBOX, when recipients must be resolved from CURRENT permissions (who can decide this approval, who can
//      review this cash variance, who inspects rooms at this branch): the business transaction writes a domain event, and the
//      consumer resolves recipients after commit. At-least-once delivery is made exactly-once by (recipient, dedupeKey).
// Recipients are always resolved with the live authorization resolver at the event's property and Business Unit; nobody gets
// "everyone in the department". Bodies carry no guest names, contact details or payment secrets.

type Tx = Prisma.TransactionClient;

export interface NotifyInput {
  tenantId: string;
  propertyId?: string | null;
  businessUnitId?: string | null;
  recipientUserId: string;
  type: string;
  title: string;
  body: string;
  resourceType?: string | null;
  resourceId?: string | null;
  dedupeKey: string;
}

// Inserts one notification inside the caller's transaction. A repeated (recipient, dedupeKey) is silently ignored, so retries and
// duplicate events can never produce a second copy. Returns whether a new row was created.
export async function notifyUser(tx: Tx, input: NotifyInput): Promise<boolean> {
  const out = await tx.operationalNotification.createMany({
    data: [
      {
        tenantId: input.tenantId, propertyId: input.propertyId ?? null, businessUnitId: input.businessUnitId ?? null, recipientUserId: input.recipientUserId,
        type: input.type, title: input.title.slice(0, 160), body: input.body.slice(0, 500), resourceType: input.resourceType ?? null, resourceId: input.resourceId ?? null, dedupeKey: input.dedupeKey,
      },
    ],
    skipDuplicates: true,
  });
  return out.count === 1;
}

// ----------------------------------------------------------------------------------------------- recipient resolution
async function candidateUsers(tenantId: string): Promise<AuthContext[]> {
  // Active workforce with a login. (Guests and login-less staff cannot receive an in-app inbox.)
  const staff = await withTenant(tenantId, (tx) =>
    tx.staff.findMany({ where: { userId: { not: null }, employmentStatus: "ACTIVE" }, select: { user: { select: { id: true, role: true } } }, take: 1000 }),
  );
  return staff.flatMap((s) => (s.user ? [{ userId: s.user.id, tenantId, role: s.user.role }] : []));
}

// Users who hold ANY of the keys at this property for this Business Unit, judged per assignment by the scope-aware resolver.
export async function resolveRecipientsByPermission(tenantId: string, scope: { propertyId: string | null; businessUnitId?: string | null }, keys: Resource[], exclude: string[] = []): Promise<string[]> {
  if (!scope.propertyId) return []; // a property-level event is never broadcast organization-wide
  const out: string[] = [];
  for (const auth of await candidateUsers(tenantId)) {
    if (exclude.includes(auth.userId)) continue;
    for (const key of keys) {
      if (await hasPermissionInContext(auth, scope.propertyId, key, { businessUnitId: scope.businessUnitId ?? null })) {
        out.push(auth.userId);
        break;
      }
    }
  }
  return out;
}

async function userIdOfStaff(tenantId: string, staffId: string | null | undefined): Promise<string | null> {
  if (!staffId) return null;
  const s = await withTenant(tenantId, (tx) => tx.staff.findUnique({ where: { id: staffId }, select: { userId: true } }));
  return s?.userId ?? null;
}

// ----------------------------------------------------------------------------------------------- event consumer
export const OPERATIONAL_EVENT_TYPES = ["approval.requested", "cashier.discrepancy_pending", "room.awaiting_inspection", "kitchen_order.ready", "bar_order.served"] as const;

const humanise = (s: string) => s.toLowerCase().replace(/_/g, " ");

// Called by the domain-event consumer for every event; ignores types it does not own. Safe to call twice with the same event.
export async function processOperationalEvent(type: string, tenantId: string, payload: Record<string, unknown>): Promise<number> {
  let created = 0;
  const send = async (userIds: string[], input: Omit<NotifyInput, "tenantId" | "recipientUserId" | "dedupeKey"> & { dedupe: string }) => {
    if (userIds.length === 0) return;
    await withTenant(tenantId, async (tx) => {
      for (const userId of new Set(userIds)) {
        const { dedupe, ...rest } = input;
        if (await notifyUser(tx, { ...rest, tenantId, recipientUserId: userId, dedupeKey: dedupe })) created += 1;
      }
    });
  };

  if (type === "approval.requested") {
    const op = APPROVAL_OPERATIONS[String(payload.operationType)];
    const propertyId = (payload.propertyId as string | null) ?? null;
    const businessUnitId = (payload.businessUnitId as string | null) ?? null;
    if (!op || !propertyId) return 0;
    // Only people who can ACTUALLY decide this request, right now - never the requester.
    const decideAll = await candidateUsers(tenantId);
    const deciders: string[] = [];
    for (const auth of decideAll) if (auth.userId !== payload.requestedByUserId && (await op.canDecide(auth, { propertyId, businessUnitId }))) deciders.push(auth.userId);
    await send(deciders, {
      propertyId, businessUnitId, type, title: "Approval needed", body: `A ${humanise(String(payload.operationType))} request is waiting for your decision.`,
      resourceType: "approval_request", resourceId: String(payload.approvalId), dedupe: `approval.requested:${payload.approvalId}`,
    });
  } else if (type === "cashier.discrepancy_pending") {
    const propertyId = payload.propertyId as string;
    const businessUnitId = payload.businessUnitId as string;
    const exclude = [payload.openedByUserId, payload.closedByUserId].filter((x): x is string => typeof x === "string");
    const reviewers = await resolveRecipientsByPermission(tenantId, { propertyId, businessUnitId }, ["cashier.session.review"], exclude);
    await send(reviewers, {
      propertyId, businessUnitId, type, title: "Cash variance to review", body: "A cashier session was closed with a cash variance that needs review.",
      resourceType: "cashier_session", resourceId: String(payload.sessionId), dedupe: `cashier.discrepancy_pending:${payload.sessionId}`,
    });
  } else if (type === "room.awaiting_inspection") {
    const propertyId = payload.propertyId as string;
    const inspectors = await resolveRecipientsByPermission(tenantId, { propertyId, businessUnitId: "accommodation" }, ["housekeeping.rooms.inspect"]);
    await send(inspectors, {
      propertyId, businessUnitId: "accommodation", type, title: "Room ready for inspection", body: `Room ${String(payload.roomLabel)} has been cleaned and is waiting for inspection.`,
      resourceType: "room", resourceId: String(payload.roomId), dedupe: `room.awaiting_inspection:${payload.roomId}:${payload.sequence ?? ""}`,
    });
  } else if (type === "kitchen_order.ready") {
    // The waiter who took the order - nobody else. (Bar and coffee shop publish no ready event today, so none is invented.)
    const userId = await userIdOfStaff(tenantId, payload.takenByStaffId as string | undefined);
    if (userId) {
      await send([userId], {
        propertyId: (payload.propertyId as string | null) ?? null, businessUnitId: "restaurant", type, title: "Order ready", body: payload.roomLabel ? `An order you took for room ${String(payload.roomLabel)} is ready.` : "An order you took is ready.",
        resourceType: "kitchen_order", resourceId: String(payload.kitchenOrderId), dedupe: `kitchen_order.ready:${payload.kitchenOrderId}`,
      });
    }
  } else if (type === "bar_order.served") {
    // Phase 5 - the drink is ready / served: tell the waiter who took the order - nobody else.
    const userId = await userIdOfStaff(tenantId, payload.takenByStaffId as string | undefined);
    if (userId) {
      await send([userId], {
        propertyId: (payload.propertyId as string | null) ?? null, businessUnitId: "bar", type, title: "Drinks ready", body: "A Bar order you took is ready to serve.",
        resourceType: "bar_order", resourceId: String(payload.barOrderId), dedupe: `bar_order.served:${payload.barOrderId}`,
      });
    }
  }
  return created;
}

// ----------------------------------------------------------------------------------------------- recipient inbox
export class NotificationError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) {
    super(message);
  }
}

type Row = Prisma.OperationalNotificationGetPayload<object>;

// Can this person STILL open the thing the notification points at? Re-evaluated on every read, so a revoked permission or a
// reassigned task stops exposing the target (and its details) immediately.
async function canOpenTarget(auth: AuthContext, tx: Tx, n: Row): Promise<boolean> {
  if (!n.resourceType || !n.resourceId) return true;
  switch (n.resourceType) {
    case "approval_request": {
      const row = await tx.approvalRequest.findUnique({ where: { id: n.resourceId } });
      if (!row) return false;
      if (row.requestedByUserId === auth.userId) return true;
      const op = APPROVAL_OPERATIONS[row.operationType];
      return op ? op.canDecide(auth, row) : false;
    }
    case "cashier_session": {
      const s = await tx.cashierSession.findUnique({ where: { id: n.resourceId } });
      if (!s) return false;
      if (s.openedByUserId === auth.userId) return true;
      return (await hasPermissionInContext(auth, s.propertyId, "cashier.session.review", { businessUnitId: s.businessUnitId })) || (await hasPermissionInContext(auth, s.propertyId, "cashier.session.view", { businessUnitId: s.businessUnitId }));
    }
    case "work_assignment": {
      const w = await tx.workAssignment.findUnique({ where: { id: n.resourceId }, select: { status: true, assignedEntityType: true, staff: { select: { userId: true } } } });
      // A task that was reassigned or withdrawn (CANCELLED) is no longer the person's to open.
      return w?.staff.userId === auth.userId && w.status !== "CANCELLED";
    }
    case "room": {
      const room = await tx.room.findUnique({ where: { id: n.resourceId }, select: { propertyId: true } });
      if (!room) return false;
      return (await hasPermissionInContext(auth, room.propertyId, "housekeeping.rooms.inspect", { businessUnitId: "accommodation" })) || (await hasPermissionInContext(auth, room.propertyId, "housekeeping", { businessUnitId: "accommodation" }));
    }
    case "kitchen_order": {
      const o = await tx.kitchenOrder.findUnique({ where: { id: n.resourceId }, select: { propertyId: true, takenByStaff: { select: { userId: true } } } });
      if (!o) return false;
      return o.takenByStaff?.userId === auth.userId || (await hasPermissionInContext(auth, o.propertyId, "kitchen_orders", { businessUnitId: "restaurant" }));
    }
    case "bar_order": {
      const o = await tx.barOrder.findUnique({ where: { id: n.resourceId }, select: { propertyId: true, staff: { select: { userId: true } } } });
      if (!o) return false;
      return o.staff?.userId === auth.userId || (await hasPermissionInContext(auth, o.propertyId, "bar.orders.take", { businessUnitId: "bar" }));
    }
    default:
      return false;
  }
}

function present(n: Row, canOpen: boolean, hint?: string) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    // A message about a target the person can no longer reach is reduced to a neutral line.
    body: canOpen ? n.body : "You no longer have access to this item.",
    propertyId: n.propertyId,
    businessUnitId: n.businessUnitId,
    target: canOpen && n.resourceType ? { type: n.resourceType, id: n.resourceId, ...(hint ? { entityType: hint } : {}) } : null,
    canOpen,
    createdAt: n.createdAt,
    readAt: n.readAt,
    acknowledgedAt: n.acknowledgedAt,
  };
}

export async function listMine(auth: AuthContext, q: { unreadOnly?: boolean; cursor?: string; limit?: number }) {
  const limit = Math.min(Math.max(q.limit ?? 30, 1), 100);
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.operationalNotification.findMany({
      where: { recipientUserId: auth.userId, ...(q.unreadOnly ? { readAt: null } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    const items = [];
    for (const n of page) {
      const canOpen = await canOpenTarget(auth, tx, n);
      // A task notification points at the screen of the kind of work it is (rooms vs maintenance), so the client can link to it.
      const hint = canOpen && n.resourceType === "work_assignment" && n.resourceId ? (await tx.workAssignment.findUnique({ where: { id: n.resourceId }, select: { assignedEntityType: true } }))?.assignedEntityType : undefined;
      items.push(present(n, canOpen, hint));
    }
    const unread = await tx.operationalNotification.count({ where: { recipientUserId: auth.userId, readAt: null } });
    return { items, unreadCount: unread, nextCursor: rows.length > limit ? page[page.length - 1].id : null };
  });
}

export async function unreadCount(auth: AuthContext) {
  return withTenant(auth.tenantId, async (tx) => ({ unreadCount: await tx.operationalNotification.count({ where: { recipientUserId: auth.userId, readAt: null } }) }));
}

async function mineOrFail(tx: Tx, auth: AuthContext, id: string) {
  // Only the recipient's own rows: any other id (another user's, another tenant's) is simply not found.
  const n = await tx.operationalNotification.findFirst({ where: { id, recipientUserId: auth.userId } });
  if (!n) throw new NotificationError("NOTIFICATION_NOT_FOUND", "Notification not found.", 404);
  return n;
}

export async function markRead(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => {
    const n = await mineOrFail(tx, auth, id);
    if (!n.readAt) await tx.operationalNotification.update({ where: { id }, data: { readAt: new Date() } });
    return present(await tx.operationalNotification.findUniqueOrThrow({ where: { id } }), await canOpenTarget(auth, tx, n));
  });
}

export async function markAllRead(auth: AuthContext) {
  return withTenant(auth.tenantId, async (tx) => {
    const r = await tx.operationalNotification.updateMany({ where: { recipientUserId: auth.userId, readAt: null }, data: { readAt: new Date() } });
    return { marked: r.count };
  });
}

// "Acknowledged" = the person has taken it on (for things that need an owner), distinct from merely having seen it.
export async function acknowledge(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => {
    const n = await mineOrFail(tx, auth, id);
    const now = new Date();
    if (!n.acknowledgedAt) await tx.operationalNotification.update({ where: { id }, data: { readAt: n.readAt ?? now, acknowledgedAt: now } });
    return present(await tx.operationalNotification.findUniqueOrThrow({ where: { id } }), await canOpenTarget(auth, tx, n));
  });
}

// ----------------------------------------------------------------------------------------------- direct (same-transaction) helpers
export async function notifyApprovalDecided(tx: Tx, a: { id: string; tenantId: string; propertyId: string | null; businessUnitId: string | null; requestedByUserId: string; operationType: string }, outcome: "APPROVED" | "REJECTED") {
  await notifyUser(tx, {
    tenantId: a.tenantId, propertyId: a.propertyId, businessUnitId: a.businessUnitId, recipientUserId: a.requestedByUserId, type: outcome === "APPROVED" ? "approval.approved" : "approval.rejected",
    title: outcome === "APPROVED" ? "Request approved" : "Request rejected", body: `Your ${humanise(a.operationType)} request was ${outcome === "APPROVED" ? "approved" : "rejected"}.`,
    resourceType: "approval_request", resourceId: a.id, dedupeKey: `approval.decided:${a.id}`,
  });
}

export async function notifyWorkAssigned(tx: Tx, a: { tenantId: string; propertyId: string; businessUnitId?: string | null; staffId: string; assignmentId: string; entityType: string; priority?: string }) {
  const s = await tx.staff.findUnique({ where: { id: a.staffId }, select: { userId: true } });
  if (!s?.userId) return;
  await notifyUser(tx, {
    tenantId: a.tenantId, propertyId: a.propertyId, businessUnitId: a.businessUnitId ?? null, recipientUserId: s.userId, type: "work.assigned", title: "New task assigned",
    body: `You have a new ${humanise(a.entityType)} task${a.priority && a.priority !== "MEDIUM" ? ` (${a.priority.toLowerCase()} priority)` : ""}.`,
    resourceType: "work_assignment", resourceId: a.assignmentId, dedupeKey: `work.assigned:${a.assignmentId}`,
  });
}

export async function notifyWorkReassignedAway(tx: Tx, a: { tenantId: string; propertyId: string; businessUnitId?: string | null; staffId: string; assignmentId: string; entityType: string }) {
  const s = await tx.staff.findUnique({ where: { id: a.staffId }, select: { userId: true } });
  if (!s?.userId) return;
  await notifyUser(tx, {
    tenantId: a.tenantId, propertyId: a.propertyId, businessUnitId: a.businessUnitId ?? null, recipientUserId: s.userId, type: "work.reassigned", title: "Task reassigned",
    body: `A ${humanise(a.entityType)} task you were assigned has been reassigned or withdrawn.`, resourceType: null, resourceId: null, dedupeKey: `work.reassigned:${a.assignmentId}`,
  });
}
