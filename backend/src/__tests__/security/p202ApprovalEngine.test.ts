import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { assignRole, revokeAssignment } from "../../modules/staff/roleAssignmentService.js";
import { runWithRequestContext } from "../../shared/audit/requestContext.js";
import { recordGenericPayment } from "../../modules/payments/paymentService.js";
import { hasPermissionInContext } from "../../modules/permissions/accessControl.js";
import { effectiveResourcesAtBranchUncached } from "../../modules/permissions/authorityCeiling.js";
import { attributeToCashierSession } from "../../modules/cashierSessions/attribution.js";
import approvalRoutes from "../../modules/approvals/approvalRoutes.js";
import { approvalClock } from "../../modules/approvals/approvalService.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-02 — shared approval engine. Real PostgreSQL, real RLS, real middleware chain, real triggers and CHECKs. The one
// integrated operation (PAYMENT_REFUND) runs through the real refundPayment service, so "approved" and "refunded" are
// observed as two separate facts.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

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

async function newPayment(t: TestTenant, propertyId: string, businessUnitId: string, amount: number, extra: Record<string, unknown> = {}) {
  return withTenant(t.tenantId, (tx) => tx.payment.create({ data: { tenantId: t.tenantId, propertyId, businessUnitId, amount, method: "CASH", status: "COMPLETED", ...extra } }));
}
const payment = (t: TestTenant, id: string) => withTenant(t.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id } }));
const approval = (t: TestTenant, id: string) => withTenant(t.tenantId, (tx) => tx.approvalRequest.findUniqueOrThrow({ where: { id } }));

