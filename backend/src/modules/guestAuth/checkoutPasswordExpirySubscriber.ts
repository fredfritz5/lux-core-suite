import { redis } from "../../shared/redis/redis.js";
import { DOMAIN_EVENTS_STREAM } from "../../shared/events/dispatcher.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { expireGuestPassword } from "./guestAuthService.js";

// A separate consumer group from housekeeping's/notifications' — Redis
// Streams consumer groups each get their own independent copy of every
// message, so this subscriber reacts to the same reservation.checked_out
// events without interfering with either of them.
const CONSUMER_GROUP = "guest-auth";
const CONSUMER_NAME = "guest-auth-1";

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

async function handleEvent(type: string, tenantId: string, reservationId: string): Promise<void> {
  if (type !== "reservation.checked_out") return;

  const reservation = await withTenant(tenantId, (tx) =>
    tx.reservation.findUnique({ where: { id: reservationId }, select: { guestId: true } }),
  );
  if (!reservation) return;

  await expireGuestPassword(tenantId, reservation.guestId);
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

      try {
        await handleEvent(data.type, data.tenantId, JSON.parse(data.payload).reservationId);
      } catch (error) {
        console.error("[guest-auth] error handling event", data, error);
      } finally {
        await redis.xack(DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, messageId);
      }
    }
  }
}

export async function startCheckoutPasswordExpirySubscriber(): Promise<void> {
  await ensureConsumerGroup();

  async function loop(): Promise<void> {
    for (;;) {
      await pollOnce();
    }
  }

  loop().catch((err) => console.error("[guest-auth] subscriber loop crashed", err));
  console.log("[guest-auth] checkout password expiry subscriber started");
}
