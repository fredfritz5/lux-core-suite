import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// The payment provider is replaced by controllable stand-ins; everything else (database, RLS, triggers, authorization,
// services) is real. The provider's real error classes are kept so classification is exercised for real.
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
import { getRazzoPayPayment, refundRazzoPayPayment, RazzoPayHttpError } from "../../modules/payments/razzoPayClient.js";
import { voidKitchenOrder } from "../../modules/kitchen/kitchenService.js";
import { voidBarOrder } from "../../modules/bar/barOrderService.js";
import { voidCoffeeShopOrder } from "../../modules/coffeeShop/coffeeShopOrderService.js";
import { approvalClock } from "../../modules/approvals/approvalService.js";
import approvalRoutes from "../../modules/approvals/approvalRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-02 safety closure: (1) no refund pathway - including the refund a void performs - can bypass a configured approval
// policy; (2) the crash window between "the provider acted" and "we recorded it" is closed by reconciliation, never by a
// blind retry; (3) the provisional defaults are explicit and configurable.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";
const refundMock = vi.mocked(refundRazzoPayPayment);
const providerGet = vi.mocked(getRazzoPayPayment);

interface Actor {
  token: string;
  userId: string;
  staffId: string;
  role: string;
  tenantId: string;
  sessionId: string;
}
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
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  return { status: r.status, body };
}
async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}

