import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

vi.mock("../../modules/payments/razzoPayClient.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../modules/payments/razzoPayClient.js")>();
  return { ...actual, refundRazzoPayPayment: vi.fn(), getRazzoPayPayment: vi.fn() };
});

import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { errorHandler } from "../../shared/http/errorHandler.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { getRazzoPayPayment, refundRazzoPayPayment } from "../../modules/payments/razzoPayClient.js";
import { voidKitchenOrder } from "../../modules/kitchen/kitchenService.js";
import { voidBarOrder } from "../../modules/bar/barOrderService.js";
import { voidCoffeeShopOrder } from "../../modules/coffeeShop/coffeeShopOrderService.js";
import { voidAppointment } from "../../modules/spa/spaAppointmentService.js";
import approvalRoutes from "../../modules/approvals/approvalRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-03 stabilization: a provider-paid sale is never marked refunded because its order was voided, and a refund the
// provider has not confirmed is never reported as money returned. Covers Kitchen/Restaurant, Bar, Coffee Shop and Spa.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";
const refundMock = vi.mocked(refundRazzoPayPayment);
const providerGet = vi.mocked(getRazzoPayPayment);

interface Actor { token: string; userId: string; staffId: string; role: string; tenantId: string; sessionId: string }
async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role, tenantId, sessionId: result.sessionId };
}
async function call(a: Actor, method: string, path: string, opts: { property?: string; body?: object } = {}) {
  const h: Record<string, string> = { Authorization: `Bearer ${a.token}` };
  if (opts.property) h["x-property-id"] = opts.property;
  if (opts.body) h["Content-Type"] = "application/json";
  const r = await fetch(`${baseUrl}${path}`, { method, headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let body: any = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body };
}
async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}

