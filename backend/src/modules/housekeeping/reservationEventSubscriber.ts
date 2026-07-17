import { redis } from "../../shared/redis/redis.js";
import { DOMAIN_EVENTS_STREAM } from "../../shared/events/dispatcher.js";
import { markOccupied, markDirty } from "./roomStatusService.js";
import { InvalidRoomStatusTransitionError } from "./roomStatusStateMachine.js";

const CONSUMER_GROUP = "housekeeping";
const CONSUMER_NAME = "housekeeping-1";

// XREADGROUP with BLOCK holds this connection open, waiting, for up to the
// block duration. Redis processes one command at a time per connection, so
// any other command sent on the SAME connection (like the dispatcher's
// XADD) queues up behind the block instead of running immediately. A
// dedicated connection just for this blocking read keeps it from starving
// everything else that shares the regular `redis` client.
const blockingRedis = redis.duplicate();

// ioredis types xreadgroup's result as plain `unknown[]` — it doesn't model
// the actual Redis Streams protocol shape. This is that real shape,
// documented by Redis itself: one [streamName, entries] pair per stream,
// where entries is [entryId, flatFieldsArray] pairs.
type StreamEntries = [string, [string, string[]][]][];

async function ensureConsumerGroup(): Promise<void> {
  try {
    await redis.xgroup("CREATE", DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, "$", "MKSTREAM");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("BUSYGROUP")) {
      throw error;
    }
    // BUSYGROUP means the group already exists from a previous run — fine.
  }
}

async function handleEvent(type: string, tenantId: string, roomId: string): Promise<void> {
  try {
    if (type === "reservation.checked_in") {
      await markOccupied(tenantId, roomId);
    } else if (type === "reservation.checked_out") {
      await markDirty(tenantId, roomId);
    }
  } catch (error) {
    if (error instanceof InvalidRoomStatusTransitionError) {
      console.log(`[housekeeping] ignoring redundant transition for room ${roomId}: ${error.message}`);
      return;
    }
    throw error;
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

      try {
        await handleEvent(data.type, data.tenantId, JSON.parse(data.payload).roomId);
      } catch (error) {
        console.error("[housekeeping] error handling event", data, error);
      } finally {
        await redis.xack(DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, messageId);
      }
    }
  }
}

export async function startReservationEventSubscriber(): Promise<void> {
  await ensureConsumerGroup();

  async function loop(): Promise<void> {
    for (;;) {
      await pollOnce();
    }
  }

  loop().catch((err) => console.error("[housekeeping] subscriber loop crashed", err));
  console.log("[housekeeping] reservation event subscriber started");
}
