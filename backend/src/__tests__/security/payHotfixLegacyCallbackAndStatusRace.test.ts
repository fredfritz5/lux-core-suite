import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import express from "express";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { PrismaClient } from "@prisma/client";
// Loaded first, as in wp8a1AuthorizationHardening.test.ts (which imports
// businessUnitService before any router): the payment module graph reaches
// the Business Unit registry, whose definitions call gateRouter at load
// time — entering the cycle through businessUnitService lets
// businessUnitMiddleware finish evaluating before the definitions need it.
import "../../modules/businessUnits/businessUnitService.js";
import { env } from "../../config/env.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import * as paymentService from "../../modules/payments/paymentService.js";
import {
  handleRazzoPayPaymentUpdate,
  initiateMpesaPayment,
  recordCashPayment,
  refundPayment,
  RazzoPayGatewayPaymentMismatchError,
} from "../../modules/payments/paymentService.js";
import { createRazzoPayPayment, getRazzoPayPayment, refundRazzoPayPayment, type RazzoPayPayment, type RazzoPayStatus } from "../../modules/payments/razzoPayClient.js";
import { getReservationFolio } from "../../modules/reservations/folioService.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import razzoPayWebhookRoutes from "../../modules/payments/razzoPayWebhookRoutes.js";
import { createTestTenant, createTestStaff, destroyTestTenant, type TestTenant } from "./testTenant.js";

// EMERGENCY PAYMENT SECURITY HOTFIX — PAY-01 (legacy Daraja callback
// retired) and PAY-03 (no payment-status downgrade by a late asynchronous
// write). Same discipline as every other security suite: real PostgreSQL
// (the isolated disposable-test database enforced by
// scripts/db-safety/vitest-global-setup.ts), real RLS through the
// non-superuser app_user connection, the real route modules on an
// in-process Express app with server.ts's own JSON/rawBody parser.
//
// The ONLY thing mocked is the Razzo Pay HTTP client: createRazzoPayPayment,
// getRazzoPayPayment and refundRazzoPayPayment are replaced by an in-memory
// gateway simulator, so no test ever makes a real payment-provider request.
// toLocalPaymentStatus (pure status mapping) stays real.
vi.mock("../../modules/payments/razzoPayClient.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../modules/payments/razzoPayClient.js")>();
  return {
    ...actual,
    createRazzoPayPayment: vi.fn(),
    getRazzoPayPayment: vi.fn(),
    refundRazzoPayPayment: vi.fn(),
    verifyRazzoPayPayment: vi.fn(),
  };
});

const mockedCreate = vi.mocked(createRazzoPayPayment);
const mockedGet = vi.mocked(getRazzoPayPayment);
const mockedRefund = vi.mocked(refundRazzoPayPayment);

// ---- in-memory gateway simulator -------------------------------------------
const gateway = new Map<string, RazzoPayPayment>();

function gatewayPayment(id: string, status: RazzoPayStatus, metadata: Record<string, unknown>, amount: number): RazzoPayPayment {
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
    mpesa_customer_message: status === "FAILED" ? "Insufficient funds (simulated)" : "",
    pesapal_order_tracking_id: "",
    amount: amount.toFixed(2),
    currency: "KES",
    metadata,
  };
}

function setGatewayStatus(id: string, status: RazzoPayStatus) {
  const existing = gateway.get(id);
  if (!existing) throw new Error(`simulator: unknown gateway payment ${id}`);
  gateway.set(id, gatewayPayment(id, status, existing.metadata, Number(existing.amount)));
}

// ---- HTTP harness ------------------------------------------------------------
let server: Server;
let baseUrl = "";

async function post(path: string, body: unknown, headers: Record<string, string> = {}, method = "POST") {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
}

