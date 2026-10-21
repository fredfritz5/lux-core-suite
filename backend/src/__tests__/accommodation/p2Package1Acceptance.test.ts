import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { withTenant } from "../../shared/db/tenantContext.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { getReservationFolio } from "../../modules/reservations/folioService.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { createRoom, createRoomType, dateOnly, isoDate, login, startHarness, uniq, type Actor, type Harness } from "./p2Harness.js";

// P2 Package 1 — the brief's §6.5 acceptance scenarios 1–16, one test each,
// end to end over HTTP through the real Accommodation router chain
// (requireAuth → attachPropertyContext → requireBusinessUnit → permission)
// against the real disposable test database. Commit 1 and Commit 2 suites
// cover the same ground in more depth (DB guards, raw concurrency).

describe("P2 Package 1 — acceptance scenarios 1–16 (HTTP, real Postgres)", { timeout: 90_000 }, () => {
  let h: Harness;
  let T: TestTenant;
  let P1: string;
  let P2: string;
  let owner: Actor;
  let gm: Actor;
  let fd: Actor;
  let hk: Actor;
  let typeP1: string;
  let typeP2: string;

  beforeAll(async () => {
    T = await createTestTenant(2);
    [P1, P2] = T.propertyIds;
    await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P2);
    owner = await login(T.tenantId, "OWNER", { propertyId: null });
    gm = await login(T.tenantId, "GM", { propertyId: P1 });
    fd = await login(T.tenantId, "FRONT_DESK", { propertyId: P1 });
    hk = await login(T.tenantId, "HOUSEKEEPING", { propertyId: P1 });
    typeP1 = await createRoomType(T.tenantId, P1, 150);
    typeP2 = await createRoomType(T.tenantId, P2, 150);
    h = await startHarness();
  }, 120_000);

  afterAll(async () => {
    await h?.close();
    if (T) await destroyTestTenant(T.tenantId);
  }, 120_000);

  const guest = () => ({ name: uniq("Guest"), email: `${uniq("g")}@example.test` });
  const reserve = (actor: Actor, roomId: string, start: number, nights: number) =>
    h.call(actor, "POST", "/reservations", { propertyId: P1, roomId, guest: guest(), checkIn: isoDate(start), checkOut: isoDate(start + nights) });
  const newUnit = async (extra: Record<string, unknown> = {}) =>
    (await (await h.call(gm, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP1, label: uniq("U"), ...extra })).json()).id as string;
  const newBuilding = async (city: string) =>
    (await (await h.call(gm, "POST", "/buildings", { name: `${city} block`, code: uniq("B").slice(-12), city, country: "KE" })).json()).id as string;

  it("1. existing hotel with ordinary rooms and reservations keeps working unchanged", async () => {
    const legacyRoom = await createRoom(T.tenantId, P1, typeP1); // created the pre-package way: no eligibility rows
    const models = await (await h.call(fd, "GET", "/accommodation/models")).json();
    expect(models.effective.active).toEqual(["HOTEL_LODGE"]);
    const r = await reserve(fd, legacyRoom, 3, 2);
    expect(r.status).toBe(201);
    const rooms = await (await h.call(fd, "GET", "/rooms")).json();
    expect(rooms.find((x: { id: string }) => x.id === legacyRoom)).toMatchObject({ unitKind: "ROOM", isSellable: true, eligibleModels: ["HOTEL_LODGE"] });
  });

  it("2. one serviced-apartment building", async () => {
    expect((await h.call(owner, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE", "SHORT_STAY_RENTAL", "SERVICED_APARTMENT", "RESIDENTIAL_RENTAL"] }, { "x-property-id": P1 })).status).toBe(200);
    const b = await newBuilding("Nairobi");
    const res = await h.call(gm, "POST", "/rooms/bulk", { propertyId: P1, roomTypeId: typeP1, labels: [uniq("SA1"), uniq("SA2"), uniq("SA3")], buildingId: b, unitKind: "APARTMENT", furnishing: "FURNISHED", bedrooms: 1, eligibleModels: ["SERVICED_APARTMENT"] });
    expect(res.status).toBe(201);
    const units = await res.json();
    expect(units.every((u: { buildingId: string }) => u.buildingId === b)).toBe(true);
  });

  it("3. multiple buildings within one property", async () => {
    const [a, b] = [await newBuilding("Westlands"), await newBuilding("Westlands")];
    await newUnit({ buildingId: a, unitKind: "APARTMENT" });
    await newUnit({ buildingId: b, unitKind: "APARTMENT" });
    const list = await (await h.call(gm, "GET", "/buildings")).json();
    expect(list.filter((x: { propertyId: string }) => x.propertyId === P1).length).toBeGreaterThanOrEqual(3);
  });

  it("4. apartments in different physical locations under one property (no extra subscription property)", async () => {
    const cities = ["Mombasa", "Kisumu", "Nakuru"];
    for (const c of cities) await newUnit({ buildingId: await newBuilding(c), unitKind: "APARTMENT" });
    const list = await (await h.call(gm, "GET", "/buildings")).json();
    for (const c of cities) expect(list.some((x: { city: string }) => x.city === c)).toBe(true);
    expect(await withTenant(T.tenantId, (tx) => tx.property.count())).toBe(2);
  });

  it("5. a unit eligible for short-stay and residential models", async () => {
    const u = await newUnit({ unitKind: "APARTMENT", furnishing: "FURNISHED" });
    const r = await h.call(gm, "PUT", `/rooms/${u}/eligibility`, { models: ["SHORT_STAY_RENTAL", "RESIDENTIAL_RENTAL"] });
    expect(r.status).toBe(200);
    expect((await r.json()).eligibleModels.sort()).toEqual(["RESIDENTIAL_RENTAL", "SHORT_STAY_RENTAL"]);
    const avail = await (await h.call(gm, "GET", `/accommodation/availability?from=${isoDate(5)}&to=${isoDate(6)}&model=RESIDENTIAL_RENTAL`)).json();
    expect(avail.units.find((x: { roomId: string }) => x.roomId === u).available).toBe(true);
  });

  it("6. two accommodation units combined into one sellable offering", async () => {
    const whole = await newUnit({ unitKind: "APARTMENT" });
    const a = await newUnit({ unitKind: "APARTMENT", parentUnitId: whole });
    const b = await newUnit({ unitKind: "APARTMENT", parentUnitId: whole });
    expect((await reserve(fd, a, 10, 2)).status).toBe(201);
    expect((await reserve(fd, b, 10, 2)).status).toBe(201); // parts are independent
    expect((await reserve(fd, whole, 11, 1)).status).toBe(409); // whole blocked by a part
    expect((await reserve(fd, whole, 12, 2)).status).toBe(201); // whole free after parts leave
    expect((await reserve(fd, a, 13, 1)).status).toBe(409); // part blocked by whole
  });

  it("7. a reservation conflicting with a maintenance block", async () => {
    const u = await newUnit();
    expect((await h.call(gm, "POST", "/inventory-blocks", { roomId: u, kind: "MAINTENANCE", startDate: isoDate(20), endDate: isoDate(25), reason: "plumbing" })).status).toBe(201);
    const r = await reserve(fd, u, 22, 2);
    expect(r.status).toBe(409);
    expect((await r.json()).conflicts[0].kind).toBe("MAINTENANCE_BLOCK");
  });

  it("8. a reservation conflicting with an active hold", async () => {
    const u = await newUnit();
    expect((await h.call(fd, "POST", "/holds", { roomId: u, startDate: isoDate(30), endDate: isoDate(32), ttlMinutes: 30 })).status).toBe(201);
    const r = await reserve(fd, u, 31, 2);
    expect(r.status).toBe(409);
    expect((await r.json()).conflicts[0].kind).toBe("HOLD");
  });

  it("9. an expired hold followed by a successful reservation", async () => {
    const u = await newUnit();
    const held = await withTenant(T.tenantId, (tx) =>
      tx.inventoryHold.create({ data: { tenantId: T.tenantId, propertyId: P1, roomId: u, startDate: dateOnly(40), endDate: dateOnly(42), source: "STAFF_QUOTE", expiresAt: new Date(Date.now() + 1200) } }),
    );
    await new Promise((r) => setTimeout(r, 1800));
    expect((await reserve(fd, u, 40, 2)).status).toBe(201);
    expect((await withTenant(T.tenantId, (tx) => tx.inventoryHold.findUniqueOrThrow({ where: { id: held.id } }))).status).toBe("EXPIRED");
  });

  it("10. two simultaneous booking attempts for one unit and date range", async () => {
    const u = await newUnit();
    const [a, b] = await Promise.all([reserve(fd, u, 50, 3), reserve(fd, u, 50, 3)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it("11. a room referencing another property's RoomType", async () => {
    const r = await h.call(gm, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP2, label: uniq("X") });
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("ROOM_TYPE_PROPERTY_MISMATCH");
  });

  it("12. a direct invalid room-status PATCH", async () => {
    const u = await newUnit();
    const r = await h.call(gm, "PATCH", `/rooms/${u}`, { status: "OCCUPIED" });
    expect(r.status).toBe(409);
    expect((await withTenant(T.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: u } }))).status).toBe("READY");
  });

  it("13. an invalid reservation date range", async () => {
    const u = await newUnit();
    const zero = await reserve(fd, u, 60, 0);
    const inverted = await reserve(fd, u, 60, -1);
    expect([zero.status, inverted.status]).toEqual([400, 400]);
  });

  it("14. a CHECKING_IN reservation correctly blocking availability", async () => {
    const u = await newUnit();
    const res = await (await reserve(fd, u, 0, 2)).json();
    expect((await h.call(fd, "PATCH", `/reservations/${res.id}/begin-check-in`)).status).toBeLessThan(300);
    expect((await withTenant(T.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: res.id } }))).status).toBe("CHECKING_IN");
    const avail = await (await h.call(hk, "GET", `/accommodation/availability?from=${isoDate(1)}&to=${isoDate(2)}`)).json();
    const row = avail.units.find((x: { roomId: string }) => x.roomId === u);
    expect(row.available).toBe(false);
    expect(row.reasons).toContain("COMMITTED");
  });

  it("15. an OUT_OF_ORDER unit correctly excluded from availability", async () => {
    const u = await newUnit();
    expect((await h.call(hk, "PATCH", `/rooms/${u}/flag-out-of-order`, { reason: "AC broken" })).status).toBe(200);
    const avail = await (await h.call(hk, "GET", `/accommodation/availability?from=${isoDate(70)}&to=${isoDate(71)}`)).json();
    expect(avail.units.find((x: { roomId: string }) => x.roomId === u).reasons).toContain("OUT_OF_ORDER");
    // the generated maintenance task belongs to this test tenant; remove it for cleanup
    await withTenant(T.tenantId, (tx) => tx.maintenanceTask.deleteMany({ where: { roomId: u } }));
  });

  it("16. existing reservations preserve their original folio totals", async () => {
    const u = await newUnit();
    // A pre-WP-7 style reservation (no booked rate snapshot) and a current one.
    const g = await withTenant(T.tenantId, (tx) => tx.guest.create({ data: { tenantId: T.tenantId, name: "Legacy", email: `${uniq("l")}@example.test` } }));
    const legacy = await withTenant(T.tenantId, (tx) =>
      tx.reservation.create({ data: { tenantId: T.tenantId, propertyId: P1, roomId: u, guestId: g.id, checkIn: dateOnly(80), checkOut: dateOnly(83) } }),
    );
    const current = await (await reserve(fd, u, 90, 2)).json();
    const before = [await getReservationFolio(T.tenantId, legacy.id), await getReservationFolio(T.tenantId, current.id)];
    // Package operations around them.
    await h.call(gm, "PUT", `/rooms/${u}/eligibility`, { models: ["HOTEL_LODGE", "SHORT_STAY_RENTAL"] });
    await h.call(fd, "POST", "/holds", { roomId: u, startDate: isoDate(100), endDate: isoDate(101) });
    await h.call(gm, "POST", "/inventory-blocks", { roomId: u, kind: "OWNER_USE", startDate: isoDate(110), endDate: isoDate(111), reason: "owner" });
    const after = [await getReservationFolio(T.tenantId, legacy.id), await getReservationFolio(T.tenantId, current.id)];
    expect(after).toEqual(before);
    expect(before[0].charges.room).toBeDefined();
    const segs = await withTenant(T.tenantId, (tx) => tx.reservationStaySegment.count({ where: { reservationId: { in: [legacy.id, current.id] } } }));
    expect(segs).toBe(2);
    const problems = await withTenant(T.tenantId, (tx) => tx.$queryRaw<unknown[]>`SELECT * FROM hc_occupancy_consistency_report()`);
    expect(problems).toEqual([]);
  });
});
