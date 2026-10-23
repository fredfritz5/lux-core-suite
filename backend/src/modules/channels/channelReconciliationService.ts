import { AccommodationChannelEventStatus, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

export async function recordChannelEvent(input: {
  tenantId: string; propertyId: string; channelId: string; externalUid: string;
  checkIn: Date | null; checkOut: Date | null; payload: unknown;
  status?: AccommodationChannelEventStatus; reason?: string | null; reservationId?: string | null;
  mappedModel?: import("@prisma/client").AccommodationOperatingModel | null; ratePlanId?: string | null;
}) {
  return withTenant(input.tenantId, async (tx) => {
    const previous = await tx.accommodationChannelEvent.findFirst({ where: { channelId: input.channelId, externalUid: input.externalUid } });
    const data = {
      tenantId: input.tenantId, propertyId: input.propertyId, channelId: input.channelId, externalUid: input.externalUid,
      checkIn: input.checkIn, checkOut: input.checkOut, payload: input.payload as Prisma.InputJsonValue,
      lastSeenAt: new Date(),
      ...(input.status ? { status: input.status } : {}), ...(input.reason !== undefined ? { reason: input.reason } : {}),
      ...(input.reservationId !== undefined ? { reservationId: input.reservationId } : {}),
      ...(input.mappedModel !== undefined ? { mappedModel: input.mappedModel } : {}), ...(input.ratePlanId !== undefined ? { ratePlanId: input.ratePlanId } : {}),
    };
    if (!previous) return tx.accommodationChannelEvent.create({ data: { ...data, status: input.status ?? AccommodationChannelEventStatus.RECEIVED } });
    return tx.accommodationChannelEvent.update({ where: { id: previous.id }, data });
  });
}

export async function listChannelReconciliationEvents(input: { tenantId: string; propertyId: string; status?: AccommodationChannelEventStatus }) {
  return withTenant(input.tenantId, (tx) => tx.accommodationChannelEvent.findMany({
    where: { propertyId: input.propertyId, ...(input.status ? { status: input.status } : {}) },
    include: { channel: { select: { platform: true, room: { select: { label: true } } }, }, ratePlan: { select: { id: true, code: true, name: true, currency: true } } },
    orderBy: [{ status: "asc" }, { lastSeenAt: "desc" }], take: 250,
  }));
}

export async function setChannelEventReview(input: { tenantId: string; propertyId: string; id: string; status: "REVIEW_REQUIRED" | "REJECTED"; reason: string; staffId?: string }) {
  return withTenant(input.tenantId, async (tx) => {
    const event = await tx.accommodationChannelEvent.findFirst({ where: { id: input.id, propertyId: input.propertyId } });
    if (!event) return null;
    if (event.status === AccommodationChannelEventStatus.ACCEPTED) throw new Error("Accepted OTA events cannot be reclassified through the review endpoint.");
    const updated = await tx.accommodationChannelEvent.update({ where: { id: event.id }, data: { status: input.status, reason: input.reason, reviewedAt: new Date(), reviewedByStaffId: input.staffId } });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.channel_event.reviewed", resourceType: "channel_event", resourceId: event.id, propertyId: event.propertyId, businessUnitId: "accommodation", changes: [{ field: "status", from: event.status, to: input.status }], metadata: { reason: input.reason } });
    return updated;
  });
}
