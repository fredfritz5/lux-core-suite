import { Router, type Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  initiateMpesaPayment,
  recordCashPayment,
  listPaymentsForMasterPos,
  getPaymentTotalsByBusinessUnit,
  refundPayment,
  PaymentNotRefundableError,
  RefundNotAuthorizedError,
  ReservationNotPayableError,
  PaymentExceedsOutstandingError,
  InvalidPaymentAmountError,
  PaymentReceiverNotAttributableError,
} from "./paymentService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { requireBusinessUnit } from "../businessUnits/businessUnitMiddleware.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { directExecutionRequiresApproval } from "../approvals/approvalService.js";

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

const router = Router();

// Restaurant Business Unit Program, Phase 16 (Master POS rollup) — this
// used to run with no permission check at all beyond requireAuth (any
// authenticated staff member, Kitchen/Housekeeping/Laundry/Security
// included, could list every payment across the branch), enforced only
// client-side by the Payments page's own role list. Gated properly now,
// same "payments" resource that role already maps onto exactly (Owner/
// GM/Front Desk/Accounting — see permissionCatalog.ts).
router.get(
  "/payments",
  requireAuth,
  attachPropertyContext,
  requirePermission("payments"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const status = typeof req.query.status === "string" ? (req.query.status as "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED") : undefined;
    const from = typeof req.query.from === "string" ? new Date(req.query.from) : undefined;
    const to = typeof req.query.to === "string" ? new Date(req.query.to) : undefined;
    // Phase D3 — propertyId lives directly on Payment; fixed alongside
    // the D3 workforce/POS pass to actually run attachPropertyContext
    // (see its own git history) rather than reading only ?propertyId=.
    const propertyId = req.propertyContext?.propertyId;
    const payments = await listPaymentsForMasterPos(req.auth!.tenantId, { propertyId, businessUnitId, status, from, to });
    res.json(payments);
  }),
);

router.get(
  "/payments/totals-by-business-unit",
  requireAuth,
  attachPropertyContext,
  requirePermission("payments"),
  asyncHandler(async (req, res) => {
    const from = typeof req.query.from === "string" ? new Date(req.query.from) : undefined;
    const to = typeof req.query.to === "string" ? new Date(req.query.to) : undefined;
    const propertyId = req.propertyContext?.propertyId;
    const totals = await getPaymentTotalsByBusinessUnit(req.auth!.tenantId, { propertyId, from, to });
    res.json(totals);
  }),
);

const refundPaymentSchema = z.object({ reason: z.string().optional() });

// EPIC 1 gap-closure — a standalone refund, distinct from a void's
// automatic full-refund of every COMPLETED payment on an order. Operates
// directly on the shared Payment model, so it's usable by Restaurant,
// Bar, and Coffee Shop alike without a per-BU refund endpoint each.
//
// WP-2 (2026-09-24) — closes R6. There is deliberately no
// requireAnyPermission(...) resource gate on this route: the earlier
// "any refund-capable permission" OR-gate ran before the target Payment
// was even loaded, so holding *any one* BU's refund permission passed
// this same gate for *every* BU's payments. The real, per-payment
// authorization decision now happens inside refundPayment itself, once
// the Payment's actual (server-side, trusted) businessUnitId is known —
// see assertRefundAuthorized in paymentService.ts. requireAuth below is
// still the floor (must be an authenticated tenant user at all);
// attachPropertyContext still enforces branch scope exactly as before,
// unrelated to and unweakened by this change.
router.patch(
  "/payments/:id/refund",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const parsed = refundPaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const refundedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      // WP-8A1 — every refund must remain attributable to a workforce
      // identity (Payment.refundedByStaffId). A login with no linked Staff
      // record can't produce one, so it can't execute a refund.
      if (!refundedByStaffId) {
        res.status(403).json({ error: "Refunds must be made by a staff member with a linked staff record." });
        return;
      }
      // P2-02 — a policy the business configured for this scope can require refunds to go through an approval. With no
      // matching policy (the default) this is a no-op and the route behaves exactly as before.
      if (await directExecutionRequiresApproval(req.auth!, "PAYMENT_REFUND", req.params.id, req.propertyContext?.propertyId)) {
        res.status(409).json({ error: "Refunds in this scope must be requested and approved first.", code: "APPROVAL_REQUIRED", details: { operationType: "PAYMENT_REFUND", subjectId: req.params.id } });
        return;
      }
      const payment = await refundPayment(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, refundedByStaffId },
        req.propertyContext?.propertyId,
        req.auth!.role,
        req.auth!.userId,
      );
      res.json(payment);
    } catch (error) {
      if (error instanceof RefundNotAuthorizedError) {
        res.status(403).json({ error: "Your role doesn't have refund access for this payment's business unit." });
        return;
      }
      if (error instanceof PaymentNotRefundableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Payment not found" });
        return;
      }
      throw error;
    }
  }),
);

const mpesaPaymentSchema = z.object({
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX"),
  amount: z.coerce.number().positive(),
});

// WP-8A1 (PF-10a / R4, AC-02) — the three staff reservation-payment
// routes below used to run only requireAuth + requirePermission("payments"):
// no property context, no Accommodation gate (they live on the platform
// payments router, outside gateRouter("accommodation", ...)), and no
// reservation-state or amount check, so a branch-restricted cashier could
// post a payment against another branch's reservation, a cancelled stay,
// or any amount at all. Each now runs, in order: authenticated session →
// fail-closed property context → Accommodation installed+entitled for
// that property → `payments` (payment collection) → service-level
// reservation load under tenant RLS, property match (404), state and
// amount/balance validation, all inside the payment's own transaction.
const reservationPaymentGuards = [requireAuth, attachPropertyContext, requireBusinessUnit("accommodation"), requirePermission("payments")];

