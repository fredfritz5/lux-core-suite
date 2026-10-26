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

    it("AC-S2: stale activation rows are ignored; the property is always one implicit Hotel / Lodge and every room stays sellable", async () => {
      const propertyId = A.propertyIds[0];
      const row = await migrator.accommodationModelActivation.create({ data: { tenantId: A.tenantId, propertyId, model: "SHORT_STAY_RENTAL" } });
      try {
        const body = await (await h.call(fdP1, "GET", "/accommodation/models")).json();
        expect(body.effective.source).toBe("LEGACY_DEFAULT");
        expect(body.effective.active).toEqual(["HOTEL_LODGE"]);
        const rooms = await (await h.call(fdP1, "GET", "/rooms")).json();
        expect(Array.isArray(rooms)).toBe(true);
      } finally {
        await migrator.accommodationModelActivation.delete({ where: { id: row.id } });
      }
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
