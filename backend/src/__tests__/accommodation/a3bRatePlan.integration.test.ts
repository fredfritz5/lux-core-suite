import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "../../shared/db/tenantContext.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { getReservationFolio } from "../../modules/reservations/folioService.js";
import { createPublicReservation, createReservation, ModelQuoteRequiredError } from "../../modules/reservations/reservationService.js";
import { setAccommodationModels } from "../../modules/accommodation/accommodationModelService.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { createRoom, createRoomType, isoDate, login, startHarness, uniq, type Actor, type Harness } from "./p2Harness.js";

describe("P2-A3b rate plans and accepted reservation pricing", { timeout: 90_000 }, () => {
  let h: Harness;
  let tenant: TestTenant;
  let propertyId: string;
  let otherPropertyId: string;
  let owner: Actor;
  let gm: Actor;
  let roomTypeId: string;
  let roomId: string;
  let otherRoomTypeId: string;
  let otherRoomId: string;

  beforeAll(async () => {
    tenant = await createTestTenant(2);
    [propertyId, otherPropertyId] = tenant.propertyIds;
    await installUnit(tenant.tenantId, "accommodation", "ACTIVE", undefined, propertyId);
    await installUnit(tenant.tenantId, "accommodation", "ACTIVE", undefined, otherPropertyId);
    owner = await login(tenant.tenantId, "OWNER", { propertyId: null });
    gm = await login(tenant.tenantId, "GM", { propertyId: propertyId });
    roomTypeId = await createRoomType(tenant.tenantId, propertyId);
    roomId = await createRoom(tenant.tenantId, propertyId, roomTypeId);
    otherRoomTypeId = await createRoomType(tenant.tenantId, otherPropertyId);
    otherRoomId = await createRoom(tenant.tenantId, otherPropertyId, otherRoomTypeId);
    h = await startHarness();
  }, 120_000);

  afterAll(async () => {
    await h?.close();
    if (tenant) await destroyTestTenant(tenant.tenantId);
  }, 120_000);

  it("creates branch-scoped plans, rejects overlapping equal-priority rules, and accepts one immutable quote", async () => {
    const headers = { "x-property-id": propertyId };
    const created = await h.call(gm, "POST", "/accommodation/rate-plans", {
      model: "HOTEL_LODGE", code: uniq("BARAKA").slice(0, 30), name: "Flexible nightly", basis: "NIGHTLY", currency: "KES", roomTypeId,
    }, headers);
    expect(created.status).toBe(201);
    const plan = await created.json();

    const first = await h.call(gm, "POST", `/accommodation/rate-plans/${plan.id}/prices`, { startDate: isoDate(5), daysOfWeek: 127, amount: "4200.50", priority: 0 }, headers);
    expect(first.status).toBe(201);
    const duplicate = await h.call(gm, "POST", `/accommodation/rate-plans/${plan.id}/prices`, { startDate: isoDate(7), daysOfWeek: 3, amount: "4500", priority: 0 }, headers);
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).code).toBe("RATE_RULE_OVERLAP");
    expect((await h.call(gm, "PATCH", `/accommodation/rate-plans/${plan.id}/status`, { status: "ACTIVE" }, headers)).status).toBe(200);

    const foreignPlan = await h.call(gm, "POST", "/accommodation/rate-plans", {
      model: "HOTEL_LODGE", code: uniq("FOREIGN").slice(0, 30), name: "Foreign branch", basis: "NIGHTLY", currency: "KES", roomTypeId: otherRoomTypeId,
    }, headers);
    expect(foreignPlan.status).toBe(400);

    const quoteResponse = await h.call(gm, "POST", "/accommodation/quotes", {
      roomId, operatingModel: "HOTEL_LODGE", ratePlanId: plan.id, checkIn: isoDate(10), checkOut: isoDate(12),
    }, headers);
    expect(quoteResponse.status).toBe(201);
    const quote = await quoteResponse.json();
    expect(Number(quote.total)).toBe(8401);
    expect(quote).toMatchObject({ currency: "KES", ratePlanId: plan.id });

    const accepted = await h.call(gm, "POST", `/accommodation/quotes/${quote.id}/accept`, { guest: { name: uniq("Pricing guest"), email: `${uniq("pricing")}@example.test` } }, headers);
    expect(accepted.status).toBe(201);
    const reservation = await accepted.json();
    const stored = await withTenant(tenant.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: reservation.id }, include: { accommodationRateLines: true } }));
    expect(stored).toMatchObject({ operatingModel: "HOTEL_LODGE", ratePlanId: plan.id });
    expect(stored.accommodationRateLines).toHaveLength(2);
    expect(stored.accommodationRateLines.every((line) => line.amount.toFixed(2) === "4200.50")).toBe(true);
    const folio = await getReservationFolio(tenant.tenantId, reservation.id);
    expect(folio.charges.room.amount).toBe(8401);
    const acceptedLine = stored.accommodationRateLines[0];
    await expect(withTenant(tenant.tenantId, (tx) => tx.accommodationReservationRateLine.delete({ where: { id: acceptedLine.id } }))).rejects.toThrow(/HC_RATE_LINE_IMMUTABLE/);
    const duplicateAccept = await h.call(gm, "POST", `/accommodation/quotes/${quote.id}/accept`, { guest: { name: "Another Guest", email: `${uniq("again")}@example.test` } }, headers);
    expect(duplicateAccept.status).toBe(200);
    expect(await duplicateAccept.json()).toMatchObject({ id: reservation.id });
  });

  it("prevents a branch-restricted manager from viewing another branch's rates", async () => {
    const foreignPlan = await withTenant(tenant.tenantId, async (tx) => tx.accommodationRatePlan.create({
      data: { tenantId: tenant.tenantId, propertyId: otherPropertyId, roomTypeId: otherRoomTypeId, model: "HOTEL_LODGE", code: uniq("OTHER"), name: "Other branch", basis: "NIGHTLY", currency: "KES" },
    }));
    const response = await h.call(gm, "GET", "/accommodation/rate-plans", undefined, { "x-property-id": otherPropertyId });
    expect(response.status).toBe(403);
    await withTenant(tenant.tenantId, (tx) => tx.accommodationRatePlan.delete({ where: { id: foreignPlan.id } }));
    expect(otherRoomId).toBeTruthy();
  });

  it("preserves legacy Hotel pricing but refuses an unpriced non-Hotel direct booking", async () => {
    await setAccommodationModels({ tenantId: tenant.tenantId, scope: "PROPERTY", propertyId: otherPropertyId, activeModels: ["SHORT_STAY_RENTAL"] });
    await expect(createReservation({ tenantId: tenant.tenantId, propertyId: otherPropertyId, roomId: otherRoomId, guest: { name: "Unpriced short stay", email: `${uniq("unpriced")}@example.test` }, checkIn: new Date(`${isoDate(90)}T00:00:00.000Z`), checkOut: new Date(`${isoDate(92)}T00:00:00.000Z`), source: "DIRECT", enforceModelPricing: "STRICT" })).rejects.toBeInstanceOf(ModelQuoteRequiredError);
    await expect(createPublicReservation({ tenantId: tenant.tenantId, propertyId: otherPropertyId, roomTypeId: otherRoomTypeId, guest: { name: "Public short stay", email: `${uniq("public-unpriced")}@example.test` }, checkIn: new Date(`${isoDate(90)}T00:00:00.000Z`), checkOut: new Date(`${isoDate(92)}T00:00:00.000Z`) })).rejects.toBeInstanceOf(ModelQuoteRequiredError);
    const headers = { "x-property-id": otherPropertyId };
    const blockedStaffWrite = await h.call(owner, "POST", "/reservations", { propertyId: otherPropertyId, roomId: otherRoomId, guest: { name: "Staff short stay", email: `${uniq("staff-unpriced")}@example.test` }, checkIn: isoDate(90), checkOut: isoDate(92) }, headers);
    expect(blockedStaffWrite.status).toBe(403);

    await setAccommodationModels({ tenantId: tenant.tenantId, scope: "PROPERTY", propertyId: otherPropertyId, activeModels: ["HOTEL_LODGE"] });
    const legacyHotel = await h.call(owner, "POST", "/reservations", { propertyId: otherPropertyId, roomId: otherRoomId, guest: { name: "Legacy Hotel guest", email: `${uniq("legacy")}@example.test` }, checkIn: isoDate(93), checkOut: isoDate(95) }, headers);
    expect(legacyHotel.status).toBe(201);
    const saved = await legacyHotel.json();
    expect(saved.operatingModel).toBeNull();
    expect(saved.ratePlanId).toBeNull();
  });
});
