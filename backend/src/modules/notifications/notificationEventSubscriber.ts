import { redis } from "../../shared/redis/redis.js";
import { DOMAIN_EVENTS_STREAM } from "../../shared/events/dispatcher.js";
import { notifyGuest, notifyStaff as notifyStaffUnscoped, resolveEventPropertyId } from "./notificationService.js";
import { processOperationalEvent } from "./operationalNotificationService.js";

const currencyKsh = (amount: number) => `KSh ${amount.toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;

// A separate consumer group from housekeeping's — Redis Streams consumer
// groups each get their own independent copy of every message, so this
// subscriber reacts to the exact same events without the two ever
// interfering with each other or racing over the same delivery.
const CONSUMER_GROUP = "notifications";
const CONSUMER_NAME = "notifications-1";

const blockingRedis = redis.duplicate();

type StreamEntries = [string, [string, string[]][]][];

async function ensureConsumerGroup(): Promise<void> {
  try {
    await redis.xgroup("CREATE", DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, "$", "MKSTREAM");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("BUSYGROUP")) {
      throw error;
    }
  }
}

// P2-05 - operational (recipient-addressed) notifications. Idempotent by (recipient, dedupeKey), so retrying is always safe.
// A message is acknowledged only after this succeeds (see pollOnce), so a crash or a transient failure leaves it pending
// and it is replayed on the next start instead of being lost.
async function handleOperational(type: string, tenantId: string, payload: Record<string, unknown>): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await processOperationalEvent(type, tenantId, payload);
      return;
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 200 * attempt));
    }
  }
  throw lastError;
}

async function handleEvent(type: string, tenantId: string, payload: Record<string, unknown>): Promise<void> {
  // WP-8A1 (PF-13) — every staff notification below is tagged with the
  // property its event is about, so the staff feed can be branch-scoped.
  // Shadows the imported notifyStaff for this handler only; each branch
  // below is otherwise unchanged.
  const notifyStaff = async (_tenantId: string, input: { type: string; title: string; body: string }) =>
    notifyStaffUnscoped(tenantId, { ...input, propertyId: await resolveEventPropertyId(tenantId, payload) });
  if (type === "reservation.created") {
    const guestName = payload.guestName as string;
    const roomLabel = payload.roomLabel as string;
    const checkIn = new Date(payload.checkIn as string).toLocaleDateString();
    const checkOut = new Date(payload.checkOut as string).toLocaleDateString();

    await notifyStaff(tenantId, {
      type,
      title: "New reservation",
      body: `${guestName} · Room ${roomLabel} · ${checkIn} → ${checkOut}`,
    });

    await notifyGuest(tenantId, {
      type,
      title: "Reservation confirmed",
      body: `Hi ${guestName}, your reservation is confirmed for ${checkIn} to ${checkOut}. We look forward to hosting you.`,
      phone: payload.guestPhone as string | null,
      email: payload.guestEmail as string | null,
    });
  } else if (type === "payment.completed") {
    const guestName = payload.guestName as string;
    const amount = Number(payload.amount);
    const method = payload.method as string;

    await notifyStaff(tenantId, {
      type,
      title: "Payment received",
      body: `${currencyKsh(amount)} from ${guestName} via ${method}`,
    });
  } else if (type === "kitchen_order.ready") {
    const guestName = payload.guestName as string;
    const roomLabel = payload.roomLabel as string | null;

    await notifyStaff(tenantId, {
      type,
      title: "Order ready",
      body: roomLabel ? `${guestName}'s order for Room ${roomLabel} is ready` : `${guestName}'s order is ready`,
    });
  } else if (type === "room.ready") {
    const roomLabel = payload.roomLabel as string;

    await notifyStaff(tenantId, {
      type,
      title: "Room ready",
      body: `Room ${roomLabel} has passed inspection and is ready for guests`,
    });
  } else if (type === "reservation.cancelled" || type === "reservation.no_show") {
    const guestName = payload.guestName as string;
    const roomLabel = payload.roomLabel as string;

    await notifyStaff(tenantId, {
      type,
      title: type === "reservation.cancelled" ? "Reservation cancelled" : "Guest no-show",
      body: `${guestName}'s reservation for Room ${roomLabel} ${
        type === "reservation.cancelled" ? "was cancelled" : "was marked as a no-show"
      }`,
    });
  } else if (type === "lostfound.item_found") {
    const description = payload.description as string;
    const foundLocation = payload.foundLocation as string | null;
    const propertyId = payload.propertyId as string;
    const guests = (payload.guests ?? []) as { id: string; name: string; email: string | null; phone: string | null }[];

    await notifyStaff(tenantId, {
      type,
      title: "Item found",
      body: foundLocation ? `${description} — found at ${foundLocation}` : description,
    });

    for (const guest of guests) {
      await notifyGuest(tenantId, {
        type,
        title: "An item was found at the property",
        body: `Our team found: ${description}. If this might be yours, contact the front desk to claim it.`,
        guestId: guest.id,
        propertyId,
        email: guest.email,
        phone: guest.phone,
      });
    }
  } else if (type === "guest_service_request.status_changed") {
    const guestId = payload.guestId as string;
    const propertyId = payload.propertyId as string | null;
    const requestType = payload.requestType as string;
    const status = payload.status as string;
    const completed = status === "COMPLETED";

    // In-app only, deliberately — no SMS/email here. Unlike a reservation
    // confirmation, a routine "your towels are on the way" update isn't
    // worth an outbound text; the guest sees it next time they open the
    // portal, same as any other IN_APP notification.
    await notifyGuest(tenantId, {
      type,
      title: completed ? "Request completed" : "Request cancelled",
      body: completed
        ? `Your request (${requestType}) has been completed.`
        : `Your request (${requestType}) was cancelled. Contact the front desk if you still need this.`,
      guestId,
      propertyId: propertyId ?? undefined,
    });
  }
}

// After a restart (or a failed attempt) replay anything this consumer received but never acknowledged.
export async function replayPending(): Promise<void> {
  const results = (await redis.xreadgroup("GROUP", CONSUMER_GROUP, CONSUMER_NAME, "COUNT", 50, "STREAMS", DOMAIN_EVENTS_STREAM, "0")) as StreamEntries | null;
  for (const [, messages] of results ?? []) {
    for (const [messageId, fields] of messages) {
      const data: Record<string, string> = {};
      for (let i = 0; i < fields.length; i += 2) data[fields[i]] = fields[i + 1];
      try {
        await handleOperational(data.type, data.tenantId, JSON.parse(data.payload));
        await redis.xack(DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, messageId);
      } catch (error) {
        console.error("[notifications] replay failed; will retry on the next start", data.type, error);
      }
    }
  }
}

async function pollOnce(): Promise<void> {
  const results = (await blockingRedis.xreadgroup(
    "GROUP",
    CONSUMER_GROUP,
    CONSUMER_NAME,
    "COUNT",
    10,
    "BLOCK",
    5000,
    "STREAMS",
    DOMAIN_EVENTS_STREAM,
    ">",
  )) as StreamEntries | null;

  if (!results) return;

  for (const [, messages] of results) {
    for (const [messageId, fields] of messages) {
      const data: Record<string, string> = {};
      for (let i = 0; i < fields.length; i += 2) {
        data[fields[i]] = fields[i + 1];
      }

      let operationalOk = true;
      try {
        await handleEvent(data.type, data.tenantId, JSON.parse(data.payload));
      } catch (error) {
        console.error("[notifications] error handling event", data, error);
      }
      try {
        await handleOperational(data.type, data.tenantId, JSON.parse(data.payload));
      } catch (error) {
        operationalOk = false;
        console.error("[notifications] operational handling failed; leaving the message pending for replay", data.type, error);
      }
      if (operationalOk) await redis.xack(DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, messageId);
    }
  }
}

export async function startNotificationEventSubscriber(): Promise<void> {
  await ensureConsumerGroup();
  await replayPending().catch((err) => console.error("[notifications] replay error", err));

  async function loop(): Promise<void> {
    for (;;) {
      await pollOnce();
    }
  }

  loop().catch((err) => console.error("[notifications] subscriber loop crashed", err));
  console.log("[notifications] event subscriber started");
}
