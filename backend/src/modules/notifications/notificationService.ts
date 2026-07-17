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

export async function notifyGuest(
  tenantId: string,
  input: { type: string; title: string; body: string; phone?: string | null; email?: string | null },
) {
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
