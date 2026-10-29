import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { errorHandler } from "../../shared/http/errorHandler.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { voidKitchenOrder } from "../../modules/kitchen/kitchenService.js";
import receiptRoutes from "../../modules/receipts/receiptRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import businessDateRoutes from "../../modules/businessDate/businessDateRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-04 unified receipts on real PostgreSQL: eligibility, idempotent/concurrent issuance, gap-free numbering, per-outlet
// authorization, refund notes (the original is never touched), printable output and reprint history.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor { token: string; userId: string; staffId: string; role: string; tenantId: string; sessionId: string }
async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role, tenantId, sessionId: result.sessionId };
}
async function call(a: Actor, method: string, path: string, opts: { property?: string; body?: object; raw?: boolean } = {}) {
  const h: Record<string, string> = { Authorization: `Bearer ${a.token}` };
  if (opts.property) h["x-property-id"] = opts.property;
  if (opts.body) h["Content-Type"] = "application/json";
  const r = await fetch(`${baseUrl}${path}`, { method, headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (opts.raw) return { status: r.status, body: await r.text() as any };
  let body: any = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body };
}
async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}

describe("P2-04 unified receipts (real Postgres)", { timeout: 240_000 }, () => {
  let H: TestTenant; // 2 branches: accommodation+restaurant+bar @P1, restaurant @P2
  let R: TestTenant; // restaurant only
  let A: TestTenant; // accommodation only
  let U: TestTenant; // stranger
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};

  const pay = (t: TestTenant, propertyId: string, bu: string, amount: number, extra: Record<string, unknown> = {}) =>
    withTenant(t.tenantId, (tx) => tx.payment.create({ data: { tenantId: t.tenantId, propertyId, businessUnitId: bu, amount, method: "CASH", status: "COMPLETED", ...extra } }));
  const issue = (who: Actor, paymentId: string, property?: string) => call(who, "POST", "/receipts", { property, body: { paymentId } });
  const payStatus = (t: TestTenant, id: string) => withTenant(t.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id } }));

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    A = await createTestTenant(1);
    U = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    await installUnit(H.tenantId, "accommodation", "ACTIVE", undefined, P1);
    for (const p of [P1, P2]) await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    await installUnit(H.tenantId, "bar", "ACTIVE", undefined, P1);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, A.propertyIds[0]);
    for (const t of [H, R]) await defineRole(t.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    await defineRole(H.tenantId, "CASHIER_B", ["bar.orders.settle"]);
    await defineRole(H.tenantId, "DAY_MANAGER", ["operatingDay.close", "operatingDay.manage"]);
    await defineRole(H.tenantId, "RECEIPT_AUDITOR", ["receipts.view"]);
    a.cashR = await login(H.tenantId, "CASHIER_R", P1);
    a.cashR2 = await login(H.tenantId, "CASHIER_R", P1);
    a.cashB = await login(H.tenantId, "CASHIER_B", P1);
    a.fd = await login(H.tenantId, "FRONT_DESK", P1);
    a.gm1 = await login(H.tenantId, "GM", P1);
    a.gm2 = await login(H.tenantId, "GM", P2);
    a.cashP2 = await login(H.tenantId, "CASHIER_R", P2);
    a.mgr = await login(H.tenantId, "DAY_MANAGER", P1);
    a.auditor = await login(H.tenantId, "RECEIPT_AUDITOR", P1);
    a.rCash = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.aFd = await login(A.tenantId, "FRONT_DESK", A.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(receiptRoutes);
    app.use(paymentRoutes);
    app.use(businessDateRoutes);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 200_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R, A, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.kitchenOrder.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.reservation.deleteMany({ where: { tenantId: t.tenantId } });
      }).catch(() => undefined);
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ------------------------------------------------------------------ standalone units, content
  it("Restaurant-only organization: a receipt for a real order payment lists the items and the recorded figures; nothing is invented", async () => {
    const order = await withTenant(R.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: R.tenantId, propertyId: R.propertyIds[0], guestName: "Walk-in", status: "PAID" } }));
    await withTenant(R.tenantId, (tx) => tx.kitchenOrderItem.create({ data: { tenantId: R.tenantId, kitchenOrderId: order.id, comboName: "Lunch combo", quantity: 2, unitPrice: 450 } }));
    const p = await pay(R, R.propertyIds[0], "restaurant", 1044, { referenceType: "kitchen_order", referenceId: order.id, subtotal: 900, taxAmount: 144, discountAmount: 0 });
    const r = await issue(a.rCash, p.id);
    expect(r.status).toBe(201);
    expect(r.body.kind).toBe("RECEIPT");
    expect(r.body.receiptNumber).toBe("RC-000001");
    expect(r.body.amount).toBe("1044.00");
    const s = r.body.snapshot;
    expect(s.fiscal.status).toBe("NOT_A_FISCAL_DOCUMENT");
    expect(s.issuer.property).toBeTruthy();
    expect(s.lines).toEqual([{ description: "Lunch combo", quantity: 2, unitPrice: "450.00", lineTotal: "900.00" }]);
    expect(s.amounts).toMatchObject({ subtotal: "900.00", tax: "144.00", total: "1044.00" });
    expect(s.payment.providerReference).toBeNull(); // cash: no provider reference invented
    expect(s.payer).toBeUndefined(); // no customer details were recorded on the payment, so none are shown
  });

  it("Accommodation-only organization: a reservation payment receipt carries the room and stay", async () => {
    const t = A;
    const pid = A.propertyIds[0];
    const g = await withTenant(t.tenantId, (tx) => tx.guest.create({ data: { tenantId: t.tenantId, name: "Guest A", phone: "+254700000002", email: "g@example.test" } }));
    const rt = await withTenant(t.tenantId, (tx) => tx.roomType.create({ data: { tenantId: t.tenantId, propertyId: pid, name: "Std", basePrice: 1000 } }));
    const room = await withTenant(t.tenantId, (tx) => tx.room.create({ data: { tenantId: t.tenantId, propertyId: pid, roomTypeId: rt.id, label: "A12" } }));
    const res = await withTenant(t.tenantId, (tx) => tx.reservation.create({ data: { tenantId: t.tenantId, propertyId: pid, roomId: room.id, guestId: g.id, checkIn: new Date("2030-02-01"), checkOut: new Date("2030-02-03"), status: "CONFIRMED", bookedRoomRate: 1000 } }));
    const p = await pay(A, pid, "accommodation", 2000, { reservationId: res.id });
    const r = await issue(a.aFd, p.id);
    expect(r.status).toBe(201);
    expect(r.body.snapshot.description).toContain("room A12");
    expect(r.body.snapshot.description).toContain("2030-02-01 to 2030-02-03");
    expect(JSON.stringify(r.body.snapshot)).not.toContain("g@example.test"); // guest contact details are not copied onto the receipt
  });

  // ------------------------------------------------------------------ eligibility
  it("a pending or failed payment gets no receipt; a payment that completes can then be receipted", async () => {
    const pending = await pay(H, P1, "restaurant", 77, { method: "MPESA", status: "PENDING" });
    const r1 = await issue(a.cashR, pending.id);
    expect(r1.status).toBe(409);
    expect(r1.body.code).toBe("RECEIPT_NOT_ELIGIBLE");
    const failed = await pay(H, P1, "restaurant", 78, { method: "MPESA", status: "FAILED" });
    expect((await issue(a.cashR, failed.id)).body.code).toBe("RECEIPT_NOT_ELIGIBLE");
    expect(await withTenant(H.tenantId, (tx) => tx.receipt.count({ where: { paymentId: { in: [pending.id, failed.id] } } }))).toBe(0);
    await withTenant(H.tenantId, (tx) => tx.payment.update({ where: { id: pending.id }, data: { status: "COMPLETED" } }));
    expect((await issue(a.cashR, pending.id)).status).toBe(201);
  });

  // ------------------------------------------------------------------ idempotency, concurrency, numbering
  it("issuance is idempotent and race-safe; numbers are gap-free per property; each payment of a split bill has its own receipt", async () => {
    const p = await pay(H, P1, "restaurant", 500);
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => issue(i % 2 ? a.cashR : a.cashR2, p.id)));
    expect(results.filter((r) => r.status === 201).length).toBe(1);
    expect(results.filter((r) => r.status === 200).length).toBe(4);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await withTenant(H.tenantId, (tx) => tx.receipt.count({ where: { paymentId: p.id } }))).toBe(1);
    // split bill: two payments -> two receipts, two distinct numbers, each certifying only its own payment
    const p2 = await pay(H, P1, "restaurant", 300);
    const p3 = await pay(H, P1, "restaurant", 200);
    const r2 = await issue(a.cashR, p2.id);
    const r3 = await issue(a.cashR, p3.id);
    expect(r2.body.receiptNumber).not.toBe(r3.body.receiptNumber);
    expect(r2.body.snapshot.certifies).toMatch(/single payment/);
    // gap-free: every sequence number 1..N exists exactly once for P1
    const seqs = (await withTenant(H.tenantId, (tx) => tx.receipt.findMany({ where: { propertyId: P1 }, select: { sequenceNumber: true } }))).map((x) => x.sequenceNumber).sort((x, y) => x - y);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    // a second property has its OWN sequence starting at 1
    const q = await pay(H, P2, "restaurant", 90);
    expect((await issue(a.cashP2, q.id, P2)).body.receiptNumber).toBe("RC-000001");
  });

  // ------------------------------------------------------------------ authorization
  it("per-outlet authorization: a Restaurant cashier cannot touch Bar receipts, a receptionist cannot see restaurant receipts, oversight and explicit grants work", async () => {
    const bar = await pay(H, P1, "bar", 250);
    const rest = await pay(H, P1, "restaurant", 260);
    expect((await issue(a.cashR, bar.id)).status).toBe(404); // not their outlet; existence not disclosed
    const barReceipt = await issue(a.cashB, bar.id);
    expect(barReceipt.status).toBe(201);
    const restReceipt = await issue(a.cashR, rest.id);
    expect((await call(a.cashR, "GET", `/receipts/${barReceipt.body.id}`)).status).toBe(404);
    expect((await call(a.cashB, "GET", `/receipts/${restReceipt.body.id}`)).status).toBe(404);
    // a receptionist's `payments` is the ACCOMMODATION collection key only
    expect((await call(a.fd, "GET", `/receipts/${restReceipt.body.id}`)).status).toBe(404);
    expect((await issue(a.fd, rest.id)).status).toBe(404);
    // financial oversight (payments.refund, GM) sees every unit at its own branch
    expect((await call(a.gm1, "GET", `/receipts/${barReceipt.body.id}`)).status).toBe(200);
    expect((await call(a.gm1, "GET", `/receipts/${restReceipt.body.id}`)).status).toBe(200);
    // ...but not another branch, nor another organization
    expect((await call(a.gm2, "GET", `/receipts/${restReceipt.body.id}`)).status).toBe(404);
    expect((await call(a.gm2, "GET", `/receipts/${restReceipt.body.id}`, { property: P2 })).status).toBe(404);
    expect((await call(a.stranger, "GET", `/receipts/${restReceipt.body.id}`)).status).toBe(404);
    expect((await issue(a.stranger, rest.id)).status).toBe(404);
    // an explicit receipts.view grant can read but not issue or reprint
    expect((await call(a.auditor, "GET", `/receipts/${restReceipt.body.id}`)).status).toBe(200);
    expect((await call(a.auditor, "POST", `/receipts/${restReceipt.body.id}/reprint`, { body: {} })).status).toBe(404);
    expect((await issue(a.auditor, (await pay(H, P1, "restaurant", 11)).id)).status).toBe(404);
    // list is filtered to what the caller may see
    const mine = await call(a.cashR, "GET", "/receipts?limit=100", { property: P1 });
    expect(mine.body.items.length).toBeGreaterThan(0);
    expect(mine.body.items.every((i: any) => i.businessUnitId === "restaurant")).toBe(true);
    const gm = await call(a.gm1, "GET", "/receipts?limit=100", { property: P1 });
    expect(new Set(gm.body.items.map((i: any) => i.businessUnitId))).toEqual(new Set(["restaurant", "bar"]));
    expect((await call(a.stranger, "GET", "/receipts")).body.items).toEqual([]);
    const denied = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "receipt.denied" } }));
    expect(denied).toBeGreaterThanOrEqual(5);
  });

  // ------------------------------------------------------------------ refunds
  it("a refund adds a linked note and never rewrites the original receipt; a cash void does the same; no receipt means no note", async () => {
    const p = await pay(H, P1, "restaurant", 410);
    const rc = await issue(a.cashR, p.id);
    const before = await withTenant(H.tenantId, (tx) => tx.receipt.findUniqueOrThrow({ where: { id: rc.body.id } }));
    expect((await call(a.gm1, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "wrong order" } })).status).toBe(200);
    const after = await withTenant(H.tenantId, (tx) => tx.receipt.findUniqueOrThrow({ where: { id: rc.body.id } }));
    expect(after.snapshot).toEqual(before.snapshot); // untouched
    expect(after.receiptNumber).toBe(before.receiptNumber);
    const detail = await call(a.cashR, "GET", `/receipts/${rc.body.id}`);
    expect(detail.body.paymentStatus).toBe("REFUNDED");
    expect(detail.body.refundNote.receiptNumber).toMatch(/^RN-/);
    const note = await call(a.cashR, "GET", `/receipts/${detail.body.refundNote.id}`);
    expect(note.body.kind).toBe("REFUND_NOTE");
    expect(note.body.originalReceiptId).toBe(rc.body.id);
    expect(note.body.snapshot.refund.originalReceiptNumber).toBe(rc.body.receiptNumber);
    expect(note.body.snapshot.refund.reason).toBe("wrong order");
    // issuing again after a refund still returns the ORIGINAL receipt (eligibility only matters for the first issue)
    expect((await issue(a.cashR, p.id)).body.id).toBe(rc.body.id);
    // a refund of a payment that never had a receipt creates no note
    const bare = await pay(H, P1, "restaurant", 55);
    await call(a.gm1, "PATCH", `/payments/${bare.id}/refund`, { property: P1, body: { reason: "no receipt" } });
    expect(await withTenant(H.tenantId, (tx) => tx.receipt.count({ where: { paymentId: bare.id } }))).toBe(0);
    // cash void path
    const order = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "W", status: "PAID" } }));
    const vp = await pay(H, P1, "restaurant", 120, { referenceType: "kitchen_order", referenceId: order.id });
    const vr = await issue(a.cashR, vp.id);
    await voidKitchenOrder(H.tenantId, order.id, { reason: "void", voidedByStaffId: a.gm1.staffId }, P1);
    expect((await call(a.cashR, "GET", `/receipts/${vr.body.id}`)).body.refundNote).toBeTruthy();
    // notes are idempotent and numbered in the same gap-free sequence
    const seqs = (await withTenant(H.tenantId, (tx) => tx.receipt.findMany({ where: { propertyId: P1 }, select: { sequenceNumber: true } }))).map((x) => x.sequenceNumber).sort((x, y) => x - y);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });

  // ------------------------------------------------------------------ print / reprint / immutability
  it("printable output, reprint history, and database immutability", async () => {
    const p = await pay(H, P1, "restaurant", 333, { subtotal: 300, taxAmount: 33 });
    const rc = await issue(a.cashR, p.id);
    const html = await call(a.cashR, "GET", `/receipts/${rc.body.id}/print`, { raw: true });
    expect(html.status).toBe(200);
    expect(html.body).toContain(rc.body.receiptNumber);
    expect(html.body).toContain("333.00");
    expect(html.body).toContain("Not a KRA eTIMS tax invoice");
    expect(html.body).not.toContain("REPRINT"); // preview is not a print
    const first = await call(a.cashR, "POST", `/receipts/${rc.body.id}/reprint`, { body: {} });
    expect(first.body.action).toBe("PRINTED");
    expect(first.body.html).not.toContain("REPRINT");
    const second = await call(a.cashR2, "POST", `/receipts/${rc.body.id}/reprint`, { body: { channel: "PRINT" } });
    expect(second.body.action).toBe("REPRINTED");
    expect(second.body.html).toContain("REPRINT 1");
    expect((await call(a.cashB, "POST", `/receipts/${rc.body.id}/reprint`, { body: {} })).status).toBe(404);
    const hist = (await call(a.cashR, "GET", `/receipts/${rc.body.id}`)).body.history.map((h: any) => h.action);
    expect(hist).toEqual(["ISSUED", "PRINTED", "REPRINTED"]);
    expect(await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "receipt.reprinted", resourceId: rc.body.id } }))).toBe(1);
    // immutable: no update, no direct delete - even for the application role
    await expect(withTenant(H.tenantId, (tx) => tx.receipt.update({ where: { id: rc.body.id }, data: { receiptNumber: "RC-999999" } }))).rejects.toThrow();
    await expect(withTenant(H.tenantId, (tx) => tx.receipt.deleteMany({ where: { id: rc.body.id } }))).rejects.toThrow();
    await expect(withTenant(H.tenantId, (tx) => tx.receiptEvent.deleteMany({ where: { receiptId: rc.body.id } }))).rejects.toThrow();
    expect((await call(a.cashR, "GET", `/receipts/by-payment/${p.id}`)).body.id).toBe(rc.body.id);
  });

  // ------------------------------------------------------------------ business date
  it("the snapshot records the business date that was active when the payment was made (null for anything before tracking)", async () => {
    const early = await pay(H, P1, "restaurant", 31);
    await new Promise((r) => setTimeout(r, 30));
    expect((await call(a.mgr, "PUT", "/business-date/timezone", { property: P1, body: { timezone: "Africa/Nairobi" } })).status).toBe(200);
    const init = await call(a.mgr, "POST", "/business-date/initialize", { property: P1, body: {} });
    expect(init.status).toBe(201);
    await new Promise((r) => setTimeout(r, 30));
    const late = await pay(H, P1, "restaurant", 32);
    const e = await issue(a.cashR, early.id);
    const l = await issue(a.cashR, late.id);
    expect(e.body.snapshot.payment.businessDate).toBeNull(); // history is not reinterpreted
    expect(e.body.snapshot.payment.businessDateBasis).toBe("BEFORE_TRACKING");
    expect(l.body.snapshot.payment.businessDate).toBe(init.body.currentBusinessDate);
  });
});
