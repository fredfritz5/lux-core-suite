import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import {
  beginCheckIn,
  cancelReservation,
  createReservation,
  findAvailableRoomIds,
  InvalidStayDatesError,
  restoreReservation,
  RoomNotAvailableError,
  UnitNotAvailableError,
  UnitNotSellableError,
} from "../../modules/reservations/reservationService.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { getReservationFolio } from "../../modules/reservations/folioService.js";
import { createHold } from "../../modules/accommodation/holdService.js";
import { createBlock } from "../../modules/accommodation/blockService.js";
import { getUnitAvailability } from "../../modules/accommodation/availabilityService.js";
import { UnitUnavailableForCommitmentError } from "../../modules/accommodation/occupancy.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { createRoom, createRoomType, dateOnly, isoDate, login, ownerConnection, startHarness, uniq, type Actor, type Harness } from "./p2Harness.js";

// P2 Package 1, Commit 2 — A3a unified occupancy ledger, INV-03, INV-04.
// Real Postgres (disposable test DB), real RLS, real triggers and the real
// exclusion constraint. Concurrency is exercised with genuinely parallel
// transactions on separate pooled connections, not mocks.

describe("P2 Package 1 — unified occupancy ledger, INV-03, INV-04 (real Postgres)", { timeout: 90_000 }, () => {
  let h: Harness;
  let A: TestTenant;
  let B: TestTenant;
  let P1: string;
  let P2: string;
  let ownerA: Actor;
  let gmP1: Actor;
  let fdP1: Actor;
  let hkP1: Actor;
  let ownerB: Actor;
  let migrator: PrismaClient;
  let typeP1: string;
  let typeP2: string;

  beforeAll(async () => {
    A = await createTestTenant(2);
    B = await createTestTenant(1);
    [P1, P2] = A.propertyIds;
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await installUnit(B.tenantId, "accommodation");
    ownerA = await login(A.tenantId, "OWNER", { propertyId: null });
    gmP1 = await login(A.tenantId, "GM", { propertyId: P1 });
    fdP1 = await login(A.tenantId, "FRONT_DESK", { propertyId: P1 });
    hkP1 = await login(A.tenantId, "HOUSEKEEPING", { propertyId: P1 });
    ownerB = await login(B.tenantId, "OWNER", { propertyId: null });
    typeP1 = await createRoomType(A.tenantId, P1);
    typeP2 = await createRoomType(A.tenantId, P2);
    migrator = await ownerConnection();
    h = await startHarness();
  }, 120_000);

  afterAll(async () => {
    await h?.close();
    await migrator?.$disconnect();
    for (const t of [A, B]) if (t) await destroyTestTenant(t.tenantId);
  }, 120_000);

  const unit = (extra: Record<string, unknown> = {}) => createRoom(A.tenantId, P1, typeP1, extra);
  const guest = () => ({ name: uniq("Guest"), email: `${uniq("g")}@example.test` });
  const book = (roomId: string, start: number, nights: number, source: "DIRECT" | "EXTERNAL_CHANNEL" = "DIRECT") =>
    createReservation({ tenantId: A.tenantId, propertyId: P1, roomId, guest: guest(), checkIn: dateOnly(start), checkOut: dateOnly(start + nights), source });
  const hold = (roomId: string, start: number, nights: number, extra: Partial<Parameters<typeof createHold>[0]> = {}) =>
    createHold({ tenantId: A.tenantId, propertyId: P1, roomId, startDate: dateOnly(start), endDate: dateOnly(start + nights), source: "STAFF_QUOTE", ...extra });
  const block = (roomId: string, start: number, nights: number | null, kind: "MAINTENANCE" | "OWNER_USE" = "MAINTENANCE") =>
    createBlock({ tenantId: A.tenantId, propertyId: P1, roomId, kind, startDate: dateOnly(start), endDate: nights === null ? null : dateOnly(start + nights), reason: "planned works" });
  const ledger = (where: Prisma.UnitOccupancyWhereInput) => withTenant(A.tenantId, (tx) => tx.unitOccupancy.findMany({ where, orderBy: { roomId: "asc" } }));
  const consistency = () => withTenant(A.tenantId, (tx) => tx.$queryRaw<{ problem: string }[]>`SELECT * FROM hc_occupancy_consistency_report()`);
  const tenancyFixture = (roomId: string, start: number, end: number | null) =>
    withTenant(A.tenantId, (tx) =>
      tx.unitOccupancy.create({
        data: { tenantId: A.tenantId, propertyId: P1, roomId, startDate: dateOnly(start), endDate: end === null ? null : dateOnly(end), kind: "TENANCY", operatingModel: "RESIDENTIAL_RENTAL", sourceType: "RESIDENTIAL_TENANCY", sourceId: uniq("tenancy") },
      }),
    );

  // ================================================================ ledger
  describe("ledger maintenance (reservations → stay segment → ledger, transactionally)", () => {
    it("a new reservation creates exactly one segment and one blocking ledger row in the same transaction", async () => {
      const room = await unit();
      const r = await book(room, 5, 3);
      const segments = await withTenant(A.tenantId, (tx) => tx.reservationStaySegment.findMany({ where: { reservationId: r.id } }));
      expect(segments).toHaveLength(1);
      expect(segments[0]).toMatchObject({ roomId: room, sequence: 1, reason: "BOOKED", propertyId: P1 });
      expect(isoOf(segments[0].startDate)).toBe(isoDate(5));
      expect(isoOf(segments[0].endDate)).toBe(isoDate(8));
      const rows = await ledger({ sourceId: segments[0].id });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "RESERVATION_STAY", blocking: true, roomId: room, componentOf: null });
    });

    it("cancellation releases, restore re-blocks, CHECKING_IN keeps blocking; consistency report stays empty", async () => {
      const room = await unit();
      const r = await book(room, 20, 2);
      await beginCheckIn(A.tenantId, r.id, P1);
      expect((await ledger({ roomId: room }))[0].blocking).toBe(true);
      // fresh one for cancel/restore
      const room2 = await unit();
      const r2 = await book(room2, 20, 2);
      await cancelReservation(A.tenantId, r2.id, P1);
      const released = (await ledger({ roomId: room2 }))[0];
      expect(released.blocking).toBe(false);
      expect(released.releasedAt).not.toBeNull();
      await restoreReservation(A.tenantId, r2.id, P1);
      expect((await ledger({ roomId: room2 }))[0].blocking).toBe(true);
      expect(await consistency()).toEqual([]);
    });

    it("restoring a cancelled stay is refused (409-class) when a block was placed on its dates meanwhile", async () => {
      const room = await unit();
      const r = await book(room, 30, 2);
      await cancelReservation(A.tenantId, r.id, P1);
      await block(room, 30, 1);
      await expect(restoreReservation(A.tenantId, r.id, P1)).rejects.toBeInstanceOf(RoomNotAvailableError);
      expect((await withTenant(A.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: r.id } }))).status).toBe("CANCELLED");
    });

    it("the existing no_overlapping_reservations constraint is still present (second independent guard)", async () => {
      const [row] = await migrator.$queryRawUnsafe<{ n: bigint }[]>(
        "SELECT count(*) AS n FROM pg_constraint WHERE conname = 'no_overlapping_reservations' AND contype = 'x'",
      );
      expect(Number(row.n)).toBe(1);
      const [ledgerConstraint] = await migrator.$queryRawUnsafe<{ n: bigint }[]>(
        "SELECT count(*) AS n FROM pg_constraint WHERE conname = 'unit_occupancy_no_overlap' AND contype = 'x'",
      );
      expect(Number(ledgerConstraint.n)).toBe(1);
    });
  });

  // ================================================================ kinds
  describe("every commitment kind conflicts with every other; same-day turnover is allowed", () => {
    it("reservation vs hold, hold vs reservation", async () => {
      const room = await unit();
      await hold(room, 40, 2);
      const err = await book(room, 41, 2).catch((e) => e);
      expect(err).toBeInstanceOf(UnitNotAvailableError);
      expect(err.conflicts.map((c: { kind: string }) => c.kind)).toEqual(["HOLD"]);
      const room2 = await unit();
      await book(room2, 40, 2);
      await expect(hold(room2, 41, 1)).rejects.toBeInstanceOf(UnitUnavailableForCommitmentError);
    });

    it("reservation vs block (scenario 7) and block vs reservation (a block never displaces a stay)", async () => {
      const room = await unit();
      await block(room, 50, 3);
      const err = await book(room, 52, 2).catch((e) => e);
      expect(err).toBeInstanceOf(UnitNotAvailableError);
      expect(err.conflicts[0].kind).toBe("MAINTENANCE_BLOCK");
      const room2 = await unit();
      const r = await book(room2, 50, 2);
      const blockErr = await block(room2, 49, 5).catch((e) => e);
      expect(blockErr).toBeInstanceOf(UnitUnavailableForCommitmentError);
      expect(blockErr.conflicts[0].kind).toBe("RESERVATION_STAY");
      expect((await withTenant(A.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: r.id } }))).status).toBe("CONFIRMED");
    });

    it("hold vs block, hold vs hold, block vs block, owner block, open-ended block", async () => {
      const room = await unit();
      await block(room, 60, null, "OWNER_USE"); // open-ended from day 60
      await expect(hold(room, 100, 2)).rejects.toBeInstanceOf(UnitUnavailableForCommitmentError);
      await expect(block(room, 70, 1)).rejects.toBeInstanceOf(UnitUnavailableForCommitmentError);
      const room2 = await unit();
      await hold(room2, 60, 2);
      await expect(hold(room2, 61, 2)).rejects.toBeInstanceOf(UnitUnavailableForCommitmentError);
      await expect(block(room2, 60, 1)).rejects.toBeInstanceOf(UnitUnavailableForCommitmentError);
    });

    it("tenancy commitments (fixture until A5) block stays, holds and blocks — including open-ended ones", async () => {
      const room = await unit();
      await tenancyFixture(room, 80, null);
      const err = await book(room, 200, 3).catch((e) => e);
      expect(err).toBeInstanceOf(UnitNotAvailableError);
      expect(err.conflicts[0].kind).toBe("TENANCY");
      await expect(hold(room, 90, 1)).rejects.toBeInstanceOf(UnitUnavailableForCommitmentError);
      // a stay ending exactly when the tenancy starts is fine
      await expect(book(room, 77, 3)).resolves.toBeDefined();
      // and a second tenancy overlapping the first is refused by the database
      await expect(tenancyFixture(room, 300, 400)).rejects.toThrow(/unit_occupancy_no_overlap|23P01/);
    });

    it("same-day turnover: back-to-back stay, hold and block on one unit all succeed", async () => {
      const room = await unit();
      await book(room, 110, 2); // [110,112)
      await book(room, 112, 2); // [112,114)
      await hold(room, 114, 1); // [114,115)
      await block(room, 115, 1); // [115,116)
      await expect(book(room, 116, 1)).resolves.toBeDefined();
      expect((await ledger({ roomId: room, blocking: true })).length).toBe(5);
    });

    it("non-overlapping bookings on different units/dates never interfere", async () => {
      const rooms = await Promise.all([unit(), unit(), unit()]);
      // Different units in parallel: all commit. (The same unit twice in
      // parallel is serialised by the pre-existing Redis room mutex, whose
      // loser gets RoomLockError — unchanged behaviour, covered below.)
      const results = await Promise.allSettled(rooms.map((r, i) => book(r, 120 + i, 1)));
      expect(results.map((r) => (r.status === "rejected" ? String(r.reason) : "ok"))).toEqual(["ok", "ok", "ok"]);
      for (const [i, r] of rooms.entries()) await expect(book(r, 130 + i, 1)).resolves.toBeDefined();
    });
  });

  // ================================================================ holds
  describe("holds: expiry, release, conversion", () => {
    it("scenario 9: an expired hold whose row is still blocking does not stop a valid booking; the hold becomes EXPIRED in that transaction", async () => {
      const room = await unit();
      const h1 = await withTenant(A.tenantId, (tx) =>
        tx.inventoryHold.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: room, startDate: dateOnly(140), endDate: dateOnly(142), source: "STAFF_QUOTE", expiresAt: new Date(Date.now() + 1500) } }),
      );
      await new Promise((r) => setTimeout(r, 2200));
      // The cleanup job has NOT run: the ledger row still says blocking.
      expect((await ledger({ sourceId: h1.id }))[0].blocking).toBe(true);
      // Availability already reports the truth...
      const [avail] = await getUnitAvailability({ tenantId: A.tenantId, roomIds: [room], from: dateOnly(140), to: dateOnly(142) });
      expect(avail.available).toBe(true);
      // ...and the booking succeeds: the writer released the expired hold first.
      await expect(book(room, 140, 2)).resolves.toBeDefined();
      const after = await withTenant(A.tenantId, (tx) => tx.inventoryHold.findUniqueOrThrow({ where: { id: h1.id } }));
      expect(after.status).toBe("EXPIRED");
      expect((await ledger({ sourceId: h1.id }))[0].blocking).toBe(false);
    });

    it("HTTP: place → convert into a reservation atomically; release; converted holds cannot be released", async () => {
      const room = await unit();
      const created = await h.call(fdP1, "POST", "/holds", { roomId: room, startDate: isoDate(150), endDate: isoDate(153), ttlMinutes: 20 });
      expect(created.status).toBe(201);
      const holdRow = await created.json();
      expect((await h.call(fdP1, "POST", "/holds", { roomId: room, startDate: isoDate(151), endDate: isoDate(152) })).status).toBe(409);
      const converted = await h.call(fdP1, "POST", `/holds/${holdRow.id}/convert`, { guest: guest() });
      expect(converted.status).toBe(201);
      const body = await converted.json();
      expect(body.hold.status).toBe("CONVERTED");
      expect(body.reservation.status).toBe("CONFIRMED");
      expect(body.reservation.guest.passwordHash).toBeUndefined();
      expect((await ledger({ sourceId: holdRow.id }))[0].blocking).toBe(false);
      expect((await h.call(fdP1, "DELETE", `/holds/${holdRow.id}`)).status).toBe(409);

      const second = await (await h.call(fdP1, "POST", "/holds", { roomId: room, startDate: isoDate(160), endDate: isoDate(161) })).json();
      expect((await h.call(fdP1, "DELETE", `/holds/${second.id}`)).status).toBe(200);
      await expect(book(room, 160, 1)).resolves.toBeDefined();
      const audit = await withTenant(A.tenantId, (tx) => tx.auditLog.findMany({ where: { resourceId: { in: [holdRow.id, second.id] } } }));
      expect(audit.map((a) => a.action).sort()).toEqual(["inventory_hold.converted", "inventory_hold.created", "inventory_hold.created", "inventory_hold.released"]);
      // Housekeeping cannot place holds.
      expect((await h.call(hkP1, "POST", "/holds", { roomId: room, startDate: isoDate(170), endDate: isoDate(171) })).status).toBe(403);
    });

    it("HTTP: a block over a confirmed stay is refused with the conflict listed; release frees the unit", async () => {
      const room = await unit();
      await book(room, 180, 2);
      const refused = await h.call(gmP1, "POST", "/inventory-blocks", { roomId: room, kind: "MAINTENANCE", startDate: isoDate(179), endDate: isoDate(185), reason: "repaint" });
      expect(refused.status).toBe(409);
      expect((await refused.json()).conflicts[0].kind).toBe("RESERVATION_STAY");
      const ok = await (await h.call(gmP1, "POST", "/inventory-blocks", { roomId: room, kind: "MAINTENANCE", startDate: isoDate(182), reason: "repaint" })).json();
      expect(ok.endDate).toBeNull();
      expect((await h.call(fdP1, "POST", "/inventory-blocks", { roomId: room, kind: "MAINTENANCE", startDate: isoDate(190), endDate: isoDate(191), reason: "x" })).status).toBe(403);
      const released = await h.call(gmP1, "POST", `/inventory-blocks/${ok.id}/release`);
      expect((await released.json()).status).toBe("COMPLETED");
      await expect(book(room, 200, 2)).resolves.toBeDefined();
    });
  });

  // ================================================================ concurrency
  describe("concurrency (real parallel transactions)", () => {
    it("scenario 10: two simultaneous bookings of one unit and range — exactly one wins, the other gets a clear conflict (no 500)", async () => {
      const room = await unit();
      const results = await Promise.allSettled([book(room, 210, 3), book(room, 211, 3)]);
      const ok = results.filter((r) => r.status === "fulfilled");
      const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(ok).toHaveLength(1);
      expect(failed).toHaveLength(1);
      expect(failed[0].reason instanceof RoomNotAvailableError || failed[0].reason instanceof RoomLockError).toBe(true);
    });

    it("ten parallel holds on one unit (no Redis mutex involved) — exactly one succeeds, nine are refused by the database", async () => {
      const room = await unit();
      const results = await Promise.allSettled(Array.from({ length: 10 }, () => hold(room, 220, 2)));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const reasons = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason);
      expect(reasons).toHaveLength(9);
      expect(reasons.every((e) => e instanceof UnitUnavailableForCommitmentError)).toBe(true);
    });

    // Bypasses every application lock: two raw transactions write directly.
    // The first holds its uncommitted row while the second tries; the second
    // must wait and then be refused by the exclusion constraint.
    async function rawRace(first: (tx: Prisma.TransactionClient) => Promise<unknown>, second: (tx: Prisma.TransactionClient) => Promise<unknown>) {
      const run = (fn: (tx: Prisma.TransactionClient) => Promise<unknown>, pauseMs: number, startDelay: number) =>
        new Promise((r) => setTimeout(r, startDelay)).then(() =>
          prisma.$transaction(
            async (tx) => {
              await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${A.tenantId}, true)`;
              await fn(tx);
              if (pauseMs) await tx.$executeRawUnsafe(`SELECT pg_sleep(${pauseMs / 1000})`);
            },
            { timeout: 20_000 },
          ),
        );
      return Promise.allSettled([run(first, 1500, 0), run(second, 0, 300)]);
    }

    it("raw reservation vs raw block in parallel: the later one waits, then fails with 23P01", async () => {
      const room = await unit();
      const g = await withTenant(A.tenantId, (tx) => tx.guest.create({ data: { tenantId: A.tenantId, name: "Raw", email: `${uniq("r")}@example.test` } }));
      const [a, b] = await rawRace(
        (tx) => tx.reservation.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: room, guestId: g.id, checkIn: dateOnly(230), checkOut: dateOnly(233), bookedRoomRate: 100 } }),
        (tx) => tx.inventoryBlock.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: room, kind: "MAINTENANCE", startDate: dateOnly(232), endDate: dateOnly(240), reason: "race" } }),
      );
      expect(a.status).toBe("fulfilled");
      expect(b.status).toBe("rejected");
      expect(String((b as PromiseRejectedResult).reason)).toMatch(/23P01|unit_occupancy_no_overlap/);
    });

    it("raw parent-whole vs component booking in parallel: exactly one commits", async () => {
      const parent = await unit({ unitKind: "APARTMENT" });
      const child = await unit({ parentUnitId: parent });
      const [a, b] = await rawRace(
        (tx) => tx.inventoryHold.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: parent, startDate: dateOnly(240), endDate: dateOnly(242), source: "STAFF_QUOTE", expiresAt: new Date(Date.now() + 600_000) } }),
        (tx) => tx.inventoryBlock.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: child, kind: "MAINTENANCE", startDate: dateOnly(241), endDate: dateOnly(243), reason: "race" } }),
      );
      expect(a.status).toBe("fulfilled");
      expect(b.status).toBe("rejected");
    });
  });

  // ================================================================ composite
  describe("composite units (scenario 6)", () => {
    it("components book independently; the whole cannot be booked while a part is; a part cannot be booked while the whole is", async () => {
      const parent = await unit({ unitKind: "APARTMENT" });
      const c25 = await unit({ unitKind: "APARTMENT", parentUnitId: parent });
      const c26 = await unit({ unitKind: "APARTMENT", parentUnitId: parent });
      // Independent component bookings on the same dates do NOT conflict.
      const r25 = await book(c25, 250, 2);
      const r26 = await book(c26, 250, 2);
      const err = await book(parent, 251, 1).catch((e) => e);
      expect(err).toBeInstanceOf(UnitNotAvailableError);
      expect(err.conflicts.every((c: { viaComponent: boolean }) => c.viaComponent)).toBe(true);
      const [pAvail] = await getUnitAvailability({ tenantId: A.tenantId, roomIds: [parent], from: dateOnly(250), to: dateOnly(252) });
      expect(pAvail.available).toBe(false);

      await cancelReservation(A.tenantId, r25.id, P1);
      await cancelReservation(A.tenantId, r26.id, P1);
      const whole = await book(parent, 250, 2);
      // whole booking expanded onto both components
      const rows = await ledger({ sourceId: (await withTenant(A.tenantId, (tx) => tx.reservationStaySegment.findFirstOrThrow({ where: { reservationId: whole.id } }))).id });
      expect(rows.map((r) => r.roomId).sort()).toEqual([c25, c26, parent].sort());
      expect(rows.filter((r) => r.componentOf === parent)).toHaveLength(2);
      await expect(book(c26, 251, 3)).rejects.toBeInstanceOf(UnitNotAvailableError);
      // other dates for a component remain bookable
      await expect(book(c26, 252, 1)).resolves.toBeDefined();
    });

    it("attaching a component that is already committed on the whole unit's dates is refused; new components inherit commitments", async () => {
      const parent = await unit();
      await block(parent, 260, 5);
      const loose = await unit();
      await book(loose, 262, 1);
      await expect(withTenant(A.tenantId, (tx) => tx.room.update({ where: { id: loose }, data: { parentUnitId: parent } }))).rejects.toThrow(/23P01|unit_occupancy_no_overlap/);
      const fresh = await unit({ parentUnitId: parent });
      await expect(book(fresh, 261, 1)).rejects.toBeInstanceOf(UnitNotAvailableError);
      // detaching withdraws the inherited rows again
      await withTenant(A.tenantId, (tx) => tx.room.update({ where: { id: fresh }, data: { parentUnitId: null } }));
      await expect(book(fresh, 261, 1)).resolves.toBeDefined();
    });

    it("a non-sellable dorm parent cannot be booked; its beds can", async () => {
      const dorm = await unit({ unitKind: "DORM_ROOM", isSellable: false });
      const bed = await unit({ unitKind: "BED", parentUnitId: dorm });
      await expect(book(dorm, 270, 1)).rejects.toBeInstanceOf(UnitNotSellableError);
      await expect(book(bed, 270, 1)).resolves.toBeDefined();
    });
  });

  // ================================================================ INV-03
  describe("INV-03 — invalid date ranges are rejected on every booking path", () => {
    it("service (staff/public/OTA writer): zero-night and inverted ranges", async () => {
      const room = await unit();
      await expect(book(room, 300, 0)).rejects.toBeInstanceOf(InvalidStayDatesError);
      await expect(book(room, 300, -2)).rejects.toBeInstanceOf(InvalidStayDatesError);
      await expect(book(room, 300, 0, "EXTERNAL_CHANNEL")).rejects.toBeInstanceOf(InvalidStayDatesError);
      expect(await withTenant(A.tenantId, (tx) => tx.reservation.count({ where: { roomId: room } }))).toBe(0);
    });

    it("HTTP staff and public endpoints answer 400, never 500", async () => {
      const room = await unit();
      const staff = await h.call(fdP1, "POST", "/reservations", { propertyId: P1, roomId: room, guest: guest(), checkIn: isoDate(310), checkOut: isoDate(310) });
      expect(staff.status).toBe(400);
      expect((await staff.json()).code).toBe("INVALID_DATE_RANGE");
      const pub = await h.call(null, "POST", "/public/reservations", { propertyId: P1, roomTypeId: typeP1, guest: guest(), checkIn: isoDate(311), checkOut: isoDate(309) }, { "x-tenant-id": A.tenantId });
      expect(pub.status).toBe(400);
      const avail = await h.call(null, "GET", `/public/availability?roomTypeId=${typeP1}&checkIn=${isoDate(312)}&checkOut=${isoDate(312)}`, undefined, { "x-tenant-id": A.tenantId });
      expect(avail.status).toBe(400);
    });

    it("the database CHECK rejects a zero-night reservation even when the service is bypassed", async () => {
      const room = await unit();
      const g = await withTenant(A.tenantId, (tx) => tx.guest.create({ data: { tenantId: A.tenantId, name: "Z", email: `${uniq("z")}@example.test` } }));
      await expect(
        withTenant(A.tenantId, (tx) => tx.reservation.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: room, guestId: g.id, checkIn: dateOnly(320), checkOut: dateOnly(320) } })),
      ).rejects.toThrow(/reservations_stay_dates_valid/);
    });
  });

  // ================================================================ INV-04
  describe("INV-04 — availability agrees with the booking constraint", () => {
    it("scenarios 14/15: CHECKING_IN blocks; OUT_OF_ORDER and OUT_OF_SERVICE are excluded; blocks and active holds are excluded", async () => {
      const type = await createRoomType(A.tenantId, P1);
      const mk = () => createRoom(A.tenantId, P1, type);
      const [checking, ooo, oos, blocked, held, free] = await Promise.all([mk(), mk(), mk(), mk(), mk(), mk()]);
      const r = await book(checking, 0, 2); // arrives today
      await beginCheckIn(A.tenantId, r.id, P1);
      await withTenant(A.tenantId, (tx) => tx.room.update({ where: { id: ooo }, data: { status: "OUT_OF_ORDER" } }));
      await withTenant(A.tenantId, (tx) => tx.room.update({ where: { id: oos }, data: { status: "OUT_OF_SERVICE" } }));
      await block(blocked, 0, 3);
      await hold(held, 1, 1);

      const ids = await findAvailableRoomIds(A.tenantId, type, dateOnly(0), dateOnly(2));
      expect(ids).toEqual([free]);

      const res = await h.call(hkP1, "GET", `/accommodation/availability?from=${isoDate(0)}&to=${isoDate(2)}&roomTypeId=${type}`);
      expect(res.status).toBe(200);
      const body = await res.json();
      const byId = new Map(body.units.map((u: { roomId: string }) => [u.roomId, u]));
      expect((byId.get(checking) as { reasons: string[] }).reasons).toContain("COMMITTED");
      expect((byId.get(ooo) as { reasons: string[] }).reasons).toContain("OUT_OF_ORDER");
      expect((byId.get(oos) as { reasons: string[] }).reasons).toContain("OUT_OF_SERVICE");
      expect((byId.get(free) as { available: boolean }).available).toBe(true);
      // guest-free: housekeeping sees kinds and dates only
      expect(JSON.stringify(body)).not.toMatch(/Guest-|example\.test/);

      // public flow: the one available unit is shown and the booking lands on it
      const pubAvail = await (await h.call(null, "GET", `/public/availability?roomTypeId=${type}&checkIn=${isoDate(0)}&checkOut=${isoDate(2)}`, undefined, { "x-tenant-id": A.tenantId })).json();
      expect(pubAvail.roomsAvailable).toBe(1);
      const pub = await h.call(null, "POST", "/public/reservations", { propertyId: P1, roomTypeId: type, guest: guest(), checkIn: isoDate(0), checkOut: isoDate(2) }, { "x-tenant-id": A.tenantId });
      expect(pub.status).toBe(201);
      expect((await pub.json()).roomId).toBe(free);
      const again = await h.call(null, "POST", "/public/reservations", { propertyId: P1, roomTypeId: type, guest: guest(), checkIn: isoDate(0), checkOut: isoDate(2) }, { "x-tenant-id": A.tenantId });
      expect(again.status).toBe(409);
    });

    it("availability honours model eligibility (residential-only unit is not sold on the public site)", async () => {
      await h.call(ownerA, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE", "RESIDENTIAL_RENTAL"] }, { "x-property-id": P1 });
      const type = await createRoomType(A.tenantId, P1);
      const residential = await createRoom(A.tenantId, P1, type);
      const hotel = await createRoom(A.tenantId, P1, type);
      expect((await h.call(gmP1, "PUT", `/rooms/${residential}/eligibility`, { models: ["RESIDENTIAL_RENTAL"] })).status).toBe(200);
      expect(await findAvailableRoomIds(A.tenantId, type, dateOnly(340), dateOnly(341))).toEqual([hotel]);
      const res = await (await h.call(gmP1, "GET", `/accommodation/availability?from=${isoDate(340)}&to=${isoDate(341)}&roomTypeId=${type}&model=RESIDENTIAL_RENTAL`)).json();
      expect(res.units.find((u: { roomId: string }) => u.roomId === residential).available).toBe(true);
      expect(res.units.find((u: { roomId: string }) => u.roomId === hotel).reasons).toContain("NOT_ELIGIBLE");
    });

    it("model deactivation now reads the ledger: a future hold sold under a model blocks disabling that model", async () => {
      await h.call(ownerA, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE", "SHORT_STAY_RENTAL", "RESIDENTIAL_RENTAL"] }, { "x-property-id": P1 });
      const room = await unit();
      await h.call(gmP1, "PUT", `/rooms/${room}/eligibility`, { models: ["SHORT_STAY_RENTAL"] });
      await hold(room, 350, 2, { operatingModel: "SHORT_STAY_RENTAL", ttlMinutes: 60 });
      const refused = await h.call(ownerA, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE", "RESIDENTIAL_RENTAL"] }, { "x-property-id": P1 });
      expect(refused.status).toBe(409);
      expect((await refused.json()).commitments[0].kind).toBe("HOLD");
    });
  });

  // ================================================================ isolation
  describe("tenant and property isolation", () => {
    it("ledger, holds and blocks are invisible across tenants; cross-branch and cross-tenant writes are 404/403", async () => {
      const room = await unit();
      await book(room, 360, 1);
      const leaked = await withTenant(B.tenantId, (tx) => tx.unitOccupancy.findMany({ where: { roomId: room } }));
      expect(leaked).toHaveLength(0);
      expect((await h.call(ownerB, "POST", "/holds", { roomId: room, startDate: isoDate(370), endDate: isoDate(371) }, { "x-property-id": B.propertyIds[0] })).status).toBe(404);
      const p2Room = await createRoom(A.tenantId, P2, typeP2);
      expect((await h.call(gmP1, "POST", "/holds", { roomId: p2Room, startDate: isoDate(370), endDate: isoDate(371) })).status).toBe(404);
      expect((await h.call(gmP1, "POST", "/inventory-blocks", { roomId: p2Room, kind: "MAINTENANCE", startDate: isoDate(370), reason: "x" })).status).toBe(404);
      expect((await h.call(gmP1, "GET", "/holds", undefined, { "x-property-id": P2 })).status).toBe(403);
    });

    it("the database refuses ledger, hold and segment rows whose property does not match their unit", async () => {
      const room = await unit();
      await expect(
        withTenant(A.tenantId, (tx) =>
          tx.unitOccupancy.create({ data: { tenantId: A.tenantId, propertyId: P2, roomId: room, startDate: dateOnly(380), endDate: dateOnly(381), kind: "TENANCY", sourceType: "RESIDENTIAL_TENANCY", sourceId: uniq("t") } }),
        ),
      ).rejects.toThrow(/HC_INV_UNIT_SCOPE/);
      await expect(
        withTenant(A.tenantId, (tx) =>
          tx.inventoryHold.create({ data: { tenantId: A.tenantId, propertyId: P2, roomId: room, startDate: dateOnly(380), endDate: dateOnly(381), source: "DIRECT", expiresAt: new Date(Date.now() + 60_000) } }),
        ),
      ).rejects.toThrow(/HC_INV_UNIT_SCOPE/);
      // Another tenant's session cannot even write a row naming tenant A.
      await expect(
        withTenant(B.tenantId, (tx) =>
          tx.unitOccupancy.create({ data: { tenantId: A.tenantId, propertyId: P1, roomId: room, startDate: dateOnly(380), endDate: dateOnly(381), kind: "TENANCY", sourceType: "RESIDENTIAL_TENANCY", sourceId: uniq("t") } }),
        ),
      ).rejects.toThrow();
    });
  });

  // ================================================================ financial
  describe("financial regression protection (scenario 16)", () => {
    it("the ledger never creates charges or payments; an existing reservation's folio is identical after occupancy operations", async () => {
      const room = await unit();
      const r = await book(room, 400, 3);
      const before = await getReservationFolio(A.tenantId, r.id);
      const payBefore = await withTenant(A.tenantId, (tx) => tx.payment.count());
      const chargesBefore = await withTenant(A.tenantId, (tx) => tx.reservationCharge.count());
      const other = await unit();
      await hold(other, 400, 2);
      await block(other, 410, 2);
      await h.call(gmP1, "PUT", `/rooms/${room}/eligibility`, { models: ["HOTEL_LODGE"] });
      await beginCheckIn(A.tenantId, r.id, P1);
      const after = await getReservationFolio(A.tenantId, r.id);
      expect(after).toEqual(before);
      expect(await withTenant(A.tenantId, (tx) => tx.payment.count())).toBe(payBefore);
      expect(await withTenant(A.tenantId, (tx) => tx.reservationCharge.count())).toBe(chargesBefore);
      const res = await withTenant(A.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: r.id } }));
      expect(Number(res.bookedRoomRate)).toBe(100);
      expect(await consistency()).toEqual([]);
    });
  });
});

function isoOf(d: Date): string {
  return d.toISOString().slice(0, 10);
}
