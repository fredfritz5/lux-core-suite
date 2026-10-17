import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { PrismaClient } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { gateRouter } from "../../modules/businessUnits/businessUnitMiddleware.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import { DEFAULT_ROLE_RESOURCES, type Resource } from "../../modules/permissions/permissionCatalog.js";
import {
  handleRazzoPayPaymentUpdate,
  initiateMpesaPayment,
  recordCashPayment,
  recordGenericPayment,
} from "../../modules/payments/paymentService.js";
import { createRazzoPayPayment, getRazzoPayPayment, type RazzoPayPayment, type RazzoPayStatus } from "../../modules/payments/razzoPayClient.js";
import { maskEmail, maskPhone, recordAuditEvent, summarizeChanges, InvalidAuditActorError } from "../../shared/audit/auditLog.js";
import { runWithRequestContext } from "../../shared/audit/requestContext.js";
import reservationRoutes from "../../modules/reservations/reservationRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import guestRoutes from "../../modules/guests/guestRoutes.js";
import staffRoutes from "../../modules/staff/staffRoutes.js";
import permissionRoutes from "../../modules/permissions/permissionRoutes.js";
import roleRoutes from "../../modules/roles/roleRoutes.js";
import auditRoutes from "../../modules/audit/auditRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-8B — operational accountability: audit log + payment receiver
// attribution. Same discipline as WP-1..WP-8A2: the isolated disposable-test
// database (enforced by scripts/db-safety/vitest-global-setup.ts), real RLS
// through the non-superuser app_user connection, real Session rows, requests
// through the production middleware chain. The ONLY thing mocked is the
// Razzo Pay HTTP client (an in-memory simulator) — no payment provider is
// ever contacted.

vi.mock("../../modules/payments/razzoPayClient.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../modules/payments/razzoPayClient.js")>();
  return { ...actual, createRazzoPayPayment: vi.fn(), getRazzoPayPayment: vi.fn(), refundRazzoPayPayment: vi.fn() };
});
const mockedCreate = vi.mocked(createRazzoPayPayment);
const mockedGet = vi.mocked(getRazzoPayPayment);

const gateway = new Map<string, RazzoPayPayment>();
let gatewaySeq = 0;
function gw(id: string, status: RazzoPayStatus, metadata: Record<string, unknown>, amount: string): RazzoPayPayment {
  return {
    id,
    reference: `ref-${id}`,
    status,
    payment_method: "MOBILE_MONEY",
    provider: "mpesa",
    provider_reference: status === "SUCCESS" ? `PRV-${id}` : "",
    checkout_url: "",
    mpesa_checkout_request_id: "",
    mpesa_receipt_number: "",
    mpesa_customer_message: "",
    pesapal_order_tracking_id: "",
    amount,
    currency: "KES",
    metadata,
  };
}
mockedCreate.mockImplementation(async (input) => {
  gatewaySeq += 1;
  const p = gw(`wp8b-gw-${Date.now()}-${gatewaySeq}`, "PENDING", input.metadata ?? {}, input.amount.toFixed(2));
  gateway.set(p.id, p);
  return p;
});
mockedGet.mockImplementation(async (id) => {
  const p = gateway.get(id);
  if (!p) throw new Error(`simulator: unknown ${id}`);
  return p;
});

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string | null;
  sessionId: string;
}

async function login(tenantId: string, role: string, staff: { propertyId: string | null } | "none"): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = staff === "none" ? null : await createTestStaff(tenantId, { userId, primaryPropertyId: staff.propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token, userId, staffId, sessionId: result.sessionId };
}

async function call(actor: Actor | null, method: string, path: string, body?: object, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { ...headers };
  if (actor) h.Authorization = `Bearer ${actor.token}`;
  let payload: string | undefined;
  if (body) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  return fetch(`${baseUrl}${path}`, { method, headers: h, body: payload });
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

// Reads audit rows as the test (app_user, tenant-scoped like production).
async function auditRows(tenantId: string, where: Record<string, unknown> = {}) {
  return withTenant(tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId, ...where }, orderBy: { createdAt: "asc" } }));
}