function signedWebhook(gatewayPaymentId: string, opts: { timestamp?: number; secret?: string } = {}) {
  const body = JSON.stringify({ event: "payment.updated", data: { id: gatewayPaymentId } });
  const ts = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", opts.secret ?? env.razzoPay.webhookSecret).update(`${ts}.${body}`).digest("hex");
  return fetch(`${baseUrl}/payments/razzo-pay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razzo-timestamp": ts, "x-razzo-signature": sig },
    body,
  });
}

function forgedDarajaCallback(checkoutRequestId: string, resultCode: number) {
  return {
    Body: {
      stkCallback: {
        MerchantRequestID: "forged-merchant",
        CheckoutRequestID: checkoutRequestId,
        ResultCode: resultCode,
        ResultDesc: resultCode === 0 ? "The service request is processed successfully." : "Request cancelled by user",
        CallbackMetadata:
          resultCode === 0
            ? { Item: [{ Name: "Amount", Value: 1 }, { Name: "MpesaReceiptNumber", Value: "FORGED000" }, { Name: "PhoneNumber", Value: 254700000000 }] }
            : undefined,
      },
    },
  };
}

describe("Emergency payment hotfix — PAY-01 legacy callback retired, PAY-03 no status downgrade", { timeout: 60_000 }, () => {
  let A: TestTenant;
  let B: TestTenant;
  let PA: string;
  let PB: string;
  let refundStaffA: string;
  let roomSeq = 0;

  async function newReservation(t: TestTenant, propertyId: string): Promise<string> {
    roomSeq += 1;
    return withTenant(t.tenantId, async (tx) => {
      const rt = await tx.roomType.create({ data: { tenantId: t.tenantId, propertyId, name: `HF Std ${roomSeq}`, basePrice: 1000 } });
      const room = await tx.room.create({ data: { tenantId: t.tenantId, propertyId, roomTypeId: rt.id, label: `HF${roomSeq}` } });
      const guest = await tx.guest.create({
        data: { tenantId: t.tenantId, name: `Hotfix Guest ${roomSeq}`, phone: `+2547${Math.floor(10000000 + Math.random() * 89999999)}`, email: `hf-guest-${Date.now()}-${roomSeq}@example.test` },
      });
      // 2 nights at 1000/night (WP-7 snapshot) -> folio 2000 outstanding.
      const r = await tx.reservation.create({
        data: { tenantId: t.tenantId, propertyId, roomId: room.id, guestId: guest.id, checkIn: new Date("2031-03-10"), checkOut: new Date("2031-03-12"), status: "CONFIRMED", bookedRoomRate: 1000 },
      });
      return r.id;
    });
  }

  // A row shaped exactly like the pre-Razzo-Pay direct-Daraja integration
  // wrote (non-null checkoutRequestId). No current code path can create
  // one, so it is inserted directly, as in the WP-8A1 acceptance pass.
  async function newLegacyDarajaPayment(t: TestTenant, propertyId: string, reservationId: string, status: "PENDING" | "COMPLETED" | "REFUNDED", amount = 1000) {
    const checkoutRequestId = `ws_CO_HOTFIX_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const payment = await withTenant(t.tenantId, (tx) =>
      tx.payment.create({
        data: {
          tenantId: t.tenantId,
          propertyId,
          businessUnitId: "accommodation",
          reservationId,
          amount,
          method: "MPESA",
          status,
          phoneNumber: "254700000000",
          checkoutRequestId,
          merchantRequestId: "legacy-merchant",
          refundedAt: status === "REFUNDED" ? new Date() : undefined,
          refundReason: status === "REFUNDED" ? "legacy refund" : undefined,
        },
      }),
    );
    return { id: payment.id, checkoutRequestId };
  }

  async function paymentRow(t: TestTenant, id: string) {
    return withTenant(t.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id } }));
  }

  async function outstanding(t: TestTenant, reservationId: string) {
    return (await getReservationFolio(t.tenantId, reservationId)).outstanding;
  }

  async function completedEvents(t: TestTenant, paymentId: string) {
    // event_log has no RLS (documented SEC-06 design exception) — always
    // filter by tenant explicitly.
    const rows = await withTenant(t.tenantId, (tx) => tx.eventLog.findMany({ where: { tenantId: t.tenantId, type: "payment.completed" } }));
    return rows.filter((r) => (r.payload as { paymentId?: string }).paymentId === paymentId).length;
  }

  async function allEventCount(t: TestTenant) {
    return withTenant(t.tenantId, (tx) => tx.eventLog.count({ where: { tenantId: t.tenantId } }));
  }

  // Creates a real PENDING gateway payment through the production
  // initiation path, with the simulator answering the create call.
  async function initiateGatewayPending(t: TestTenant, reservationId: string, amount: number) {
    mockedCreate.mockImplementationOnce(async (input) => {
      const gid = `gw-${input.idempotencyKey}`;
      gateway.set(gid, gatewayPayment(gid, "PENDING", input.metadata ?? {}, input.amount));
      return { ...gateway.get(gid)! };
    });
    const payment = await initiateMpesaPayment({ tenantId: t.tenantId, reservationId, phoneNumber: "254700000001", amount });
    expect(payment.status).toBe("PENDING");
    expect(payment.gatewayPaymentId).toBe(`gw-${payment.id}`);
    return { paymentId: payment.id, gid: payment.gatewayPaymentId! };
  }

  beforeAll(async () => {
    A = await createTestTenant(1);
    B = await createTestTenant(1);
    PA = A.propertyIds[0];
    PB = B.propertyIds[0];
    refundStaffA = await createTestStaff(A.tenantId, { primaryPropertyId: PA });

    mockedGet.mockImplementation(async (id: string) => {
      const p = gateway.get(id);
      if (!p) throw new Error(`simulator: gateway payment ${id} not found`);
      return { ...p };
    });

    const app = express();
    // Same parser server.ts uses, including the rawBody stash the signed
    // webhook verifies against.
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
        },
      }),
    );
    app.use(paymentRoutes);
    app.use(razzoPayWebhookRoutes);
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (A) await destroyTestTenant(A.tenantId);
    if (B) await destroyTestTenant(B.tenantId);
  });

  beforeEach(() => {
    mockedCreate.mockReset();
    mockedRefund.mockReset();
    mockedRefund.mockResolvedValue({ id: "rf", payment: "x", reference: "r", amount: "0", status: "SUCCESS" });
  });

  // ===========================================================================
  // PAY-01 — legacy Daraja callback
  // ===========================================================================
  describe("PAY-01 — legacy POST /payments/mpesa/callback/:tenantId/:paymentId", () => {
    it("the unsafe handler no longer exists anywhere in the payment service", () => {
      expect(Object.keys(paymentService)).not.toContain("handleMpesaCallback");
    });

    it("CB-01: a forged success cannot complete a PENDING legacy payment (410, row and folio unchanged, no event)", async () => {
      const res = await newReservation(A, PA);
      const legacy = await newLegacyDarajaPayment(A, PA, res, "PENDING");
      const before = await outstanding(A, res);
      const eventsBefore = await allEventCount(A);

      const r = await post(`/payments/mpesa/callback/${A.tenantId}/${legacy.id}`, forgedDarajaCallback(legacy.checkoutRequestId, 0));
      expect(r.status).toBe(410);
      const body = (await r.json()) as Record<string, unknown>;
      expect(body.ResultCode).toBeUndefined(); // no "Accepted" acknowledgment
      expect(String(body.error)).toMatch(/retired/i);

      const row = await paymentRow(A, legacy.id);
      expect(row.status).toBe("PENDING");
      expect(row.mpesaReceiptNumber).toBeNull();
      expect(await outstanding(A, res)).toBe(before);
      expect(await allEventCount(A)).toBe(eventsBefore);
    });

    it("CB-03: a forged failure cannot fail a COMPLETED legacy payment", async () => {
      const res = await newReservation(A, PA);
      const legacy = await newLegacyDarajaPayment(A, PA, res, "COMPLETED");
      const before = await outstanding(A, res);
      const r = await post(`/payments/mpesa/callback/${A.tenantId}/${legacy.id}`, forgedDarajaCallback(legacy.checkoutRequestId, 1032));
      expect(r.status).toBe(410);
      const row = await paymentRow(A, legacy.id);
      expect(row.status).toBe("COMPLETED");
      expect(row.failureReason).toBeNull();
      expect(await outstanding(A, res)).toBe(before);
    });

    it("CB-04: a forged success cannot resurrect a REFUNDED legacy payment", async () => {
      const res = await newReservation(A, PA);
      const legacy = await newLegacyDarajaPayment(A, PA, res, "REFUNDED");
      const before = await outstanding(A, res);
      const r = await post(`/payments/mpesa/callback/${A.tenantId}/${legacy.id}`, forgedDarajaCallback(legacy.checkoutRequestId, 0));
      expect(r.status).toBe(410);
      expect((await paymentRow(A, legacy.id)).status).toBe("REFUNDED");
      expect(await outstanding(A, res)).toBe(before);
    });

    it("CB-02: replaying an old callback is inert every time (no event, no settlement)", async () => {
      const res = await newReservation(A, PA);
      const legacy = await newLegacyDarajaPayment(A, PA, res, "PENDING");
      const eventsBefore = await allEventCount(A);
      for (let i = 0; i < 3; i += 1) {
        const r = await post(`/payments/mpesa/callback/${A.tenantId}/${legacy.id}`, forgedDarajaCallback(legacy.checkoutRequestId, 0));
        expect(r.status).toBe(410);
      }
      expect((await paymentRow(A, legacy.id)).status).toBe("PENDING");
      expect(await completedEvents(A, legacy.id)).toBe(0);
      expect(await allEventCount(A)).toBe(eventsBefore);
    });

    it("cannot mutate another tenant's payment (own tenant id, foreign tenant id, swapped ids)", async () => {
      const resB = await newReservation(B, PB);
      const legacyB = await newLegacyDarajaPayment(B, PB, resB, "PENDING");
      const before = await outstanding(B, resB);
      for (const path of [
        `/payments/mpesa/callback/${B.tenantId}/${legacyB.id}`,
        `/payments/mpesa/callback/${A.tenantId}/${legacyB.id}`,
        `/payments/mpesa/callback/${legacyB.id}/${B.tenantId}`,
      ]) {
        const r = await post(path, forgedDarajaCallback(legacyB.checkoutRequestId, 0));
        expect(r.status).toBe(410);
      }
      expect((await paymentRow(B, legacyB.id)).status).toBe("PENDING");
      expect(await outstanding(B, resB)).toBe(before);
      expect(await completedEvents(B, legacyB.id)).toBe(0);
    });

    it("cannot be reached through alternative path forms or methods; every variant is denied and nothing changes", async () => {
      const res = await newReservation(A, PA);
      const pending = await newLegacyDarajaPayment(A, PA, res, "PENDING", 500);
      const completed = await newLegacyDarajaPayment(A, PA, res, "COMPLETED", 500);
      const before = await outstanding(A, res);
      const eventsBefore = await allEventCount(A);
      const t = A.tenantId;

      // Variants Express routes to the explicit denial (case-insensitive,
      // trailing slash, extra/missing segments, query string, any method).
      const denied410: Array<[string, string]> = [];
      for (const p of [pending, completed]) {
        denied410.push(
          ["POST", `/payments/mpesa/callback/${t}/${p.id}`],
          ["POST", `/PAYMENTS/MPESA/CALLBACK/${t}/${p.id}`],
          ["POST", `/Payments/Mpesa/Callback/${t}/${p.id}`],
          ["POST", `/payments/mpesa/callback/${t}/${p.id}/`],
          ["POST", `/payments/mpesa/callback/${t}/${p.id}/extra`],
          ["POST", `/payments/mpesa/callback//${t}/${p.id}`],
          ["POST", `/payments/mpesa/callback/${t}/${p.id}?retry=1`],
          ["POST", `/payments/mpesa/callback/${t}`],
          ["POST", `/payments/mpesa/callback`],
          ["POST", `/payments/mpesa/callback/`],
          ["PUT", `/payments/mpesa/callback/${t}/${p.id}`],
          ["PATCH", `/payments/mpesa/callback/${t}/${p.id}`],
          ["GET", `/payments/mpesa/callback/${t}/${p.id}`],
          ["DELETE", `/payments/mpesa/callback/${t}/${p.id}`],
        );
      }
      for (const [method, path] of denied410) {
        const body = forgedDarajaCallback(path.includes(pending.id) ? pending.checkoutRequestId : completed.checkoutRequestId, path.includes(completed.id) ? 1 : 0);
        const r = await post(path, body, {}, method);
        expect(r.status, `${method} ${path}`).toBe(410);
      }

      // Encoded / doubled-slash variants Express does not decode or
      // collapse: they never reach any payment handler (404), and must
      // never be a 2xx.
      for (const path of [
        `/payments/%6Dpesa/callback/${t}/${pending.id}`,
        `/payments/mpesa%2Fcallback/${t}/${pending.id}`,
        `/payments/mpesa/callback%2F${t}%2F${pending.id}`,
        `/payments//mpesa/callback/${t}/${pending.id}`,
        `/payments/mpesa/callback/${encodeURIComponent(t)}/${encodeURIComponent(pending.id)}`,
      ]) {
        const r = await post(path, forgedDarajaCallback(pending.checkoutRequestId, 0));
        expect([404, 410], path).toContain(r.status);
      }

      expect((await paymentRow(A, pending.id)).status).toBe("PENDING");
      expect((await paymentRow(A, completed.id)).status).toBe("COMPLETED");
      expect(await outstanding(A, res)).toBe(before);
      expect(await allEventCount(A)).toBe(eventsBefore);
    });
  });

  // ===========================================================================
  // Signed Razzo Pay webhook — must remain functional
  // ===========================================================================
  describe("Razzo Pay signed webhook remains the working completion path", () => {
    it("rejects unsigned, mis-signed and stale deliveries (401) without touching the payment", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 700);
      setGatewayStatus(gid, "SUCCESS");

      const unsigned = await post("/payments/razzo-pay/webhook", { data: { id: gid } });
      expect(unsigned.status).toBe(401);
      const wrongSecret = await signedWebhook(gid, { secret: `${env.razzoPay.webhookSecret}-wrong` });
      expect(wrongSecret.status).toBe(401);
      const stale = await signedWebhook(gid, { timestamp: Math.floor(Date.now() / 1000) - 10 * 60 });
      expect(stale.status).toBe(401);

      expect((await paymentRow(A, paymentId)).status).toBe("PENDING");
      expect(await outstanding(A, res)).toBe(2000);
    });

    it("a correctly signed delivery re-fetches the gateway and completes the payment exactly once", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 700);
      setGatewayStatus(gid, "SUCCESS");
      const getCallsBefore = mockedGet.mock.calls.length;

      const r = await signedWebhook(gid);
      expect(r.status).toBe(200);
      expect(mockedGet.mock.calls.length).toBeGreaterThan(getCallsBefore); // body never trusted; re-fetched
      const row = await paymentRow(A, paymentId);
      expect(row.status).toBe("COMPLETED");
      expect(row.gatewayTxnReference).toBe(`PRV-${gid}`);
      expect(await outstanding(A, res)).toBe(1300);
      expect(await completedEvents(A, paymentId)).toBe(1);

      // Redelivery is idempotent.
      const again = await signedWebhook(gid);
      expect(again.status).toBe(200);
      expect(await completedEvents(A, paymentId)).toBe(1);
      expect(await outstanding(A, res)).toBe(1300);
    });

    it("refuses a re-fetched gateway payment whose id does not match the one stored on the row", async () => {
      const res = await newReservation(A, PA);
      const { paymentId } = await initiateGatewayPending(A, res, 400);
      // A different gateway payment that (wrongly) carries this row's metadata.
      const rogue = `gw-rogue-${paymentId}`;
      gateway.set(rogue, gatewayPayment(rogue, "SUCCESS", { tenantId: A.tenantId, paymentId }, 400));
      await expect(handleRazzoPayPaymentUpdate(rogue)).rejects.toBeInstanceOf(RazzoPayGatewayPaymentMismatchError);
      expect((await paymentRow(A, paymentId)).status).toBe("PENDING");
      expect(await outstanding(A, res)).toBe(2000);
    });
  });

  // ===========================================================================
  // PAY-03 — no status downgrade by a late asynchronous write
  // ===========================================================================
  describe("PAY-03 — payment status transitions", () => {
    it("RACE: initiation begins -> verified webhook COMPLETES -> delayed initiation save -> final status stays COMPLETED", async () => {
      const res = await newReservation(A, PA);
      let webhookAppliedBeforeStamp = false;
      mockedCreate.mockImplementationOnce(async (input) => {
        // 1. Initiation has begun: the PENDING row is already committed.
        const gid = `gw-${input.idempotencyKey}`;
        gateway.set(gid, gatewayPayment(gid, "SUCCESS", input.metadata ?? {}, input.amount));
        // 2. The verified webhook arrives and completes the row first.
        await handleRazzoPayPaymentUpdate(gid);
        const mid = await paymentRow(A, String((input.metadata as { paymentId: string }).paymentId));
        webhookAppliedBeforeStamp = mid.status === "COMPLETED";
        // 3. The (delayed) create response still says PENDING.
        return { ...gateway.get(gid)!, status: "PENDING" };
      });

      const returned = await initiateMpesaPayment({ tenantId: A.tenantId, reservationId: res, phoneNumber: "254700000002", amount: 800 });
      expect(webhookAppliedBeforeStamp).toBe(true);
      // 4. Final status remains COMPLETED, and the caller sees the truth.
      expect(returned.status).toBe("COMPLETED");
      const row = await paymentRow(A, returned.id);
      expect(row.status).toBe("COMPLETED");
      expect(row.gatewayPaymentId).toBe(`gw-${returned.id}`); // reference still stamped
      expect(await outstanding(A, res)).toBe(1200);
      expect(await completedEvents(A, returned.id)).toBe(1);
    });

    it("RACE: initiation call throws (e.g. timeout) after the webhook already COMPLETED the payment -> stays COMPLETED, not FAILED", async () => {
      const res = await newReservation(A, PA);
      let paymentId = "";
      mockedCreate.mockImplementationOnce(async (input) => {
        paymentId = String((input.metadata as { paymentId: string }).paymentId);
        const gid = `gw-${input.idempotencyKey}`;
        gateway.set(gid, gatewayPayment(gid, "SUCCESS", input.metadata ?? {}, input.amount));
        await handleRazzoPayPaymentUpdate(gid);
        throw new Error("simulated ConnectTimeoutError");
      });
      await expect(initiateMpesaPayment({ tenantId: A.tenantId, reservationId: res, phoneNumber: "254700000003", amount: 600 })).rejects.toThrow(/ConnectTimeout/);
      const row = await paymentRow(A, paymentId);
      expect(row.status).toBe("COMPLETED");
      expect(row.failureReason).toBeNull();
      expect(await outstanding(A, res)).toBe(1400);
      expect(await completedEvents(A, paymentId)).toBe(1);
    });

    it("legitimate transitions preserved: initiation failure -> FAILED; a later verified gateway success -> COMPLETED", async () => {
      const res = await newReservation(A, PA);
      let paymentId = "";
      mockedCreate.mockImplementationOnce(async (input) => {
        paymentId = String((input.metadata as { paymentId: string }).paymentId);
        throw new Error("simulated gateway 502");
      });
      await expect(initiateMpesaPayment({ tenantId: A.tenantId, reservationId: res, phoneNumber: "254700000004", amount: 500 })).rejects.toThrow(/502/);
      expect((await paymentRow(A, paymentId)).status).toBe("FAILED");
      expect(await outstanding(A, res)).toBe(2000);

      // The gateway really did create and settle it (idempotency key = payment id).
      const gid = `gw-late-${paymentId}`;
      gateway.set(gid, gatewayPayment(gid, "SUCCESS", { tenantId: A.tenantId, paymentId }, 500));
      await handleRazzoPayPaymentUpdate(gid);
      const row = await paymentRow(A, paymentId);
      expect(row.status).toBe("COMPLETED");
      expect(row.failureReason).toBeNull();
      expect(await outstanding(A, res)).toBe(1500);
      expect(await completedEvents(A, paymentId)).toBe(1);
    });

    it("duplicate success webhook is idempotent (one event, folio reduced once)", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 900);
      setGatewayStatus(gid, "SUCCESS");
      await handleRazzoPayPaymentUpdate(gid);
      await handleRazzoPayPaymentUpdate(gid);
      await handleRazzoPayPaymentUpdate(gid);
      expect((await paymentRow(A, paymentId)).status).toBe("COMPLETED");
      expect(await completedEvents(A, paymentId)).toBe(1);
      expect(await outstanding(A, res)).toBe(1100);
    });

    it("duplicate failure webhook is idempotent (FAILED once, folio untouched, no completion event)", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 900);
      setGatewayStatus(gid, "FAILED");
      await handleRazzoPayPaymentUpdate(gid);
      await handleRazzoPayPaymentUpdate(gid);
      const row = await paymentRow(A, paymentId);
      expect(row.status).toBe("FAILED");
      expect(row.failureReason).toMatch(/Insufficient funds/);
      expect(await completedEvents(A, paymentId)).toBe(0);
      expect(await outstanding(A, res)).toBe(2000);
    });

    it("failure after success: a later FAILED/CANCELLED gateway report cannot un-settle a COMPLETED payment", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 1000);
      setGatewayStatus(gid, "SUCCESS");
      await handleRazzoPayPaymentUpdate(gid);
      expect(await outstanding(A, res)).toBe(1000);

      for (const late of ["FAILED", "CANCELLED"] as const) {
        setGatewayStatus(gid, late);
        await handleRazzoPayPaymentUpdate(gid);
        const row = await paymentRow(A, paymentId);
        expect(row.status).toBe("COMPLETED");
        expect(row.failureReason).toBeNull();
      }
      expect(await outstanding(A, res)).toBe(1000);
      expect(await completedEvents(A, paymentId)).toBe(1);
    });

    it("late PENDING re-fetch cannot downgrade COMPLETED (gateway read lag / stale read)", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 300);
      setGatewayStatus(gid, "SUCCESS");
      await handleRazzoPayPaymentUpdate(gid);
      setGatewayStatus(gid, "PROCESSING"); // retry loop exhausts (~5.4 s) and returns PENDING
      await handleRazzoPayPaymentUpdate(gid);
      expect((await paymentRow(A, paymentId)).status).toBe("COMPLETED");
      expect(await outstanding(A, res)).toBe(1700);
    });

    it("late callback after refund: stale SUCCESS or PENDING cannot resurrect a REFUNDED payment; folio reflects the refund", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 1200);
      setGatewayStatus(gid, "SUCCESS");
      await handleRazzoPayPaymentUpdate(gid);
      expect(await outstanding(A, res)).toBe(800);

      // Authorized refund (existing WP-8A1 route logic; OWNER bypass role, attributed).
      const refunded = await refundPayment(A.tenantId, paymentId, { reason: "hotfix test", refundedByStaffId: refundStaffA }, undefined, "OWNER");
      expect(refunded.status).toBe("REFUNDED");
      expect(mockedRefund).toHaveBeenCalledWith(gid, expect.objectContaining({ amount: 1200 }));
      expect(await outstanding(A, res)).toBe(2000);

      setGatewayStatus(gid, "SUCCESS"); // stale read of the pre-refund state
      await handleRazzoPayPaymentUpdate(gid);
      expect((await paymentRow(A, paymentId)).status).toBe("REFUNDED");
      setGatewayStatus(gid, "PENDING");
      await handleRazzoPayPaymentUpdate(gid);
      const row = await paymentRow(A, paymentId);
      expect(row.status).toBe("REFUNDED");
      expect(row.refundedByStaffId).toBe(refundStaffA); // attribution intact
      expect(await outstanding(A, res)).toBe(2000);
      expect(await completedEvents(A, paymentId)).toBe(1);
    });

    it("gateway-side refund of a COMPLETED payment is still applied (existing transition preserved)", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 500);
      setGatewayStatus(gid, "SUCCESS");
      await handleRazzoPayPaymentUpdate(gid);
      setGatewayStatus(gid, "REFUNDED");
      await handleRazzoPayPaymentUpdate(gid);
      expect((await paymentRow(A, paymentId)).status).toBe("REFUNDED");
      expect(await outstanding(A, res)).toBe(2000);
    });

    it("concurrent success deliveries (parallel transactions on separate connections) settle exactly once", async () => {
      const res = await newReservation(A, PA);
      const { paymentId, gid } = await initiateGatewayPending(A, res, 650);
      setGatewayStatus(gid, "SUCCESS");
      await Promise.all(Array.from({ length: 6 }, () => handleRazzoPayPaymentUpdate(gid)));
      expect((await paymentRow(A, paymentId)).status).toBe("COMPLETED");
      expect(await completedEvents(A, paymentId)).toBe(1);
      expect(await outstanding(A, res)).toBe(1350);
    });

    describe("separate application process (independent Prisma client / connection pool)", () => {
      let processB: PrismaClient;
      beforeAll(() => {
        // vitest.config.ts points DATABASE_URL at the disposable test DB
        // (app_user, RLS enforced) — the same identity the app runs as.
        processB = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
      });
      afterAll(async () => {
        await processB.$disconnect();
      });

      // Process B completes the row inside a transaction and holds the row
      // lock; process A (the real code under test) then attempts its own
      // write, blocks on the lock, and must re-evaluate its condition after
      // B commits — the database, not any in-memory lock, decides.
      async function holdCompletedInProcessB(tenantId: string, paymentId: string) {
        let signalHeld!: () => void;
        let release!: () => void;
        const held = new Promise<void>((r) => (signalHeld = r));
        const gate = new Promise<void>((r) => (release = r));
        const done = processB.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
            const moved = await tx.payment.updateMany({ where: { id: paymentId, status: "PENDING" }, data: { status: "COMPLETED" } });
            expect(moved.count).toBe(1);
            signalHeld();
            await gate;
          },
          { timeout: 20_000 },
        );
        await held;
        return { release, done };
      }

      it("a late gateway FAILED from process A blocks behind process B's committed COMPLETED and then changes nothing", async () => {
        const res = await newReservation(A, PA);
        const { paymentId, gid } = await initiateGatewayPending(A, res, 1000);
        setGatewayStatus(gid, "FAILED");

        const b = await holdCompletedInProcessB(A.tenantId, paymentId);
        let aFinished = false;
        const a = handleRazzoPayPaymentUpdate(gid).then(() => {
          aFinished = true;
        });
        await new Promise((r) => setTimeout(r, 400));
        expect(aFinished).toBe(false); // A is waiting on B's row lock
        b.release();
        await b.done;
        await a;
        expect((await paymentRow(A, paymentId)).status).toBe("COMPLETED");
        expect(await outstanding(A, res)).toBe(1000);
      });

      it("a late initiation failure in process A cannot overwrite process B's COMPLETED", async () => {
        const res = await newReservation(A, PA);
        let paymentId = "";
        let b: { release: () => void; done: Promise<unknown> } | undefined;
        mockedCreate.mockImplementationOnce(async (input) => {
          paymentId = String((input.metadata as { paymentId: string }).paymentId);
          b = await holdCompletedInProcessB(A.tenantId, paymentId);
          setTimeout(() => b!.release(), 400);
          throw new Error("simulated timeout while process B settles");
        });
        await expect(initiateMpesaPayment({ tenantId: A.tenantId, reservationId: res, phoneNumber: "254700000005", amount: 750 })).rejects.toThrow(/simulated timeout/);
        await b!.done;
        const row = await paymentRow(A, paymentId);
        expect(row.status).toBe("COMPLETED");
        expect(row.failureReason).toBeNull();
        expect(await outstanding(A, res)).toBe(1250);
      });
    });

    it("cash payments are unaffected (COMPLETED inline, one event, folio reduced)", async () => {
      const res = await newReservation(A, PA);
      const cash = await recordCashPayment(A.tenantId, res, 250, PA);
      expect(cash.status).toBe("COMPLETED");
      expect(await completedEvents(A, cash.id)).toBe(1);
      expect(await outstanding(A, res)).toBe(1750);
    });
  });
});
