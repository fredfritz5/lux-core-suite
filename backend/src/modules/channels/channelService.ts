import { ChannelPlatform } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { buildAvailabilityIcs } from "./icsExport.js";

export async function listChannels(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx.channel.findMany({ include: { room: true }, orderBy: { createdAt: "desc" } }),
  );
}

export async function createChannel(
  tenantId: string,
  input: { roomId: string; platform: ChannelPlatform; importUrl: string },
) {
  return withTenant(tenantId, (tx) => tx.channel.create({ data: { tenantId, ...input } }));
}

export async function deleteChannel(tenantId: string, channelId: string) {
  return withTenant(tenantId, (tx) => tx.channel.delete({ where: { id: channelId } }));
}

export async function updateChannelCommissionRate(
  tenantId: string,
  channelId: string,
  commissionRatePercent: number | null,
) {
  return withTenant(tenantId, (tx) =>
    tx.channel.update({ where: { id: channelId }, data: { commissionRatePercent } }),
  );
}

// The export side of sync: called with the tenantId already known (encoded
// in the URL, since an OTA's server polling this has no session and no
// browser Origin header to resolve it from — see the route for why).
export async function getRoomAvailabilityIcs(tenantId: string, roomId: string): Promise<string | null> {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUnique({ where: { id: roomId } });
    if (!room) return null;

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
