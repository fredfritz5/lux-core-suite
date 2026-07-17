import { Prisma, ReservationSource, ReservationStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { withRoomLock, RoomLockError } from "../../shared/redis/roomLock.js";
import { assertValidTransition } from "./reservationStateMachine.js";
import { publishEvent } from "../../shared/events/outbox.js";

const EXCLUSION_VIOLATION_SQLSTATE = "23P01";

export class RoomNotAvailableError extends Error {
  constructor(roomId: string) {
    super(`Room ${roomId} is not available for the requested dates`);
  }
}

export class NoRoomsAvailableError extends Error {
  constructor(roomTypeId: string) {
    super(`No rooms of type ${roomTypeId} are available for the requested dates`);
  }
}

interface GuestInput {
  name: string;
  phone?: string;
  email?: string;
}

interface CreateReservationInput {
  tenantId: string;
  propertyId: string;
  roomId: string;
  guest: GuestInput;
  checkIn: Date;
  checkOut: Date;
  source: ReservationSource;
  // Set only when source is EXTERNAL_CHANNEL — the iCal VEVENT UID this
  // booking came from, so the OTA sync poller can recognize "already
  // imported this one" on the next poll via the unique constraint rather
  // than needing its own separate bookkeeping table.
  externalUid?: string;
}

// Dedupe returning guests by phone number, since that's the one contact
// detail almost every guest actually provides in this market (M-Pesa is
// phone-number-based). No phone match, or no phone at all, just creates a
// new guest record.
async function findOrCreateGuest(tx: Prisma.TransactionClient, tenantId: string, guest: GuestInput) {
  if (guest.phone) {
    const existing = await tx.guest.findFirst({ where: { tenantId, phone: guest.phone } });
    if (existing) return existing;
  }
  return tx.guest.create({
    data: { tenantId, name: guest.name, phone: guest.phone, email: guest.email },
  });
}

export async function createReservation(input: CreateReservationInput) {
  return withRoomLock(input.roomId, () =>
    withTenant(input.tenantId, async (tx) => {
      const guestRecord = await findOrCreateGuest(tx, input.tenantId, input.guest);

      try {
        const reservation = await tx.reservation.create({
          data: {
            tenantId: input.tenantId,
            propertyId: input.propertyId,
            roomId: input.roomId,
            guestId: guestRecord.id,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            source: input.source,
            externalUid: input.externalUid,
          },
          include: { guest: true, room: true },
        });

        await publishEvent(tx, input.tenantId, "reservation.created", {
          reservationId: reservation.id,
          roomId: reservation.roomId,
          roomLabel: reservation.room.label,
          guestId: guestRecord.id,
          guestName: guestRecord.name,
          guestPhone: guestRecord.phone,
          guestEmail: guestRecord.email,
          checkIn: reservation.checkIn.toISOString(),
          checkOut: reservation.checkOut.toISOString(),
        });

        return reservation;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientUnknownRequestError &&
          error.message.includes(EXCLUSION_VIOLATION_SQLSTATE)
        ) {
          throw new RoomNotAvailableError(input.roomId);
        }
        throw error;
      }
    }),
  );
}

// Rooms of the given type that have no CONFIRMED/CHECKED_IN reservation
// overlapping the requested date range. Used by the public booking widget,
// where a guest picks a room TYPE (not a specific room) and the system
// assigns one — this is what makes that possible.
export async function findAvailableRoomIds(
  tenantId: string,
  roomTypeId: string,
  checkIn: Date,
  checkOut: Date,
): Promise<string[]> {
  return withTenant(tenantId, async (tx) => {
    const rooms = await tx.room.findMany({
      where: { roomTypeId, status: { not: "OUT_OF_SERVICE" } },
    });
    if (rooms.length === 0) return [];

    const overlapping = await tx.reservation.findMany({
      where: {
        roomId: { in: rooms.map((r) => r.id) },
        status: { in: ["CONFIRMED", "CHECKED_IN"] },
        checkIn: { lt: checkOut },
        checkOut: { gt: checkIn },
      },
      select: { roomId: true },
    });

    const bookedRoomIds = new Set(overlapping.map((r) => r.roomId));
    return rooms.filter((r) => !bookedRoomIds.has(r.id)).map((r) => r.id);
  });
}

interface CreatePublicReservationInput {
  tenantId: string;
  propertyId: string;
  roomTypeId: string;
  guest: GuestInput;
  checkIn: Date;
  checkOut: Date;
}

// The guest-facing counterpart to createReservation: picks a concrete room
// of the requested type and tries each available candidate in turn. A
// per-room conflict (another guest grabbed it a moment ago) just moves on
// to the next candidate instead of failing the whole booking — the
// room-lock and exclusion constraint still make each individual attempt
// safe, this loop just absorbs the ordinary race of public, unauthenticated
// traffic picking from a shared pool of rooms.
export async function createPublicReservation(input: CreatePublicReservationInput) {
  const candidates = await findAvailableRoomIds(
    input.tenantId,
    input.roomTypeId,
    input.checkIn,
    input.checkOut,
  );

  for (const roomId of candidates) {
    try {
      return await createReservation({
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        roomId,
        guest: input.guest,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        source: "DIRECT",
      });
    } catch (error) {
      if (error instanceof RoomNotAvailableError || error instanceof RoomLockError) {
        continue;
      }
      throw error;
    }
  }

  throw new NoRoomsAvailableError(input.roomTypeId);
}

async function transitionReservation(tenantId: string, reservationId: string, to: ReservationStatus) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId } });
    assertValidTransition(reservation.status, to);
    const updated = await tx.reservation.update({ where: { id: reservationId }, data: { status: to } });

    if (to === "CHECKED_IN") {
      await publishEvent(tx, tenantId, "reservation.checked_in", {
        reservationId,
        roomId: updated.roomId,
      });
    } else if (to === "CHECKED_OUT") {
      await publishEvent(tx, tenantId, "reservation.checked_out", {
        reservationId,
        roomId: updated.roomId,
      });
    }

    return updated;
  });
}

export const checkInReservation = (tenantId: string, reservationId: string) =>
  transitionReservation(tenantId, reservationId, "CHECKED_IN");

export const checkOutReservation = (tenantId: string, reservationId: string) =>
  transitionReservation(tenantId, reservationId, "CHECKED_OUT");

export const cancelReservation = (tenantId: string, reservationId: string) =>
  transitionReservation(tenantId, reservationId, "CANCELLED");

export const markNoShow = (tenantId: string, reservationId: string) =>
  transitionReservation(tenantId, reservationId, "NO_SHOW");
