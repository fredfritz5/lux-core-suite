import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "../../shared/db/tenantContext.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { getReservationFolio } from "../../modules/reservations/folioService.js";
import { createPublicReservation, createReservation } from "../../modules/reservations/reservationService.js";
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

  it("AC-S3: a manager can quote a flat agreed price or a negotiated discount with an audited reason; front desk cannot", async () => {
    const headers = { "x-property-id": propertyId };
    const created = await h.call(gm, "POST", "/accommodation/rate-plans", { model: "HOTEL_LODGE", code: uniq("AGREE").slice(0, 30), name: "Agreed price base", basis: "NIGHTLY", currency: "KES", roomTypeId }, headers);
    expect(created.status).toBe(201);
    const plan = await created.json();
    expect((await h.call(gm, "POST", `/accommodation/rate-plans/${plan.id}/prices`, { startDate: isoDate(5), daysOfWeek: 127, amount: "5000", priority: 0 }, headers)).status).toBe(201);
    expect((await h.call(gm, "PATCH", `/accommodation/rate-plans/${plan.id}/status`, { status: "ACTIVE" }, headers)).status).toBe(200);
    const base = { roomId, operatingModel: "HOTEL_LODGE", ratePlanId: plan.id, checkIn: isoDate(200), checkOut: isoDate(214) };

    const flatResponse = await h.call(gm, "POST", "/accommodation/quotes", { ...base, agreed: { kind: "FLAT_TOTAL", amount: "45000", reason: "Two-week contractor stay" } }, headers);
    expect(flatResponse.status).toBe(201);
    const flat = await flatResponse.json();
    expect(Number(flat.total)).toBe(45000);
    expect(flat.rateBreakdown).toHaveLength(1);
    expect(flat.policySnapshot.agreedPricing).toMatchObject({ kind: "FLAT_TOTAL", reason: "Two-week contractor stay", rateCardSubtotal: "70000.00", agreedSubtotal: "45000.00" });

    const negotiatedResponse = await h.call(gm, "POST", "/accommodation/quotes", { ...base, agreed: { kind: "NEGOTIATED", percentOff: "20", reason: "Corporate account" } }, headers);
    expect(negotiatedResponse.status).toBe(201);
    const negotiated = await negotiatedResponse.json();
    expect(Number(negotiated.total)).toBe(56000);
    expect(negotiated.rateBreakdown).toHaveLength(14);

    const accepted = await h.call(gm, "POST", `/accommodation/quotes/${flat.id}/accept`, { guest: { name: uniq("Agreed guest"), email: `${uniq("agreed")}@example.test` } }, headers);
    expect(accepted.status).toBe(201);
    const reservation = await accepted.json();
    expect((await getReservationFolio(tenant.tenantId, reservation.id)).charges.room.amount).toBe(45000);

    const audit = await withTenant(tenant.tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId: tenant.tenantId, action: "accommodation.quote.agreed_price" } }));
    expect(audit.map((row) => row.resourceId).sort()).toEqual([flat.id, negotiated.id].sort());

    const noReason = await h.call(gm, "POST", "/accommodation/quotes", { ...base, agreed: { kind: "FLAT_TOTAL", amount: "1000", reason: "" } }, headers);
    expect(noReason.status).toBe(400);
    const tooMuch = await h.call(gm, "POST", "/accommodation/quotes", { ...base, checkIn: isoDate(230), checkOut: isoDate(232), agreed: { kind: "NEGOTIATED", amountOff: "99999", reason: "Nonsense" } }, headers);
    expect(tooMuch.status).toBe(400);

    const frontDesk = await login(tenant.tenantId, "FRONT_DESK", { propertyId });
    const refused = await h.call(frontDesk, "POST", "/accommodation/quotes", { ...base, checkIn: isoDate(240), checkOut: isoDate(242), agreed: { kind: "NEGOTIATED", percentOff: "50", reason: "Friend" } }, headers);
    expect(refused.status).toBe(403);
    expect((await refused.json()).code).toBe("AGREED_PRICE_NOT_ALLOWED");
  });

  it("AC-S2: a plan saved with an older operating-model tag is still quoted and sold like any other plan", async () => {
    const headers = { "x-property-id": propertyId };
    const created = await h.call(gm, "POST", "/accommodation/rate-plans", { model: "SHORT_STAY_RENTAL", code: uniq("OLDTAG").slice(0, 30), name: "Older tagged plan", basis: "NIGHTLY", currency: "KES", roomTypeId }, headers);
    expect(created.status).toBe(201);
    const plan = await created.json();
    expect((await h.call(gm, "POST", `/accommodation/rate-plans/${plan.id}/prices`, { startDate: isoDate(5), daysOfWeek: 127, amount: "3000", priority: 0 }, headers)).status).toBe(201);
    expect((await h.call(gm, "PATCH", `/accommodation/rate-plans/${plan.id}/status`, { status: "ACTIVE" }, headers)).status).toBe(200);
    const quote = await h.call(gm, "POST", "/accommodation/quotes", { roomId, operatingModel: "SHORT_STAY_RENTAL", ratePlanId: plan.id, checkIn: isoDate(300), checkOut: isoDate(302) }, headers);
    expect(quote.status).toBe(201);
    const body = await quote.json();
    expect(Number(body.total)).toBe(6000);
    const accepted = await h.call(gm, "POST", `/accommodation/quotes/${body.id}/accept`, { guest: { name: uniq("Older tag guest"), email: `${uniq("oldtag")}@example.test` } }, headers);
    expect(accepted.status).toBe(201);
  });

  it("AC-S4 regression: Bar and Restaurant charges posted to a room still land on the stay's folio next to an agreed room price", async () => {
    const headers = { "x-property-id": propertyId };
    const planResponse = await h.call(gm, "POST", "/accommodation/rate-plans", { model: "HOTEL_LODGE", code: uniq("FOLIO").slice(0, 30), name: "Folio base", basis: "NIGHTLY", currency: "KES", roomTypeId }, headers);
    const plan = await planResponse.json();
    await h.call(gm, "POST", `/accommodation/rate-plans/${plan.id}/prices`, { startDate: isoDate(5), daysOfWeek: 127, amount: "2000", priority: 0 }, headers);
    await h.call(gm, "PATCH", `/accommodation/rate-plans/${plan.id}/status`, { status: "ACTIVE" }, headers);
    const quote = await (await h.call(gm, "POST", "/accommodation/quotes", { roomId, operatingModel: "HOTEL_LODGE", ratePlanId: plan.id, checkIn: isoDate(320), checkOut: isoDate(322), agreed: { kind: "FLAT_TOTAL", amount: "3500", reason: "Folio regression" } }, headers)).json();
    const reservation = await (await h.call(gm, "POST", `/accommodation/quotes/${quote.id}/accept`, { guest: { name: uniq("Folio guest"), email: `${uniq("folio")}@example.test` } }, headers)).json();

    await withTenant(tenant.tenantId, async (tx) => {
      await tx.barOrder.create({ data: { tenantId: tenant.tenantId, propertyId, roomId, reservationId: reservation.id, guestName: "Folio guest", items: { create: [{ tenantId: tenant.tenantId, comboName: "Two sodas", quantity: 2, unitPrice: 150 }] } } });
      await tx.kitchenOrder.create({ data: { tenantId: tenant.tenantId, propertyId, roomId, reservationId: reservation.id, guestName: "Folio guest", orderType: "ROOM_SERVICE", items: { create: [{ tenantId: tenant.tenantId, quantity: 1, unitPrice: 800 }] } } });
    });

    const folio = await getReservationFolio(tenant.tenantId, reservation.id);
    expect(folio.charges.room.amount).toBe(3500);
    expect(folio.charges.bar.map((line) => line.amount)).toEqual([300]);
    expect(folio.charges.kitchen.map((line) => line.amount)).toEqual([800]);
    expect(folio.totalCharges).toBe(4600);
    expect(folio.outstanding).toBe(4600);

    // The test tenant is deleted in afterAll; orders reference the property, so they must go first.
    await withTenant(tenant.tenantId, async (tx) => {
      await tx.barOrderItem.deleteMany({ where: { barOrder: { reservationId: reservation.id } } });
      await tx.barOrder.deleteMany({ where: { reservationId: reservation.id } });
      await tx.kitchenOrderItem.deleteMany({ where: { kitchenOrder: { reservationId: reservation.id } } });
      await tx.kitchenOrder.deleteMany({ where: { reservationId: reservation.id } });
    });
  });

  it("AC-S3: a staff booking can carry a flat agreed price or a negotiated discount, audited, manager-only, and all-or-nothing", async () => {
    const headers = { "x-property-id": propertyId };
    const booking = (extra: Record<string, unknown>, from: number, to: number) => ({ propertyId, roomId, guest: { name: uniq("Agreed stay"), email: `${uniq("agreedstay")}@example.test` }, checkIn: isoDate(from), checkOut: isoDate(to), ...extra });

    const flat = await h.call(gm, "POST", "/reservations", booking({ agreedPrice: { kind: "FLAT_TOTAL", amount: "100000", reason: "Thirty-day corporate stay" } }, 400, 430), headers);
    expect(flat.status).toBe(201);
    const flatId = (await flat.json()).id;
    expect((await getReservationFolio(tenant.tenantId, flatId)).charges.room.amount).toBe(100000);

    const discounted = await h.call(gm, "POST", "/reservations", booking({ agreedPrice: { kind: "NEGOTIATED", percentOff: "10", reason: "Repeat guest" } }, 440, 443), headers);
    expect(discounted.status).toBe(201);
    const discountedId = (await discounted.json()).id;
    const nightly = (await withTenant(tenant.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: discountedId } }))).bookedRoomRate!.toNumber();
    const discountedFolio = await getReservationFolio(tenant.tenantId, discountedId);
    expect(discountedFolio.charges.room.amount).toBeCloseTo(nightly * 3 * 0.9, 2);

    const audit = await withTenant(tenant.tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId: tenant.tenantId, action: "accommodation.quote.agreed_price", resourceId: { in: [flatId, discountedId] } } }));
    expect(audit).toHaveLength(2);

    const frontDesk = await login(tenant.tenantId, "FRONT_DESK", { propertyId });
    const refused = await h.call(frontDesk, "POST", "/reservations", booking({ agreedPrice: { kind: "FLAT_TOTAL", amount: "1", reason: "Friend" } }, 450, 452), headers);
    expect(refused.status).toBe(403);

    const overlap = await h.call(gm, "POST", "/reservations", booking({ agreedPrice: { kind: "FLAT_TOTAL", amount: "5000", reason: "Overlap attempt" } }, 405, 407), headers);
    expect(overlap.status).toBe(409);
    const stray = await withTenant(tenant.tenantId, (tx) => tx.accommodationReservationRateLine.count({ where: { tenantId: tenant.tenantId, description: { contains: "Agreed price" }, periodStart: { gte: new Date(`${isoDate(405)}T00:00:00.000Z`), lt: new Date(`${isoDate(407)}T00:00:00.000Z`) } } }));
    expect(stray).toBe(0);

    const noReason = await h.call(gm, "POST", "/reservations", booking({ agreedPrice: { kind: "FLAT_TOTAL", amount: "5000", reason: "" } }, 460, 462), headers);
    expect(noReason.status).toBe(400);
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

  it("every property sells rooms the same way: an unpriced booking is accepted and the retired model endpoints answer 410", async () => {
    const headers = { "x-property-id": otherPropertyId };
    const staff = await h.call(owner, "POST", "/reservations", { propertyId: otherPropertyId, roomId: otherRoomId, guest: { name: "Unpriced stay", email: `${uniq("staff-unpriced")}@example.test` }, checkIn: isoDate(90), checkOut: isoDate(92) }, headers);
    expect(staff.status).toBe(201);
    const saved = await staff.json();
    expect(saved.operatingModel).toBeNull();
    expect(saved.ratePlanId).toBeNull();
    const direct = await createReservation({ tenantId: tenant.tenantId, propertyId: otherPropertyId, roomId: otherRoomId, guest: { name: "Direct stay", email: `${uniq("direct")}@example.test` }, checkIn: new Date(`${isoDate(93)}T00:00:00.000Z`), checkOut: new Date(`${isoDate(95)}T00:00:00.000Z`), source: "DIRECT" });
    expect(direct.id).toBeTruthy();
    const publicStay = await createPublicReservation({ tenantId: tenant.tenantId, propertyId: otherPropertyId, roomTypeId: otherRoomTypeId, guest: { name: "Public stay", email: `${uniq("public")}@example.test` }, checkIn: new Date(`${isoDate(96)}T00:00:00.000Z`), checkOut: new Date(`${isoDate(98)}T00:00:00.000Z`) });
    expect(publicStay.id).toBeTruthy();

    for (const [method, path, body] of [["PUT", "/accommodation/models", { activeModels: ["SHORT_STAY_RENTAL"] }], ["DELETE", "/accommodation/models/property-override", undefined], ["PUT", `/rooms/${otherRoomId}/eligibility`, { eligibleModels: ["SHORT_STAY_RENTAL"] }]] as const) {
      const retired = await h.call(owner, method, path, body, headers);
      expect(retired.status).toBe(410);
      expect((await retired.json()).code).toBe("MODELS_RETIRED");
    }
  });
});
