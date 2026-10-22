import { Prisma, type AccommodationOperatingModel, type InventoryHoldSource, type ReservationSource } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { withRoomLock } from "../../shared/redis/roomLock.js";
import type { GuestInput } from "../guests/guestService.js";
import { createReservationInTx, isStayConflict, UnitNotAvailableError } from "../reservations/reservationService.js";
import { describeConflicts, isExclusionViolation, lockUnitFamily, UnitNotSellableError, UnitUnavailableForCommitmentError } from "./occupancy.js";
import { assertValidStayDates, formatDate } from "./stayDates.js";
import { eligibleModelsOn, loadEligibility } from "./unitService.js";
import { getActiveModels } from "./accommodationModelService.js";
import { InventoryValidationError } from "./inventoryErrors.js";

// P2 Package 1 (A3a) — temporary inventory holds (staff quotes, a guest
// paying). A hold is an ordinary blocking commitment in the unified ledger
// until it is converted, released or expires. Expiry needs no job to be
// correct: the ledger writer releases an expired hold inside the very
// transaction that claims the unit; the sweeper (holdExpirySweeper.ts) only
// tidies up holds nobody has competed for.

export const DEFAULT_HOLD_TTL_MINUTES = 30;
export const MAX_HOLD_TTL_MINUTES = 7 * 24 * 60;

export class HoldNotActiveError extends Error {
  constructor(public readonly status: string) {
    super(`This hold is ${status.toLowerCase()} and can no longer be changed.`);
  }
}

export class HoldExpiredError extends Error {
  constructor() {
    super("This hold has expired. Check availability and create the reservation directly.");
  }
}

class HoldConflictMarker extends Error {
  constructor(public readonly roomLabel: string) {
    super("hold conflict");
  }
}

const RESERVATION_SOURCE: Record<InventoryHoldSource, ReservationSource> = {
  DIRECT: "DIRECT",
  WALK_IN: "WALK_IN",
  EXTERNAL_CHANNEL: "EXTERNAL_CHANNEL",
  // A staff quote that the guest accepts is a direct booking.
  STAFF_QUOTE: "DIRECT",
};

export interface CreateHoldInput {
  tenantId: string;
  propertyId: string;
  roomId: string;
  startDate: Date;
  endDate: Date;
  source: InventoryHoldSource;
  operatingModel?: AccommodationOperatingModel;
  ttlMinutes?: number;
  note?: string;
  actorStaffId?: string;
}

export async function createHold(input: CreateHoldInput) {
  const dates = assertValidStayDates(input.startDate, input.endDate);
  const ttl = Math.min(Math.max(input.ttlMinutes ?? DEFAULT_HOLD_TTL_MINUTES, 1), MAX_HOLD_TTL_MINUTES);
  try {
    return await withTenant(input.tenantId, async (tx) => {
      const { room } = await lockUnitFamily(tx, input.roomId);
      if (room.propertyId !== input.propertyId) throw new PropertyMismatchError();
      if (!room.isSellable) throw new UnitNotSellableError(room.label);
      if (input.operatingModel) {
        const eligible = eligibleModelsOn((await loadEligibility(tx, [room.id])).get(room.id)!, dates.checkIn, await getActiveModels(tx, room.propertyId));
        if (!eligible.includes(input.operatingModel)) {
          throw new InventoryValidationError("MODEL_NOT_ELIGIBLE", `Unit ${room.label} is not eligible for ${input.operatingModel} on these dates.`);
        }
      }
      try {
        const hold = await tx.inventoryHold.create({
          data: {
            tenantId: input.tenantId,
            propertyId: room.propertyId,
            roomId: room.id,
            startDate: dates.checkIn,
            endDate: dates.checkOut,
            source: input.source,
            operatingModel: input.operatingModel,
            expiresAt: new Date(Date.now() + ttl * 60_000),
            note: input.note,
            createdByStaffId: input.actorStaffId,
          },
        });
        await recordAuditEvent(tx, input.tenantId, {
          action: "inventory_hold.created",
          resourceType: "inventory_hold",
          resourceId: hold.id,
          propertyId: room.propertyId,
          businessUnitId: "accommodation",
          metadata: { roomId: room.id, roomLabel: room.label, startDate: formatDate(dates.checkIn), endDate: formatDate(dates.checkOut), expiresAt: hold.expiresAt.toISOString(), source: input.source },
        });
        return hold;
      } catch (error) {
        if (isExclusionViolation(error)) throw new HoldConflictMarker(room.label);
        throw error;
      }
    });
  } catch (error) {
    if (error instanceof HoldConflictMarker) {
      throw new UnitUnavailableForCommitmentError(error.roomLabel, await describeConflicts(input.tenantId, input.roomId, dates.checkIn, dates.checkOut));
    }
    throw error;
  }
}

