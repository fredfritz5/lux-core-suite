import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { emailChannel, smsChannel } from "./channelAdapter.js";

// WP-8A1 (PF-13 / SR-10) — the staff feed used to return the latest 50
// IN_APP rows for the whole tenant: every branch's events AND guests' own
// private portal notifications (it filtered only channel, never
// guestId), and any staff member could mark any row — a guest's included
// — as read. The model has no recipient columns yet (MIG-11, migration-
// dependent), so this is the narrowest safe read filtering possible
// without a schema change:
//   1. guestId: null always — a staff endpoint never returns or updates a
//      guest's row.
//   2. Property scope — staff rows now carry the propertyId their event is
//      about (resolveEventPropertyId at write time). A caller whose
//      context is one property sees that property's rows; tenant-wide
//      (propertyId null) rows are shown only to an unrestricted caller, or
//      when the tenant has exactly one property (where "tenant-wide" and
//      "this branch" are the same thing). Legacy rows written before this
//      change have propertyId null, so branch-restricted staff in a
//      multi-branch tenant stop seeing them — deliberately fail-closed.
//   3. Type gating — event types that carry guest or financial detail are
//      shown only to roles that may read that data directly.
// Read state is still one shared readAt per row (no per-user read model
// without a migration); updates are now held to exactly the read filter.
export const STAFF_NOTIFICATION_TYPE_PERMISSION: Record<string, Resource> = {
  "payment.completed": "payments",
  "reservation.created": "accommodation.reservations.view",
  "reservation.cancelled": "accommodation.reservations.view",
  "reservation.no_show": "accommodation.reservations.view",
  "guest.enquiry": "guest_requests_queue",
};

export interface StaffNotificationScope {
  // The caller's resolved property context (undefined = all properties,
  // only reachable by an unrestricted role).
  propertyId: string | undefined;
  // Whether tenant-wide (propertyId null) rows are visible — see 2. above.
  includeUnscoped: boolean;
  // Restricted event types this caller may NOT see (see 3. above).
  hiddenTypes: string[];
}

function staffNotificationWhere(scope: StaffNotificationScope): Prisma.NotificationWhereInput {
  const where: Prisma.NotificationWhereInput = { channel: "IN_APP", guestId: null };
  if (scope.hiddenTypes.length > 0) where.type = { notIn: scope.hiddenTypes };
  if (scope.propertyId) {
    where.OR = scope.includeUnscoped ? [{ propertyId: scope.propertyId }, { propertyId: null }] : [{ propertyId: scope.propertyId }];
  }
  return where;
}