describe("P2-02 safety closure (real Postgres, mocked payment provider)", { timeout: 240_000 }, () => {
  let H: TestTenant;
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};

  const newPayment = (propertyId: string, businessUnitId: string, amount: number, extra: Record<string, unknown> = {}) =>
    withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId, businessUnitId, amount, method: "CASH", status: "COMPLETED", ...extra } }));
  const gatewayPayment = (amount: number) => newPayment(P1, "restaurant", amount, { method: "MPESA", gatewayPaymentId: `gw_${Math.random().toString(36).slice(2)}` });
  const payment = (id: string) => withTenant(H.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id } }));
  const approval = (id: string) => withTenant(H.tenantId, (tx) => tx.approvalRequest.findUniqueOrThrow({ where: { id } }));
  const reqRefund = (who: Actor, paymentId: string) => call(who, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: paymentId, reason: "customer returned the item" } });
  const approve = (who: Actor, id: string) => call(who, "POST", `/approvals/${id}/approve`, { body: {} });
  const execute = (who: Actor, id: string) => call(who, "POST", `/approvals/${id}/execute`);
  const reconcile = (who: Actor, id: string, property?: string) => call(who, "POST", `/approvals/${id}/reconcile`, { property });
  const approvedRequest = async (paymentId: string) => {
    const r = await reqRefund(a.cashR, paymentId);
    expect(r.status).toBe(201);
    expect((await approve(a.mgrR, r.body.id)).status).toBe(200);
    return r.body.id as string;
  };
  // Simulates a process that died after claiming the attempt: the row is EXECUTING and nothing reported back.
  const strandExecuting = (id: string) =>
    withTenant(H.tenantId, (tx) => tx.approvalRequest.update({ where: { id }, data: { executionStatus: "EXECUTING", executionStartedAt: new Date(), executionAttempts: 1 } }));
  const later = (minutes: number) => {
    approvalClock.now = () => new Date(Date.now() + minutes * 60_000);
  };
  const policy = (extra: object = {}) => call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1, businessUnitId: "restaurant", directExecution: "REQUIRE_APPROVAL", ...extra } });

  beforeAll(async () => {
    H = await createTestTenant(2);
    [P1, P2] = H.propertyIds;
    for (const p of [P1, P2]) await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    await installUnit(H.tenantId, "bar", "ACTIVE", undefined, P1);
    await installUnit(H.tenantId, "coffee_shop", "ACTIVE", undefined, P1);
    await defineRole(H.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    await defineRole(H.tenantId, "MGR_R", ["restaurant.pos.refund", "restaurant.orders.settle"]);
    await defineRole(H.tenantId, "POLICY_ADMIN", ["approvals.policy.manage"]);
    for (const [n, role, p] of [["cashR", "CASHIER_R", P1], ["mgrR", "MGR_R", P1], ["mgrR2", "MGR_R", P1], ["pol", "POLICY_ADMIN", P1], ["gm1", "GM", P1], ["gm2", "GM", P2]] as [string, string, string][]) a[n] = await login(H.tenantId, role, p);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(approvalRoutes);
    app.use(paymentRoutes);
    app.use(errorHandler); // the real mapping, so APPROVAL_REQUIRED / REFUND_OUTCOME_UNKNOWN are exercised as clients see them
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 200_000);

  afterEach(() => {
    approvalClock.now = () => new Date();
    refundMock.mockReset();
    providerGet.mockReset();
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await withTenant(H.tenantId, async (tx) => {
      await tx.approvalRequest.deleteMany({ where: { tenantId: H.tenantId } });
      await tx.approvalPolicy.deleteMany({ where: { tenantId: H.tenantId } });
      await tx.kitchenOrder.deleteMany({ where: { tenantId: H.tenantId } });
      await tx.barOrder.deleteMany({ where: { tenantId: H.tenantId } });
      await tx.coffeeShopOrder.deleteMany({ where: { tenantId: H.tenantId } });
      await tx.payment.deleteMany({ where: { tenantId: H.tenantId } });
    }).catch(() => undefined);
    await destroyTestTenant(H.tenantId);
  }, 120_000);

  // ------------------------------------------------------------------ 1. no refund pathway bypasses a policy
  describe("a configured approval policy cannot be circumvented by another endpoint", () => {
    let policyId: string;

    it("without a policy every void and refund works exactly as before", async () => {
      const k = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "Walk-in", status: "PAID" } }));
      const p = await newPayment(P1, "restaurant", 300, { referenceType: "kitchen_order", referenceId: k.id });
      await voidKitchenOrder(H.tenantId, k.id, { reason: "no policy configured", voidedByStaffId: a.mgrR.staffId }, P1);
      expect((await payment(p.id)).status).toBe("REFUNDED");
      const direct = await newPayment(P1, "restaurant", 40);
      expect((await call(a.mgrR, "PATCH", `/payments/${direct.id}/refund`, { property: P1, body: { reason: "ok" } })).status).toBe(200);
    });

    it("with a REQUIRE_APPROVAL policy the direct refund route, and the kitchen / bar / coffee-shop voids, are all refused before anything changes", async () => {
      const made = await policy();
      expect(made.status).toBe(201);
      policyId = made.body.id;

      const direct = await newPayment(P1, "restaurant", 120);
      const route = await call(a.mgrR, "PATCH", `/payments/${direct.id}/refund`, { property: P1, body: { reason: "try" } });
      expect(route.status).toBe(409);
      expect(route.body.code).toBe("APPROVAL_REQUIRED");
      expect((await payment(direct.id)).status).toBe("COMPLETED");

      const k = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "Walk-in", status: "PAID" } }));
      const kp = await newPayment(P1, "restaurant", 130, { referenceType: "kitchen_order", referenceId: k.id });
      await expect(voidKitchenOrder(H.tenantId, k.id, { reason: "bypass attempt", voidedByStaffId: a.mgrR.staffId }, P1)).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
      expect((await payment(kp.id)).status).toBe("COMPLETED");
      expect((await withTenant(H.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: k.id } }))).status).toBe("PAID"); // not voided either

      // the same policy scope is per unit: a bar void is not affected by a restaurant policy...
      const b = await withTenant(H.tenantId, (tx) => tx.barOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, status: "PAID" } }));
      const bp = await newPayment(P1, "bar", 90, { referenceType: "bar_order", referenceId: b.id });
      await voidBarOrder(H.tenantId, b.id, { reason: "different unit", voidedByStaffId: a.mgrR.staffId }, P1);
      expect((await payment(bp.id)).status).toBe("REFUNDED");
      // ...until a policy covers the bar as well
      expect((await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1, businessUnitId: "bar", directExecution: "REQUIRE_APPROVAL" } })).status).toBe(201);
      const b2 = await withTenant(H.tenantId, (tx) => tx.barOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, status: "PAID" } }));
      const bp2 = await newPayment(P1, "bar", 91, { referenceType: "bar_order", referenceId: b2.id });
      await expect(voidBarOrder(H.tenantId, b2.id, { reason: "blocked", voidedByStaffId: a.mgrR.staffId }, P1)).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
      expect((await payment(bp2.id)).status).toBe("COMPLETED");
      expect((await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1, businessUnitId: "coffee_shop", directExecution: "REQUIRE_APPROVAL" } })).status).toBe(201);
      const c = await withTenant(H.tenantId, (tx) => tx.coffeeShopOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, status: "PAID" } as any }));
      const cp = await newPayment(P1, "coffee_shop", 50, { referenceType: "coffee_shop_order", referenceId: c.id });
      await expect(voidCoffeeShopOrder(H.tenantId, c.id, { reason: "blocked", voidedByStaffId: a.mgrR.staffId }, P1)).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
      expect((await payment(cp.id)).status).toBe("COMPLETED");
    });

    it("the approval path still works, and afterwards the order's void proceeds", async () => {
      const k = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "Walk-in", status: "PAID" } }));
      const kp = await newPayment(P1, "restaurant", 140, { referenceType: "kitchen_order", referenceId: k.id });
      const id = await approvedRequest(kp.id);
      expect((await execute(a.mgrR2, id)).status).toBe(200);
      expect((await payment(kp.id)).status).toBe("REFUNDED");
      await voidKitchenOrder(H.tenantId, k.id, { reason: "refund already approved and carried out", voidedByStaffId: a.mgrR.staffId }, P1);
      expect((await withTenant(H.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: k.id } }))).status).toBe("VOIDED");
    });

    it("a fabricated approval id cannot be used to skip the gate; an unauthorized caller still sees the plain refusal", async () => {
      const p = await newPayment(P1, "restaurant", 150);
      const { refundPayment } = await import("../../modules/payments/paymentService.js");
      await expect(refundPayment(H.tenantId, p.id, { reason: "forged", refundedByStaffId: a.mgrR.staffId }, P1, a.mgrR.role, a.mgrR.userId, { approvalId: "not-a-real-approval" })).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
      expect((await call(a.cashR, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "x" } })).status).toBe(403); // not 409: no policy hint to the unauthorized
      expect((await payment(p.id)).status).toBe("COMPLETED");
    });

    it("an inactive policy releases the gate", async () => {
      for (const pol of (await call(a.pol, "GET", "/approval-policies", { property: P1 })).body.items) {
        await call(a.pol, "PATCH", `/approval-policies/${pol.id}`, { property: P1, body: { status: "INACTIVE", expectedVersion: pol.version } });
      }
      const p = await newPayment(P1, "restaurant", 60);
      expect((await call(a.mgrR, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "released" } })).status).toBe(200);
      void policyId;
    });
  });

  // ------------------------------------------------------------------ 2. the crash window
  describe("crash window: interrupted and uncertain executions are reconciled, never blindly retried", () => {
    it("an interrupted attempt blocks everything until it is stale, then reconciliation finds the refund did NOT happen and a retry becomes safe", async () => {
      const p = await newPayment(P1, "restaurant", 71);
      const id = await approvedRequest(p.id);
      await strandExecuting(id);
      expect((await execute(a.mgrR, id)).body.code).toBe("EXECUTION_IN_PROGRESS"); // fresh: someone may still be working
      expect((await reconcile(a.mgrR, id)).body.code).toBe("EXECUTION_IN_PROGRESS");
      later(60);
      expect((await execute(a.mgrR, id)).body.code).toBe("RECONCILIATION_REQUIRED"); // stale: never auto-retried
      const rec = await reconcile(a.mgrR, id);
      expect(rec.status).toBe(200);
      expect(rec.body.outcome).toBe("NOT_EXECUTED");
      expect(rec.body.approval.execution.status).toBe("EXECUTION_FAILED");
      expect(rec.body.approval.execution.uncertain).toBe(false);
      expect((await payment(p.id)).status).toBe("COMPLETED");
      expect((await execute(a.mgrR, id)).status).toBe(200); // now provably safe
      expect((await payment(p.id)).status).toBe("REFUNDED");
      const refunds = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.refunded", resourceId: p.id } }));
      expect(refunds).toBe(1);
    });

    it("the refund committed but the outcome was never recorded: reconciliation closes the request as EXECUTED without a second refund", async () => {
      const p = await newPayment(P1, "restaurant", 72);
      const id = await approvedRequest(p.id);
      await strandExecuting(id);
      // the crash happened AFTER the refund committed
      await withTenant(H.tenantId, (tx) => tx.payment.update({ where: { id: p.id }, data: { status: "REFUNDED", refundedAt: new Date(), refundReason: "committed before the crash" } }));
      later(60);
      const rec = await reconcile(a.mgrR2, id);
      expect(rec.body.outcome).toBe("EXECUTED");
      const row = await approval(id);
      expect(row.executionStatus).toBe("EXECUTED");
      expect(row.resultResourceId).toBe(p.id);
      expect(row.executionUncertain).toBe(false);
      expect((await execute(a.mgrR, id)).body.code).toBe("ALREADY_EXECUTED");
      expect(refundMock).not.toHaveBeenCalled();
      const actions = (await withTenant(H.tenantId, (tx) => tx.approvalEvent.findMany({ where: { approvalRequestId: id }, orderBy: { createdAt: "asc" } }))).map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(["RECONCILIATION_STARTED", "RECONCILED_EXECUTED"]));
    });

    it("a provider timeout is UNCERTAIN: recorded, never retried blindly, and it does not expire", async () => {
      const p = await gatewayPayment(210);
      const id = await approvedRequest(p.id);
      refundMock.mockRejectedValueOnce(new Error("The operation was aborted due to timeout"));
      const first = await execute(a.mgrR, id);
      expect(first.status).toBe(502);
      expect(first.body.details.approval.execution.uncertain).toBe(true);
      expect(first.body.details.approval.execution.needsReconciliation).toBe(true);
      expect((await payment(p.id)).status).toBe("COMPLETED"); // we did not guess
      expect(refundMock).toHaveBeenCalledTimes(1);
      // a plain retry is refused and the provider is NOT called again
      expect((await execute(a.mgrR, id)).body.code).toBe("RECONCILIATION_REQUIRED");
      expect(refundMock).toHaveBeenCalledTimes(1);
      // an uncertain request does not lapse, in the service or in the database
      later(24 * 60 * 5);
      const view = await call(a.mgrR, "GET", `/approvals/${id}`);
      expect(view.body.status).toBe("APPROVED");
      expect(view.body.effectiveStatus).toBe("APPROVED");
      await expect(withTenant(H.tenantId, (tx) => tx.approvalRequest.update({ where: { id }, data: { status: "EXPIRED", expiredAt: new Date() } }))).rejects.toThrow(/cannot expire/);
      const uncertainAudit = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.refund_outcome_uncertain", resourceId: p.id } }));
      expect(uncertainAudit).toBe(1);
    });

    it("reconciliation asks the provider (read-only): still settled -> not executed -> a deliberate retry is allowed", async () => {
      const p = await gatewayPayment(211);
      const id = await approvedRequest(p.id);
      refundMock.mockRejectedValueOnce(new Error("socket hang up"));
      await execute(a.mgrR, id);
      providerGet.mockResolvedValueOnce({ status: "SUCCESS" } as any);
      const rec = await reconcile(a.mgrR, id);
      expect(rec.body.outcome).toBe("NOT_EXECUTED");
      expect(refundMock).toHaveBeenCalledTimes(1); // reconciliation never refunds
      refundMock.mockResolvedValueOnce({ id: "r1", status: "SUCCESS" } as any);
      expect((await execute(a.mgrR, id)).status).toBe(200);
      expect(refundMock).toHaveBeenCalledTimes(2);
      expect((await payment(p.id)).status).toBe("REFUNDED");
      expect((await approval(id)).executionStatus).toBe("EXECUTED");
    });

    it("the provider DID refund: the local record catches up with NO second provider call", async () => {
      const p = await gatewayPayment(212);
      const id = await approvedRequest(p.id);
      refundMock.mockRejectedValueOnce(new Error("connection reset after send"));
      await execute(a.mgrR, id);
      providerGet.mockResolvedValueOnce({ status: "REFUNDED" } as any);
      const rec = await reconcile(a.mgrR2, id);
      expect(rec.body.outcome).toBe("EXECUTED");
      expect(refundMock).toHaveBeenCalledTimes(1); // only the original (uncertain) attempt ever reached the provider
      const after = await payment(p.id);
      expect(after.status).toBe("REFUNDED");
      expect((await approval(id)).executionStatus).toBe("EXECUTED");
      const audit = await withTenant(H.tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId: H.tenantId, action: "payment.refunded", resourceId: p.id } }));
      expect(audit.length).toBe(1);
      expect((audit[0].metadata as any).source).toBe("reconciled");
    });

    it("provider unreachable or partial during reconciliation: nothing changes, the request stays blocked for a person", async () => {
      const p = await gatewayPayment(213);
      const id = await approvedRequest(p.id);
      refundMock.mockRejectedValueOnce(new Error("timeout"));
      await execute(a.mgrR, id);
      providerGet.mockRejectedValueOnce(new Error("provider unreachable"));
      const down = await reconcile(a.mgrR, id);
      expect(down.status).toBe(409);
      expect(down.body.code).toBe("OUTCOME_UNKNOWN");
      providerGet.mockResolvedValueOnce({ status: "PARTIALLY_REFUNDED" } as any);
      const partial = await reconcile(a.mgrR, id);
      expect(partial.body.code).toBe("OUTCOME_UNKNOWN");
      const row = await approval(id);
      expect(row.executionStatus).toBe("EXECUTION_FAILED");
      expect(row.executionUncertain).toBe(true);
      expect((await payment(p.id)).status).toBe("COMPLETED");
      expect((await execute(a.mgrR, id)).body.code).toBe("RECONCILIATION_REQUIRED");
      expect(refundMock).toHaveBeenCalledTimes(1);
    });

    it("a definite provider rejection (4xx) is a plain, retryable failure - not uncertain", async () => {
      const p = await gatewayPayment(214);
      const id = await approvedRequest(p.id);
      refundMock.mockRejectedValueOnce(new RazzoPayHttpError("Razzo Pay request failed: 422", 422));
      const first = await execute(a.mgrR, id);
      expect(first.status).toBe(502);
      expect(first.body.details.approval.execution.uncertain).toBe(false);
      refundMock.mockResolvedValueOnce({ id: "r2", status: "SUCCESS" } as any);
      expect((await execute(a.mgrR, id)).status).toBe(200);
    });

    it("who may reconcile: decision authority for the payment's own branch and unit only", async () => {
      const p = await newPayment(P1, "restaurant", 73);
      const id = await approvedRequest(p.id);
      await strandExecuting(id);
      later(60);
      expect((await reconcile(a.cashR, id)).status).toBe(404); // the requester has no refund authority
      expect((await reconcile(a.gm2, id)).status).toBe(404); // another branch
      expect((await reconcile(a.gm2, id, P2)).status).toBe(404);
      expect((await reconcile(a.gm1, id)).status).toBe(200);
    });
  });

  // ------------------------------------------------------------------ 3. provisional defaults
  describe("provisional defaults are explicit and configurable", () => {
    afterEach(() => {
      delete process.env.APPROVAL_DEFAULT_VALIDITY_HOURS;
      delete process.env.APPROVAL_EXECUTION_STALE_MINUTES;
    });

    it("lists the defaults and where they come from; the setting applies to NEW requests only; invalid values fall back safely", async () => {
      const listed = await call(a.pol, "GET", "/approval-policies", { property: P1 });
      expect(listed.body.defaults).toMatchObject({ validityHours: 24, validityHoursSource: "built-in provisional default", executionStaleMinutes: 15 });

      const hours = async () => {
        const p = await newPayment(P1, "restaurant", 10 + Math.floor(Math.random() * 80));
        const r = await reqRefund(a.cashR, p.id);
        return Math.round((new Date(r.body.expiresAt).getTime() - new Date(r.body.createdAt).getTime()) / 3_600_000);
      };
      expect(await hours()).toBe(24);
      process.env.APPROVAL_DEFAULT_VALIDITY_HOURS = "6";
      expect(await hours()).toBe(6);
      expect((await call(a.pol, "GET", "/approval-policies", { property: P1 })).body.defaults.validityHoursSource).toBe("environment");
      process.env.APPROVAL_DEFAULT_VALIDITY_HOURS = "0"; // invalid -> back to the default, never "no expiry"
      expect(await hours()).toBe(24);
      process.env.APPROVAL_DEFAULT_VALIDITY_HOURS = "abc";
      expect(await hours()).toBe(24);
    });

    it("a policy's own validity beats the default; expiry applies to pending and unexecuted-approved requests only", async () => {
      process.env.APPROVAL_DEFAULT_VALIDITY_HOURS = "6";
      const made = await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1, businessUnitId: "restaurant", expiresAfterHours: 2, directExecution: "ALLOW" } });
      expect(made.status).toBe(201);
      const p = await newPayment(P1, "restaurant", 17);
      const r = await reqRefund(a.cashR, p.id);
      expect(Math.round((new Date(r.body.expiresAt).getTime() - new Date(r.body.createdAt).getTime()) / 3_600_000)).toBe(2);
      later(3 * 60);
      expect((await call(a.cashR, "GET", `/approvals/${r.body.id}`)).body.status).toBe("EXPIRED");
      await call(a.pol, "PATCH", `/approval-policies/${made.body.id}`, { property: P1, body: { status: "INACTIVE", expectedVersion: 1 } });
    });

    it("the stale-attempt window is configurable", async () => {
      process.env.APPROVAL_EXECUTION_STALE_MINUTES = "1";
      const p = await newPayment(P1, "restaurant", 18);
      const id = await approvedRequest(p.id);
      await strandExecuting(id);
      later(2);
      expect((await execute(a.mgrR, id)).body.code).toBe("RECONCILIATION_REQUIRED");
      process.env.APPROVAL_EXECUTION_STALE_MINUTES = "9999"; // out of range -> built-in 15
      later(2);
      expect((await execute(a.mgrR, id)).body.code).toBe("EXECUTION_IN_PROGRESS");
    });
  });
});