export async function releaseHold(tenantId: string, holdId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const hold = await tx.inventoryHold.findUniqueOrThrow({ where: { id: holdId } });
    assertPropertyContextMatch(hold.propertyId, contextPropertyId);
    // Compare-and-swap: only an ACTIVE hold is released; a concurrent
    // conversion or expiry wins cleanly.
    const result = await tx.inventoryHold.updateMany({ where: { id: holdId, status: "ACTIVE" }, data: { status: "RELEASED", releasedAt: new Date() } });
    if (result.count === 0) {
      const current = await tx.inventoryHold.findUniqueOrThrow({ where: { id: holdId } });
      if (current.status === "RELEASED") return current;
      throw new HoldNotActiveError(current.status);
    }
    await recordAuditEvent(tx, tenantId, {
      action: "inventory_hold.released",
      resourceType: "inventory_hold",
      resourceId: holdId,
      propertyId: hold.propertyId,
      businessUnitId: "accommodation",
      changes: [{ field: "status", from: "ACTIVE", to: "RELEASED" }],
    });
    return tx.inventoryHold.findUniqueOrThrow({ where: { id: holdId } });
  });
}

// Converts an active, unexpired hold into a reservation for exactly the
// held unit and dates. The hold is released and the reservation's stay is
// claimed in ONE transaction, so there is never a gap another booking could
// slip into, and never a moment where both block the unit.
export async function convertHold(tenantId: string, holdId: string, contextPropertyId: string | undefined, guest: GuestInput) {
  const head = await withTenant(tenantId, (tx) => tx.inventoryHold.findUniqueOrThrow({ where: { id: holdId } }));
  assertPropertyContextMatch(head.propertyId, contextPropertyId);
  try {
    return await withRoomLock(head.roomId, () =>
      withTenant(tenantId, async (tx) => {
        await lockUnitFamily(tx, head.roomId);
        const hold = await tx.inventoryHold.findUniqueOrThrow({ where: { id: holdId } });
        if (hold.status !== "ACTIVE") throw new HoldNotActiveError(hold.status);
        if (hold.expiresAt.getTime() <= Date.now()) throw new HoldExpiredError();
        const cas = await tx.inventoryHold.updateMany({ where: { id: holdId, status: "ACTIVE" }, data: { status: "CONVERTED", releasedAt: new Date() } });
        if (cas.count === 0) throw new HoldNotActiveError((await tx.inventoryHold.findUniqueOrThrow({ where: { id: holdId } })).status);
        const reservation = await createReservationInTx(tx, {
          tenantId,
          propertyId: hold.propertyId,
          roomId: hold.roomId,
          guest,
          checkIn: hold.startDate,
          checkOut: hold.endDate,
          source: RESERVATION_SOURCE[hold.source],
          enforceModelPricing: hold.operatingModel === null || hold.operatingModel === undefined || hold.operatingModel === "HOTEL_LODGE" ? "HOTEL_COMPAT" : "STRICT",
        });
        await tx.inventoryHold.update({ where: { id: holdId }, data: { convertedReservationId: reservation.id } });
        await recordAuditEvent(tx, tenantId, {
          action: "inventory_hold.converted",
          resourceType: "inventory_hold",
          resourceId: holdId,
          propertyId: hold.propertyId,
          businessUnitId: "accommodation",
          changes: [{ field: "status", from: "ACTIVE", to: "CONVERTED" }],
          metadata: { reservationId: reservation.id },
        });
        return { hold: { ...hold, status: "CONVERTED" as const, convertedReservationId: reservation.id }, reservation };
      }),
    );
  } catch (error) {
    if (isStayConflict(error)) {
      throw new UnitNotAvailableError(error.roomLabel, await describeConflicts(tenantId, head.roomId, head.startDate, head.endDate));
    }
    throw error;
  }
}

export async function listHolds(tenantId: string, propertyId: string | undefined, status?: Prisma.InventoryHoldWhereInput["status"]) {
  return withTenant(tenantId, (tx) =>
    tx.inventoryHold.findMany({
      where: { ...(propertyId ? { propertyId } : {}), ...(status ? { status } : {}) },
      include: { room: { select: { id: true, label: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  );
}

// Sweeper body: releases every expired ACTIVE hold of one tenant. Safe to
// run concurrently with writers: the UPDATE only matches rows still ACTIVE
// and past expiry; the ledger trigger flips their rows to non-blocking.
export async function expireStaleHolds(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const result = await tx.inventoryHold.updateMany({
      where: { status: "ACTIVE", expiresAt: { lte: new Date() } },
      data: { status: "EXPIRED", releasedAt: new Date() },
    });
    return result.count;
  });
}
