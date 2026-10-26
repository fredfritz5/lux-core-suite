import ical from "node-ical";
import { createHash } from "node:crypto";
import { assertIntegrationEnabled, integrationsDisabled } from "../../config/integrations.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createReservation, InvalidStayDatesError, ModelQuoteRequiredError, RoomNotAvailableError } from "../reservations/reservationService.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { recordChannelEvent } from "./channelReconciliationService.js";
import { AccommodationChannelEventStatus } from "@prisma/client";

const POLL_INTERVAL_MS = 15 * 60 * 1000;

// Every OTA-imported booking needs a guest record, but a calendar feed
// rarely includes real guest identity (Booking.com's own export, for
// instance, just says "Reserved" or similar) — this is an honest
// placeholder name, not a guess at a real one, findOrCreateGuest already
// dedupes by phone so a phone-less placeholder just creates a fresh row
// each time, which is correct: these aren't the same person.
function placeholderGuestName(platform: string): string {
  return `${platform.replace("_", ".")} guest`;
}

// channels has RLS like every other tenant-owned table, so this can't just
// query across all tenants directly the way the (deliberately RLS-exempt)
// event dispatcher does — instead, get the tenant list (tenants has no
// RLS, same bootstrapping reason logins need it) and scope each tenant's
// own channels correctly through withTenant.
export async function syncAllChannels(): Promise<void> {
  assertIntegrationEnabled("channelSync");
  const tenants = await prisma.tenant.findMany({ select: { id: true } });

  for (const { id: tenantId } of tenants) {
    const channels = await withTenant(tenantId, (tx) =>
      tx.channel.findMany({ include: { room: true, accommodationRatePlan: true } }),
    );

    for (const channel of channels) {
      let modelPricingReviewRequired = false;
      try {
        const feed = await ical.fromURL(channel.importUrl);

        for (const key of Object.keys(feed)) {
          const event = feed[key];
          if (!event || event.type !== "VEVENT" || !event.start || !event.end) continue;

          const startText = event.start instanceof Date && Number.isFinite(event.start.getTime()) ? event.start.toISOString() : String(event.start);
          const endText = event.end instanceof Date && Number.isFinite(event.end.getTime()) ? event.end.toISOString() : String(event.end);
          const eventUid = typeof event.uid === "string" && event.uid.length ? event.uid : createHash("sha256").update(`${startText}|${endText}|${event.summary ?? ""}`).digest("hex");
          const externalUid = `${channel.id}:${eventUid}`;
          const payload = JSON.parse(JSON.stringify({ uid: eventUid, summary: event.summary ?? null, description: event.description ?? null, start: event.start, end: event.end, location: event.location ?? null }));
          const validDates = event.start instanceof Date && event.end instanceof Date && Number.isFinite(event.start.getTime()) && Number.isFinite(event.end.getTime()) && event.end > event.start;
          await recordChannelEvent({ tenantId, propertyId: channel.room.propertyId, channelId: channel.id, externalUid, checkIn: validDates ? event.start : null, checkOut: validDates ? event.end : null, payload, mappedModel: channel.operatingModel, ratePlanId: channel.accommodationRatePlanId });

          // ICS usually carries no trusted price. An explicit model/rate-plan
          // mapping helps an operator reconcile it, but cannot establish the
          // OTA's agreed amount; hold these events for review rather than
          // silently substituting a local rate.
          if (channel.operatingModel && channel.accommodationRatePlanId) {
            modelPricingReviewRequired = true;
            await recordChannelEvent({ tenantId, propertyId: channel.room.propertyId, channelId: channel.id, externalUid, checkIn: validDates ? event.start : null, checkOut: validDates ? event.end : null, payload, status: AccommodationChannelEventStatus.REVIEW_REQUIRED, reason: "The feed event has a model and rate-plan mapping, but ICS does not include a verified agreed amount. Reconcile the external amount before creating a reservation.", mappedModel: channel.operatingModel, ratePlanId: channel.accommodationRatePlanId });
            continue;
          }

          try {
            await createReservation({
              tenantId,
              propertyId: channel.room.propertyId,
              roomId: channel.roomId,
              guest: { name: placeholderGuestName(channel.platform) },
              checkIn: event.start,
              checkOut: event.end,
              source: "EXTERNAL_CHANNEL",
              enforceModelPricing: "STRICT",
              externalUid,
              channelId: channel.id,
            });
            await recordChannelEvent({ tenantId, propertyId: channel.room.propertyId, channelId: channel.id, externalUid, checkIn: event.start, checkOut: event.end, payload, status: AccommodationChannelEventStatus.ACCEPTED, reservationId: (await withTenant(tenantId, (tx) => tx.reservation.findFirst({ where: { channelId: channel.id, externalUid }, select: { id: true } })))?.id ?? null });
            console.log(`[ota-sync] imported ${externalUid} for room ${channel.room.label}`);
          } catch (error) {
            // P2 Package 1 (INV-03) — a feed event with a zero-night or
            // inverted range is skipped (and reported) rather than aborting
            // the whole channel's sync or creating a zero-night stay.
            if (error instanceof InvalidStayDatesError) {
              await recordChannelEvent({ tenantId, propertyId: channel.room.propertyId, channelId: channel.id, externalUid, checkIn: null, checkOut: null, payload, status: AccommodationChannelEventStatus.REJECTED, reason: error.message });
              console.warn(`[ota-sync] skipped ${externalUid} for room ${channel.room.label}: ${error.message}`);
              continue;
            }
            if (error instanceof ModelQuoteRequiredError) {
              modelPricingReviewRequired = true;
              await recordChannelEvent({ tenantId, propertyId: channel.room.propertyId, channelId: channel.id, externalUid, checkIn: event.start, checkOut: event.end, payload, status: AccommodationChannelEventStatus.REVIEW_REQUIRED, reason: "Multiple operating models are active and this channel has no explicit model/rate-plan mapping." });
              console.warn(`[ota-sync] deferred ${externalUid} for room ${channel.room.label}: model-specific priced confirmation is required`);
              continue;
            }
            // Already imported (externalUid unique constraint) or the
            // dates are already blocked by something else — both are
            // completely expected on every poll after the first; only a
            // genuinely new event should ever create a new reservation.
            // (UnitNotAvailableError — a hold, block or other ledger
            // commitment in the way — is a RoomNotAvailableError subclass.)
            if (
              error instanceof RoomNotAvailableError ||
              error instanceof RoomLockError ||
              (error instanceof Error && error.message.includes("Unique constraint"))
            ) {
              const duplicate = error instanceof Error && error.message.includes("Unique constraint");
              const existing = duplicate ? await withTenant(tenantId, (tx) => tx.reservation.findFirst({ where: { channelId: channel.id, externalUid }, select: { id: true } })) : null;
              const status = duplicate ? AccommodationChannelEventStatus.DUPLICATE : AccommodationChannelEventStatus.REVIEW_REQUIRED;
              await recordChannelEvent({ tenantId, propertyId: channel.room.propertyId, channelId: channel.id, externalUid, checkIn: event.start, checkOut: event.end, payload, status, reason: duplicate ? "This external event is already recorded." : "Inventory conflicts with another reservation, hold, or block; operator review is required.", reservationId: existing?.id ?? null });
              if (!duplicate) modelPricingReviewRequired = true;
              continue;
            }
            throw error;
          }
        }

        await withTenant(tenantId, (tx) =>
          tx.channel.update({
            where: { id: channel.id },
            data: { lastSyncAt: new Date(), lastSyncError: modelPricingReviewRequired ? "One or more imported stays require model-specific pricing and were deferred for manual review." : null },
          }),
        );
      } catch (error) {
        console.error(`[ota-sync] failed to sync channel ${channel.id}`, error);
        await withTenant(tenantId, (tx) =>
          tx.channel.update({
            where: { id: channel.id },
            data: { lastSyncAt: new Date(), lastSyncError: (error as Error).message },
          }),
        ).catch(() => {});
      }
    }
  }
}

export function startOtaSyncPoller(): void {
  // This poller makes outbound requests to external calendar feeds, so it never starts in a disabled environment
  // even if the other background workers are switched on.
  if (integrationsDisabled()) {
    console.log("[ota-sync] poller NOT started: integrations are disabled");
    return;
  }
  setInterval(() => {
    syncAllChannels().catch((err) => console.error("[ota-sync] poll cycle error", err));
  }, POLL_INTERVAL_MS);
  console.log("[ota-sync] poller started");
}
