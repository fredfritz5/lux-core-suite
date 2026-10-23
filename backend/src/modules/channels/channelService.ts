import { ChannelPlatform } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { buildAvailabilityIcs } from "./icsExport.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { resolveEffectiveModels } from "../accommodation/accommodationModelService.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

export class RoomNotFoundForChannelError extends Error { constructor(message = "Room not found.") { super(message); } }

export async function listChannels(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.channel.findMany({
      where: propertyId ? { room: { propertyId } } : undefined,
      include: { room: true },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createChannel(
  tenantId: string,
  input: { roomId: string; platform: ChannelPlatform; importUrl: string; operatingModel?: import("@prisma/client").AccommodationOperatingModel; accommodationRatePlanId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUnique({ where: { id: input.roomId }, select: { propertyId: true, roomTypeId: true } });
    if (!room) throw new RoomNotFoundForChannelError();
    assertPropertyContextMatch(room.propertyId, contextPropertyId);
    if (Boolean(input.operatingModel) !== Boolean(input.accommodationRatePlanId)) throw new RoomNotFoundForChannelError("Choose both an operating model and its rate plan mapping.");
    if (input.accommodationRatePlanId) {
      const plan = await tx.accommodationRatePlan.findFirst({ where: { id: input.accommodationRatePlanId, propertyId: room.propertyId, model: input.operatingModel, status: "ACTIVE", OR: [{ roomId: input.roomId }, { roomTypeId: room.roomTypeId }] }, select: { id: true } });
      if (!plan) throw new RoomNotFoundForChannelError("The rate plan must be active and match the channel's room, branch and model.");
    }
    return tx.channel.create({ data: { tenantId, ...input } });
  });
}

export async function updateChannelAccommodationMapping(tenantId: string, channelId: string, input: { operatingModel: import("@prisma/client").AccommodationOperatingModel | null; accommodationRatePlanId: string | null }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const channel = await tx.channel.findUniqueOrThrow({ where: { id: channelId }, include: { room: { select: { propertyId: true, roomTypeId: true } } } });
    assertPropertyContextMatch(channel.room.propertyId, contextPropertyId);
    if (Boolean(input.operatingModel) !== Boolean(input.accommodationRatePlanId)) throw new RoomNotFoundForChannelError("Choose both an operating model and its rate plan mapping, or clear both.");
    if (input.accommodationRatePlanId) {
      const matches = await tx.accommodationRatePlan.findFirst({ where: { id: input.accommodationRatePlanId, propertyId: channel.room.propertyId, model: input.operatingModel!, status: "ACTIVE", OR: [{ roomId: channel.roomId }, { roomTypeId: channel.room.roomTypeId }] }, select: { id: true } });
      if (!matches) throw new RoomNotFoundForChannelError("The rate plan must be active and match the channel's room, branch and model.");
    }
    const updated = await tx.channel.update({ where: { id: channelId }, data: input });
    await recordAuditEvent(tx, tenantId, { action: "accommodation.channel.mapping.changed", resourceType: "channel", resourceId: channelId, propertyId: channel.room.propertyId, businessUnitId: "accommodation", changes: [{ field: "mapping", from: { operatingModel: channel.operatingModel, ratePlanId: channel.accommodationRatePlanId }, to: input }] });
    return updated;
  });
}

export async function deleteChannel(tenantId: string, channelId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const channel = await tx.channel.findUniqueOrThrow({ where: { id: channelId }, include: { room: { select: { propertyId: true } } } });
    assertPropertyContextMatch(channel.room.propertyId, contextPropertyId);
    return tx.channel.delete({ where: { id: channelId } });
  });
}

export async function updateChannelCommissionRate(
  tenantId: string,
  channelId: string,
  commissionRatePercent: number | null,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const channel = await tx.channel.findUniqueOrThrow({ where: { id: channelId }, include: { room: { select: { propertyId: true } } } });
    assertPropertyContextMatch(channel.room.propertyId, contextPropertyId);
    return tx.channel.update({ where: { id: channelId }, data: { commissionRatePercent } });
  });
}

// The export side of sync: called with the tenantId already known (encoded
// in the URL, since an OTA's server polling this has no session and no
// browser Origin header to resolve it from — see the route for why).
export async function getRoomAvailabilityIcs(tenantId: string, roomId: string): Promise<string | null> {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUnique({ where: { id: roomId } });
    if (!room) return null;
    const models = await resolveEffectiveModels(tx, room.propertyId);
    if (!models.active.includes("HOTEL_LODGE")) return null;

    const reservations = await tx.reservation.findMany({
      where: { roomId, status: { in: ["CONFIRMED", "CHECKED_IN"] } },
      select: { id: true, checkIn: true, checkOut: true },
    });

    return buildAvailabilityIcs(
      room.label,
      reservations.map((r) => ({ reservationId: r.id, checkIn: r.checkIn, checkOut: r.checkOut })),
    );
  });
}
