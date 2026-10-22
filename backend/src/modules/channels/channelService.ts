import { ChannelPlatform } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { buildAvailabilityIcs } from "./icsExport.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { resolveEffectiveModels } from "../accommodation/accommodationModelService.js";

export class RoomNotFoundForChannelError extends Error {}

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
  input: { roomId: string; platform: ChannelPlatform; importUrl: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUnique({ where: { id: input.roomId }, select: { propertyId: true } });
    if (!room) throw new RoomNotFoundForChannelError();
    assertPropertyContextMatch(room.propertyId, contextPropertyId);
    return tx.channel.create({ data: { tenantId, ...input } });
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
