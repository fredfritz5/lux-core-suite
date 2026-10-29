import { AccommodationRateBasis, Prisma, ReservationSource, ReservationStatus, type AccommodationOperatingModel } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { withRoomLock, RoomLockError } from "../../shared/redis/roomLock.js";
import { assertValidTransition, InvalidStatusTransitionError } from "./reservationStateMachine.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { logStaffActivity } from "../../shared/staffActivity/staffActivityLog.js";
import { findOrCreateGuest, type GuestInput } from "../guests/guestService.js";
import { markOccupied, markDirty } from "../housekeeping/roomStatusService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { getReservationFolio } from "./folioService.js";
import { addDays, assertValidStayDates, formatDate, nightsBetweenDates } from "../accommodation/stayDates.js";
import { AccommodationPricingError, applyAgreedPricing, flatTotalBreakdown, type AgreedPricing } from "../accommodation/accommodationPricing.js";
import {
  describeConflicts,
  isExclusionViolation,
  lockUnitFamily,
  UnitNotSellableError,
  UnitUnavailableForCommitmentError,
  type OccupancyConflict,
} from "../accommodation/occupancy.js";
import { getUnitAvailability } from "../accommodation/availabilityService.js";
import { resolveEffectiveModels } from "../accommodation/accommodationModelService.js";
import { eligibleModelsOn, loadEligibility } from "../accommodation/unitService.js";

export { InvalidStayDatesError } from "../accommodation/stayDates.js";
export { UnitNotSellableError } from "../accommodation/occupancy.js";

// WP-5 (2026-09-27) — R11-A. A room must be READY (the state machine's
// only valid predecessor of OCCUPIED — see roomStatusStateMachine.ts) for
// a check-in to proceed at all. Thrown BEFORE the reservation is ever
// written, not after — the R11 defect this replaces let the reservation
// commit to CHECKED_IN first and then silently swallowed the room's own
// failed transition, which is exactly backwards.
export class RoomNotReadyForCheckInError extends Error {
  constructor(
    public readonly roomLabel: string,
    public readonly roomStatus: string,
  ) {
    super(`Room ${roomLabel} is not ready for check-in (current status: ${roomStatus}).`);
  }
}

// WP-5 (2026-09-27) — R11-B. Checkout must not complete while the
// reservation's own canonical folio balance (getReservationFolio's
// `outstanding` — the one existing balance formula this codebase already
// treats as authoritative; see folioService.ts) is still positive beyond
// a cent-level rounding tolerance. tolerance exists because every amount
// folioService produces is already Math.round(x*100)/100 — real currency
// noise, not floating-point residue, is never smaller than a cent here —
// so anything under it is rounding noise, never a genuine unpaid amount.
export class OutstandingBalanceError extends Error {
  constructor(public readonly outstanding: number) {
    super(`This reservation has an outstanding balance of ${outstanding.toFixed(2)} and cannot be checked out yet.`);
  }
}
const BALANCE_TOLERANCE = 0.01;

export class RoomNotAvailableError extends Error {
  constructor(roomLabel: string, message?: string) {
    super(message ?? `Room ${roomLabel} is already booked for the requested dates`);
  }
}

// P2 Package 1 (A3a) — the refusal now also names WHAT is in the way when
// the unified occupancy ledger refused the stay (a hold, a maintenance
// block, a component booked separately...). Subclass of
// RoomNotAvailableError so every existing caller (routes → 409, the public
// candidate loop, the OTA poller) keeps handling it unchanged.
export class UnitNotAvailableError extends RoomNotAvailableError {
  constructor(
    roomLabel: string,
    public readonly conflicts: OccupancyConflict[],
  ) {
    super(roomLabel, new UnitUnavailableForCommitmentError(roomLabel, conflicts).message);
  }
}

export class NoRoomsAvailableError extends Error {
  constructor(roomTypeId: string) {
    super(`No rooms of type ${roomTypeId} are available for the requested dates`);
  }
}

