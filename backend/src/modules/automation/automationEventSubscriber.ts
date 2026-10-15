import { redis } from "../../shared/redis/redis.js";
import { DOMAIN_EVENTS_STREAM } from "../../shared/events/dispatcher.js";
import { listActiveRulesForEvent, renderTemplate } from "./automationRuleService.js";
import { notifyStaff, resolveEventPropertyId } from "../notifications/notificationService.js";

// A separate consumer group from notifications'/housekeeping's — Redis
// Streams consumer groups each get their own independent copy of every
// message, so this subscriber evaluates Owner-configured rules against
// the exact same event stream without interfering with, or being
// affected by, the hardcoded reactions those other subscribers already
// have for a handful of event types.
const CONSUMER_GROUP = "automation";
const CONSUMER_NAME = "automation-1";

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

async function handleEvent(type: string, tenantId: string, payload: Record<string, unknown>): Promise<void> {
  const rules = await listActiveRulesForEvent(tenantId, type);
  // WP-8A1 (PF-13) — automation notifications are tagged with the
  // property their triggering event is about (null when unresolvable), so
  // the staff feed can scope them like every other staff notification.
  const propertyId = rules.length > 0 ? await resolveEventPropertyId(tenantId, payload) : null;
  for (const rule of rules) {
    await notifyStaff(tenantId, {
      type: `automation.${rule.id}`,
      title: renderTemplate(rule.notificationTitle, payload),
      body: renderTemplate(rule.notificationBody, payload),
      propertyId,
    });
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
        await handleEvent(data.type, data.tenantId, JSON.parse(data.payload));
      } catch (error) {
        console.error("[automation] error handling event", data, error);
      } finally {
        await redis.xack(DOMAIN_EVENTS_STREAM, CONSUMER_GROUP, messageId);
      }
    }
  }
}

export async function startAutomationEventSubscriber(): Promise<void> {
  await ensureConsumerGroup();

  async function loop(): Promise<void> {
    for (;;) {
      await pollOnce();
    }
  }

  loop().catch((err) => console.error("[automation] subscriber loop crashed", err));
  console.log("[automation] event subscriber started");
}
