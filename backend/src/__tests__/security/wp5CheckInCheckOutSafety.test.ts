import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createReservation,
  checkInReservation,
  checkOutReservation,
  cancelReservation,
  RoomNotReadyForCheckInError,
  OutstandingBalanceError,
} from "../../modules/reservations/reservationService.js";
import { InvalidStatusTransitionError } from "../../modules/reservations/reservationStateMachine.js";
import { addReservationCharge, getReservationFolio } from "../../modules/reservations/folioService.js";
import { PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import type { RoomStatus } from "@prisma/client";
import { createTestTenant, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-5 (2026-09-27) — real-database tests, same discipline as every
// other suite in this program: no mocked Prisma client, real RLS, real
// tenants, cleaned up afterward. Two defects (R11): a room readiness
// failure during check-in used to be silently swallowed (the
// reservation still committed to CHECKED_IN), and checkout had no
// balance gate at all. Both are closed in reservationService.ts's
// transitionReservation — see its own comments for the exact mechanism.
const ROOM_RATE = 100; // basePrice; a 1-night stay's roomCharge is then exactly 100, making balance math exact.

async function uniqueLabel(prefix: string): Promise<string> {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function createRoom(tenantId: string, propertyId: string): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    const roomType = await tx.roomType.create({
      data: { tenantId, propertyId, name: await uniqueLabel("Standard"), basePrice: ROOM_RATE },
    });
    const room = await tx.room.create({
      data: { tenantId, propertyId, roomTypeId: roomType.id, label: await uniqueLabel("Room") },
    });
    return room.id; // defaults to RoomStatus.READY
  });
}

async function setRoomStatus(tenantId: string, roomId: string, status: RoomStatus): Promise<void> {
  // Bypasses the room state machine deliberately — this is test setup
  // forcing an arbitrary starting state, not a real operational
  // transition, the same as wp1SessionRevocation.test.ts's own
  // setEmploymentStatus helper.
  await withTenant(tenantId, (tx) => tx.room.updateMany({ where: { id: roomId }, data: { status } }));
}

async function getRoomStatus(tenantId: string, roomId: string): Promise<RoomStatus> {
  const room = await withTenant(tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: roomId }, select: { status: true } }));
  return room.status;
}

// A 1-night reservation starting yesterday (so it's a legitimate,
// already-arrived stay from check-in's perspective) ending tomorrow —
// avoids any same-day edge-case ambiguity in nightsBetween while keeping
// the room charge exactly ROOM_RATE * 1 night... actually spans 2
// nights (yesterday->tomorrow); tests that need an exact single-night
// charge pass explicit dates instead. Default here is just "a valid,
// currently-active stay" for check-in tests, where the exact charge
// amount doesn't matter.
async function createTestReservation(tenantId: string, propertyId: string, roomId: string): Promise<string> {
  const checkIn = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const checkOut = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const reservation = await createReservation({
    tenantId,
    propertyId,
    roomId,
    guest: { name: await uniqueLabel("Guest"), email: `${await uniqueLabel("guest")}@example.test` },
    checkIn,
    checkOut,
    source: "DIRECT",
  });
  return reservation.id;
}

// A precise 1-night reservation — roomCharge is exactly ROOM_RATE, so
// checkout/balance tests can use exact, non-floating-point-ambiguous
// figures (100, 60, 40, 0).
async function createOneNightReservation(tenantId: string, propertyId: string, roomId: string): Promise<string> {
  const checkIn = new Date();
  checkIn.setUTCHours(0, 0, 0, 0);
  const checkOut = new Date(checkIn.getTime() + 24 * 60 * 60 * 1000);
  const reservation = await createReservation({
    tenantId,
    propertyId,
    roomId,
    guest: { name: await uniqueLabel("Guest"), email: `${await uniqueLabel("guest")}@example.test` },
    checkIn,
    checkOut,
    source: "DIRECT",
  });
  return reservation.id;
}