// Phase D1.2 — createReservation trusted propertyId/roomId as an
// unrelated pair before this: nothing confirmed the room submitted
// actually belongs to the submitted property, so a self-inconsistent
// reservation (propertyId of one property, roomId of a room that
// physically belongs to another) could be created and nothing downstream
// re-checked it (roomStatusService later trusts room.propertyId as the
// ground truth for staff-activity attribution, while the reservation
// itself could disagree).
export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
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
  // Set only when source is EXTERNAL_CHANNEL — which Channel connection
  // this booking came through, so the revenue/commission report can group
  // by channel without re-parsing externalUid.
  channelId?: string;
  operatingModel?: AccommodationOperatingModel;
  ratePlanId?: string;
  // Set by actual booking adapters that lack a server quote. Low-level
  // transactional callers preserve their contract; each external writer
  // opts into model-pricing enforcement explicitly.
}

// Marker thrown inside the transaction when Postgres refuses the stay with
// an exclusion violation; translated (after rollback) into
// UnitNotAvailableError with a description of the conflict.
class StayConflictMarker extends Error {
  constructor(public readonly roomLabel: string) {
    super("stay conflict");
  }
}

// The single reservation writer (staff, public and OTA paths all call it).
// P2 Package 1 (A3a):
//   - INV-03: the date range is validated first (checkOut at least one night
//     after checkIn); the database CHECK reservations_stay_dates_valid backs
//     it up.
//   - the reservation INSERT fires reservations_sync_stay_segment, which
//     writes the stay segment and its unified-ledger row IN THIS SAME
//     TRANSACTION; if the ledger (or the original no_overlapping_reservations
//     guard) refuses, the whole reservation is rolled back and the caller
//     gets a clear 409-class error, never a 500.
//   - transaction-scoped advisory locks on the unit and its composite family
//     (ascending order) serialise competing writers; the Redis mutex is kept
//     for the existing public pool loop.
export async function createReservation(input: CreateReservationInput) {
  const dates = assertValidStayDates(input.checkIn, input.checkOut);
  try {
    return await withRoomLock(input.roomId, () =>
      withTenant(input.tenantId, (tx) => createReservationInTx(tx, { ...input, checkIn: dates.checkIn, checkOut: dates.checkOut })),
    );
  } catch (error) {
    if (error instanceof StayConflictMarker) {
      throw new UnitNotAvailableError(error.roomLabel, await describeConflicts(input.tenantId, input.roomId, dates.checkIn, dates.checkOut));
    }
    throw error;
  }
}

