import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { createRoom, createRoomType, dateOnly, login, ownerConnection, startHarness, uniq, type Actor, type Harness } from "./p2Harness.js";

// P2 Package 1, Commit 1 — A1 backend (operating model activation) and A2
// (buildings, unit attributes, eligibility, composite units) plus INV-01 and
// INV-02. Real Postgres (disposable test DB), real RLS, real sessions, the
// real Accommodation router chain. Database guards are additionally proven
// with direct writes that bypass the service layer.

describe("P2 Package 1 — models, buildings, units, INV-01, INV-02 (real Postgres)", { timeout: 60_000 }, () => {
  let h: Harness;
  let A: TestTenant; // two branches, Accommodation per branch
  let B: TestTenant; // separate organization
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

  const asP1 = { "x-property-id": "" };

  beforeAll(async () => {
    A = await createTestTenant(2);
    B = await createTestTenant(1);
    [P1, P2] = A.propertyIds;
    asP1["x-property-id"] = P1;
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

  async function futureReservation(tenantId: string, propertyId: string, roomId: string, startIn = 10, nights = 2) {
    return withTenant(tenantId, async (tx) => {
      const guest = await tx.guest.create({ data: { tenantId, name: uniq("Guest"), email: `${uniq("g")}@example.test` } });
      return tx.reservation.create({
        data: { tenantId, propertyId, roomId, guestId: guest.id, checkIn: dateOnly(startIn), checkOut: dateOnly(startIn + nights), status: "CONFIRMED", bookedRoomRate: 100 },
      });
    });
  }

  async function auditRows(tenantId: string, where: Record<string, unknown>) {
    return withTenant(tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId, ...where }, orderBy: { createdAt: "asc" } }));
  }

  // ==================================================================== A1
  describe("A1 — operating model activation", () => {
    it("an installation with no configuration behaves as HOTEL_LODGE (legacy default)", async () => {
      const r = await h.call(fdP1, "GET", "/accommodation/models");
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.effective.source).toBe("LEGACY_DEFAULT");
      expect(body.effective.active).toEqual(["HOTEL_LODGE"]);
      expect(body.catalog).toHaveLength(5);
    });

    it("reservation routes enforce the effective model and the existing property-scoped installation gate", async () => {
      const legacyHotel = await h.call(ownerA, "GET", "/reservations", undefined, asP1);
      expect(legacyHotel.status).toBe(200);

      const noBranch = await h.call(ownerA, "GET", "/reservations");
      // Accommodation is installed at P1/P2, not tenant-wide. The existing
      // Business Unit gate therefore requires an explicit branch context.
      expect(noBranch.status).toBe(403);

      const shortStayOnly = await h.call(ownerA, "PUT", "/accommodation/models", { activeModels: ["SHORT_STAY_RENTAL"] }, asP1);
      expect(shortStayOnly.status).toBe(200);
      const refused = await h.call(ownerA, "GET", "/reservations", undefined, asP1);
      expect(refused.status).toBe(403);
      expect((await refused.json()).code).toBe("MODEL_NOT_ACTIVE");
      const refusedChannels = await h.call(ownerA, "GET", "/channels", undefined, asP1);
      expect(refusedChannels.status).toBe(403);
      expect((await refusedChannels.json()).code).toBe("MODEL_NOT_ACTIVE");
      const mixedPortfolio = await h.call(ownerA, "GET", "/reservations");
      expect(mixedPortfolio.status).toBe(403);

      const restored = await h.call(ownerA, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE"] }, asP1);
      expect(restored.status).toBe(200);
    });

    it("only the verified owner can change operating models; activation is audited", async () => {
      const priorActivationIds = new Set((await auditRows(A.tenantId, { action: "accommodation.model.activated", propertyId: P1 })).map((row) => row.id));
      const denied = await h.call(fdP1, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE"] });
      expect(denied.status).toBe(403);
      const managerDenied = await h.call(gmP1, "PUT", "/accommodation/models", { activeModels: ["HOTEL_LODGE", "SERVICED_APARTMENT"] });
      expect(managerDenied.status).toBe(403);

      const r = await h.call(ownerA, "PUT", "/accommodation/models", {
        activeModels: ["HOTEL_LODGE", "SERVICED_APARTMENT", "RESIDENTIAL_RENTAL"],
        settings: { SERVICED_APARTMENT: { housekeepingCadence: "WEEKLY" } },
      }, asP1);
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.scope).toBe("PROPERTY");
      expect(body.effective.source).toBe("PROPERTY");
      expect(body.effective.active.sort()).toEqual(["HOTEL_LODGE", "RESIDENTIAL_RENTAL", "SERVICED_APARTMENT"]);

      const activated = (await auditRows(A.tenantId, { action: "accommodation.model.activated", propertyId: P1 }))
        .filter((row) => !priorActivationIds.has(row.id));
      expect(activated.map((a) => a.resourceId).sort()).toEqual(["RESIDENTIAL_RENTAL", "SERVICED_APARTMENT"]);
      expect(activated[0].actorUserId).toBe(ownerA.userId);
      const settings = await auditRows(A.tenantId, { action: "accommodation.model.settings_changed", propertyId: P1 });
      expect(settings.map((a) => a.resourceId)).toContain("SERVICED_APARTMENT");
    });

    it("invalid per-model settings are refused before anything is written", async () => {
      const r = await h.call(ownerA, "PUT", "/accommodation/models", {
        activeModels: ["HOTEL_LODGE"],
        settings: { HOTEL_LODGE: { madeUpSetting: true } },
      }, asP1);
      expect(r.status).toBe(400);
      const after = await (await h.call(ownerA, "GET", "/accommodation/models", undefined, asP1)).json();
      expect(after.effective.active).toContain("SERVICED_APARTMENT");
    });

    it("tenant default vs property override is deterministic; only an organization-wide owner may change the default", async () => {
      const gmTry = await h.call(gmP1, "PUT", "/accommodation/models", { scope: "TENANT_DEFAULT", activeModels: ["SHORT_STAY_RENTAL"] });
      expect(gmTry.status).toBe(403);

      const r = await h.call(ownerA, "PUT", "/accommodation/models", { scope: "TENANT_DEFAULT", activeModels: ["HOTEL_LODGE", "SHORT_STAY_RENTAL"] }, { "x-property-id": P2 });
      expect(r.status).toBe(200);

      // P2 has no rows of its own -> inherits the tenant default.
      const p2 = await (await h.call(ownerA, "GET", "/accommodation/models", undefined, { "x-property-id": P2 })).json();
      expect(p2.effective.source).toBe("TENANT_DEFAULT");
      expect(p2.effective.active.sort()).toEqual(["HOTEL_LODGE", "SHORT_STAY_RENTAL"]);
      // P1 has its own rows -> they replace (not merge with) the default.
      const p1 = await (await h.call(ownerA, "GET", "/accommodation/models", undefined, asP1)).json();
      expect(p1.effective.source).toBe("PROPERTY");
      expect(p1.effective.active).not.toContain("SHORT_STAY_RENTAL");

      const cleared = await h.call(ownerA, "DELETE", "/accommodation/models/property-override", undefined, asP1);
      expect(cleared.status).toBe(200);
      expect((await cleared.json()).effective.source).toBe("TENANT_DEFAULT");
      const clearAudit = await auditRows(A.tenantId, { action: "accommodation.model.override_cleared", propertyId: P1 });
      expect(clearAudit).toHaveLength(1);

      // Later unit scenarios in this file rely on P1 having the same active
      // models it had before the reset assertion. Keep this test isolated by
      // restoring that configuration after proving inheritance took effect.
      const restored = await h.call(ownerA, "PUT", "/accommodation/models", {
        activeModels: ["HOTEL_LODGE", "SERVICED_APARTMENT", "RESIDENTIAL_RENTAL"],
      }, asP1);
      expect(restored.status).toBe(200);
    });

    it("disabling the last hospitality model is refused while a future stay depends on it", async () => {
      const room = await createRoom(A.tenantId, P2, typeP2);
      const res = await futureReservation(A.tenantId, P2, room);
      const refused = await h.call(ownerA, "PUT", "/accommodation/models", { scope: "TENANT_DEFAULT", activeModels: ["RESIDENTIAL_RENTAL"] }, { "x-property-id": P2 });
      expect(refused.status).toBe(409);
      const body = await refused.json();
      expect(body.code).toBe("MODEL_HAS_FUTURE_COMMITMENTS");
      expect(body.propertyId).toBe(P2);
      // Keeping a hospitality model is fine: the stay stays covered.
      const ok = await h.call(ownerA, "PUT", "/accommodation/models", { scope: "TENANT_DEFAULT", activeModels: ["SHORT_STAY_RENTAL", "RESIDENTIAL_RENTAL"] }, { "x-property-id": P2 });
      expect(ok.status).toBe(200);
      const still = await withTenant(A.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: res.id } }));
      expect(still.status).toBe("CONFIRMED");
    });

    it("at least one model must stay active", async () => {
      const r = await h.call(ownerA, "PUT", "/accommodation/models", { activeModels: [] }, asP1);
      expect(r.status).toBe(400);
    });

    it("activation rows are tenant-isolated (RLS) and cannot point at another tenant's property (DB guard)", async () => {
      const other = await (await h.call(ownerB, "GET", "/accommodation/models")).json();
      expect(other.effective.source).toBe("LEGACY_DEFAULT");
      const leaked = await withTenant(B.tenantId, (tx) => tx.accommodationModelActivation.findMany({ where: { tenantId: A.tenantId } }));
      expect(leaked).toHaveLength(0);
      await expect(
        migrator.accommodationModelActivation.create({ data: { tenantId: A.tenantId, propertyId: B.propertyIds[0], model: "HOTEL_LODGE" } }),
      ).rejects.toThrow(/HC_INV_PROPERTY_TENANT/);
    });
  });

  // ==================================================================== A2 buildings
  describe("A2 — buildings", () => {
    let buildingId: string;

    it("creates a building with address; access instructions are restricted to inventory managers", async () => {
      const r = await h.call(gmP1, "POST", "/buildings", {
        name: "Riverside Block A",
        code: "blk-a",
        addressLine1: "12 River Road",
        city: "Nairobi",
        region: "Nairobi County",
        country: "ke",
        latitude: -1.2921,
        longitude: 36.8219,
        accessInstructions: "Key safe 4471 at gate",
      });
      expect(r.status).toBe(201);
      const b = await r.json();
      buildingId = b.id;
      expect(b.code).toBe("BLK-A");
      expect(b.country).toBe("KE");
      expect(b.propertyId).toBe(P1);

      const fd = await (await h.call(fdP1, "GET", "/buildings")).json();
      const seen = fd.find((x: { id: string }) => x.id === buildingId);
      expect(seen.accessInstructions).toBeNull();
      expect(seen.hasAccessInstructions).toBe(true);
      const gm = await (await h.call(gmP1, "GET", "/buildings")).json();
      expect(gm.find((x: { id: string }) => x.id === buildingId).accessInstructions).toBe("Key safe 4471 at gate");

      const audit = await auditRows(A.tenantId, { action: "building.created", resourceId: buildingId });
      expect(audit).toHaveLength(1);
      const accessChange = (audit[0].changes as { field: string; redacted?: boolean; to?: unknown }[]).find((c) => c.field === "accessInstructions");
      expect(accessChange?.redacted).toBe(true);
      expect(JSON.stringify(audit[0].changes)).not.toContain("4471");
    });

    it("building codes are unique per property; front desk cannot create buildings", async () => {
      expect((await h.call(gmP1, "POST", "/buildings", { name: "Dup", code: "BLK-A" })).status).toBe(409);
      expect((await h.call(fdP1, "POST", "/buildings", { name: "X", code: "X1" })).status).toBe(403);
    });

    it("a branch-restricted manager cannot touch another branch's building (404) or choose another branch (403)", async () => {
      const other = await (await h.call(ownerA, "POST", "/buildings", { name: "P2 Block", code: "P2B" }, { "x-property-id": P2 })).json();
      expect((await h.call(gmP1, "PATCH", `/buildings/${other.id}`, { name: "hijack" })).status).toBe(404);
      expect((await h.call(gmP1, "GET", "/buildings", undefined, { "x-property-id": P2 })).status).toBe(403);
      // Tenant B never sees tenant A's buildings.
      const bList = await (await h.call(ownerB, "GET", "/buildings")).json();
      expect(bList.some((x: { id: string }) => x.id === other.id || x.id === buildingId)).toBe(false);
    });

    it("deactivation is refused while a unit of the building has a future stay; inactive buildings take no new units", async () => {
      const unit = await createRoom(A.tenantId, P1, typeP1, { buildingId });
      const res = await futureReservation(A.tenantId, P1, unit);
      const refused = await h.call(gmP1, "PATCH", `/buildings/${buildingId}/deactivate`);
      expect(refused.status).toBe(409);
      expect((await refused.json()).code).toBe("BUILDING_HAS_FUTURE_COMMITMENTS");

      await withTenant(A.tenantId, (tx) => tx.reservation.update({ where: { id: res.id }, data: { status: "CANCELLED" } }));
      const ok = await h.call(gmP1, "PATCH", `/buildings/${buildingId}/deactivate`);
      expect(ok.status).toBe(200);
      expect((await ok.json()).status).toBe("INACTIVE");
      const newUnit = await h.call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP1, label: uniq("X"), buildingId });
      expect(newUnit.status).toBe(400);
      expect((await newUnit.json()).code).toBe("BUILDING_INACTIVE");
      expect((await h.call(gmP1, "PATCH", `/buildings/${buildingId}/reactivate`)).status).toBe(200);
    });
  });

  // ==================================================================== A2 units
  describe("A2 — units (scenarios 1–5)", () => {
    it("scenario 1: an existing hotel's rooms keep working unchanged (legacy create, no new fields)", async () => {
      const r = await h.call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP1, label: uniq("101") });
      expect(r.status).toBe(201);
      const room = await r.json();
      expect(room.unitKind).toBe("ROOM");
      expect(room.isSellable).toBe(true);
      expect(room.buildingId).toBeNull();
      expect(room.status).toBe("READY");
      const list = await (await h.call(fdP1, "GET", "/rooms")).json();
      const listed = list.find((x: { id: string }) => x.id === room.id);
      expect(listed.eligibleModels).toEqual(["HOTEL_LODGE"]);
      expect(listed.roomType.id).toBe(typeP1);
      expect((await h.call(gmP1, "DELETE", `/rooms/${room.id}`)).status).toBe(204);
    });

    it("scenarios 2–4: one serviced-apartment building, several buildings in one property, scattered addresses — all one property", async () => {
      const buildings = [];
      for (const [code, city] of [["NBI", "Nairobi"], ["MSA", "Mombasa"], ["KSM", "Kisumu"]]) {
        const b = await (await h.call(gmP1, "POST", "/buildings", { name: `${city} Apartments`, code: `${code}-${uniq("b").slice(-4)}`, city, country: "KE" })).json();
        buildings.push(b.id);
      }
      const bulk = await h.call(gmP1, "POST", "/rooms/bulk", {
        propertyId: P1,
        roomTypeId: typeP1,
        labels: [uniq("A1"), uniq("A2")],
        buildingId: buildings[0],
        unitKind: "APARTMENT",
        furnishing: "FURNISHED",
        bedrooms: 2,
        bathrooms: 1.5,
        sizeSqm: 72.5,
        eligibleModels: ["SERVICED_APARTMENT"],
      });
      expect(bulk.status).toBe(201);
      const created = await bulk.json();
      expect(created).toHaveLength(2);
      expect(created[0]).toMatchObject({ unitKind: "APARTMENT", furnishing: "FURNISHED", bedrooms: 2, buildingId: buildings[0] });
      for (const b of buildings.slice(1)) {
        expect((await h.call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP1, label: uniq("S"), buildingId: b, unitKind: "STUDIO" })).status).toBe(201);
      }
      const status = await (await h.call(gmP1, "GET", "/accommodation/setup-status")).json();
      const p1 = status.properties.find((p: { propertyId: string }) => p.propertyId === P1);
      expect(p1.buildings.active).toBeGreaterThanOrEqual(4);
      expect(p1.units.inBuildings).toBeGreaterThanOrEqual(4);
      expect(p1.units.byKind.APARTMENT).toBeGreaterThanOrEqual(2);
      // Buildings never consume subscription property slots: still 2 properties.
      expect(await withTenant(A.tenantId, (tx) => tx.property.count())).toBe(2);
    });

    it("scenario 5: a unit eligible for short-stay-type and residential models at once; eligibility respects active models", async () => {
      const unit = await createRoom(A.tenantId, P1, typeP1, { unitKind: "APARTMENT", furnishing: "UNFURNISHED" });
      const notActive = await h.call(gmP1, "PUT", `/rooms/${unit}/eligibility`, { models: ["SHORT_STAY_RENTAL"] });
      expect(notActive.status).toBe(400);
      expect((await notActive.json()).code).toBe("MODEL_NOT_ACTIVE");

      const res = await futureReservation(A.tenantId, P1, unit, 20, 3);
      const r = await h.call(gmP1, "PUT", `/rooms/${unit}/eligibility`, { models: ["SERVICED_APARTMENT", "RESIDENTIAL_RENTAL"] });
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.eligibleModels.sort()).toEqual(["RESIDENTIAL_RENTAL", "SERVICED_APARTMENT"]);
      // The committed stay is untouched by an eligibility change.
      expect(body.futureCommitmentsUnaffected).toBe(1);
      expect((await withTenant(A.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: res.id } }))).status).toBe("CONFIRMED");
      // HOTEL_LODGE (implicit before) was ended, not deleted: history kept.
      const rows = await withTenant(A.tenantId, (tx) => tx.unitModelEligibility.findMany({ where: { roomId: unit } }));
      expect(rows.find((x) => x.model === "HOTEL_LODGE")?.effectiveTo).not.toBeNull();
      expect((await auditRows(A.tenantId, { action: "unit.eligibility_changed", resourceId: unit })).length).toBe(1);
      expect((await h.call(fdP1, "PUT", `/rooms/${unit}/eligibility`, { models: ["HOTEL_LODGE"] })).status).toBe(403);
    });

    it("eligibility rows are bound to the unit's own property and tenant (DB guard)", async () => {
      const unit = await createRoom(A.tenantId, P1, typeP1);
      await expect(
        withTenant(A.tenantId, (tx) => tx.unitModelEligibility.create({ data: { tenantId: A.tenantId, propertyId: P2, roomId: unit, model: "HOTEL_LODGE", effectiveFrom: dateOnly(0) } })),
      ).rejects.toThrow(/HC_INV_UNIT_SCOPE/);
    });
  });

  // ==================================================================== INV-01
  describe("INV-01 — a room can never reference another property's room type", () => {
    it("single create, bulk create and update are rejected with 400, nothing is written", async () => {
      const label = uniq("X");
      const single = await h.call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP2, label });
      expect(single.status).toBe(400);
      expect((await single.json()).code).toBe("ROOM_TYPE_PROPERTY_MISMATCH");

      const bulk = await h.call(gmP1, "POST", "/rooms/bulk", { propertyId: P1, roomTypeId: typeP2, labels: [uniq("Y"), uniq("Z")] });
      expect(bulk.status).toBe(400);

      const room = await createRoom(A.tenantId, P1, typeP1);
      const patch = await h.call(gmP1, "PATCH", `/rooms/${room}`, { roomTypeId: typeP2 });
      expect(patch.status).toBe(400);
      const after = await withTenant(A.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: room } }));
      expect(after.roomTypeId).toBe(typeP1);
      expect(await withTenant(A.tenantId, (tx) => tx.room.count({ where: { label } }))).toBe(0);
    });

    it("an owner with organization-wide access is held to the same rule (both properties in the same tenant)", async () => {
      const r = await h.call(ownerA, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP2, label: uniq("O") });
      expect(r.status).toBe(400);
    });

    it("the database rejects a cross-property room type even if the service is bypassed (app_user and BYPASSRLS owner)", async () => {
      await expect(createRoom(A.tenantId, P1, typeP2)).rejects.toThrow(/HC_INV_ROOM_TYPE_PROPERTY/);
      const room = await createRoom(A.tenantId, P1, typeP1);
      await expect(migrator.room.update({ where: { id: room }, data: { roomTypeId: typeP2 } })).rejects.toThrow(/HC_INV_ROOM_TYPE_PROPERTY/);
      // ...and a room type cannot be moved to another property under its rooms.
      await expect(migrator.roomType.update({ where: { id: typeP1 }, data: { propertyId: P2 } })).rejects.toThrow(/HC_INV_IMMUTABLE_OWNER/);
      // ...and a room cannot be moved to another property either.
      await expect(migrator.room.update({ where: { id: room }, data: { propertyId: P2 } })).rejects.toThrow(/HC_INV_ROOM_IMMUTABLE_OWNER/);
    });

    it("buildings follow the same same-property rule (service 400 + DB guard)", async () => {
      const p2Building = await withTenant(A.tenantId, (tx) => tx.building.create({ data: { tenantId: A.tenantId, propertyId: P2, name: "B", code: uniq("C").slice(-10) } }));
      const r = await h.call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP1, label: uniq("Q"), buildingId: p2Building.id });
      expect(r.status).toBe(400);
      expect((await r.json()).code).toBe("BUILDING_PROPERTY_MISMATCH");
      await expect(createRoom(A.tenantId, P1, typeP1, { buildingId: p2Building.id })).rejects.toThrow(/HC_INV_BUILDING_PROPERTY/);
    });
  });

  // ==================================================================== composite
  describe("A2 — composite units (parent/child)", () => {
    it("two apartments combined into one sellable offering; cycles, depth and cross-property parents are rejected", async () => {
      const parent = await (await h.call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeP1, label: uniq("25/26"), unitKind: "APARTMENT" })).json();
      const u25 = await createRoom(A.tenantId, P1, typeP1, { unitKind: "APARTMENT" });
      const u26 = await createRoom(A.tenantId, P1, typeP1, { unitKind: "APARTMENT" });
      for (const u of [u25, u26]) expect((await h.call(gmP1, "PATCH", `/rooms/${u}`, { parentUnitId: parent.id })).status).toBe(200);
      const kids = await withTenant(A.tenantId, (tx) => tx.room.findMany({ where: { parentUnitId: parent.id } }));
      expect(kids.map((k) => k.id).sort()).toEqual([u25, u26].sort());

      expect((await (await h.call(gmP1, "PATCH", `/rooms/${parent.id}`, { parentUnitId: parent.id })).json()).code).toBe("PARENT_CYCLE");
      const grand = await createRoom(A.tenantId, P1, typeP1);
      // the parent has components -> cannot become a component itself
      expect((await (await h.call(gmP1, "PATCH", `/rooms/${parent.id}`, { parentUnitId: grand })).json()).code).toBe("PARENT_DEPTH");
      // a component cannot be a parent
      expect((await (await h.call(gmP1, "PATCH", `/rooms/${grand}`, { parentUnitId: u25 })).json()).code).toBe("PARENT_DEPTH");
      const p2Room = await createRoom(A.tenantId, P2, typeP2);
      expect((await (await h.call(ownerA, "PATCH", `/rooms/${p2Room}`, { parentUnitId: parent.id }, { "x-property-id": P2 })).json()).code).toBe("PARENT_PROPERTY_MISMATCH");

      // Database guard independently of the service.
      await expect(migrator.room.update({ where: { id: grand }, data: { parentUnitId: u25 } })).rejects.toThrow(/HC_INV_PARENT_DEPTH/);
      await expect(migrator.room.update({ where: { id: p2Room }, data: { parentUnitId: parent.id } })).rejects.toThrow(/HC_INV_PARENT_PROPERTY/);

      // A parent cannot be deleted from under its components.
      expect((await h.call(gmP1, "DELETE", `/rooms/${parent.id}`)).status).toBe(409);
      const status = await (await h.call(gmP1, "GET", "/accommodation/setup-status")).json();
      expect(status.properties[0].units.compositeParents).toBeGreaterThanOrEqual(1);
    });
  });

  // ==================================================================== INV-02
  describe("INV-02 — generic room edit cannot bypass the room-status state machine", () => {
    it("a direct status change through PATCH /rooms/:id is refused (409) and the status is unchanged", async () => {
      const room = await createRoom(A.tenantId, P1, typeP1);
      for (const target of ["OCCUPIED", "OUT_OF_ORDER", "DIRTY", "CLEANING"]) {
        const r = await h.call(gmP1, "PATCH", `/rooms/${room}`, { status: target });
        expect(r.status).toBe(409);
        expect((await r.json()).code).toBe("ROOM_STATUS_USE_STATE_MACHINE");
      }
      expect((await withTenant(A.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: room } }))).status).toBe("READY");
    });

    it("the existing room editor (which resubmits the unchanged status) keeps working", async () => {
      const room = await createRoom(A.tenantId, P1, typeP1);
      const r = await h.call(gmP1, "PATCH", `/rooms/${room}`, { status: "READY", label: uniq("Renamed"), floor: "2", wing: "East" });
      expect(r.status).toBe(200);
      expect((await r.json()).floor).toBe("2");
    });

    it("legitimate housekeeping and maintenance transitions still work through the state machine", async () => {
      const room = await createRoom(A.tenantId, P1, typeP1);
      expect((await h.call(hkP1, "PATCH", `/rooms/${room}/flag-out-of-service`)).status).toBe(200);
      expect((await h.call(hkP1, "PATCH", `/rooms/${room}/mark-back-in-service`)).status).toBe(200);
      expect((await h.call(hkP1, "PATCH", `/rooms/${room}/start-cleaning`)).status).toBe(200);
      expect((await h.call(hkP1, "PATCH", `/rooms/${room}/submit-for-inspection`)).status).toBe(200);
      expect((await h.call(hkP1, "PATCH", `/rooms/${room}/pass-inspection`)).status).toBe(200);
      // and an invalid transition through the state machine is still refused
      expect((await h.call(hkP1, "PATCH", `/rooms/${room}/submit-for-inspection`)).status).toBe(409);
      expect((await withTenant(A.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: room } }))).status).toBe("READY");
    });
  });
});