describe("P2-03 refund / void truthfulness (real Postgres, mocked provider)", { timeout: 240_000 }, () => {
  let H: TestTenant;
  let P1: string;
  const a: Record<string, Actor> = {};
  const gw = () => `gw_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  const pay = (bu: string, amount: number, extra: Record<string, unknown> = {}) =>
    withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: bu, amount, method: "CASH", status: "COMPLETED", ...extra } }));
  const payment = (id: string) => withTenant(H.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id } }));
  const kitchenOrder = () => withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "Walk-in", status: "PAID" } }));
  const barOrder = () => withTenant(H.tenantId, (tx) => tx.barOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, status: "PAID" } }));
  const coffeeOrder = () => withTenant(H.tenantId, (tx) => tx.coffeeShopOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, status: "PAID" } as any }));
  const spaAppointment = async () =>
    withTenant(H.tenantId, async (tx) => {
      const cat = await tx.spaTreatmentCategory.create({ data: { tenantId: H.tenantId, propertyId: P1, name: `Cat ${Math.random()}` } as any });
      const tr = await tx.spaTreatment.create({ data: { tenantId: H.tenantId, propertyId: P1, categoryId: cat.id, name: "Massage", durationMinutes: 60, price: 5000 } });
      return tx.spaAppointment.create({ data: { tenantId: H.tenantId, propertyId: P1, treatmentId: tr.id, startTime: new Date(), endsAt: new Date(Date.now() + 3_600_000), status: "PAID", price: 5000 } });
    });
  const voidArgs = (): [{ reason: string; voidedByStaffId: string }, string] => [{ reason: "customer changed mind", voidedByStaffId: a.gm.staffId }, P1];

  beforeAll(async () => {
    H = await createTestTenant(1);
    [P1] = H.propertyIds;
    for (const u of ["restaurant", "bar", "coffee_shop", "spa"]) await installUnit(H.tenantId, u, "ACTIVE", undefined, P1);
    await defineRole(H.tenantId, "POLICY_ADMIN", ["approvals.policy.manage"]);
    await defineRole(H.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    a.gm = await login(H.tenantId, "GM", P1);
    a.gm2 = await login(H.tenantId, "GM", P1);
    a.pol = await login(H.tenantId, "POLICY_ADMIN", P1);
    a.cash = await login(H.tenantId, "CASHIER_R", P1);
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(approvalRoutes);
    app.use(paymentRoutes);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 200_000);

  afterEach(() => {
    refundMock.mockReset();
    providerGet.mockReset();
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await withTenant(H.tenantId, async (tx) => {
      for (const m of ["kitchenOrder", "barOrder", "coffeeShopOrder", "spaAppointment", "spaTreatment", "spaTreatmentCategory"] as const) await (tx as any)[m].deleteMany({ where: { tenantId: H.tenantId } });
      await tx.payment.deleteMany({ where: { tenantId: H.tenantId } });
    }).catch(() => undefined);
    await destroyTestTenant(H.tenantId);
  }, 120_000);

  // ---------------------------------------------------------------- voids never fake a provider refund
  const cases = [
    { name: "Kitchen / Restaurant", bu: "restaurant", ref: "kitchen_order", make: kitchenOrder, run: (id: string) => voidKitchenOrder(H.tenantId, id, ...voidArgs()), read: (id: string) => withTenant(H.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id } })), done: "VOIDED" },
    { name: "Bar", bu: "bar", ref: "bar_order", make: barOrder, run: (id: string) => voidBarOrder(H.tenantId, id, ...voidArgs()), read: (id: string) => withTenant(H.tenantId, (tx) => tx.barOrder.findUniqueOrThrow({ where: { id } })), done: "VOIDED" },
    { name: "Coffee Shop", bu: "coffee_shop", ref: "coffee_shop_order", make: coffeeOrder, run: (id: string) => voidCoffeeShopOrder(H.tenantId, id, ...voidArgs()), read: (id: string) => withTenant(H.tenantId, (tx) => tx.coffeeShopOrder.findUniqueOrThrow({ where: { id } })), done: "VOIDED" },
    { name: "Spa", bu: "spa", ref: "spa_appointment", make: spaAppointment, run: (id: string) => voidAppointment(H.tenantId, id, ...voidArgs()), read: (id: string) => withTenant(H.tenantId, (tx) => tx.spaAppointment.findUniqueOrThrow({ where: { id } })), done: "CANCELLED" },
  ];

  for (const c of cases) {
    it(`${c.name}: a provider-paid sale cannot be voided (nothing is marked refunded); cash still reverses locally; after a real provider refund the void proceeds`, async () => {
      // provider-paid -> refused before anything changes
      const order = await c.make();
      const p = await pay(c.bu, 400, { method: "MPESA", gatewayPaymentId: gw(), referenceType: c.ref, referenceId: order.id });
      await expect(c.run(order.id)).rejects.toMatchObject({ code: "PROVIDER_REFUND_REQUIRED" });
      expect((await payment(p.id)).status).toBe("COMPLETED"); // NOT marked refunded
      expect((await c.read(order.id) as any).status).toBe("PAID"); // order untouched
      // refund through the shared service (provider confirms) -> the void now goes through
      refundMock.mockResolvedValueOnce({ id: "rf", status: "SUCCESS" } as any);
      const refunded = await call(a.gm, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "order voided" } });
      expect(refunded.status).toBe(200);
      expect(refundMock).toHaveBeenCalledTimes(1);
      await c.run(order.id);
      expect((await c.read(order.id) as any).status).toBe(c.done);
      expect((await payment(p.id)).status).toBe("REFUNDED");

      // cash: the existing truthful local reversal is preserved
      const cashOrder = await c.make();
      const cp = await pay(c.bu, 150, { referenceType: c.ref, referenceId: cashOrder.id });
      await c.run(cashOrder.id);
      expect((await payment(cp.id)).status).toBe("REFUNDED");
      expect((await c.read(cashOrder.id) as any).status).toBe(c.done);
    });
  }

  it("Spa: an approval policy cannot be bypassed through the void path (direct regression)", async () => {
    const made = await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1, businessUnitId: "spa", directExecution: "REQUIRE_APPROVAL" } });
    expect(made.status).toBe(201);
    const appt = await spaAppointment();
    const p = await pay("spa", 5000, { referenceType: "spa_appointment", referenceId: appt.id });
    await expect(voidAppointment(H.tenantId, appt.id, ...voidArgs())).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    expect((await payment(p.id)).status).toBe("COMPLETED");
    expect((await withTenant(H.tenantId, (tx) => tx.spaAppointment.findUniqueOrThrow({ where: { id: appt.id } }))).status).toBe("PAID");
    // approval path -> executes -> void proceeds
    const req = await call(a.gm, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "spa treatment cancelled" } });
    expect(req.status).toBe(201);
    expect((await call(a.gm2, "POST", `/approvals/${req.body.id}/approve`, { body: {} })).status).toBe(200);
    expect((await call(a.gm2, "POST", `/approvals/${req.body.id}/execute`)).status).toBe(200);
    expect((await payment(p.id)).status).toBe("REFUNDED");
    await voidAppointment(H.tenantId, appt.id, ...voidArgs());
    expect((await withTenant(H.tenantId, (tx) => tx.spaAppointment.findUniqueOrThrow({ where: { id: appt.id } }))).status).toBe("CANCELLED");
    await call(a.pol, "PATCH", `/approval-policies/${made.body.id}`, { property: P1, body: { status: "INACTIVE", expectedVersion: 1 } });
  });

  // ---------------------------------------------------------------- the provider's refund status is respected
  it("a refund the provider has only ACCEPTED (pending) is never reported as returned; a provider rejection is a certain, retryable failure", async () => {
    const p = await pay("restaurant", 321, { method: "MPESA", gatewayPaymentId: gw() });
    refundMock.mockResolvedValueOnce({ id: "rf1", status: "PENDING" } as any);
    const pending = await call(a.gm, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "pending test" } });
    expect(pending.status).toBe(202);
    expect(pending.body.code).toBe("REFUND_PENDING");
    expect((await payment(p.id)).status).toBe("COMPLETED"); // the books do not claim money came back
    expect(await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.refund_pending", resourceId: p.id } }))).toBe(1);
    expect(await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.refunded", resourceId: p.id } }))).toBe(0);

    const q = await pay("restaurant", 322, { method: "MPESA", gatewayPaymentId: gw() });
    refundMock.mockResolvedValueOnce({ id: "rf2", status: "FAILED" } as any);
    const failed = await call(a.gm, "PATCH", `/payments/${q.id}/refund`, { property: P1, body: { reason: "rejected test" } });
    expect(failed.status).toBe(502);
    expect(failed.body.code).toBe("PROVIDER_REFUND_FAILED");
    expect((await payment(q.id)).status).toBe("COMPLETED");
    refundMock.mockResolvedValueOnce({ id: "rf3", status: "SUCCESS" } as any);
    expect((await call(a.gm, "PATCH", `/payments/${q.id}/refund`, { property: P1, body: { reason: "retry after rejection" } })).status).toBe(200);
    expect((await payment(q.id)).status).toBe("REFUNDED");
  });

  it("approval path: a pending provider refund is unconfirmed (blocked from retry) until reconciliation sees the provider report REFUNDED - no second refund", async () => {
    const p = await pay("restaurant", 323, { method: "MPESA", gatewayPaymentId: gw() });
    const req = await call(a.cash, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "customer returned item" } });
    expect(req.status).toBe(201);
    expect((await call(a.gm, "POST", `/approvals/${req.body.id}/approve`, { body: {} })).status).toBe(200);
    refundMock.mockResolvedValueOnce({ id: "rf4", status: "PROCESSING" } as any);
    const first = await call(a.gm2, "POST", `/approvals/${req.body.id}/execute`);
    expect(first.status).toBe(502);
    expect(first.body.details.approval.execution.uncertain).toBe(true);
    expect((await payment(p.id)).status).toBe("COMPLETED");
    expect((await call(a.gm2, "POST", `/approvals/${req.body.id}/execute`)).body.code).toBe("RECONCILIATION_REQUIRED");
    expect(refundMock).toHaveBeenCalledTimes(1);
    providerGet.mockResolvedValueOnce({ status: "PROCESSING" } as any);
    expect((await call(a.gm2, "POST", `/approvals/${req.body.id}/reconcile`)).body.code).toBe("OUTCOME_UNKNOWN"); // still not confirmed
    providerGet.mockResolvedValueOnce({ status: "REFUNDED" } as any);
    const done = await call(a.gm2, "POST", `/approvals/${req.body.id}/reconcile`);
    expect(done.body.outcome).toBe("EXECUTED");
    expect((await payment(p.id)).status).toBe("REFUNDED");
    expect(refundMock).toHaveBeenCalledTimes(1);
  });
});
