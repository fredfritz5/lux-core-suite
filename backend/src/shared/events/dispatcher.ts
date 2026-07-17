import { prisma } from "../db/prisma.js";
import { redis } from "../redis/redis.js";

export const DOMAIN_EVENTS_STREAM = "domain-events";
const POLL_INTERVAL_MS = 1000;
const BATCH_SIZE = 50;

async function dispatchPendingEvents(): Promise<void> {
  const pending = await prisma.eventLog.findMany({
    where: { processedAt: null },
    orderBy: { createdAt: "asc" },
    take: BATCH_SIZE,
  });

  for (const event of pending) {
    await redis.xadd(
      DOMAIN_EVENTS_STREAM,
      "*",
      "id",
      event.id,
      "tenantId",
      event.tenantId,
      "type",
      event.type,
      "payload",
      JSON.stringify(event.payload),
    );

    await prisma.eventLog.update({
      where: { id: event.id },
      data: { processedAt: new Date() },
    });
  }
}

export function startEventDispatcher(): void {
  setInterval(() => {
    dispatchPendingEvents().catch((err) => console.error("[dispatcher] error", err));
  }, POLL_INTERVAL_MS);
  console.log("[dispatcher] started");
}