// AC-S3 — a staff booking at an agreed price: one flat amount for the stay, or a negotiated reduction of the room
// price. The reservation and its price lines commit together or not at all. CreateReservationInput still has no price
// field; the agreed price arrives only here, from a route that has checked the rate-management permission, and the
// written reason is audited. Lines are ordinary ROOM lines, so folio, accounting and reports read them unchanged.
export async function createReservationWithAgreedPrice(input: CreateReservationInput, agreed: AgreedPricing, actorStaffId?: string) {
  const dates = assertValidStayDates(input.checkIn, input.checkOut);
  try {
    return await withRoomLock(input.roomId, () =>
      withTenant(input.tenantId, async (tx) => {
        const reservation = await createReservationInTx(tx, { ...input, checkIn: dates.checkIn, checkOut: dates.checkOut });
        const nights = nightsBetweenDates(dates.checkIn, dates.checkOut);
        const nightly = reservation.bookedRoomRate ?? new Prisma.Decimal(0);
        const cardLines = Array.from({ length: nights }, (_, i) => {
          const start = addDays(dates.checkIn, i);
          return { kind: "ROOM" as const, basis: AccommodationRateBasis.NIGHTLY, description: `Accommodation — ${formatDate(start)}`, startDate: start, endDate: addDays(start, 1), serviceDate: start, amount: nightly, ratePriceId: null };
        });
        const cardPrice = { currency: "KES", basis: AccommodationRateBasis.NIGHTLY, nights, subtotal: nightly.times(nights), lines: cardLines };
        const flat = agreed.kind === "FLAT_TOTAL" ? flatTotalBreakdown({ plan: { basis: AccommodationRateBasis.NIGHTLY, currency: "KES" }, checkIn: dates.checkIn, checkOut: dates.checkOut, amount: new Prisma.Decimal(agreed.amount) }) : null;
        if (flat && flat.subtotal.lessThanOrEqualTo(0)) throw new AccommodationPricingError("NEGOTIATION_INVALID", "The agreed price must be above 0.");
        const { priced, snapshot } = flat ? applyAgreedPricing(flat, agreed, cardPrice.subtotal) : applyAgreedPricing(cardPrice, agreed, null);
        await tx.accommodationReservationRateLine.createMany({
          data: priced.lines.map((line) => ({
            tenantId: input.tenantId, propertyId: input.propertyId, reservationId: reservation.id, kind: line.kind, basis: line.basis, description: line.description,
            serviceDate: line.serviceDate ?? null, periodStart: line.startDate, periodEnd: line.endDate, amount: line.amount, currency: priced.currency,
          })),
        });
        await recordAuditEvent(tx, input.tenantId, { action: "accommodation.quote.agreed_price", resourceType: "accommodation_quote", resourceId: reservation.id, propertyId: input.propertyId, businessUnitId: "accommodation", metadata: { reservationId: reservation.id, ...snapshot, actorStaffId: actorStaffId ?? null } });
        return reservation;
      }),
    );
  } catch (error) {
    if (error instanceof StayConflictMarker) {
      throw new UnitNotAvailableError(error.roomLabel, await describeConflicts(input.tenantId, input.roomId, dates.checkIn, dates.checkOut));
    }
    throw error;
  }
}

// Same writer, inside a caller's transaction (hold conversion needs the
// hold release and the reservation insert to commit together). The caller
// must translate StayConflictMarker via createReservation's pattern — use
// isStayConflict()/stayConflictRoomLabel() below.
export function isStayConflict(error: unknown): error is Error & { roomLabel: string } {
  return error instanceof StayConflictMarker;
}

