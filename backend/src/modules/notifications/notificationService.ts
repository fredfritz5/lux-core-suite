import { withTenant } from "../../shared/db/tenantContext.js";
import { emailChannel, smsChannel } from "./channelAdapter.js";

export async function listNotifications(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx.notification.findMany({
      where: { channel: "IN_APP" },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  );
}

export async function markNotificationRead(tenantId: string, notificationId: string) {
  return withTenant(tenantId, (tx) =>
    tx.notification.update({ where: { id: notificationId }, data: { readAt: new Date() } }),
  );
}

// Staff notifications are tenant-wide rather than per-user for now — every
// staff member sees the same feed. Good enough until there's a real reason
// to target specific roles/users individually.
export async function notifyStaff(tenantId: string, input: { type: string; title: string; body: string }) {
  await withTenant(tenantId, (tx) =>
    tx.notification.create({ data: { tenantId, channel: "IN_APP", status: "SENT", ...input } }),
  );
}

// Phase 6.3 (guest-facing in-app notifications, 2026-08-31) — the guest
// portal's own feed, scoped by guestId same as listMyGuestServiceRequests
// et al. Distinct from listNotifications above (staff-only, tenant-wide,
// no guestId filter at all).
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