describe("P2-02 — shared approval engine (real Postgres)", { timeout: 240_000 }, () => {
  let H: TestTenant; // hotel group: 2 branches; accommodation+restaurant+bar @P1, restaurant @P2
  let R: TestTenant; // restaurant-only
  let A: TestTenant; // accommodation-only
  let U: TestTenant; // unrelated organization
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};
  let hOwner: { userId: string; role: string; unrestricted: true };

  const reqRefund = (who: Actor, paymentId: string, reason = "guest overcharged", property?: string) => call(who, "POST", "/approvals", { property, body: { operationType: "PAYMENT_REFUND", subjectId: paymentId, reason } });
  const approve = (who: Actor, id: string, property?: string, note?: string) => call(who, "POST", `/approvals/${id}/approve`, { property, body: { note } });
  const reject = (who: Actor, id: string, note?: string, property?: string) => call(who, "POST", `/approvals/${id}/reject`, { property, body: { note } });
  const execute = (who: Actor, id: string, property?: string) => call(who, "POST", `/approvals/${id}/execute`, { property });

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

    for (const t of [H, R]) {
      await defineRole(t.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
      await defineRole(t.tenantId, "MGR_R", ["restaurant.pos.refund", "restaurant.orders.settle"]);
    }
    await defineRole(H.tenantId, "CASHIER_B", ["bar.orders.settle"]);
    await defineRole(H.tenantId, "MGR_B", ["bar.pos.refund", "bar.orders.settle"]);
    await defineRole(H.tenantId, "POLICY_ADMIN", ["approvals.policy.manage"]);
    await defineRole(H.tenantId, "NOBODY", ["maintenance_report"]);

    hOwner = { userId: await createTestUser(H.tenantId, "OWNER"), role: "OWNER", unrestricted: true };
    a.owner = await login(H.tenantId, "OWNER", null);
    for (const [n, role, p] of [
      ["cashR", "CASHIER_R", P1], ["cashR2", "CASHIER_R", P1], ["cashB", "CASHIER_B", P1], ["mgrR", "MGR_R", P1], ["mgrR2", "MGR_R", P1], ["mgrB", "MGR_B", P1],
      ["gm1", "GM", P1], ["gm1b", "GM", P1], ["gm2", "GM", P2], ["nobody", "NOBODY", P1], ["multi", "NOBODY", P1], ["rev", "NOBODY", P1], ["pol", "POLICY_ADMIN", P1], ["cashP2", "CASHIER_R", P2],
    ] as [string, string, string][]) a[n] = await login(H.tenantId, role, p);
    a.rCash = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.rMgr = await login(R.tenantId, "MGR_R", R.propertyIds[0]);
    a.aFd = await login(A.tenantId, "FRONT_DESK", A.propertyIds[0]);
    a.aGm = await login(A.tenantId, "GM", A.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);

    // multi-role staff: primary role grants nothing here; unit-scoped assignments carry the authority
    await assignRole(H.tenantId, hOwner, a.multi.staffId, { roleKey: "CASHIER_R", propertyId: P1 }, undefined);
    await assignRole(H.tenantId, hOwner, a.multi.staffId, { roleKey: "MGR_B", propertyId: P1 }, undefined);
    await assignRole(H.tenantId, hOwner, a.multi.staffId, { roleKey: "MGR_R", propertyId: P2 }, undefined); // restaurant refund authority at P2 ONLY
    await assignRole(H.tenantId, hOwner, a.rev.staffId, { roleKey: "MGR_R", propertyId: P1 }, undefined);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(cashierSessionRoutes);
    app.use(approvalRoutes);
    app.use(paymentRoutes);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: String(err) });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 200_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R, A, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.approvalRequest.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.approvalPolicy.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.payment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.cashierSession.deleteMany({ where: { tenantId: t.tenantId } });
      }).catch(() => undefined);
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ------------------------------------------------------------------ 1,2 standalone organizations, full lifecycle
  it("Restaurant-only organization: request -> approve -> execute; approval and refund are separate facts", async () => {
    const p = await newPayment(R, R.propertyIds[0], "restaurant", 450);
    const r = await reqRefund(a.rCash, p.id);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("PENDING");
    expect(r.body.policyId).toBeNull(); // no policy configured: defaults only
    expect(r.body.amount).toBe("450.00");
    // approving does NOT touch the money
    const ok = await approve(a.rMgr, r.body.id);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("APPROVED");
    expect(ok.body.execution.status).toBe("NOT_EXECUTED");
    expect((await payment(R, p.id)).status).toBe("COMPLETED");
    const done = await execute(a.rMgr, r.body.id);
    expect(done.status).toBe(200);
    expect(done.body.execution.status).toBe("EXECUTED");
    expect(done.body.execution.resultResourceId).toBe(p.id);
    const after = await payment(R, p.id);
    expect(after.status).toBe("REFUNDED");
    expect(after.refundReason).toBe("guest overcharged");
  });

  it("Accommodation-only organization: front desk requests, General Manager approves and executes (no restaurant installed)", async () => {
    const p = await newPayment(A, A.propertyIds[0], "accommodation", 3000);
    const r = await reqRefund(a.aFd, p.id, "booking cancelled in error");
    expect(r.status).toBe(201);
    // the requester holds `payments` (collect) but not refund authority: cannot decide or execute their own request
    expect((await approve(a.aFd, r.body.id)).body.code).toBe("SELF_APPROVAL_FORBIDDEN");
    expect((await approve(a.aGm, r.body.id)).status).toBe(200);
    expect((await execute(a.aFd, r.body.id)).status).toBe(403); // approved, but the requester has no refund authority to run it
    expect((await execute(a.aGm, r.body.id)).status).toBe(200);
    expect((await payment(A, p.id)).status).toBe("REFUNDED");
  });

  // ------------------------------------------------------------------ 3,7 business-unit and multi-role scope
  it("Restaurant + Bar combined: a Restaurant manager cannot approve Bar refunds; each unit's own manager can", async () => {
    const bar = await newPayment(H, P1, "bar", 200);
    const rst = await newPayment(H, P1, "restaurant", 200);
    const rb = await reqRefund(a.cashB, bar.id);
    expect(rb.status).toBe(201);
    expect((await reqRefund(a.cashR, bar.id)).status).toBe(404); // a restaurant cashier cannot even request a bar refund
    expect((await approve(a.mgrR, rb.body.id)).status).toBe(404); // existence not disclosed to a manager of another unit
    expect((await call(a.mgrR, "GET", `/approvals/${rb.body.id}`)).status).toBe(404);
    expect((await call(a.mgrR, "GET", "/approvals/pending", { property: P1 })).body.items.map((i: any) => i.id)).not.toContain(rb.body.id);
    expect((await approve(a.mgrB, rb.body.id)).status).toBe(200);
    const rr = await reqRefund(a.cashR, rst.id);
    expect((await approve(a.mgrB, rr.body.id)).status).toBe(404);
    expect((await approve(a.mgrR, rr.body.id)).status).toBe(200);
    // a still-pending restaurant request sits in the restaurant manager's queue only
    const rst2 = await newPayment(H, P1, "restaurant", 90);
    const r2 = await reqRefund(a.cashR2, rst2.id);
    expect((await call(a.mgrR2, "GET", "/approvals/pending", { property: P1 })).body.items.map((i: any) => i.id)).toContain(r2.body.id);
    expect((await call(a.mgrB, "GET", "/approvals/pending", { property: P1 })).body.items.map((i: any) => i.id)).not.toContain(r2.body.id);
  });

  it("multi-role staff: scopes are judged per assignment and never combined", async () => {
    const rst = await newPayment(H, P1, "restaurant", 120);
    const bar = await newPayment(H, P1, "bar", 120);
    const r1 = await reqRefund(a.cashR, rst.id);
    const r2 = await reqRefund(a.cashB, bar.id);
    // `multi` holds CASHIER_R + MGR_B at P1, and MGR_R only at P2: restaurant-refund authority exists, but not at P1
    expect((await approve(a.multi, r1.body.id, P1)).status).toBe(404);
    expect((await approve(a.multi, r2.body.id, P1)).status).toBe(200);
    // ...and collecting-only authority at P1 lets them REQUEST restaurant refunds there (own assignment), never approve them
    const rst2 = await newPayment(H, P1, "restaurant", 55);
    const own = await reqRefund(a.multi, rst2.id, "reason given", P1);
    expect(own.status).toBe(201);
    expect((await approve(a.multi, own.body.id, P1)).body.code).toBe("SELF_APPROVAL_FORBIDDEN");
    // P2 restaurant payment: the P2 assignment applies there
    const p2 = await newPayment(H, P2, "restaurant", 75);
    const r3 = await reqRefund(a.cashP2, p2.id);
    expect(r3.status).toBe(201);
    expect((await approve(a.multi, r3.body.id, P2)).status).toBe(200);
  });

  // ------------------------------------------------------------------ 4,5,6 property / tenant / self
  it("cross-property: a General Manager of another branch cannot see, approve or execute by knowing the id", async () => {
    const p = await newPayment(H, P1, "restaurant", 80);
    const r = await reqRefund(a.cashR, p.id);
    expect((await call(a.gm2, "GET", `/approvals/${r.body.id}`, { property: P2 })).status).toBe(404);
    expect((await call(a.gm2, "GET", `/approvals/${r.body.id}`)).status).toBe(404);
    expect((await approve(a.gm2, r.body.id)).status).toBe(404);
    expect((await approve(a.gm2, r.body.id, P2)).status).toBe(404);
    expect((await call(a.gm2, "GET", "/approvals/pending", { property: P2 })).body.items).toEqual([]);
    expect((await reqRefund(a.gm2, p.id)).status).toBe(404); // cannot raise one against another branch either
    expect((await call(a.gm1, "GET", `/approvals/${r.body.id}`)).status).toBe(200);
    // a P1 login naming P2 is refused by the branch middleware itself
    expect((await call(a.cashR, "GET", `/approvals/${r.body.id}`, { property: P2 })).status).toBe(403);
    expect((await approve(a.gm1, r.body.id)).status).toBe(200);
    expect((await execute(a.gm2, r.body.id)).status).toBe(404);
  });

  it("cross-tenant isolation: another organization cannot see, request, approve or list", async () => {
    const p = await newPayment(H, P1, "restaurant", 33);
    const r = await reqRefund(a.cashR, p.id);
    expect((await call(a.stranger, "GET", `/approvals/${r.body.id}`)).status).toBe(404);
    expect((await approve(a.stranger, r.body.id)).status).toBe(404);
    expect((await reqRefund(a.stranger, p.id)).status).toBe(404);
    expect((await call(a.stranger, "GET", "/approvals")).body.items).toEqual([]);
    expect((await call(a.stranger, "GET", "/approvals/pending")).body.items).toEqual([]);
  });

  it("self-approval is refused in the service AND the database, even for someone holding every authority", async () => {
    const p = await newPayment(H, P1, "restaurant", 61);
    const r = await reqRefund(a.mgrR, p.id); // a manager may request...
    expect(r.status).toBe(201);
    const self = await approve(a.mgrR, r.body.id);
    expect(self.status).toBe(403);
    expect(self.body.code).toBe("SELF_APPROVAL_FORBIDDEN");
    expect((await reject(a.mgrR, r.body.id, "I reject my own request")).body.code).toBe("SELF_APPROVAL_FORBIDDEN");
    // the owner bypass cannot approve a request the owner made either
    const p2 = await newPayment(H, P1, "restaurant", 62);
    const ro = await reqRefund(a.owner, p2.id);
    expect((await approve(a.owner, ro.body.id)).body.code).toBe("SELF_APPROVAL_FORBIDDEN");
    // database-level maker-checker
    await expect(withTenant(H.tenantId, (tx) => tx.approvalRequest.update({ where: { id: r.body.id }, data: { status: "APPROVED", decidedAt: new Date(), decidedByUserId: a.mgrR.userId } }))).rejects.toThrow();
    expect((await approval(H, r.body.id)).status).toBe("PENDING");
    expect((await approve(a.mgrR2, r.body.id)).status).toBe(200); // a different manager can
    const denied = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "approval.decision_denied" } }));
    expect(denied).toBeGreaterThanOrEqual(3);
  });

  // ------------------------------------------------------------------ 10,11 unauthorized
  it("unauthorized request creation and unauthorized reviewers are refused and recorded", async () => {
    const p = await newPayment(H, P1, "restaurant", 40);
    expect((await reqRefund(a.nobody, p.id)).status).toBe(404);
    expect((await reqRefund(a.cashB, p.id)).status).toBe(404); // bar cashier, restaurant payment
    expect((await call(a.cashR, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: "does-not-exist", reason: "x y z" } })).status).toBe(404);
    expect((await call(a.cashR, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "x" } })).body.code).toBe("REASON_REQUIRED");
    const r = await reqRefund(a.cashR, p.id);
    for (const who of [a.nobody, a.cashR2, a.cashB, a.gm2]) expect((await approve(who, r.body.id)).status).toBe(404);
    expect((await approval(H, r.body.id)).status).toBe("PENDING");
    const denials = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "approval.request_denied" } }));
    expect(denials).toBeGreaterThanOrEqual(2);
  });

  // ------------------------------------------------------------------ 12,13 lifecycle
  it("approval and rejection; terminal states cannot be rewritten", async () => {
    const p = await newPayment(H, P1, "restaurant", 70);
    const r = await reqRefund(a.cashR, p.id);
    expect((await reject(a.mgrR, r.body.id)).body.code).toBe("REASON_REQUIRED"); // a rejection needs a reason
    const rej = await reject(a.mgrR, r.body.id, "receipt shows it was correct");
    expect(rej.status).toBe(200);
    expect(rej.body.status).toBe("REJECTED");
    expect((await approve(a.mgrR2, r.body.id)).body.code).toBe("APPROVAL_NOT_PENDING");
    expect((await execute(a.mgrR2, r.body.id)).body.code).toBe("APPROVAL_NOT_APPROVED");
    await expect(withTenant(H.tenantId, (tx) => tx.approvalRequest.update({ where: { id: r.body.id }, data: { status: "PENDING", decidedAt: null, decidedByUserId: null } }))).rejects.toThrow(/final/);
    expect((await payment(H, p.id)).status).toBe("COMPLETED");
    // a rejected subject can be requested again (a new request, not a rewrite)
    expect((await reqRefund(a.cashR, p.id, "second try with receipt")).status).toBe(201);
  });

  it("cancellation: only the requester, only while pending; it frees the subject", async () => {
    const p = await newPayment(H, P1, "restaurant", 44);
    const r = await reqRefund(a.cashR, p.id);
    expect((await call(a.mgrR, "POST", `/approvals/${r.body.id}/cancel`, { body: {} })).status).toBe(404); // a manager cannot withdraw someone else's request
    const c = await call(a.cashR, "POST", `/approvals/${r.body.id}/cancel`, { body: { note: "customer left" } });
    expect(c.status).toBe(200);
    expect(c.body.status).toBe("CANCELLED");
    expect((await approve(a.mgrR, r.body.id)).body.code).toBe("APPROVAL_NOT_PENDING");
    expect((await call(a.cashR, "POST", `/approvals/${r.body.id}/cancel`, { body: {} })).body.code).toBe("APPROVAL_NOT_PENDING");
    expect((await reqRefund(a.cashR, p.id)).status).toBe(201);
  });

  it("repeated and concurrent requests for the same record: exactly one live approval", async () => {
    const p = await newPayment(H, P1, "restaurant", 25);
    const [x, y] = await Promise.all([reqRefund(a.cashR, p.id), reqRefund(a.cashR2, p.id)]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    const dup = await reqRefund(a.cashR, p.id);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("APPROVAL_ALREADY_OPEN");
    expect(dup.body.details.existingId).toBeTruthy();
    const live = await withTenant(H.tenantId, (tx) => tx.approvalRequest.count({ where: { subjectId: p.id, status: "PENDING" } }));
    expect(live).toBe(1);
  });

  it("concurrent approval attempts: exactly one decision is recorded", async () => {
    const p = await newPayment(H, P1, "restaurant", 26);
    const r = await reqRefund(a.cashR, p.id);
    const [x, y] = await Promise.all([approve(a.mgrR, r.body.id), approve(a.mgrR2, r.body.id)]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const events = await withTenant(H.tenantId, (tx) => tx.approvalEvent.findMany({ where: { approvalRequestId: r.body.id, action: "APPROVED" } }));
    expect(events.length).toBe(1);
  });

  // ------------------------------------------------------------------ 14 revocation, 15 changed, 16 stale
  it("revocation during the workflow: a revoked approver can no longer approve, and their earlier approval cannot be executed", async () => {
    const p = await newPayment(H, P1, "restaurant", 90);
    const r = await reqRefund(a.cashR, p.id);
    expect((await approve(a.rev, r.body.id)).status).toBe(200); // authority comes from an assignment...
    const row = await withTenant(H.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: a.rev.userId, status: "ACTIVE" } }));
    await revokeAssignment(H.tenantId, hOwner, row.id, "left the team", undefined); // ...which is revoked before execution
    const blocked = await execute(a.mgrR, r.body.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("APPROVER_AUTHORITY_REVOKED");
    expect((await payment(H, p.id)).status).toBe("COMPLETED");
    expect((await approval(H, r.body.id)).executionStatus).toBe("NOT_EXECUTED");
    const p2 = await newPayment(H, P1, "restaurant", 91);
    const r2 = await reqRefund(a.cashR, p2.id);
    expect((await approve(a.rev, r2.body.id)).status).toBe(404);
  });

  it("resource changed after the request: approval and execution refuse, and nothing is refunded twice", async () => {
    // (a) changed before approval
    const p = await newPayment(H, P1, "restaurant", 52);
    const r = await reqRefund(a.cashR, p.id);
    expect((await call(a.mgrR2, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "direct" } })).status).toBe(200); // direct path, no policy
    const stale = await approve(a.mgrR, r.body.id);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("SUBJECT_CHANGED");
    // (b) changed between approval and execution
    const q = await newPayment(H, P1, "restaurant", 53);
    const r2 = await reqRefund(a.cashR, q.id);
    expect((await approve(a.mgrR, r2.body.id)).status).toBe(200);
    expect((await call(a.mgrR2, "PATCH", `/payments/${q.id}/refund`, { property: P1, body: { reason: "direct" } })).status).toBe(200);
    const ex = await execute(a.mgrR, r2.body.id);
    expect(ex.status).toBe(409);
    expect(ex.body.code).toBe("SUBJECT_CHANGED");
    const a2 = await approval(H, r2.body.id);
    expect(a2.executionStatus).toBe("EXECUTION_FAILED");
    expect(a2.status).toBe("APPROVED");
    const refunds = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.refunded", resourceId: q.id } }));
    expect(refunds).toBe(1);
  });

  it("stale / expired requests are never executable and free the subject", async () => {
    // The approval lifecycle reads time only through approvalClock, so a day passing is simulated there (no database edits).
    const lapse = async (_id: string) => {
      approvalClock.now = () => new Date(Date.now() + 48 * 3_600_000);
    };
    const restoreClock = () => {
      approvalClock.now = () => new Date();
    };
    // pending that lapses
    const p = await newPayment(H, P1, "restaurant", 31);
    const r = await reqRefund(a.cashR, p.id);
    await lapse(r.body.id);
    const view = await call(a.cashR, "GET", `/approvals/${r.body.id}`);
    expect(view.body.status).toBe("EXPIRED");
    expect((await approve(a.mgrR, r.body.id)).body.code).toBe("APPROVAL_EXPIRED");
    restoreClock();
    expect((await reqRefund(a.cashR, p.id, "requesting again after expiry")).status).toBe(201); // slot freed
    // approved but unexecuted that lapses
    const q = await newPayment(H, P1, "restaurant", 32);
    const r2 = await reqRefund(a.cashR, q.id);
    expect((await approve(a.mgrR, r2.body.id)).status).toBe(200);
    await lapse(r2.body.id);
    try {
      var ex = await execute(a.mgrR, r2.body.id);
    } finally {
      restoreClock();
    }
    expect(ex.status).toBe(409);
    expect(ex.body.code).toBe("APPROVAL_EXPIRED");
    expect((await payment(H, q.id)).status).toBe("COMPLETED");
    expect((await approval(H, r2.body.id)).status).toBe("EXPIRED");
    const events = await withTenant(H.tenantId, (tx) => tx.approvalEvent.findMany({ where: { approvalRequestId: r2.body.id }, orderBy: { createdAt: "asc" } }));
    expect(events.map((e) => e.action)).toContain("EXPIRED");
  });

  // ------------------------------------------------------------------ 19,20 execution
  it("duplicate execution is prevented: concurrent and repeated execute calls refund exactly once", async () => {
    const p = await newPayment(H, P1, "restaurant", 150);
    const r = await reqRefund(a.cashR, p.id);
    await approve(a.mgrR, r.body.id);
    const [x, y] = await Promise.all([execute(a.mgrR, r.body.id), execute(a.mgrR2, r.body.id)]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const again = await execute(a.mgrR, r.body.id);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ALREADY_EXECUTED");
    const refunds = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.refunded", resourceId: p.id } }));
    expect(refunds).toBe(1);
    const row = await approval(H, r.body.id);
    expect(row.executionStatus).toBe("EXECUTED");
    expect(row.executionAttempts).toBe(1);
    await expect(withTenant(H.tenantId, (tx) => tx.approvalRequest.update({ where: { id: r.body.id }, data: { executionStatus: "NOT_EXECUTED" } }))).rejects.toThrow(/final/);
  });

  it("a failed financial operation after approval is recorded separately and leaves the payment untouched", async () => {
    // A gateway-backed payment: the refund must reverse the charge upstream, which is unavailable in the test stack.
    const p = await newPayment(H, P1, "restaurant", 210, { method: "MPESA", gatewayPaymentId: "gw_test_unreachable" });
    const r = await reqRefund(a.cashR, p.id);
    expect((await approve(a.mgrR, r.body.id)).status).toBe(200);
    const ex = await execute(a.mgrR, r.body.id);
    expect(ex.status).toBe(502);
    expect(ex.body.code).toBe("EXECUTION_FAILED");
    const row = await approval(H, r.body.id);
    expect(row.status).toBe("APPROVED"); // the decision stands
    expect(row.executionStatus).toBe("EXECUTION_FAILED"); // the outcome is its own fact
    expect(row.executionError).toBeTruthy();
    expect(row.executionAttempts).toBe(1);
    expect((await payment(H, p.id)).status).toBe("COMPLETED");
    // retry is allowed (the provider may recover) and counted; the failure is investigable from history
    expect((await execute(a.mgrR, r.body.id)).status).toBe(502);
    expect((await approval(H, r.body.id)).executionAttempts).toBe(2);
    const events = await withTenant(H.tenantId, (tx) => tx.approvalEvent.findMany({ where: { approvalRequestId: r.body.id }, orderBy: { createdAt: "asc" } }));
    expect(events.filter((e) => e.action === "EXECUTION_FAILED").length).toBe(2);
    const failedAudit = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "approval.execution_failed", resourceId: r.body.id } }));
    expect(failedAudit).toBe(2);
  });

  // ------------------------------------------------------------------ 21 audit
  it("audit trail completeness for a full lifecycle", async () => {
    const p = await newPayment(H, P1, "restaurant", 77);
    const r = await reqRefund(a.cashR, p.id, "wrong table charged");
    await approve(a.mgrR, r.body.id, undefined, "checked with the waiter");
    await execute(a.mgrR2, r.body.id);
    const actions = (await withTenant(H.tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId: H.tenantId, OR: [{ resourceId: r.body.id }, { resourceId: p.id }] }, orderBy: { createdAt: "asc" } }))).map((x) => x.action);
    for (const expected of ["approval.requested", "approval.approved", "approval.executed", "payment.refunded"]) expect(actions, expected).toContain(expected);
    const detail = await call(a.gm1, "GET", `/approvals/${r.body.id}`);
    expect(detail.body.history.map((h: any) => h.action)).toEqual(["REQUESTED", "APPROVED", "EXECUTION_STARTED", "EXECUTED"]);
    expect(detail.body.history[0].actorUserId).toBe(a.cashR.userId);
    expect(detail.body.history[1].actorUserId).toBe(a.mgrR.userId);
    expect(detail.body.history[1].note).toBe("checked with the waiter");
    // history is append-only
    await expect(withTenant(H.tenantId, (tx) => tx.approvalEvent.updateMany({ where: { approvalRequestId: r.body.id }, data: { note: "tampered" } }))).rejects.toThrow(/append-only/);
    const hist = await call(a.cashR, "GET", "/approvals?status=APPROVED&limit=5");
    expect(hist.status).toBe(200);
    const mine = await call(a.cashR, "GET", "/approvals/mine");
    expect(mine.body.items.some((i: any) => i.id === r.body.id)).toBe(true);
  });

  // ------------------------------------------------------------------ policies
  it("policies: no policy keeps the direct refund route unchanged; a configured one can require approval for its own scope only", async () => {
    const free = await newPayment(H, P1, "restaurant", 15);
    expect((await call(a.mgrR, "PATCH", `/payments/${free.id}/refund`, { property: P1, body: { reason: "no policy yet" } })).status).toBe(200);

    expect((await call(a.cashR, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1 } })).status).toBe(403);
    expect((await call(a.gm1, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1 } })).status).toBe(403); // refund authority is not policy authority
    expect((await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "NOT_REAL", propertyId: P1 } })).body.code).toBe("UNKNOWN_OPERATION");
    // a branch-restricted policy admin may configure their own branch, not the whole organization
    expect((await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", businessUnitId: "restaurant", directExecution: "REQUIRE_APPROVAL" } })).status).toBe(403);
    const made = await call(a.pol, "POST", "/approval-policies", { property: P1, body: { operationType: "PAYMENT_REFUND", propertyId: P1, businessUnitId: "restaurant", minAmount: "500", directExecution: "REQUIRE_APPROVAL", expiresAfterHours: 2 } });
    expect(made.status).toBe(201);
    expect(made.body.minAmount).toBe("500.00");
    expect(made.body.maxAmount).toBeNull(); // nothing invented

    const small = await newPayment(H, P1, "restaurant", 100);
    const big = await newPayment(H, P1, "restaurant", 900);
    const otherBranch = await newPayment(H, P2, "restaurant", 900);
    const otherUnit = await newPayment(H, P1, "bar", 900);
    expect((await call(a.mgrR, "PATCH", `/payments/${small.id}/refund`, { property: P1, body: { reason: "under the band" } })).status).toBe(200);
    const gated = await call(a.mgrR, "PATCH", `/payments/${big.id}/refund`, { property: P1, body: { reason: "over the band" } });
    expect(gated.status).toBe(409);
    expect(gated.body.code).toBe("APPROVAL_REQUIRED");
    expect((await payment(H, big.id)).status).toBe("COMPLETED");
    expect((await call(a.gm2, "PATCH", `/payments/${otherBranch.id}/refund`, { property: P2, body: { reason: "other branch" } })).status).toBe(200);
    expect((await call(a.mgrB, "PATCH", `/payments/${otherUnit.id}/refund`, { property: P1, body: { reason: "other unit" } })).status).toBe(200);
    // the approval path still works, records the policy identity/version, and uses the policy's validity window
    const r = await reqRefund(a.cashR, big.id);
    expect(r.body.policyId).toBe(made.body.id);
    expect(r.body.policyVersion).toBe(1);
    const hours = (new Date(r.body.expiresAt).getTime() - new Date(r.body.createdAt).getTime()) / 3_600_000;
    expect(Math.round(hours)).toBe(2);
    expect((await approve(a.mgrR, r.body.id)).status).toBe(200);
    expect((await execute(a.mgrR2, r.body.id)).status).toBe(200);
    expect((await payment(H, big.id)).status).toBe("REFUNDED");
    // changing the policy bumps its version (optimistic) and the gate follows it
    const off = await call(a.pol, "PATCH", `/approval-policies/${made.body.id}`, { property: P1, body: { status: "INACTIVE", expectedVersion: 1 } });
    expect(off.status).toBe(200);
    expect(off.body.version).toBe(2);
    expect((await call(a.pol, "PATCH", `/approval-policies/${made.body.id}`, { property: P1, body: { status: "ACTIVE", expectedVersion: 1 } })).body.code).toBe("POLICY_VERSION_STALE");
    const big2 = await newPayment(H, P1, "restaurant", 950);
    expect((await call(a.mgrR, "PATCH", `/payments/${big2.id}/refund`, { property: P1, body: { reason: "policy inactive" } })).status).toBe(200);
    // the owner may set an organization-wide policy; list is visible only to policy managers
    expect((await call(a.owner, "POST", "/approval-policies", { body: { operationType: "PAYMENT_REFUND", directExecution: "ALLOW" } })).status).toBe(201);
    expect((await call(a.cashR, "GET", "/approval-policies", { property: P1 })).status).toBe(403);
    expect((await call(a.pol, "GET", "/approval-policies", { property: P1 })).body.items.length).toBeGreaterThanOrEqual(2);
  });

  it("only integrated operations can be requested; the design's other operations are refused, not faked", async () => {
    for (const op of ["PAYMENT_VOID", "DISCOUNT", "STOCK_ADJUSTMENT", "ANYTHING"]) {
      const r = await call(a.mgrR, "POST", "/approvals", { body: { operationType: op, subjectId: "x", reason: "abc" } });
      expect(r.status, op).toBe(400);
      expect(r.body.code).toBe("UNKNOWN_OPERATION");
    }
  });

  // ------------------------------------------------------------------ 22,23 regressions
  it("cashier-session regression: an approved in-session cash refund lowers expected cash and attribution is untouched", async () => {
    const open = await call(a.cashR2, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "restaurant", collectionPoint: "Approvals", openingFloat: "100" } });
    expect(open.status).toBe(201);
    const p = await runWithRequestContext({ requestId: "p202", staff: { userId: a.cashR2.userId, tenantId: H.tenantId, role: a.cashR2.role, sessionId: a.cashR2.sessionId } }, () =>
      recordGenericPayment(H.tenantId, { propertyId: P1, businessUnitId: "restaurant", amount: 200, method: "CASH" }),
    );
    expect(p.cashierSessionId).toBe(open.body.id);
    const r = await reqRefund(a.cashR2, p.id, "customer returned the dish");
    expect((await approve(a.mgrR, r.body.id)).status).toBe(200);
    expect((await execute(a.mgrR2, r.body.id)).status).toBe(200);
    const after = await payment(H, p.id);
    expect(after.status).toBe("REFUNDED");
    expect(after.cashierSessionId).toBe(open.body.id);
    const rec = await call(a.cashR2, "GET", `/cashier-sessions/${open.body.id}/reconciliation`, { property: P1 });
    expect(rec.body.totals.cash.refundedInSession).toBe("200.00");
    expect(rec.body.expectedCash).toBe("100.00");
    expect((await call(a.cashR2, "POST", `/cashier-sessions/${open.body.id}/close`, { property: P1, body: { countedCash: "100", expectedVersion: 0 } })).status).toBe(200);
  });

  it("existing refund authorization is unchanged: a cashier still cannot refund directly, a Restaurant manager still cannot refund Bar", async () => {
    const p = await newPayment(H, P1, "restaurant", 18);
    expect((await call(a.cashR, "PATCH", `/payments/${p.id}/refund`, { property: P1, body: { reason: "try" } })).status).toBe(403);
    const b = await newPayment(H, P1, "bar", 18);
    expect((await call(a.mgrR, "PATCH", `/payments/${b.id}/refund`, { property: P1, body: { reason: "try" } })).status).toBe(403);
    expect((await call(a.mgrB, "PATCH", `/payments/${b.id}/refund`, { property: P1, body: { reason: "ok" } })).status).toBe(200);
    // a request does not grant anything: the payment stays completed until an approved execution
    const r = await reqRefund(a.cashR, p.id);
    expect(r.status).toBe(201);
    expect((await payment(H, p.id)).status).toBe("COMPLETED");
  });