export async function createReservationInTx(tx: Prisma.TransactionClient, input: CreateReservationInput) {
  const dates = assertValidStayDates(input.checkIn, input.checkOut);
  const room = await tx.room.findUniqueOrThrow({
    where: { id: input.roomId },
    select: { propertyId: true, label: true, isSellable: true, roomType: { select: { basePrice: true } } },
  });
  if (room.propertyId !== input.propertyId) {
    throw new RoomPropertyMismatchError(input.roomId, input.propertyId);
  }
  if (!room.isSellable) throw new UnitNotSellableError(room.label);
  await lockUnitFamily(tx, input.roomId);

  const guestRecord = await findOrCreateGuest(tx, input.tenantId, input.guest);

  try {
    const reservation = await tx.reservation.create({
      data: {
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        roomId: input.roomId,
        guestId: guestRecord.id,
        checkIn: dates.checkIn,
        checkOut: dates.checkOut,
        source: input.source,
        externalUid: input.externalUid,
        channelId: input.channelId,
        operatingModel: input.operatingModel,
        ratePlanId: input.ratePlanId,
        // WP-7 — the room type's current catalog price, captured
        // once, here, from trusted server-side data (never
        // request.body — CreateReservationInput has no price field
        // at all, for any of the three real booking paths that call
        // this function). This becomes the reservation's own
        // historical financial fact, immune to any later catalog
        // price edit — see roomRate.ts's getEffectiveRoomRate,
        // which every downstream calculation must read instead of
        // RoomType.basePrice directly.
        bookedRoomRate: room.roomType.basePrice,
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
    if (isExclusionViolation(error)) {
      throw new StayConflictMarker(room.label);
    }
    throw error;
  }
}

// INV-04 — rooms of the given type that can actually be booked for the
// range. Used by the public booking widget, where a guest picks a room TYPE
// and the system assigns a unit. Now answered by the availability service,
// which reads the SAME source the booking constraint enforces (the unified
// ledger: CONFIRMED / CHECKING_IN / CHECKED_IN stays, active holds, blocks,
// future commitments, composite components) and also excludes units that
// are out of service or out of order right now, non-sellable parents, and
// units not eligible for any active hospitality model. Previously it
// omitted CHECKING_IN and OUT_OF_ORDER (DEF-10), so a unit could be shown
// as available and then refused.
export async function findAvailableRoomIds(
  tenantId: string,
  roomTypeId: string,
  checkIn: Date,
  checkOut: Date,
): Promise<string[]> {
  const dates = assertValidStayDates(checkIn, checkOut);
  const units = await getUnitAvailability({
    tenantId,
    roomTypeId,
    from: dates.checkIn,
    to: dates.checkOut,
    sellableOnly: true,
    hospitalityOnly: true,
  });
  return units.filter((u) => u.available).map((u) => u.roomId);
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

async function transitionReservation(
  tenantId: string,
  reservationId: string,
  to: ReservationStatus,
  extra?: { keyLabel?: string; actorUserId?: string; contextPropertyId?: string },
) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: { guest: true, room: true },
    });
    assertPropertyContextMatch(reservation.propertyId, extra?.contextPropertyId);
    assertValidTransition(reservation.status, to);

    // WP-5 (2026-09-27) — R11-A. Room readiness is checked and can reject
    // the whole operation BEFORE any write is attempted — not after the
    // reservation has already committed to CHECKED_IN, which is what let
    // R11-A happen. READY is the state machine's only valid entry point
    // into OCCUPIED (roomStatusStateMachine.ts); reservation.room is
    // already loaded above, from inside this same transaction, so this is
    // a real, current read, not a stale one.
    if (to === "CHECKED_IN" && reservation.room.status !== "READY") {
      throw new RoomNotReadyForCheckInError(reservation.room.label, reservation.room.status);
    }

    // WP-5 (2026-09-27) — R11-B. The reservation's own canonical folio
    // balance (see folioService.ts — the one existing balance formula
    // this codebase already treats as authoritative, not a new one
    // invented here) is evaluated inside THIS SAME transaction, strictly
    // before the checkout write — a client can't spoof it (nothing about
    // it is client-supplied) and nothing can be posted against this
    // reservation and disappear from view between this check and the
    // write below, because they share one transaction. A residual race
    // remains — a concurrent charge/payment committed in the gap between
    // this SELECT and the UPDATE below, under Postgres's default READ
    // COMMITTED isolation, would not be reflected here — see the WP-5
    // report's concurrency section for why closing that fully is
    // WP-9-adjacent (it would need either serializable isolation with
    // retry logic across every charge-posting path, or a reservation-wide
    // posting lock across every Business Unit's order module) and out of
    // this package's scope.
    if (to === "CHECKED_OUT") {
      // P2-06: exclusive lock on the stay BEFORE the balance is read. Room charges take a share lock on the same row, so a
      // charge in flight finishes (and is counted in this balance) first, and a charge arriving later sees CHECKED_OUT and is
      // refused. This closes the residual race documented in the WP-5 report for every charge posted through the shared service.
      await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${reservationId} FOR UPDATE`;
      const folio = await getReservationFolio(tenantId, reservationId, tx);
      if (folio.outstanding > BALANCE_TOLERANCE) {
        throw new OutstandingBalanceError(folio.outstanding);
      }
    }

    const data: Prisma.ReservationUpdateInput = { status: to };
    // Key issuance/return is a plain log, not a real electronic lock — just
    // a timestamp and an optional label ("Key #12"), recorded automatically
    // alongside the status transition it actually corresponds to.
    if (to === "CHECKED_IN") {
      data.keyIssuedAt = new Date();
      if (extra?.keyLabel) data.keyLabel = extra.keyLabel;
    } else if (to === "CHECKED_OUT") {
      data.keyReturnedAt = new Date();
    }

    let updated;
    try {
      // WP-5 (2026-09-27) — conditional update (status: reservation.status
      // in the WHERE, not just id), the same compare-and-swap pattern
      // WP-4 established for Staff.userId. This is what makes a
      // front-desk double-click (two concurrent requests for the exact
      // same transition) safe: whichever request's UPDATE commits second
      // finds the row no longer matches its expected "from" status and
      // gets count 0 below, instead of blindly re-applying the same write
      // and then racing the OTHER request's room-status transition too.
      const result = await tx.reservation.updateMany({ where: { id: reservationId, status: reservation.status }, data });
      if (result.count === 0) {
        const current = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId } });
        if (current.status === to) {
          // Someone else already completed this exact transition
          // concurrently (the double-click case above) — idempotent
          // no-op, not an error: the invariant this reservation is
          // already in is exactly the one being asked for.
          return current;
        }
        throw new InvalidStatusTransitionError(current.status, to);
      }
      updated = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId } });
    } catch (error) {
      // Only CANCELLED → CONFIRMED (a restore) can actually hit this —
      // every other transition either doesn't touch status in a way the
      // exclusion constraint watches, or moves further along a path that
      // was already validated when the reservation was first created.
      // Restoring re-enters the room/date range the constraint guards,
      // and another guest may have legitimately booked it since this one
      // was cancelled — same room-not-available error createReservation
      // throws for a brand-new conflicting booking.
      // P2 Package 1 — the refusal can now also come from the unified
      // ledger (e.g. a maintenance block or hold placed since the
      // cancellation), raised by the reservation's own trigger.
      if (to === "CONFIRMED" && isExclusionViolation(error)) {
        throw new RoomNotAvailableError(reservation.room.label);
      }
      throw error;
    }

    if (to === "CHECKED_IN") {
      // Synchronous, in the same transaction as the reservation itself —
      // not left to the event subscriber alone, which reacts to the event
      // published just below but on its own separate connection, moments
      // later. Without this, a guest could check in and the room board
      // would still show it as READY/available until that separate step
      // caught up.
      //
      // WP-5 (2026-09-27) — no longer swallows
      // InvalidRoomStatusTransitionError here. The readiness gate above
      // already proved the room was READY, and the compare-and-swap above
      // already proved this request is the sole owner of this exact
      // transition (a genuine concurrent duplicate would have been caught
      // as the idempotent no-op above, never reaching this line) — so a
      // room-transition failure at this point is a real, previously-
      // silently-lost failure (R11-A), not a benign duplicate. Letting it
      // propagate rolls back the reservation status change too, which is
      // the whole point: check-in either fully succeeds or doesn't happen
      // at all.
      await markOccupied(tenantId, updated.roomId, tx);

      await publishEvent(tx, tenantId, "reservation.checked_in", {
        reservationId,
        roomId: updated.roomId,
      });

      // Whoever is logged in performing the check-in gets the productivity
      // credit — the one reservation transition with an unambiguous actor,
      // since it's always a staff member acting on their own session, never
      // a background job or the public API.
      if (extra?.actorUserId) {
        await logStaffActivity(tx, {
          tenantId,
          propertyId: reservation.propertyId,
          userId: extra.actorUserId,
          action: "reservation.checked_in",
          refLabel: `${reservation.guest.name} · Room ${reservation.room.label}`,
        });
      }
    } else if (to === "CHECKED_OUT") {
      // Same reasoning as the check-in branch above, in reverse — the room
      // reads DIRTY the instant checkout completes, not once a separate
      // async consumer happens to catch up. Also no longer swallows
      // InvalidRoomStatusTransitionError, for the same WP-5 reasoning as
      // the check-in branch: the compare-and-swap above already
      // guarantees this request is the sole owner of this transition.
      await markDirty(tenantId, updated.roomId, tx);

      await publishEvent(tx, tenantId, "reservation.checked_out", {
        reservationId,
        roomId: updated.roomId,
      });
    } else if (to === "CANCELLED" || to === "NO_SHOW") {
      // A cancellation/no-show frees the room unexpectedly — front desk
      // needs to know, the same way they'd notice a walk-in cancellation
      // verbally at the desk. Reuses the guest/room already fetched above
      // rather than a second query.
      await publishEvent(tx, tenantId, to === "CANCELLED" ? "reservation.cancelled" : "reservation.no_show", {
        reservationId,
        guestName: reservation.guest.name,
        roomLabel: reservation.room.label,
      });
    }

    return updated;
  });
}

// A real, visible "reception is working on this guest right now" state —
// optional, not a required step (checkInReservation still works directly
// from CONFIRMED for the express one-click path).
export const beginCheckIn = (tenantId: string, reservationId: string, contextPropertyId?: string) =>
  transitionReservation(tenantId, reservationId, "CHECKING_IN", { contextPropertyId });

export const checkInReservation = (
  tenantId: string,
  reservationId: string,
  keyLabel?: string,
  actorUserId?: string,
  contextPropertyId?: string,
) => transitionReservation(tenantId, reservationId, "CHECKED_IN", { keyLabel, actorUserId, contextPropertyId });

export const checkOutReservation = (tenantId: string, reservationId: string, contextPropertyId?: string) =>
  transitionReservation(tenantId, reservationId, "CHECKED_OUT", { contextPropertyId });

export const cancelReservation = (tenantId: string, reservationId: string, contextPropertyId?: string) =>
  transitionReservation(tenantId, reservationId, "CANCELLED", { contextPropertyId });

export const markNoShow = (tenantId: string, reservationId: string, contextPropertyId?: string) =>
  transitionReservation(tenantId, reservationId, "NO_SHOW", { contextPropertyId });

// A cancellation made by mistake, restored back to CONFIRMED. Not
// exposed for NO_SHOW — that's a distinct real-world outcome (the guest
// genuinely didn't show), not a mistake to undo the same way.
export const restoreReservation = (tenantId: string, reservationId: string, contextPropertyId?: string) =>
  transitionReservation(tenantId, reservationId, "CONFIRMED", { contextPropertyId });

interface RegistrationInput {
  // Both optional — not every guest carries an ID, and check-in must
  // never be blocked on it (the route's own zod schema still requires
  // idType whenever idNumber is actually given).
  idType?: "NATIONAL_ID" | "PASSPORT" | "DRIVING_LICENSE" | "OTHER";
  idNumber?: string;
}

// Deliberately callable both by staff (front desk, filling it in on a
// walk-in's behalf) and by the guest themselves, pre-arrival, from their
// own confirmation page — same function either way, since a completed
// registration means the same thing regardless of who filled it in.
export async function completeRegistration(
  tenantId: string,
  reservationId: string,
  input: RegistrationInput,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { propertyId: true } });
    assertPropertyContextMatch(reservation.propertyId, contextPropertyId);
    return tx.reservation.update({
      where: { id: reservationId },
      data: { ...input, registrationCompletedAt: new Date() },
    });
  });
}

// ----------------------------------------------------------------------------------------------- amendment (P3-03)
// Change the dates of a stay: move a future booking, or extend / shorten a stay that is under way. The same unified
// occupancy ledger that guards new bookings guards this: the reservation row UPDATE re-syncs the stay segment inside the same
// transaction, and a clash with another stay, hold or block is refused (409) with the conflicts named, leaving the booking exactly
// as it was. Pricing integrity is protected, never guessed:
//   * a reservation priced by the room's nightly snapshot (bookedRoomRate) keeps that rate - the folio re-derives nights x rate;
//   * a reservation carrying immutable price lines (agreed flat total, quoted plan) CANNOT be re-dated here (REPRICE_REQUIRED):
//     its agreed price would silently stop matching the stay. That needs the pricing workflow, which is a recorded gap.
// A stay under way keeps its check-in date (no rewriting history of the arrival); room moves are not part of this operation.
export class ReservationNotAmendableError extends Error {
  constructor(
    public readonly code: "NOT_AMENDABLE" | "CHECK_IN_LOCKED" | "REPRICE_REQUIRED" | "NOTHING_TO_CHANGE",
    message: string,
  ) {
    super(message);
  }
}

export async function amendReservation(
  tenantId: string,
  reservationId: string,
  input: { checkIn?: Date; checkOut?: Date },
  contextPropertyId?: string,
  actorUserId?: string,
) {
  const current = await withTenant(tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { roomId: true, propertyId: true } }));
  assertPropertyContextMatch(current.propertyId, contextPropertyId);
  const nextDates: { checkIn?: Date; checkOut?: Date } = {};
  try {
    return await withRoomLock(current.roomId, () =>
      withTenant(tenantId, async (tx) => {
        const r = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, include: { _count: { select: { accommodationRateLines: true } }, room: { select: { label: true } } } });
        if (r.status !== "CONFIRMED" && r.status !== "CHECKED_IN") {
          throw new ReservationNotAmendableError("NOT_AMENDABLE", `A ${r.status.toLowerCase().replace(/_/g, " ")} reservation cannot be changed.`);
        }
        const checkIn = input.checkIn ?? r.checkIn;
        const checkOut = input.checkOut ?? r.checkOut;
        if (r.status === "CHECKED_IN" && checkIn.getTime() !== r.checkIn.getTime()) {
          throw new ReservationNotAmendableError("CHECK_IN_LOCKED", "The guest has already arrived; only the departure date can change.");
        }
        if (checkIn.getTime() === r.checkIn.getTime() && checkOut.getTime() === r.checkOut.getTime()) {
          throw new ReservationNotAmendableError("NOTHING_TO_CHANGE", "Those are already the booked dates.");
        }
        const dates = assertValidStayDates(checkIn, checkOut);
        if (r._count.accommodationRateLines > 0) {
          throw new ReservationNotAmendableError("REPRICE_REQUIRED", "This booking has an agreed price. Changing its dates would change what was agreed, so it cannot be re-dated here.");
        }
        const before = await getReservationFolio(tenantId, reservationId, tx);
        nextDates.checkIn = dates.checkIn;
        nextDates.checkOut = dates.checkOut;
        await lockUnitFamily(tx, r.roomId);
        try {
          await tx.reservation.update({ where: { id: reservationId }, data: { checkIn: dates.checkIn, checkOut: dates.checkOut } });
        } catch (error) {
          if (isExclusionViolation(error)) throw new StayConflictMarker(r.room.label);
          throw error;
        }
        const after = await getReservationFolio(tenantId, reservationId, tx);
        await recordAuditEvent(tx, tenantId, {
          action: "reservation.amended",
          resourceType: "reservation",
          resourceId: reservationId,
          propertyId: r.propertyId,
          businessUnitId: "accommodation",
          metadata: {
            from: { checkIn: formatDate(r.checkIn), checkOut: formatDate(r.checkOut) },
            to: { checkIn: formatDate(dates.checkIn), checkOut: formatDate(dates.checkOut) },
            totalChargesBefore: before.totalCharges,
            totalChargesAfter: after.totalCharges,
            actorUserId: actorUserId ?? null,
          },
        });
        const updated = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, include: { guest: true, room: true } });
        // Shortening a stay that already has payments can leave the guest overpaid: say so; settling it is a refund decision.
        return { reservation: updated, folio: { totalCharges: after.totalCharges, outstanding: after.outstanding, overpaid: after.outstanding < -0.005 ? Math.abs(after.outstanding) : 0 } };
      }),
    );
  } catch (error) {
    if (error instanceof StayConflictMarker) {
      const ci = nextDates.checkIn ?? input.checkIn ?? new Date();
      const co = nextDates.checkOut ?? input.checkOut ?? new Date();
      throw new UnitNotAvailableError(error.roomLabel, await describeConflicts(tenantId, current.roomId, ci, co));
    }
    throw error;
  }
}