export async function listStaffNotifications(tenantId: string, scope: StaffNotificationScope) {
  return withTenant(tenantId, (tx) =>
    tx.notification.findMany({
      where: staffNotificationWhere(scope),
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  );
}

// Same filter as the read; a row outside it (a guest's row, another
// branch's row, a hidden type, a foreign tenant's id) is "not found".
export async function markStaffNotificationRead(tenantId: string, notificationId: string, scope: StaffNotificationScope) {
  return withTenant(tenantId, async (tx) => {
    const result = await tx.notification.updateMany({
      where: { id: notificationId, ...staffNotificationWhere(scope) },
      data: { readAt: new Date() },
    });
    if (result.count === 0) throw new NotificationNotFoundError();
    return tx.notification.findUniqueOrThrow({ where: { id: notificationId } });
  });
}

// WP-8A1 — which property an event is about, resolved from data the event
// already carries (no payload change, no migration). Tenant RLS applies to
// every lookup; anything unresolvable stays null (tenant-wide).
export async function resolveEventPropertyId(tenantId: string, payload: Record<string, unknown>): Promise<string | null> {
  const str = (key: string) => (typeof payload[key] === "string" && payload[key] ? (payload[key] as string) : undefined);
  const direct = str("propertyId");
  const reservationId = str("reservationId");
  const paymentId = str("paymentId");
  const roomId = str("roomId");
  const kitchenOrderId = str("kitchenOrderId");
  return withTenant(tenantId, async (tx) => {
    if (direct) {
      const property = await tx.property.findFirst({ where: { id: direct }, select: { id: true } });
      if (property) return property.id;
    }
    if (reservationId) {
      const r = await tx.reservation.findUnique({ where: { id: reservationId }, select: { propertyId: true } });
      if (r) return r.propertyId;
    }
    if (paymentId) {
      const p = await tx.payment.findUnique({ where: { id: paymentId }, select: { propertyId: true } });
      if (p) return p.propertyId;
    }
    if (roomId) {
      const room = await tx.room.findUnique({ where: { id: roomId }, select: { propertyId: true } });
      if (room) return room.propertyId;
    }
    if (kitchenOrderId) {
      const order = await tx.kitchenOrder.findUnique({ where: { id: kitchenOrderId }, select: { propertyId: true } });
      if (order) return order.propertyId;
    }
    return null;
  });
}

// Staff notifications are not per-user (no recipient model yet — MIG-11);
// WP-8A1 adds the property they're about so the feed can be branch-scoped.
export async function notifyStaff(tenantId: string, input: { type: string; title: string; body: string; propertyId?: string | null }) {
  await withTenant(tenantId, (tx) =>
    tx.notification.create({
      data: {
        tenantId,
        channel: "IN_APP",
        status: "SENT",
        type: input.type,
        title: input.title,
        body: input.body,
        propertyId: input.propertyId ?? null,
      },
    }),
  );
}

// Phase 6.3 (guest-facing in-app notifications, 2026-08-31) — the guest
// portal's own feed, scoped by guestId same as listMyGuestServiceRequests
// et al. Distinct from listStaffNotifications above (staff feed, which
// since WP-8A1 always excludes guestId rows).
export function listMyNotifications(tenantId: string, guestId: string) {
  return withTenant(tenantId, (tx) =>
    tx.notification.findMany({
      where: { channel: "IN_APP", guestId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  );
}

export async function markMyNotificationRead(tenantId: string, guestId: string, notificationId: string) {
  return withTenant(tenantId, async (tx) => {
    const result = await tx.notification.updateMany({
      where: { id: notificationId, guestId },
      data: { readAt: new Date() },
    });
    if (result.count === 0) throw new NotificationNotFoundError();
  });
}

export class NotificationNotFoundError extends Error {
  constructor() {
    super("Notification not found");
  }
}

export async function notifyGuest(
  tenantId: string,
  input: {
    type: string;
    title: string;
    body: string;
    phone?: string | null;
    email?: string | null;
    // When given, also writes an IN_APP row the guest can see in their
    // own portal — independent of whether phone/email delivery below
    // succeeds, fails, or isn't attempted at all (in-app never needs a
    // phone or email on file). This is the one thing notifyGuest never
    // did before Phase 6.3: every prior call only ever reached the guest
    // outside the product (SMS/email), with nothing to show if they
    // logged into their own portal.
    guestId?: string;
    propertyId?: string;
  },
) {
  if (input.guestId) {
    await withTenant(tenantId, (tx) =>
      tx.notification.create({
        data: {
          tenantId,
          channel: "IN_APP",
          type: input.type,
          title: input.title,
          body: input.body,
          guestId: input.guestId,
          propertyId: input.propertyId,
          status: "SENT",
        },
      }),
    );
  }

  if (input.phone) {
    const result = await smsChannel.send({ recipient: input.phone, title: input.title, body: input.body });
    await withTenant(tenantId, (tx) =>
      tx.notification.create({
        data: {
          tenantId,
          channel: "SMS",
          type: input.type,
          title: input.title,
          body: input.body,
          recipient: input.phone,
          status: result.delivered ? "SENT" : "FAILED",
        },
      }),
    );
  }

  if (input.email) {
    const result = await emailChannel.send({ recipient: input.email, title: input.title, body: input.body });
    await withTenant(tenantId, (tx) =>
      tx.notification.create({
        data: {
          tenantId,
          channel: "EMAIL",
          type: input.type,
          title: input.title,
          body: input.body,
          recipient: input.email,
          status: result.delivered ? "SENT" : "FAILED",
        },
      }),
    );
  }
}