// ------------------------------------------------------------------ P2-01 acceptance: legacy implications and attribution boundary
  it("cashier-session implications never cross outlet/property boundaries or the grant ceiling", async () => {
    const auth = (who: Actor) => ({ userId: who.userId, tenantId: who.tenantId, role: who.role });
    const can = (who: Actor, p: string, key: Resource, bu: string) => hasPermissionInContext(auth(who), p, key, { businessUnitId: bu });
    // payments.refund (GM) implies view/review at the GM's own branch only, and never supervise
    expect(await can(a.gm1, P1, "cashier.session.view", "restaurant")).toBe(true);
    expect(await can(a.gm1, P1, "cashier.session.review", "bar")).toBe(true);
    expect(await can(a.gm1, P1, "cashier.session.supervise", "restaurant")).toBe(false);
    expect(await can(a.gm2, P1, "cashier.session.view", "restaurant")).toBe(false);
    // a unit's refund key (not payments.refund) implies no cashier-session view/review at all
    expect(await can(a.mgrR, P1, "cashier.session.view", "restaurant")).toBe(false);
    expect(await can(a.mgrR, P1, "cashier.session.review", "restaurant")).toBe(false);
    // a settle key opens/closes sessions for ITS unit only
    expect(await can(a.mgrR, P1, "cashier.session.open", "restaurant")).toBe(true);
    expect(await can(a.mgrR, P1, "cashier.session.open", "bar")).toBe(true); // key is held; the unit check is made by the service against the unit's own settle key
    // (the service additionally requires bar.orders.settle for a bar session: proven end to end below)
    const asBar = await call(a.mgrR, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "bar" } });
    expect(asBar.body.code).toBe("NOT_AUTHORIZED_FOR_OUTLET");
    // the ceiling reads the same expanded set: a GM at P1 cannot hand out supervise, and holds nothing at P2
    const at = (who: Actor, p: string) => withTenant(H.tenantId, async (tx) => effectiveResourcesAtBranchUncached(tx, H.tenantId, { id: who.userId, role: who.role }, p));
    const gmP1 = await at(a.gm1, P1);
    expect(gmP1.has("cashier.session.view")).toBe(true);
    expect(gmP1.has("cashier.session.supervise")).toBe(false);
    expect((await at(a.gm1, P2)).has("cashier.session.view")).toBe(false);
  });

  it("attribution boundary: sessionless collections stay valid and unattributed; customer-initiated and anonymous paths are never attributed", async () => {
    // a cashier with no open session can still record a collection (legitimate, unchanged workflow) -> no pointer
    const sessionless = await runWithRequestContext({ requestId: "p202-sl", staff: { userId: a.cashP2.userId, tenantId: H.tenantId, role: a.cashP2.role, sessionId: a.cashP2.sessionId } }, () =>
      recordGenericPayment(H.tenantId, { propertyId: P2, businessUnitId: "restaurant", amount: 10, method: "CASH" }),
    );
    expect(sessionless.status).toBe("COMPLETED");
    expect(sessionless.cashierSessionId).toBeNull();
    // no authenticated staff at all (guest portal / public booking / provider callbacks) -> never attributed
    const none = await withTenant(H.tenantId, (tx) => attributeToCashierSession(tx, H.tenantId, { userId: undefined, propertyId: P1, businessUnitId: "restaurant" }));
    expect(none).toBeNull();
    // a user id with no staff record -> never attributed
    const ghost = await withTenant(H.tenantId, (tx) => attributeToCashierSession(tx, H.tenantId, { userId: "no-such-user", propertyId: P1, businessUnitId: "restaurant" }));
    expect(ghost).toBeNull();
  });
});