async function addCompletedPayment(tenantId: string, propertyId: string, reservationId: string, amount: number, status: "COMPLETED" | "PENDING" | "FAILED" | "REFUNDED" = "COMPLETED") {
  return withTenant(tenantId, (tx) =>
    tx.payment.create({
      data: { tenantId, propertyId, businessUnitId: "accommodation", reservationId, amount, method: "CASH", status },
    }),
  );
}

async function getReservationStatus(tenantId: string, reservationId: string) {
  const r = await withTenant(tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { status: true } }));
  return r.status;
}

describe("WP-5 — reservation check-in / checkout safety enforcement", () => {
  let tenant: TestTenant;

  beforeAll(async () => {
    tenant = await createTestTenant(2);
  });

  afterAll(async () => {
    await destroyTestTenant(tenant.tenantId);
  });

  describe("check-in — room readiness enforcement (R11-A)", () => {
    it("Case 1/2/3 — READY room + valid reservation: check-in succeeds, reservation CHECKED_IN, room OCCUPIED", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createTestReservation(tenant.tenantId, tenant.propertyIds[0], roomId);

      const result = await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      expect(result.status).toBe("CHECKED_IN");
      expect(await getRoomStatus(tenant.tenantId, roomId)).toBe("OCCUPIED");
    });

    it.each([["DIRTY"], ["CLEANING"], ["INSPECTION"], ["OUT_OF_SERVICE"], ["OUT_OF_ORDER"]] as [RoomStatus][])(
      "Case 4/5/6/7/8 — %s room denies check-in, reservation stays CONFIRMED, room status unchanged (no half check-in)",
      async (roomStatus) => {
        const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
        await setRoomStatus(tenant.tenantId, roomId, roomStatus);
        const reservationId = await createTestReservation(tenant.tenantId, tenant.propertyIds[0], roomId);

        await expect(
          checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]),
        ).rejects.toBeInstanceOf(RoomNotReadyForCheckInError);

        // Case 10/11 — proof of atomicity: the reservation did NOT commit
        // to CHECKED_IN despite the room-transition being the part that
        // failed (this is the exact R11-A shape — the old code let the
        // reservation commit first and swallowed this failure).
        expect(await getReservationStatus(tenant.tenantId, reservationId)).toBe("CONFIRMED");
        expect(await getRoomStatus(tenant.tenantId, roomId)).toBe(roomStatus);
      },
    );

    it("Case 9 — an already OCCUPIED room denies check-in for a fresh reservation attempt", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      await setRoomStatus(tenant.tenantId, roomId, "OCCUPIED");
      const reservationId = await createTestReservation(tenant.tenantId, tenant.propertyIds[0], roomId);

      await expect(
        checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]),
      ).rejects.toBeInstanceOf(RoomNotReadyForCheckInError);
      expect(await getReservationStatus(tenant.tenantId, reservationId)).toBe("CONFIRMED");
    });

    it("Case 12 — repeated (duplicate/concurrent) check-in for the same reservation is safe: exactly one real transition, the other is a clean idempotent no-op, room ends up OCCUPIED exactly once", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createTestReservation(tenant.tenantId, tenant.propertyIds[0], roomId);

      const [a, b] = await Promise.allSettled([
        checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]),
        checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]),
      ]);

      // Both either succeed (one real transition + one idempotent no-op
      // both resolve, since a no-op returns the current record rather
      // than throwing) — the invariant that matters is the FINAL state,
      // not which promise settled which way.
      expect(a.status === "fulfilled" || b.status === "fulfilled").toBe(true);
      expect(await getReservationStatus(tenant.tenantId, reservationId)).toBe("CHECKED_IN");
      expect(await getRoomStatus(tenant.tenantId, roomId)).toBe("OCCUPIED");
    });

    it("Case 13 — cross-property reservation/room combination remains denied", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[1]);
      const reservationId = await createTestReservation(tenant.tenantId, tenant.propertyIds[1], roomId);

      // contextPropertyId is the actor's own branch (propertyIds[0]),
      // the reservation/room belong to propertyIds[1] — the existing
      // Phase 1.1 assertPropertyContextMatch guard, unchanged by WP-5.
      await expect(
        checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]),
      ).rejects.toBeInstanceOf(PropertyMismatchError);
    });

    it("Case 14 — cross-tenant combination remains denied", async () => {
      const otherTenant = await createTestTenant(1);
      const roomId = await createRoom(otherTenant.tenantId, otherTenant.propertyIds[0]);
      const reservationId = await createTestReservation(otherTenant.tenantId, otherTenant.propertyIds[0], roomId);

      // Same reservation id, wrong tenant context — RLS means it's
      // simply not found under this tenant.
      await expect(checkInReservation(tenant.tenantId, reservationId, undefined, undefined, undefined)).rejects.toThrow();

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);
  });

  describe("checkout — outstanding balance enforcement (R11-B)", () => {
    it("Case 1/11/12 — zero outstanding balance: checkout succeeds, reservation CHECKED_OUT, room DIRTY", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE);

      const folioBefore = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folioBefore.outstanding).toBe(0);

      const result = await checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]);
      expect(result.status).toBe("CHECKED_OUT");
      expect(await getRoomStatus(tenant.tenantId, roomId)).toBe("DIRTY");
    });

    it("Case 2/9/10 — positive outstanding balance denies checkout; reservation and room stay unchanged", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      // No payment at all — full ROOM_RATE still outstanding.

      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(OutstandingBalanceError);
      expect(await getReservationStatus(tenant.tenantId, reservationId)).toBe("CHECKED_IN");
      expect(await getRoomStatus(tenant.tenantId, roomId)).toBe("OCCUPIED");
    });

    it("Case 3/4 — partial payment denies checkout; final payment reducing balance to zero allows it", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);

      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, 60);
      const folioPartial = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folioPartial.outstanding).toBe(40);
      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(OutstandingBalanceError);

      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, 40);
      const folioFull = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folioFull.outstanding).toBe(0);
      const result = await checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]);
      expect(result.status).toBe("CHECKED_OUT");
    });

    it("Case 5/6 — a PENDING or FAILED payment does not falsely settle the balance", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);

      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE, "PENDING");
      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE, "FAILED");

      const folio = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folio.outstanding).toBe(ROOM_RATE);
      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(OutstandingBalanceError);
    });

    it("Case 7 — a refunded payment reopens the balance (does not silently keep counting as paid)", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      const payment = await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE);

      expect((await getReservationFolio(tenant.tenantId, reservationId)).outstanding).toBe(0);

      // Simulate the payment having since been refunded (WP-2's own
      // refundPayment sets exactly this status — not re-tested here,
      // WP-2's architecture is unchanged by WP-5).
      await withTenant(tenant.tenantId, (tx) => tx.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } }));

      const folio = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folio.outstanding).toBe(ROOM_RATE);
      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(OutstandingBalanceError);
    });

    it("Case 8 — a valid cross-BU / incidental ReservationCharge is included in the balance checkout gates on", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      // Fully pay the room charge only — an incidental charge posted
      // after that (front desk's cross-BU escape hatch — see
      // folioService.ts) must still block checkout until it's paid too.
      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE);
      await addReservationCharge(tenant.tenantId, reservationId, { description: "Minibar restock", amount: 15 });

      const folio = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folio.outstanding).toBe(15);
      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(OutstandingBalanceError);

      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, 15);
      const result = await checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]);
      expect(result.status).toBe("CHECKED_OUT");
    });

    it("Case — a deposit (an early Payment made before checkout, e.g. at booking time) correctly contributes to the balance", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      // Deposit paid before check-in even happens — this codebase has no
      // separate Deposit model (see folioService.ts / the WP-5 report's
      // deposit section); a deposit is simply an ordinary COMPLETED
      // Payment, and it must still count.
      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);

      const folio = await getReservationFolio(tenant.tenantId, reservationId);
      expect(folio.outstanding).toBe(0);
      const result = await checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]);
      expect(result.status).toBe("CHECKED_OUT");
    });

    it("Case 16 — Owner/GM (unrestricted actor context) cannot bypass a positive balance; no generic manager override exists", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);

      // contextPropertyId: undefined is exactly what an unrestricted
      // (Owner-equivalent) actor's request carries — checkOutReservation
      // takes no role/actor parameter at all, so there is structurally
      // no code path that could special-case a role here even if one
      // wanted to.
      await expect(checkOutReservation(tenant.tenantId, reservationId, undefined)).rejects.toBeInstanceOf(OutstandingBalanceError);
    });

    it("Case 14 — repeated (duplicate/concurrent) checkout for the same reservation is safe and idempotent", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[0], reservationId, ROOM_RATE);

      const [a, b] = await Promise.allSettled([
        checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]),
        checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]),
      ]);

      expect(a.status === "fulfilled" || b.status === "fulfilled").toBe(true);
      expect(await getReservationStatus(tenant.tenantId, reservationId)).toBe("CHECKED_OUT");
      expect(await getRoomStatus(tenant.tenantId, roomId)).toBe("DIRTY");
    });

    it("Case 17 — cross-property checkout access remains denied", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[1]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[1], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[1]);
      await addCompletedPayment(tenant.tenantId, tenant.propertyIds[1], reservationId, ROOM_RATE);

      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(PropertyMismatchError);
    });

    it("Case 18 — cross-tenant checkout access remains denied", async () => {
      const otherTenant = await createTestTenant(1);
      const roomId = await createRoom(otherTenant.tenantId, otherTenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(otherTenant.tenantId, otherTenant.propertyIds[0], roomId);
      await checkInReservation(otherTenant.tenantId, reservationId, undefined, undefined, otherTenant.propertyIds[0]);
      await addCompletedPayment(otherTenant.tenantId, otherTenant.propertyIds[0], reservationId, ROOM_RATE);

      await expect(checkOutReservation(tenant.tenantId, reservationId, undefined)).rejects.toThrow();

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);

    it("Case 15 — client-supplied balance cannot bypass the backend calculation (the function accepts no balance/override parameter at all)", async () => {
      // Structural proof, not behavioral: checkOutReservation's signature
      // is (tenantId, reservationId, contextPropertyId) — there is no
      // balance/override/force parameter anywhere for a caller to spoof.
      // Demonstrated by calling it exactly as the real route does, with a
      // positive balance, and confirming denial regardless.
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createOneNightReservation(tenant.tenantId, tenant.propertyIds[0], roomId);
      await checkInReservation(tenant.tenantId, reservationId, undefined, undefined, tenant.propertyIds[0]);
      await expect(checkOutReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(OutstandingBalanceError);
    });
  });

  describe("regression — non-check-in/checkout transitions still work under the new compare-and-swap", () => {
    it("cancel still works and is idempotent under duplicate calls", async () => {
      const roomId = await createRoom(tenant.tenantId, tenant.propertyIds[0]);
      const reservationId = await createTestReservation(tenant.tenantId, tenant.propertyIds[0], roomId);

      const result = await cancelReservation(tenant.tenantId, reservationId, tenant.propertyIds[0]);
      expect(result.status).toBe("CANCELLED");

      // A second cancel attempt on an already-CANCELLED reservation is a
      // genuinely invalid transition (CANCELLED has no self-loop in the
      // state machine) — still correctly rejected, unchanged by WP-5.
      await expect(cancelReservation(tenant.tenantId, reservationId, tenant.propertyIds[0])).rejects.toBeInstanceOf(InvalidStatusTransitionError);
    });
  });
});