// Maps the shared reservation-payment domain errors onto HTTP. Returns
// true when it handled the error.
function respondToReservationPaymentError(error: unknown, res: Response): boolean {
  if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
    res.status(404).json({ error: "Reservation not found" });
    return true;
  }
  if (error instanceof ReservationNotPayableError || error instanceof PaymentExceedsOutstandingError) {
    res.status(409).json({ error: error.message });
    return true;
  }
  if (error instanceof InvalidPaymentAmountError) {
    res.status(400).json({ error: error.message });
    return true;
  }
  return false;
}

router.post(
  "/reservations/:id/pay/mpesa",
  ...reservationPaymentGuards,
  asyncHandler(async (req, res) => {
    const parsed = mpesaPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const payment = await initiateMpesaPayment({
        tenantId: req.auth!.tenantId,
        reservationId: req.params.id,
        phoneNumber: parsed.data.phoneNumber,
        amount: parsed.data.amount,
        contextPropertyId: req.propertyContext?.propertyId,
      });

      // 202: the push has been sent to the guest's phone, but the payment is
      // still PENDING — we don't know the real outcome until the callback.
      res.status(202).json(payment);
    } catch (error) {
      if (respondToReservationPaymentError(error, res)) return;
      throw error;
    }
  }),
);

const cashPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
});

router.post(
  "/reservations/:id/pay/cash",
  ...reservationPaymentGuards,
  asyncHandler(async (req, res) => {
    const parsed = cashPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      // WP-8B — the receiver is the signed-in staff member (verified session),
      // never a client-supplied id.
      const payment = await recordCashPayment(req.auth!.tenantId, req.params.id, parsed.data.amount, req.propertyContext?.propertyId, {
        userId: req.auth!.userId,
      });
      res.status(201).json(payment);
    } catch (error) {
      if (error instanceof PaymentReceiverNotAttributableError) {
        res.status(403).json({ error: error.message });
        return;
      }
      if (respondToReservationPaymentError(error, res)) return;
      throw error;
    }
  }),
);

const cardPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
});

// CARD counterpart of /pay/mpesa above — a staff member (Front Desk) can
// collect a card/mobile-money payment against a guest's room bill the
// same way the guest portal's own bill payment does, just staff-initiated
// rather than guest-initiated. Razzo Pay's M-Pesa integration is
// currently a debug stub on their side (see initiateMpesaPayment's own
// comment) — this is the rail that actually settles.
router.post(
  "/reservations/:id/pay/card",
  ...reservationPaymentGuards,
  asyncHandler(async (req, res) => {
    const parsed = cardPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const payment = await initiateMpesaPayment({
        tenantId: req.auth!.tenantId,
        reservationId: req.params.id,
        amount: parsed.data.amount,
        method: "CARD",
        contextPropertyId: req.propertyContext?.propertyId,
      });

      res.status(202).json(payment);
    } catch (error) {
      if (respondToReservationPaymentError(error, res)) return;
      throw error;
    }
  }),
);

// EMERGENCY HOTFIX PAY-01 (2026-10-15) — the legacy direct-Daraja STK
// callback (`POST /payments/mpesa/callback/:tenantId/:paymentId`) is
// permanently retired. It was unauthenticated and unsigned, never
// re-verified the transaction with Safaricom, ignored amount/merchant, and
// had no status precondition, so anyone holding a legacy row's
// tenantId/paymentId/checkoutRequestId could mark it COMPLETED, flip a
// COMPLETED row to FAILED, or resurrect a REFUNDED row (WP-8A1 acceptance
// CB-01..CB-04). Nothing creates a Daraja STK push any more
// (mpesaClient.initiateStkPush has no callers; every M-Pesa/card payment
// goes through Razzo Pay and settles only via the signed, re-fetching
// webhook in razzoPayWebhookRoutes.ts), so the route has no legitimate
// caller. The handler that performed the writes (handleMpesaCallback) has
// been deleted from paymentService.ts, so no path can reach it.
//
// The path stays registered ONLY as an unconditional, mutation-free
// denial, so a probe gets a clear, stable answer instead of falling
// through to whatever router happens to be mounted next. `all` covers
// every HTTP method; the bare prefix plus `/*` covers every sub-path
// shape (missing/extra segments). Express matches paths
// case-insensitively and ignores a trailing slash by default, so
// `/PAYMENTS/MPESA/CALLBACK/x/y/` lands here too. Percent-encoded variants
// (e.g. `%6Dpesa`) are not decoded by Express's router and fall through to
// the normal 404 path — no handler anywhere performs the legacy write.
// This deliberately does NOT send Safaricom's `{ResultCode:0}` "Accepted"
// acknowledgment: nothing was accepted.
const LEGACY_DARAJA_CALLBACK_PATHS = ["/payments/mpesa/callback", "/payments/mpesa/callback/*"];
router.all(LEGACY_DARAJA_CALLBACK_PATHS, (_req, res) => {
  res.status(410).json({
    error: "This legacy M-Pesa callback endpoint has been permanently retired. No payment was changed.",
  });
});

export default router;