describe("WP-8B — audit log and payment receiver attribution (real Postgres, real middleware chain)", { timeout: 30_000 }, () => {
  let A: TestTenant; // two branches, Accommodation per branch
  let B: TestTenant; // separate organization
  let P1: string;
  let P2: string;
  let ownerA: Actor;
  let gmP1: Actor;
  let fdP1: Actor;
  let fdP2: Actor;
  let hkP1: Actor;
  let kitchenP1: Actor;
  let laundryP1: Actor;
  let legacyGmP1: Actor; // GM-equivalent custom role WITHOUT audit.view (existing-tenant shape)
  let staffMgrP1: Actor; // STAFF_MGR: staff + reservations
  let noStaffOwnerA: Actor; // Owner login with no linked Staff record
  let ownerB: Actor;
  let fdB: Actor;
  let migrator: PrismaClient; // the test DB's table owner (BYPASSRLS) — used only to prove the trigger

  let roomSeq = 0;
  const roomTypeByProperty: Record<string, string> = {};

  async function newGuest(tenantId: string, name: string): Promise<string> {
    return withTenant(tenantId, async (tx) => {
      const g = await tx.guest.create({
        data: { tenantId, name, phone: `+2547${Math.floor(10000000 + Math.random() * 89999999)}`, email: uniqueEmail("guest") },
      });
      return g.id;
    });
  }

  async function newReservation(tenantId: string, propertyId: string, guestId: string): Promise<string> {
    roomSeq += 1;
    return withTenant(tenantId, async (tx) => {
      let roomTypeId = roomTypeByProperty[propertyId];
      if (!roomTypeId) {
        roomTypeId = (await tx.roomType.create({ data: { tenantId, propertyId, name: `WP8B Std ${propertyId.slice(-4)}`, basePrice: 1000 } })).id;
        roomTypeByProperty[propertyId] = roomTypeId;
      }
      const room = await tx.room.create({ data: { tenantId, propertyId, roomTypeId, label: `B${roomSeq}` } });
      const r = await tx.reservation.create({
        data: { tenantId, propertyId, roomId: room.id, guestId, checkIn: new Date("2030-02-10"), checkOut: new Date("2030-02-12"), status: "CONFIRMED", bookedRoomRate: 1000 },
      });
      return r.id;
    });
  }

  beforeAll(async () => {
    A = await createTestTenant(2);
    B = await createTestTenant(1);
    [P1, P2] = A.propertyIds;
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await installUnit(B.tenantId, "accommodation");

    await createCustomRole(A.tenantId, { key: "LEGACY_GM", name: "Legacy GM", scope: "ORGANIZATION" });
    await setRoleResources(A.tenantId, "LEGACY_GM", DEFAULT_ROLE_RESOURCES.GM.filter((r) => r !== "audit.view"));
    await createCustomRole(A.tenantId, { key: "STAFF_MGR", name: "Staff Manager", scope: "ORGANIZATION" });
    await setRoleResources(A.tenantId, "STAFF_MGR", ["staff", "reservations"] as Resource[]);

    ownerA = await login(A.tenantId, "OWNER", { propertyId: null });
    gmP1 = await login(A.tenantId, "GM", { propertyId: P1 });
    fdP1 = await login(A.tenantId, "FRONT_DESK", { propertyId: P1 });
    fdP2 = await login(A.tenantId, "FRONT_DESK", { propertyId: P2 });
    hkP1 = await login(A.tenantId, "HOUSEKEEPING", { propertyId: P1 });
    kitchenP1 = await login(A.tenantId, "KITCHEN", { propertyId: P1 });
    laundryP1 = await login(A.tenantId, "LAUNDRY", { propertyId: P1 });
    legacyGmP1 = await login(A.tenantId, "LEGACY_GM", { propertyId: P1 });
    staffMgrP1 = await login(A.tenantId, "STAFF_MGR", { propertyId: P1 });
    noStaffOwnerA = await login(A.tenantId, "OWNER", "none");
    ownerB = await login(B.tenantId, "OWNER", { propertyId: null });
    fdB = await login(B.tenantId, "FRONT_DESK", { propertyId: B.propertyIds[0] });

    // The owner-role connection is only ever pointed at the disposable test
    // database: prove it before using it.
    migrator = new PrismaClient({ datasourceUrl: process.env.DIRECT_DATABASE_URL });
    const [identity] = await migrator.$queryRawUnsafe<Array<{ db: string; env: string }>>(
      "select current_database() as db, (select environment from hc_safety.database_identity) as env",
    );
    if (identity.db !== "hospitality_core_test" || identity.env !== "disposable-test") {
      throw new Error(`refusing: owner connection is ${identity.db}/${identity.env}, not the disposable test DB`);
    }

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(gateRouter("accommodation", reservationRoutes));
    app.use(paymentRoutes);
    app.use(guestRoutes);
    app.use(permissionRoutes);
    app.use(auditRoutes);
    app.use(staffRoutes);
    app.use(roleRoutes);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error("[wp8b test app] unhandled", err);
      res.status(500).json({ error: "Internal server error" });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await migrator?.$disconnect();
    for (const t of [A, B]) {
      if (!t) continue;
      await withTenant(t.tenantId, (tx) => tx.businessUnitInstallation.deleteMany({ where: { tenantId: t.tenantId } }));
      // audit_logs rows are append-only and intentionally have no FK, so they
      // remain in the disposable test DB (cleared by db:test:prepare).
      await destroyTestTenant(t.tenantId);
    }
  }, 180_000);

  // =================================================================
  // Payment receiver attribution
  // =================================================================
  describe("payment receiver attribution", () => {
    it("staff cash: receivedByStaffId is the signed-in staff member; audit row carries actor, tenant, property, session, request id", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Cash Guest"));
      const r = await call(fdP1, "POST", `/reservations/${res}/pay/cash`, { amount: 500 }, { "x-request-id": "wp8b-req-cash-0001" });
      expect(r.status).toBe(201);
      const payment = (await r.json()) as { id: string; receivedByStaffId: string | null };
      expect(payment.receivedByStaffId).toBe(fdP1.staffId);

      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.cash_recorded" });
      expect(row).toBeDefined();
      expect(row.actorType).toBe("STAFF_USER");
      expect(row.actorUserId).toBe(fdP1.userId);
      expect(row.actorStaffId).toBe(fdP1.staffId);
      expect(row.actorRole).toBe("FRONT_DESK");
      expect(row.sessionId).toBe(fdP1.sessionId);
      expect(row.requestId).toBe("wp8b-req-cash-0001");
      expect(row.tenantId).toBe(A.tenantId);
      expect(row.propertyId).toBe(P1);
      expect(row.businessUnitId).toBe("accommodation");
      expect(row.outcome).toBe("SUCCESS");
      expect((row.metadata as Record<string, unknown>).receivedByStaffId).toBe(fdP1.staffId);
    });

    it("a malformed X-Request-Id is replaced by a server-generated id", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Req Id Guest"));
      const r = await call(fdP1, "POST", `/reservations/${res}/pay/cash`, { amount: 100 }, { "x-request-id": "<script>bad id</script>" });
      const payment = (await r.json()) as { id: string };
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id });
      expect(row.requestId).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("a login without a linked staff record cannot record cash (403) — nothing is written", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "No Staff Guest"));
      const r = await call(noStaffOwnerA, "POST", `/reservations/${res}/pay/cash`, { amount: 300 }, { "x-property-id": P1 });
      expect(r.status).toBe(403);
      const payments = await withTenant(A.tenantId, (tx) => tx.payment.findMany({ where: { reservationId: res } }));
      expect(payments).toHaveLength(0);
      expect(await auditRows(A.tenantId, { action: "payment.cash_recorded", actorUserId: noStaffOwnerA.userId })).toHaveLength(0);
    });

    it("a rejected payment (overpayment 409) leaves neither a payment nor an audit row", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Overpay Guest"));
      const before = (await auditRows(A.tenantId)).length;
      const r = await call(fdP1, "POST", `/reservations/${res}/pay/cash`, { amount: 99999 });
      expect(r.status).toBe(409);
      expect((await auditRows(A.tenantId)).length).toBe(before);
    });

    it("cross-branch cash attempt is 404 and writes nothing", async () => {
      const resP2 = await newReservation(A.tenantId, P2, await newGuest(A.tenantId, "P2 Guest"));
      const before = (await auditRows(A.tenantId)).length;
      const r = await call(fdP1, "POST", `/reservations/${resP2}/pay/cash`, { amount: 100 });
      expect(r.status).toBe(404);
      expect((await auditRows(A.tenantId)).length).toBe(before);
    });

    it("staff card initiation records WHO started it (audit) but no receiver on the payment", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Card Guest"));
      const r = await call(fdP1, "POST", `/reservations/${res}/pay/card`, { amount: 400 });
      expect(r.status).toBe(202);
      const payment = (await r.json()) as { id: string; receivedByStaffId: string | null; status: string };
      expect(payment.receivedByStaffId).toBeNull();
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.gateway_initiated" });
      expect(row.actorType).toBe("STAFF_USER");
      expect(row.actorStaffId).toBe(fdP1.staffId);
    });

    it("guest self-service payment is attributed to the GUEST, never to staff", async () => {
      const guestId = await newGuest(A.tenantId, "Portal Guest");
      const res = await newReservation(A.tenantId, P1, guestId);
      const payment = await runWithRequestContext({ requestId: "wp8b-guest-req-01", guest: { guestId, tenantId: A.tenantId } }, () =>
        initiateMpesaPayment({ tenantId: A.tenantId, reservationId: res, amount: 300, phoneNumber: "254700000001" }),
      );
      expect(payment.receivedByStaffId).toBeNull();
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.gateway_initiated" });
      expect(row.actorType).toBe("GUEST");
      expect(row.actorGuestId).toBe(guestId);
      expect(row.actorUserId).toBeNull();
      expect(row.actorStaffId).toBeNull();
    });

    it("public (unauthenticated) payment is attributed to PUBLIC with no person identity", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Public Guest"));
      const payment = await initiateMpesaPayment({
        tenantId: A.tenantId,
        reservationId: res,
        amount: 200,
        method: "CARD",
        initiatedBy: { type: "PUBLIC", label: "public_booking_site" },
      });
      expect(payment.receivedByStaffId).toBeNull();
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.gateway_initiated" });
      expect(row.actorType).toBe("PUBLIC");
      expect([row.actorUserId, row.actorStaffId, row.actorGuestId]).toEqual([null, null, null]);
    });

    it("provider callback completes the payment as PAYMENT_PROVIDER and never sets or replaces a receiver", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Webhook Guest"));
      const payment = await initiateMpesaPayment({ tenantId: A.tenantId, reservationId: res, amount: 700, phoneNumber: "254700000002", initiatedBy: { type: "PUBLIC" } });
      const gwId = payment.gatewayPaymentId!;
      const g = gateway.get(gwId)!;
      gateway.set(gwId, gw(gwId, "SUCCESS", g.metadata, g.amount));
      await handleRazzoPayPaymentUpdate(gwId);
      const after = await withTenant(A.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: payment.id } }));
      expect(after.status).toBe("COMPLETED");
      expect(after.receivedByStaffId).toBeNull();
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.status_changed" });
      expect(row.actorType).toBe("PAYMENT_PROVIDER");
      expect(row.actorLabel).toBe("razzo_pay");
      expect(row.actorUserId).toBeNull();
      expect(row.changes).toEqual([{ field: "status", from: "PENDING", to: "COMPLETED" }]);
      // Redelivery: no second transition, no second audit row.
      await handleRazzoPayPaymentUpdate(gwId);
      expect(await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.status_changed" })).toHaveLength(1);
    });

    it("receivedByStaffId is write-once at the database level (no update path can replace it)", async () => {
      const res = await newReservation(A.tenantId, P1, await newGuest(A.tenantId, "Write Once Guest"));
      const payment = await recordCashPayment(A.tenantId, res, 100, P1, { userId: fdP1.userId });
      expect(payment.receivedByStaffId).toBe(fdP1.staffId);
      await expect(
        withTenant(A.tenantId, (tx) => tx.payment.update({ where: { id: payment.id }, data: { receivedByStaffId: gmP1.staffId } })),
      ).rejects.toThrow(/write-once/);
      await expect(
        withTenant(A.tenantId, (tx) => tx.payment.update({ where: { id: payment.id }, data: { receivedByStaffId: null } })),
      ).rejects.toThrow(/write-once/);
      // A status change (e.g. a refund) leaves the receiver intact.
      await withTenant(A.tenantId, (tx) => tx.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } }));
      const after = await withTenant(A.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: payment.id } }));
      expect(after.receivedByStaffId).toBe(fdP1.staffId);
    });

    it("a receiver from another tenant is rejected by the database", async () => {
      await expect(
        withTenant(A.tenantId, (tx) =>
          tx.payment.create({
            data: { tenantId: A.tenantId, propertyId: P1, businessUnitId: "accommodation", amount: 10, method: "CASH", status: "COMPLETED", receivedByStaffId: fdB.staffId },
          }),
        ),
      ).rejects.toThrow();
      // Even the owner role (BYPASSRLS, sees every tenant's staff) cannot attach
      // a foreign-tenant receiver: payments_receiver_guard raises SQLSTATE
      // 23503, which Prisma reports as P2003.
      await expect(
        migrator.payment.create({
          data: { tenantId: A.tenantId, propertyId: P1, businessUnitId: "accommodation", amount: 10, method: "CASH", status: "COMPLETED", receivedByStaffId: fdB.staffId },
        }),
      ).rejects.toMatchObject({ code: "P2003" });
      // Positive control: the very same staff id is accepted on its OWN
      // tenant's payment, so the rejection above is the tenant guard, not the
      // plain foreign key.
      const own = await migrator.payment.create({
        data: { tenantId: B.tenantId, propertyId: B.propertyIds[0], businessUnitId: "accommodation", amount: 10, method: "CASH", status: "COMPLETED", receivedByStaffId: fdB.staffId },
      });
      expect(own.receivedByStaffId).toBe(fdB.staffId);
    });

    it("Business Unit cash (recordGenericPayment) attributes the verified staff user; with no session it is SYSTEM and unattributed", async () => {
      const withStaff = await runWithRequestContext(
        { requestId: "wp8b-bu-cash-1", staff: { userId: kitchenP1.userId, tenantId: A.tenantId, role: "KITCHEN", sessionId: kitchenP1.sessionId } },
        () => recordGenericPayment(A.tenantId, { propertyId: P1, businessUnitId: "restaurant", amount: 250, method: "CASH", referenceType: "kitchen_order", referenceId: "ko-wp8b-1" }),
      );
      expect(withStaff.receivedByStaffId).toBe(kitchenP1.staffId);
      const [staffRow] = await auditRows(A.tenantId, { resourceId: withStaff.id });
      expect(staffRow.actorType).toBe("STAFF_USER");
      expect(staffRow.actorStaffId).toBe(kitchenP1.staffId);
      expect(staffRow.businessUnitId).toBe("restaurant");

      const internal = await recordGenericPayment(A.tenantId, { propertyId: P1, businessUnitId: "restaurant", amount: 50, method: "CASH" });
      expect(internal.receivedByStaffId).toBeNull();
      const [sysRow] = await auditRows(A.tenantId, { resourceId: internal.id });
      expect(sysRow.actorType).toBe("SYSTEM");
      expect([sysRow.actorUserId, sysRow.actorStaffId]).toEqual([null, null]);
    });

    it("historical (pre-WP-8B) payments stay valid with a null receiver", async () => {
      const legacy = await withTenant(A.tenantId, (tx) =>
        tx.payment.create({ data: { tenantId: A.tenantId, propertyId: P1, businessUnitId: "accommodation", amount: 1, method: "CASH", status: "COMPLETED" } }),
      );
      expect(legacy.receivedByStaffId).toBeNull();
    });
  });

  // =================================================================
  // Refunds
  // =================================================================
  describe("refund attribution", () => {
    async function cashPayment(propertyId: string, actor: Actor) {
      const res = await newReservation(A.tenantId, propertyId, await newGuest(A.tenantId, "Refund Guest"));
      return recordCashPayment(A.tenantId, res, 500, propertyId, { userId: actor.userId });
    }

    it("an authorized refund is audited atomically with the actor; the original receiver is preserved", async () => {
      const payment = await cashPayment(P1, fdP1);
      const r = await call(gmP1, "PATCH", `/payments/${payment.id}/refund`, { reason: "duplicate charge" });
      expect(r.status).toBe(200);
      const refunded = (await r.json()) as { refundedByStaffId: string; receivedByStaffId: string };
      expect(refunded.refundedByStaffId).toBe(gmP1.staffId);
      expect(refunded.receivedByStaffId).toBe(fdP1.staffId);
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.refunded" });
      expect(row.actorStaffId).toBe(gmP1.staffId);
      expect(row.reason).toBe("duplicate charge");
      expect(row.changes).toEqual([{ field: "status", from: "COMPLETED", to: "REFUNDED" }]);
      expect((row.metadata as Record<string, unknown>).receivedByStaffId).toBe(fdP1.staffId);
    });

    it("a refused refund (Front Desk) is 403 and recorded as DENIED; the payment is untouched", async () => {
      const payment = await cashPayment(P1, fdP1);
      const r = await call(fdP1, "PATCH", `/payments/${payment.id}/refund`, { reason: "try" });
      expect(r.status).toBe(403);
      const [row] = await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.refund_denied" });
      expect(row.outcome).toBe("DENIED");
      expect(row.actorUserId).toBe(fdP1.userId);
      const after = await withTenant(A.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: payment.id } }));
      expect(after.status).toBe("COMPLETED");
      expect(await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.refunded" })).toHaveLength(0);
    });

    it("a double refund writes exactly one success row", async () => {
      const payment = await cashPayment(P1, fdP1);
      const [r1, r2] = await Promise.all([
        call(gmP1, "PATCH", `/payments/${payment.id}/refund`, {}),
        call(ownerA, "PATCH", `/payments/${payment.id}/refund`, {}, { "x-property-id": P1 }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      expect(await auditRows(A.tenantId, { resourceId: payment.id, action: "payment.refunded" })).toHaveLength(1);
    });
  });

  // =================================================================
  // Staff access and authorization administration
  // =================================================================
  describe("staff access and role administration", () => {
    it("granting system access is audited (masked email, no password), and the WP-8A1 grant ceiling still holds", async () => {
      const staffId = await createTestStaff(A.tenantId, { primaryPropertyId: P1 });
      const email = uniqueEmail("granted");
      const r = await call(gmP1, "POST", `/staff/${staffId}/grant-access`, { email, password: "S3cret-pass-wp8b", role: "FRONT_DESK" });
      expect(r.status).toBe(201);
      const [row] = await auditRows(A.tenantId, { resourceId: staffId, action: "staff.access.granted" });
      expect(row.actorUserId).toBe(gmP1.userId);
      expect(row.actorStaffId).toBe(gmP1.staffId);
      expect(row.propertyId).toBe(P1);
      const serialized = JSON.stringify(row);
      expect(serialized).not.toContain(email);
      expect(serialized).not.toContain("S3cret-pass-wp8b");
      expect(serialized).toContain(maskEmail(email)!);
      expect(row.changes).toContainEqual({ field: "role", from: null, to: "FRONT_DESK" });
    });

    it("a ceiling-exceeding grant is refused (403), creates no login, and is recorded as DENIED", async () => {
      const staffId = await createTestStaff(A.tenantId, { primaryPropertyId: P1 });
      const email = uniqueEmail("escalate");
      const r = await call(staffMgrP1, "POST", `/staff/${staffId}/grant-access`, { email, password: "password123", role: "GM" });
      expect(r.status).toBe(403);
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
      expect(await auditRows(A.tenantId, { resourceId: staffId, action: "staff.access.granted" })).toHaveLength(0);
      const [denied] = await auditRows(A.tenantId, { resourceId: staffId, action: "staff.access.grant_denied" });
      expect(denied.outcome).toBe("DENIED");
      expect(denied.actorUserId).toBe(staffMgrP1.userId);
      const meta = denied.metadata as { reason: string; requestedRole: string; missingPermissions: string[] };
      expect(meta.reason).toBe("exceeds_grantor_authority");
      expect(meta.requestedRole).toBe("GM");
      expect(meta.missingPermissions.length).toBeGreaterThan(0);
      expect(JSON.stringify(denied)).not.toContain(email);
    });

    it("permission-grid edits record exactly the added and removed keys (tenant-level, Owner actor)", async () => {
      await createCustomRole(A.tenantId, { key: "GRID_AUDIT", name: "Grid Audit", scope: "ORGANIZATION" });
      await setRoleResources(A.tenantId, "GRID_AUDIT", ["reservations", "housekeeping"] as Resource[]);
      const r = await call(ownerA, "PUT", "/role-permissions", { role: "GRID_AUDIT", resources: ["reservations", "payments"] });
      expect(r.status).toBe(200);
      const rows = await auditRows(A.tenantId, { resourceId: "GRID_AUDIT", action: "role.permissions.updated", actorUserId: ownerA.userId });
      expect(rows).toHaveLength(1);
      expect(rows[0].propertyId).toBeNull();
      expect(rows[0].metadata).toMatchObject({ role: "GRID_AUDIT", added: ["payments"], removed: ["housekeeping"] });
      // A no-op save writes nothing.
      await call(ownerA, "PUT", "/role-permissions", { role: "GRID_AUDIT", resources: ["payments", "reservations"] });
      expect(await auditRows(A.tenantId, { resourceId: "GRID_AUDIT", action: "role.permissions.updated", actorUserId: ownerA.userId })).toHaveLength(1);
    });

    it("custom role creation is audited", async () => {
      const r = await call(ownerA, "POST", "/roles", { key: "WP8B_NEW_ROLE", name: "New Role", scope: "ORGANIZATION" });
      expect(r.status).toBe(201);
      const [row] = await auditRows(A.tenantId, { resourceId: "WP8B_NEW_ROLE", action: "role.created" });
      expect(row.actorUserId).toBe(ownerA.userId);
      expect(row.propertyId).toBeNull();
    });

    it("staff branch moves and termination (access revocation) are audited with masked personal data", async () => {
      const userId = await createTestUser(A.tenantId, "FRONT_DESK");
      const staffId = await createTestStaff(A.tenantId, { userId, primaryPropertyId: P1 });
      const r = await call(ownerA, "PATCH", `/staff/${staffId}`, { primaryPropertyId: P2, phone: "+254711222333", jobTitle: "Night Auditor" }, { "x-property-id": P1 });
      expect(r.status).toBe(200);
      const [upd] = await auditRows(A.tenantId, { resourceId: staffId, action: "staff.updated" });
      expect(upd.changes).toContainEqual({ field: "primaryPropertyId", from: P1, to: P2 });
      expect(upd.changes).toContainEqual({ field: "jobTitle", from: null, to: "Night Auditor" });
      expect(upd.changes).toContainEqual({ field: "phone", from: null, to: "***333" });
      expect(JSON.stringify(upd)).not.toContain("711222333");

      const t = await call(ownerA, "PATCH", `/staff/${staffId}/status`, { employmentStatus: "TERMINATED" });
      expect(t.status).toBe(200);
      const [st] = await auditRows(A.tenantId, { resourceId: staffId, action: "staff.employment_status.changed" });
      expect(st.changes).toEqual([{ field: "employmentStatus", from: "ACTIVE", to: "TERMINATED" }]);
      expect((st.metadata as Record<string, unknown>).sessionsRevoked).toBe(true);
    });
  });

  // =================================================================
  // Guest records
  // =================================================================
  describe("guest records", () => {
    it("guest create and edit are audited with redacted name and masked contact details", async () => {
      const email = uniqueEmail("vip");
      const c = await call(fdP1, "POST", "/guests", { name: "Akinyi Confidential", phone: "+254799888777", email });
      expect(c.status).toBe(201);
      const guest = (await c.json()) as { id: string };
      const [created] = await auditRows(A.tenantId, { resourceId: guest.id, action: "guest.created" });
      expect(created.propertyId).toBe(P1);
      const createdJson = JSON.stringify(created);
      expect(createdJson).not.toContain("Akinyi");
      expect(createdJson).not.toContain("799888777");
      expect(createdJson).not.toContain(email);

      // Edits require a stay at the editor's branch.
      await newReservation(A.tenantId, P1, guest.id);
      const newEmail = uniqueEmail("vip-new");
      const p = await call(fdP1, "PATCH", `/guests/${guest.id}`, { name: "Akinyi Renamed", phone: "+254700111222", email: newEmail });
      expect(p.status).toBe(200);
      const [edited] = await auditRows(A.tenantId, { resourceId: guest.id, action: "guest.updated" });
      expect(edited.actorStaffId).toBe(fdP1.staffId);
      expect(edited.changes).toEqual([
        { field: "name", redacted: true },
        { field: "phone", from: "***777", to: "***222" },
        { field: "email", from: maskEmail(email), to: maskEmail(newEmail) },
      ]);
      const editedJson = JSON.stringify(edited);
      for (const secret of ["Akinyi", "799888777", "700111222", email, newEmail]) expect(editedJson).not.toContain(secret);
    });

    it("an unauthorized guest edit (Housekeeping) is 403 and writes nothing", async () => {
      const guestId = await newGuest(A.tenantId, "HK Target");
      await newReservation(A.tenantId, P1, guestId);
      const r = await call(hkP1, "PATCH", `/guests/${guestId}`, { name: "Changed" });
      expect(r.status).toBe(403);
      expect(await auditRows(A.tenantId, { resourceId: guestId })).toHaveLength(0);
    });

    it("guest portal deactivation is audited at the reservation's branch", async () => {
      const guestId = await newGuest(A.tenantId, "Portal Off");
      const res = await newReservation(A.tenantId, P1, guestId);
      const r = await call(fdP1, "POST", `/reservations/${res}/deactivate-portal`);
      expect(r.status).toBe(200);
      const [row] = await auditRows(A.tenantId, { resourceId: guestId, action: "guest.portal.deactivated" });
      expect(row.propertyId).toBe(P1);
      expect(row.actorStaffId).toBe(fdP1.staffId);
    });
  });

  // =================================================================
  // Transaction boundaries and actor integrity
  // =================================================================
  describe("atomicity and actor integrity", () => {
    it("a rolled-back business transaction leaves no audit row", async () => {
      const guestId = await newGuest(A.tenantId, "Rollback Guest");
      await expect(
        withTenant(A.tenantId, async (tx) => {
          await tx.guest.update({ where: { id: guestId }, data: { name: "Should Not Stick" } });
          await recordAuditEvent(tx, A.tenantId, { action: "guest.updated", resourceType: "guest", resourceId: guestId, propertyId: P1 });
          throw new Error("business failure after audit");
        }),
      ).rejects.toThrow("business failure after audit");
      expect(await auditRows(A.tenantId, { resourceId: guestId })).toHaveLength(0);
      const g = await withTenant(A.tenantId, (tx) => tx.guest.findUniqueOrThrow({ where: { id: guestId } }));
      expect(g.name).toBe("Rollback Guest");
    });

    it("a failed audit write rolls the business mutation back (fail closed)", async () => {
      const guestId = await newGuest(A.tenantId, "Fail Closed Guest");
      await expect(
        withTenant(A.tenantId, async (tx) => {
          await tx.guest.update({ where: { id: guestId }, data: { name: "Must Roll Back" } });
          await recordAuditEvent(tx, A.tenantId, {
            action: "guest.updated",
            resourceType: "guest",
            resourceId: guestId,
            actor: { type: "SYSTEM", userId: fdP1.userId }, // invalid: automation with a person's identity
          });
        }),
      ).rejects.toBeInstanceOf(InvalidAuditActorError);
      const g = await withTenant(A.tenantId, (tx) => tx.guest.findUniqueOrThrow({ where: { id: guestId } }));
      expect(g.name).toBe("Fail Closed Guest");
    });

    it("the database rejects a SYSTEM/PUBLIC/PROVIDER row carrying a person identity, and a STAFF_USER row without one", async () => {
      const bad = [
        { actorType: "SYSTEM" as const, actorStaffId: fdP1.staffId },
        { actorType: "PAYMENT_PROVIDER" as const, actorUserId: fdP1.userId },
        { actorType: "PUBLIC" as const, actorGuestId: "g1" },
        { actorType: "STAFF_USER" as const },
        { actorType: "GUEST" as const, actorGuestId: "g1", actorUserId: fdP1.userId },
      ];
      for (const actor of bad) {
        await expect(
          withTenant(A.tenantId, (tx) => tx.auditLog.create({ data: { tenantId: A.tenantId, action: "guest.updated", resourceType: "guest", ...actor } })),
        ).rejects.toThrow(/audit_logs_actor_shape_check/);
      }
    });
  });

  // =================================================================
  // Append-only and tenant isolation at the database
  // =================================================================
  describe("database guarantees (append-only, RLS)", () => {
    let rowId: string;
    beforeAll(async () => {
      const rows = await auditRows(A.tenantId);
      rowId = rows[0].id;
    });

    it("app_user cannot UPDATE, DELETE or TRUNCATE audit rows (no privilege)", async () => {
      await expect(withTenant(A.tenantId, (tx) => tx.auditLog.update({ where: { id: rowId }, data: { action: "staff.created" } }))).rejects.toThrow(
        /permission denied/i,
      );
      await expect(withTenant(A.tenantId, (tx) => tx.auditLog.delete({ where: { id: rowId } }))).rejects.toThrow(/permission denied/i);
      await expect(withTenant(A.tenantId, (tx) => tx.auditLog.deleteMany({ where: { tenantId: A.tenantId } }))).rejects.toThrow(/permission denied/i);
      await expect(withTenant(A.tenantId, (tx) => tx.$executeRawUnsafe(`TRUNCATE TABLE "audit_logs"`))).rejects.toThrow(/permission denied/i);
      expect((await auditRows(A.tenantId, { id: rowId }))[0].id).toBe(rowId);
    });

    it("even the table owner is stopped by the append-only trigger", async () => {
      await expect(migrator.auditLog.update({ where: { id: rowId }, data: { action: "staff.created" } })).rejects.toThrow(/append-only/);
      await expect(migrator.auditLog.delete({ where: { id: rowId } })).rejects.toThrow(/append-only/);
      await expect(migrator.$executeRawUnsafe(`TRUNCATE TABLE "audit_logs"`)).rejects.toThrow(/append-only/);
    });

    it("createdAt is stamped by the database: a backdated insert is ignored", async () => {
      const row = await withTenant(A.tenantId, (tx) =>
        tx.auditLog.create({
          data: { tenantId: A.tenantId, action: "guest.updated", resourceType: "guest", actorType: "SYSTEM", createdAt: new Date("2001-01-01T00:00:00Z") },
        }),
      );
      expect(Math.abs(row.createdAt.getTime() - Date.now())).toBeLessThan(5 * 60_000);
    });

    it("RLS: another tenant can neither read nor forge tenant A's audit rows", async () => {
      const seen = await withTenant(B.tenantId, (tx) => tx.auditLog.findUnique({ where: { id: rowId } }));
      expect(seen).toBeNull();
      await expect(
        withTenant(B.tenantId, (tx) => tx.auditLog.create({ data: { tenantId: A.tenantId, action: "guest.updated", resourceType: "guest", actorType: "SYSTEM" } })),
      ).rejects.toThrow(/row-level security/i);
    });
  });

  // =================================================================
  // Audit read API
  // =================================================================
  describe("GET /audit-logs — authorization, scope, filtering, pagination", () => {
    type Page = { items: Array<{ id: string; propertyId: string | null; action: string; actor: { name: string | null } }>; nextCursor: string | null; scope: string };

    it("Owner sees organization-wide history, including tenant-level and both branches", async () => {
      const r = await call(ownerA, "GET", "/audit-logs?limit=100");
      expect(r.status).toBe(200);
      const page = (await r.json()) as Page;
      expect(page.scope).toBe("TENANT");
      const props = new Set(page.items.map((i) => i.propertyId));
      expect(props.has(P1)).toBe(true);
      expect(props.has(null)).toBe(true);
    });

    it("Owner can narrow to one branch via the property switcher", async () => {
      const r = await call(ownerA, "GET", "/audit-logs?limit=100", undefined, { "x-property-id": P1 });
      const page = (await r.json()) as Page;
      expect(page.items.length).toBeGreaterThan(0);
      expect(page.items.every((i) => i.propertyId === P1)).toBe(true);
    });

    it("a branch GM (audit.view) sees only their branch — never other branches or tenant-level rows", async () => {
      // Make sure branch 2 has a record.
      const resP2 = await newReservation(A.tenantId, P2, await newGuest(A.tenantId, "P2 Audit Guest"));
      expect((await call(fdP2, "POST", `/reservations/${resP2}/pay/cash`, { amount: 100 })).status).toBe(201);

      const r = await call(gmP1, "GET", "/audit-logs?limit=100");
      expect(r.status).toBe(200);
      const page = (await r.json()) as Page;
      expect(page.scope).toBe("PROPERTY");
      expect(page.items.length).toBeGreaterThan(0);
      expect(page.items.every((i) => i.propertyId === P1)).toBe(true);
      expect(page.items.some((i) => i.action === "role.permissions.updated")).toBe(false);

      // Asking for another branch is refused before any query runs.
      expect((await call(gmP1, "GET", `/audit-logs?propertyId=${P2}`)).status).toBe(403);
      expect((await call(gmP1, "GET", "/audit-logs", undefined, { "x-property-id": P2 })).status).toBe(403);
    });

    it("staff names are resolved for display; no guest identity or session id is exposed", async () => {
      const r = await call(ownerA, "GET", "/audit-logs?limit=100&action=payment.gateway_initiated&actorType=GUEST");
      const page = (await r.json()) as Page;
      expect(page.items.length).toBeGreaterThan(0);
      const raw = JSON.stringify(page);
      expect(raw).not.toContain("actorGuestId");
      expect(raw).not.toContain("sessionId");
      const staffPage = (await (await call(ownerA, "GET", "/audit-logs?limit=5&action=payment.cash_recorded&actorType=STAFF_USER")).json()) as Page;
      expect(staffPage.items[0].actor.name).toMatch(/Staff Member/);
    });

    it("roles without audit.view are refused: Front Desk, Housekeeping, Kitchen, Laundry, legacy GM", async () => {
      for (const actor of [fdP1, hkP1, kitchenP1, laundryP1, legacyGmP1]) {
        const r = await call(actor, "GET", "/audit-logs");
        expect(r.status).toBe(403);
        expect((await call(actor, "GET", "/audit-logs/catalog")).status).toBe(403);
      }
    });

    it("unauthenticated and guest tokens are refused", async () => {
      expect((await fetch(`${baseUrl}/audit-logs`)).status).toBe(401);
      const guestToken = jwt.sign({ sub: "guest-x", tenantId: A.tenantId, type: "guest" }, env.jwtSecret, { expiresIn: "1h" });
      expect((await fetch(`${baseUrl}/audit-logs`, { headers: { Authorization: `Bearer ${guestToken}` } })).status).toBe(401);
    });

    it("cross-tenant: tenant B's Owner never sees tenant A's records, even by exact resource id", async () => {
      const aRows = await auditRows(A.tenantId, { action: "payment.cash_recorded" });
      const r = await call(ownerB, "GET", `/audit-logs?resourceId=${aRows[0].resourceId}&limit=100`);
      expect(r.status).toBe(200);
      expect(((await r.json()) as Page).items).toHaveLength(0);
      const all = (await (await call(ownerB, "GET", "/audit-logs?limit=100")).json()) as Page;
      const aIds = new Set((await auditRows(A.tenantId)).map((x) => x.id));
      expect(all.items.some((i) => aIds.has(i.id))).toBe(false);
    });

    it("there is no way to modify audit records through the API", async () => {
      const [row] = await auditRows(A.tenantId);
      for (const [method, path] of [
        ["POST", "/audit-logs"],
        ["PUT", `/audit-logs/${row.id}`],
        ["PATCH", `/audit-logs/${row.id}`],
        ["DELETE", `/audit-logs/${row.id}`],
      ] as const) {
        expect((await call(ownerA, method, path, method === "DELETE" ? undefined : { action: "x" })).status).toBe(404);
      }
    });

    it("filters are server-enforced and validated", async () => {
      const denied = (await (await call(ownerA, "GET", "/audit-logs?outcome=DENIED&limit=100")).json()) as Page;
      expect(denied.items.length).toBeGreaterThan(0);
      expect(denied.items.every((i) => i.action.endsWith("_denied"))).toBe(true);
      const cat = (await (await call(ownerA, "GET", "/audit-logs?category=guests&limit=100")).json()) as Page;
      expect(cat.items.every((i) => i.action.startsWith("guest."))).toBe(true);
      const future = (await (await call(ownerA, "GET", "/audit-logs?from=2099-01-01T00:00:00Z")).json()) as Page;
      expect(future.items).toHaveLength(0);
      expect((await call(ownerA, "GET", "/audit-logs?action=not.a.real.action")).status).toBe(400);
      expect((await call(ownerA, "GET", "/audit-logs?limit=1000")).status).toBe(400);
      expect((await call(ownerA, "GET", "/audit-logs?tenantId=" + B.tenantId)).status).toBe(400);
      expect((await call(ownerA, "GET", "/audit-logs?cursor=not-a-cursor")).status).toBe(400);
    });

    it("keyset pagination returns disjoint, ordered pages", async () => {
      const first = (await (await call(ownerA, "GET", "/audit-logs?limit=3")).json()) as Page;
      expect(first.items).toHaveLength(3);
      expect(first.nextCursor).toBeTruthy();
      const second = (await (await call(ownerA, "GET", `/audit-logs?limit=3&cursor=${first.nextCursor}`)).json()) as Page;
      expect(second.items.length).toBeGreaterThan(0);
      const ids = new Set(first.items.map((i) => i.id));
      expect(second.items.some((i) => ids.has(i.id))).toBe(false);
    });

    it("the catalog lists every action with a label and category", async () => {
      const r = await call(ownerA, "GET", "/audit-logs/catalog");
      expect(r.status).toBe(200);
      const body = (await r.json()) as { actions: Array<{ action: string; label: string; category: string }> };
      expect(body.actions.map((a) => a.action)).toContain("payment.cash_recorded");
      expect(body.actions.every((a) => a.label && a.category)).toBe(true);
    });
  });

  // =================================================================
  // Redaction helpers (pure)
  // =================================================================
  describe("redaction helpers", () => {
    it("mask contact details and redact names", () => {
      expect(maskEmail("jane.doe@example.com")).toBe("j***@e***.com");
      expect(maskEmail(null)).toBeNull();
      expect(maskPhone("+254 712 345 678")).toBe("***678");
      expect(maskPhone("12")).toBe("***");
      expect(
        summarizeChanges({ name: "Old", phone: "0700000111", jobTitle: "A" }, { name: "New", phone: "0700000222", jobTitle: "A" }, {
          name: "redact",
          phone: "phone",
          jobTitle: "plain",
        }),
      ).toEqual([
        { field: "name", redacted: true },
        { field: "phone", from: "***111", to: "***222" },
      ]);
    });
  });
});
