import { withTenant } from "../../shared/db/tenantContext.js";
import { assertIntegrationEnabled } from "../../config/integrations.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { createRazzoPayPayment, getRazzoPayPayment, providerFailureIsCertain, refundRazzoPayPayment, toLocalPaymentStatus, type RazzoPayPayment, type RazzoPayStatus } from "./razzoPayClient.js";
import { assertRefundNotGated, isApprovedRefundExecution } from "../approvals/approvalGate.js";
import { recordRefundNoteIfReceipted } from "../receipts/receiptService.js";
import { toSafeGuest } from "../guests/guestService.js";
import { settleReferencedOrderIfApplicable } from "./orderSettlementRegistry.js";
import type { Prisma, PaymentStatus } from "@prisma/client";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { hasPermission } from "../permissions/permissionService.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { attributeToCashierSession } from "../cashierSessions/attribution.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { getReservationFolio } from "../reservations/folioService.js";
import { recordAuditEvent, recordDeniedAuditEvent, type AuditActorInput } from "../../shared/audit/auditLog.js";
import { getRequestContext } from "../../shared/audit/requestContext.js";

// WP-8B — receiver attribution for staff-collected CASH.
//
// The receiver is the staff record linked to the AUTHENTICATED user who
// recorded the cash: either passed explicitly by the staff route (from the
// verified session, never the request body) or taken from the verified
// request context. It is resolved inside the payment's own tenant-scoped
// transaction, so RLS guarantees it belongs to the payment's tenant (and the
// payments_receiver_guard trigger re-checks that in the database). Property
// authority is the caller's: the route has already run attachPropertyContext
// (a restricted user is pinned to their own branch) and the payment checks
// match the record's property against it.
//
// Never set for card/M-Pesa (the person who starts a checkout did not
// receive money), for guest self-service or public payments, or by any
// provider callback. Historical rows stay null — no backfill.
export class PaymentReceiverNotAttributableError extends Error {
  constructor() {
    super("Cash can only be recorded by a staff member with a linked, active staff record.");
  }
}

function currentStaffUserId(tenantId: string): string | undefined {
  const staff = getRequestContext()?.staff;
  return staff && staff.tenantId === tenantId ? staff.userId : undefined;
}

async function resolveCashReceiver(
  tx: Prisma.TransactionClient,
  userId: string | undefined,
  required: boolean,
): Promise<string | null> {
  if (!userId) return null;
  const staff = await tx.staff.findFirst({ where: { userId }, select: { id: true, employmentStatus: true } });
  if (!staff || staff.employmentStatus === "TERMINATED") {
    if (required) throw new PaymentReceiverNotAttributableError();
    return null;
  }
  return staff.id;
}

// WP-2 (refund Business-Unit scope, 2026-09-24) — closes R6. Before this,
// the refund *route* (paymentRoutes.ts) gated on
// requireAnyPermission("payments", "restaurant.pos.refund",
// "bar.pos.refund", "coffeeShop.pos.refund") — an OR across every BU's
// refund key, checked before the target Payment was even loaded. Holding
// *any one* of those let an actor refund a payment belonging to *any*
// BU: a Bar-only refund permission could refund a Restaurant payment. The
// route never compared the permission the actor actually holds against
// the BU the target Payment actually belongs to — the two were checked
// entirely independently.
//
// Only three Business Units currently have their own action-level POS
// refund permission (restaurant.pos.refund/bar.pos.refund/
// coffeeShop.pos.refund — see permissionCatalog.ts's own "EPIC 1
// gap-closure" comments); every other BU (Spa, Gym, Pool, Transport,
// Laundry, Conference) and Accommodation itself have no BU-specific
// refund key at all today, so the broad "payments" resource (held by
// Owner/GM/Accounting per the existing route's own comment) remains the
// only way to refund those — which is already correctly scoped, since
// there is no narrower permission for a mismatch to occur between. The
// vulnerability is specifically the three-BU case, and the fix below is
// written to generalize (a map, not a hardcoded if/else per BU) rather
// than special-casing Restaurant/Bar the way the old route did.
//
// WP-8A1 (PF-11 / AC-06, decision D-A04) — `accommodation` joins the map
// (Accommodation previously had no BU refund key, so only the broad
// `payments` resource could refund a room payment), and the broad
// `payments` resource NO LONGER authorizes any refund on its own — see
// assertRefundAuthorized below.
const BU_REFUND_RESOURCE: Partial<Record<string, Resource>> = {
  restaurant: "restaurant.pos.refund",
  bar: "bar.pos.refund",
  coffee_shop: "coffeeShop.pos.refund",
  accommodation: "accommodation.payments.refund",
};

export class RefundNotAuthorizedError extends Error {}

// The single choke point every refund path (currently just
// PATCH /payments/:id/refund, but any future caller too) goes through.
// Deliberately takes the already-loaded Payment row, never a
// client-supplied businessUnitId — the whole point is that the BU used
// for this decision comes from trusted server-side data, not the
// request. `payments` (the broad resource) always satisfies any BU,
// mirroring hasPermission's own OWNER/AI_SERVICE bypass reasoning at one
// level down: a holder of the broad permission is authorized everywhere
// a BU-specific holder is authorized for just their own BU. A BU with no
// dedicated refund resource in BU_REFUND_RESOURCE (every BU except the
// three named above) falls through to requiring "payments" specifically
// — there is no narrower key to check, so nothing narrower can be
// satisfied instead. Payment.businessUnitId is a required (non-nullable)
// column in this schema, always populated (Accommodation payments are
// explicitly "accommodation", never null — see recordCashPayment/
// initiateMpesaPayment below), but this still fails closed rather than
// wildcard-authorizing on the defensive off-chance a future/legacy value
// doesn't match anything in the map.
//
// WP-8A1 (PF-11) — receiving a payment and executing a refund are now
// separate authorities. The broad `payments` resource (held by
// FRONT_DESK by default) means "receive/record payments" and no longer
// satisfies this check. A refund is authorized only by:
//   1. a bypass role (OWNER/AI_SERVICE) — via hasPermission, unchanged;
//   2. `payments.refund` — the explicit, separately-justified cross-BU
//      refund authority (GM/ACCOUNTING by default; existing tenants'
//      roles holding BOTH `payments` and `accounting` receive it through
//      LEGACY_IMPLIED_RESOURCES — Front Desk does not); or
//   3. the payment's own BU refund key from BU_REFUND_RESOURCE (now
//      including accommodation.payments.refund).
// A BU with no dedicated refund key can only be refunded via 1 or 2. An
// unrecognized businessUnitId still fails closed for everyone except 1/2.
//
// WP-8C — when the caller supplies `scope` (the acting login and the PAYMENT's
// own branch), authority is evaluated by the scoped resolver: the primary role
// where it applies at that branch plus any role ASSIGNMENT held at that branch,
// each judged as (role grants key) AND (branch) AND (unit), and a role or
// assignment limited to a business unit can only refund that unit's payments
// — even via the shared payments.refund key. Without `scope` the legacy
// primary-role-only check applies unchanged.
export async function assertRefundAuthorized(
  tenantId: string,
  role: string,
  businessUnitId: string,
  scope?: { userId: string; propertyId: string | null },
): Promise<void> {
  const buResource = BU_REFUND_RESOURCE[businessUnitId];
  if (scope) {
    const auth = { userId: scope.userId, tenantId, role };
    const at = scope.propertyId ?? undefined;
    if (await hasPermissionInContext(auth, at, "payments.refund", { businessUnitId })) return;
    if (buResource && (await hasPermissionInContext(auth, at, buResource, { businessUnitId }))) return;
    throw new RefundNotAuthorizedError();
  }
  if (await hasPermission(tenantId, role, "payments.refund")) return;
  if (buResource && (await hasPermission(tenantId, role, buResource))) return;
  throw new RefundNotAuthorizedError();
}

// WP-8A1 (AC-02 / D-A12) — reservation payment safeguards, shared by
// every path that initiates a payment against a reservation (staff
// /reservations/:id/pay/*, guest portal, public booking).
export class ReservationNotPayableError extends Error {}
export class PaymentExceedsOutstandingError extends Error {
  constructor(public readonly outstanding: number) {
    super(`This payment is more than the outstanding balance (KSh ${outstanding.toFixed(2)}).`);
  }
}
export class InvalidPaymentAmountError extends Error {
  constructor() {
    super("Enter a positive amount with at most two decimal places.");
  }
}

// Shared HTTP classification for the domain errors above, so the guest
// portal and public booking routes (which also call initiateMpesaPayment)
// answer with the same 409/400 as the staff routes instead of a 500.
export function classifyReservationPaymentError(error: unknown): { status: number; message: string } | undefined {
  if (error instanceof ReservationNotPayableError || error instanceof PaymentExceedsOutstandingError) {
    return { status: 409, message: error.message };
  }
  if (error instanceof InvalidPaymentAmountError) return { status: 400, message: error.message };
  return undefined;
}

// Folio rounding tolerance — the same 0.01 the WP-5 checkout gate uses.
const BALANCE_TOLERANCE = 0.01;

// Runs INSIDE the transaction that creates the Payment row, after taking
// a per-reservation advisory lock, so two concurrent payments against the
// same stay can't both pass the balance check before either is written.
// Order matters: property scope first (404, hide existence), then state,
// then amount. Returns the reservation's propertyId for the Payment row.
//
// CHECKED_OUT (documented business rule): WP-5 requires a zero balance to
// check out, but a Business-Unit charge completed after checkout (e.g.
// laundry delivered later — Document 3 XD-03) can legitimately reopen it.
// Settling that genuine balance is allowed; anything beyond it is not.
// CANCELLED / NO_SHOW: rejected outright — no supported, separately
// authorized workflow exists for taking money against them (a
// cancellation fee needs D-A13 first).
// Overpayment: rejected with a controlled 409 rather than silently
// creating a credit balance. Only COMPLETED payments reduce the folio
// (the canonical WP-5/WP-7 formula), so an abandoned PENDING gateway
// attempt never blocks a real payment; the residual risk of two gateway
// payments for the same balance BOTH completing later is documented in
// the WP-8A1 report.
async function assertReservationPayable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  reservationId: string,
  amount: number,
  contextPropertyId: string | undefined,
): Promise<{ propertyId: string; guestName: string }> {
  // Cents check with a float tolerance (0.29 * 100 is 28.999999999999996).
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) {
    throw new InvalidPaymentAmountError();
  }
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`hc:pay:${reservationId}`}, 0))`;
  const reservation = await tx.reservation.findUniqueOrThrow({
    where: { id: reservationId },
    select: { propertyId: true, status: true, guest: { select: { name: true } } },
  });
  assertPropertyContextMatch(reservation.propertyId, contextPropertyId);
  if (reservation.status === "CANCELLED" || reservation.status === "NO_SHOW") {
    throw new ReservationNotPayableError(`A ${reservation.status === "CANCELLED" ? "cancelled" : "no-show"} reservation can't take a payment.`);
  }
  const folio = await getReservationFolio(tenantId, reservationId, tx);
  if (folio.outstanding <= BALANCE_TOLERANCE) {
    throw new ReservationNotPayableError("This reservation has no outstanding balance to pay.");
  }
  if (amount > folio.outstanding + BALANCE_TOLERANCE) {
    throw new PaymentExceedsOutstandingError(folio.outstanding);
  }
  return { propertyId: reservation.propertyId, guestName: reservation.guest.name };
}

// Razzo Pay integration (2026-09-15) — shared by every initiate*
// function below: the Payment row already exists (status PENDING) by
// the time this runs; this calls Razzo Pay and stamps the result onto
// that same row — gateway* fields + checkoutUrl on success, status:
// FAILED with a reason on failure — so initiateMpesaPayment
// (reservations) and initiateGatewayPayment (everything else) share
// one create/call/stamp/fail sequence instead of drifting apart.
//
// EMERGENCY HOTFIX PAY-03 (2026-10-15) — the PENDING row is committed
// BEFORE Razzo Pay is called, so the signed webhook (which re-fetches the
// real status) can complete the row while this function is still waiting
// for the create response. The old code then wrote the create response's
// status unconditionally — overwriting a webhook-applied COMPLETED with
// PENDING (WP-8A1 acceptance CP-07), so a real payment stopped reducing
// the folio. Likewise a create exception (e.g. a client-side timeout after
// the gateway had already taken the money) unconditionally wrote FAILED.
// Both status writes are now compare-and-swap on `status = 'PENDING'`
// evaluated by Postgres itself (updateMany + WHERE), so whichever writer
// commits first wins and a late initiation result can never reverse it,
// across processes as well as within one. The gateway reference fields
// are still stamped (they are facts about the attempt, never a status
// decision), but only when the row has no gateway id yet or the same one.
// WP-8B — status changes decided by the initiation call itself are audited
// as SYSTEM ("gateway_initiation"): no person decided them. Only a write
// this call actually applied (compare-and-swap count 1) is recorded.
const GATEWAY_INITIATION_ACTOR: AuditActorInput = { type: "SYSTEM", label: "gateway_initiation" };

async function auditInitiationStatus(tx: Prisma.TransactionClient, tenantId: string, paymentId: string, to: PaymentStatus, failureReason?: string) {
  const row = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { propertyId: true, businessUnitId: true } });
  await recordAuditEvent(tx, tenantId, {
    action: "payment.status_changed",
    resourceType: "payment",
    resourceId: paymentId,
    propertyId: row.propertyId,
    businessUnitId: row.businessUnitId,
    actor: GATEWAY_INITIATION_ACTOR,
    changes: [{ field: "status", from: "PENDING", to }],
    metadata: failureReason ? { failureReason: failureReason.slice(0, 200) } : undefined,
  });
}

async function stampGatewayResultOrFail(tenantId: string, paymentId: string, callRazzoPay: () => Promise<RazzoPayPayment>) {
  let result: RazzoPayPayment;
  try {
    result = await callRazzoPay();
  } catch (error) {
    await withTenant(tenantId, async (tx) => {
      const failed = await tx.payment.updateMany({
        where: { id: paymentId, tenantId, status: "PENDING" },
        data: { status: "FAILED", failureReason: (error as Error).message },
      });
      if (failed.count === 1) await auditInitiationStatus(tx, tenantId, paymentId, "FAILED", (error as Error).message);
    });
    throw error;
  }
  return withTenant(tenantId, async (tx) => {
    await tx.payment.updateMany({
      where: { id: paymentId, tenantId, OR: [{ gatewayPaymentId: null }, { gatewayPaymentId: result.id }] },
      data: {
        gatewayPaymentId: result.id,
        gatewayReference: result.reference,
        gatewayRail: result.provider,
        checkoutUrl: result.checkout_url || null,
      },
    });
    const createStatus = toLocalPaymentStatus(result.status);
    if (createStatus !== "PENDING") {
      const moved = await tx.payment.updateMany({
        where: { id: paymentId, tenantId, status: "PENDING" },
        data: { status: createStatus },
      });
      if (moved.count === 1) await auditInitiationStatus(tx, tenantId, paymentId, createStatus);
    }
    // The row as it actually stands — possibly already COMPLETED by a
    // webhook that won the race, which is exactly what the caller should see.
    return tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  });
}

interface InitiateMpesaPaymentInput {
  tenantId: string;
  reservationId: string;
  phoneNumber?: string;
  amount: number;
  // Defaults to MPESA — every existing caller (guest portal's own STK
  // route, staff Payments page, pre-login public booking) predates CARD
  // support here and keeps working unchanged. The guest portal's new
  // card-checkout route is the one caller that passes CARD explicitly.
  method?: "MPESA" | "CARD";
  // WP-8A1 — the staff caller's resolved property context (undefined for
  // the guest portal/public callers, which prove ownership themselves, and
  // for an unrestricted Owner viewing all properties).
  contextPropertyId?: string;
  // WP-8B — who started this checkout, for the audit record only. Omitted by
  // the staff route and the guest portal (the verified request context
  // supplies STAFF_USER / GUEST); the unauthenticated public booking route
  // passes { type: "PUBLIC" }. Never used as a payment receiver.
  initiatedBy?: AuditActorInput;
}

// Reservation-based payments (room charges) keep their original, simpler
// signature — propertyId/businessUnitId are inferred from the
// reservation itself ("accommodation" is always the unit for a room
// charge), so every existing call site keeps working unchanged after the
// Phase D3 Payment generalization. Non-reservation charges (Bar, and any
// future unit's own order) go through recordGenericPayment below
// instead, where the caller supplies propertyId/businessUnitId directly.
//
// WP-8A1 (PF-10a / AC-02) — the reservation is now validated (property
// scope, state, amount, outstanding balance) in the SAME transaction that
// creates the PENDING Payment row, before Razzo Pay is ever called; a
// rejected payment therefore never reaches the gateway and leaves no row.
export async function initiateMpesaPayment(input: InitiateMpesaPaymentInput) {
  // Refuse BEFORE anything is written: with the gateway disabled, a PENDING payment row and its audit event
  // would otherwise be created for a charge that can never be attempted.
  assertIntegrationEnabled("razzoPay");
  const method = input.method ?? "MPESA";

  const payment = await withTenant(input.tenantId, async (tx) => {
    const { propertyId } = await assertReservationPayable(tx, input.tenantId, input.reservationId, input.amount, input.contextPropertyId);
    const created = await tx.payment.create({
      data: {
        tenantId: input.tenantId,
        propertyId,
        businessUnitId: "accommodation",
        reservationId: input.reservationId,
        amount: input.amount,
        method,
        phoneNumber: input.phoneNumber,
        cashierSessionId: await attributeToCashierSession(tx, input.tenantId, { userId: currentStaffUserId(input.tenantId), propertyId, businessUnitId: "accommodation" }),
      },
    });
    await recordAuditEvent(tx, input.tenantId, {
      action: "payment.gateway_initiated",
      resourceType: "payment",
      resourceId: created.id,
      propertyId,
      businessUnitId: "accommodation",
      actor: input.initiatedBy,
      metadata: { amount: created.amount.toString(), method, reservationId: input.reservationId },
    });
    return created;
  });

  return stampGatewayResultOrFail(input.tenantId, payment.id, () =>
    createRazzoPayPayment({
      amount: input.amount,
      method,
      customerPhone: input.phoneNumber,
      description: `Reservation ${input.reservationId}`,
      idempotencyKey: payment.id,
      metadata: { tenantId: input.tenantId, paymentId: payment.id },
    }),
  );
}

// WP-8A1 (PF-10a / AC-02) — contextPropertyId is now required: the only
// caller is the staff route, which always passes its resolved property
// context (undefined only for an unrestricted Owner). State, amount and
// balance are checked inside the same transaction as the insert.
//
// WP-8B — `receiver` is the authenticated staff user recording the cash (the
// staff route passes req.auth.userId from the verified session). When it is
// omitted, the verified request context's staff user is used. Whenever a
// human user is known, a linked, non-terminated Staff record is REQUIRED
// (PaymentReceiverNotAttributableError → 403), matching the WP-8A1 rule that
// refunds must be attributable. Only an internal call with no human identity
// at all (no session, e.g. a script) records a null receiver, audited as
// SYSTEM. The receiver write, the payment and its audit row commit together.
export async function recordCashPayment(
  tenantId: string,
  reservationId: string,
  amount: number,
  contextPropertyId: string | undefined,
  receiver?: { userId: string },
) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await assertReservationPayable(tx, tenantId, reservationId, amount, contextPropertyId);
    const receiverUserId = receiver?.userId ?? currentStaffUserId(tenantId);
    const receivedByStaffId = await resolveCashReceiver(tx, receiverUserId, true);

    const payment = await tx.payment.create({
      data: {
        tenantId,
        propertyId: reservation.propertyId,
        businessUnitId: "accommodation",
        reservationId,
        amount,
        method: "CASH",
        status: "COMPLETED",
        receivedByStaffId,
        cashierSessionId: await attributeToCashierSession(tx, tenantId, { userId: receiverUserId, propertyId: reservation.propertyId, businessUnitId: "accommodation" }),
      },
    });

    await recordAuditEvent(tx, tenantId, {
      action: "payment.cash_recorded",
      resourceType: "payment",
      resourceId: payment.id,
      propertyId: reservation.propertyId,
      businessUnitId: "accommodation",
      actor: receiverUserId ? { type: "STAFF_USER", userId: receiverUserId, staffId: receivedByStaffId ?? undefined } : undefined,
      metadata: { amount: payment.amount.toString(), method: "CASH", reservationId, receivedByStaffId },
    });

    await publishEvent(tx, tenantId, "payment.completed", {
      paymentId: payment.id,
      reservationId,
      amount: amount.toString(),
      method: "CASH",
      guestName: reservation.guestName ?? "Guest",
    });

    return payment;
  });
}

interface RecordGenericPaymentInput {
  propertyId: string;
  businessUnitId: string;
  amount: number;
  method: "CASH";
  referenceType?: string;
  referenceId?: string;
  // Restaurant Business Unit Program, Phase 2 — an informative breakdown
  // of `amount`, all optional so every existing caller (Bar, Coffee Shop,
  // Spa, etc. — none of which compute a breakdown yet) keeps working
  // unchanged. See Payment's schema comment for the full reasoning.
  subtotal?: number;
  discountAmount?: number;
  discountReason?: string;
  discountedByStaffId?: string;
  taxAmount?: number;
  serviceChargeAmount?: number;
  // P4-04 - idempotency key (see Payment.clientRequestId).
  clientRequestId?: string;
}

// The non-reservation counterpart to recordCashPayment — for a sale that
// isn't a room charge (a Bar order today, any future unit's order next).
// referenceType/referenceId is the soft link back to whichever order
// generated the charge (see Payment's schema comment for why it isn't a
// hard FK). CASH only, deliberately — Razzo Pay integration (2026-09-15)
// moved CARD into initiateGatewayPayment below, alongside MPESA, since
// both are now real async gateway calls (a hosted Pesapal checkout for
// CARD, an STK push for MPESA) rather than something recordable
// instantly. Only CASH has no gateway at all and settles the moment
// this is called.
//
// WP-8B — every caller is a staff-authenticated Business Unit route (Kitchen,
// Bar, Coffee Shop, Spa, Gym, Pool, Laundry, Transport, Conference), so the
// receiver is the verified request context's staff user, resolved inside
// this transaction. Unlike the reservation cash route, a user with no linked
// staff record is not refused here (that would be a new denial across nine
// Business Units, outside WP-8B's scope); the payment is recorded with a null
// receiver and the audit row says so explicitly (receiverUnattributed).
export async function recordGenericPayment(tenantId: string, input: RecordGenericPaymentInput, existingTx?: Prisma.TransactionClient) {
  return withTenant(tenantId, async (tx) => {
    const receiverUserId = currentStaffUserId(tenantId);
    const receivedByStaffId = await resolveCashReceiver(tx, receiverUserId, false);
    const payment = await tx.payment.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        businessUnitId: input.businessUnitId,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        amount: input.amount,
        method: input.method,
        status: "COMPLETED",
        subtotal: input.subtotal,
        discountAmount: input.discountAmount ?? 0,
        discountReason: input.discountReason,
        discountedByStaffId: input.discountedByStaffId,
        taxAmount: input.taxAmount ?? 0,
        serviceChargeAmount: input.serviceChargeAmount ?? 0,
        receivedByStaffId,
        clientRequestId: input.clientRequestId,
        cashierSessionId: await attributeToCashierSession(tx, tenantId, { userId: receiverUserId, propertyId: input.propertyId, businessUnitId: input.businessUnitId }),
      },
    });

    await recordAuditEvent(tx, tenantId, {
      action: "payment.cash_recorded",
      resourceType: "payment",
      resourceId: payment.id,
      propertyId: input.propertyId,
      businessUnitId: input.businessUnitId,
      metadata: {
        amount: payment.amount.toString(),
        method: input.method,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        receivedByStaffId,
        ...(receiverUserId && !receivedByStaffId ? { receiverUnattributed: true } : {}),
      },
    });

    await publishEvent(tx, tenantId, "payment.completed", {
      paymentId: payment.id,
      businessUnitId: input.businessUnitId,
      amount: input.amount.toString(),
      method: input.method,
    });

    return payment;
  }, existingTx);
}

interface InitiateGatewayPaymentInput {
  tenantId: string;
  propertyId: string;
  businessUnitId: string;
  referenceType: string;
  referenceId: string;
  amount: number;
  method: "MPESA" | "CARD";
  // Required for MPESA (there's no STK push without a phone); unused
  // for CARD (Pesapal's hosted checkout page collects it there).
  phoneNumber?: string;
  transactionDesc: string;
  customerName?: string;
  customerEmail?: string;
  subtotal?: number;
  discountAmount?: number;
  discountReason?: string;
  discountedByStaffId?: string;
  taxAmount?: number;
  serviceChargeAmount?: number;
  // P4-04 - idempotency key (see Payment.clientRequestId).
  clientRequestId?: string;
}

// The gateway counterpart to recordGenericPayment — for a non-reservation
// charge (a Kitchen order today, any future unit's order next) paid by
// MPESA or CARD, both now real Razzo Pay calls (2026-09-15) rather than
// CARD's old instant-simulated path. Deliberately separate from
// initiateMpesaPayment (reservation-only) rather than a shared function
// with an optional reservationId bolted on — the two have genuinely
// different required inputs (a reservation's propertyId/businessUnitId
// are inferred from the reservation itself; a generic charge's caller
// must supply them directly, same split recordCashPayment/
// recordGenericPayment already made). Creates a PENDING Payment
// immediately (the checkout attempt itself is a real fact worth
// recording even before Razzo Pay confirms anything) — the caller must
// treat the order as unsettled until the webhook (or a /verify poll)
// confirms COMPLETED, exactly like MPESA already worked.
export async function initiateGatewayPayment(input: InitiateGatewayPaymentInput) {
  // Refuse BEFORE anything is written: with the gateway disabled, a PENDING payment row and its audit event
  // would otherwise be created for a charge that can never be attempted.
  assertIntegrationEnabled("razzoPay");
  const payment = await withTenant(input.tenantId, async (tx) => {
    const created = await tx.payment.create({
      data: {
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        businessUnitId: input.businessUnitId,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        amount: input.amount,
        method: input.method,
        phoneNumber: input.phoneNumber,
        subtotal: input.subtotal,
        discountAmount: input.discountAmount ?? 0,
        discountReason: input.discountReason,
        discountedByStaffId: input.discountedByStaffId,
        taxAmount: input.taxAmount ?? 0,
        serviceChargeAmount: input.serviceChargeAmount ?? 0,
        clientRequestId: input.clientRequestId,
        cashierSessionId: await attributeToCashierSession(tx, input.tenantId, { userId: currentStaffUserId(input.tenantId), propertyId: input.propertyId, businessUnitId: input.businessUnitId }),
      },
    });
    // WP-8B — who started the checkout (verified request context), not a
    // receiver: receivedByStaffId stays null for every gateway payment.
    await recordAuditEvent(tx, input.tenantId, {
      action: "payment.gateway_initiated",
      resourceType: "payment",
      resourceId: created.id,
      propertyId: input.propertyId,
      businessUnitId: input.businessUnitId,
      metadata: { amount: created.amount.toString(), method: input.method, referenceType: input.referenceType, referenceId: input.referenceId },
    });
    return created;
  });

  return stampGatewayResultOrFail(input.tenantId, payment.id, () =>
    createRazzoPayPayment({
      amount: input.amount,
      method: input.method,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerPhone: input.phoneNumber,
      description: input.transactionDesc,
      idempotencyKey: payment.id,
      metadata: { tenantId: input.tenantId, paymentId: payment.id },
    }),
  );
}

export class PaymentNotRefundableError extends Error {
  constructor() {
    super("Only a completed payment can be refunded.");
  }
}

// Restaurant Business Unit Program, Phase 3 (POS lifecycle) — generic
// (not Kitchen-specific) since it operates purely on the shared Payment
// model; any Business Unit's own void/reversal flow can call this. Sets
// status: REFUNDED rather than creating an offsetting negative Payment
// row — every revenue query already filters on status: "COMPLETED", so
// this is the smallest change that makes a refunded sale stop counting
// as revenue everywhere at once, with no other query needing an update.
export async function refundPayment(
  tenantId: string,
  paymentId: string,
  input: { reason?: string; refundedByStaffId?: string },
  contextPropertyId: string | undefined,
  actorRole: string,
  actorUserId?: string,
  // P2-02: set ONLY by the approval engine when it carries out an approved refund (re-verified against the approval row).
  options?: { approvalId?: string },
) {
  // Read + validate first, same short-transaction-then-slow-external-call
  // split initiateGatewayPayment already uses — a Prisma interactive
  // transaction shouldn't stay open for the duration of Razzo Pay's own
  // HTTP round trip below.
  const payment = await withTenant(tenantId, async (tx) => {
    const existing = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (existing.status !== "COMPLETED") {
      throw new PaymentNotRefundableError();
    }
    return existing;
  });

  // WP-2 — the actual R6 fix. Runs after the Payment is loaded (so
  // payment.businessUnitId is real, trusted, server-side data — never
  // whatever a client might have sent) and before anything below this
  // point that could have an external side effect (the Razzo Pay refund
  // call immediately following). A denial here throws before either the
  // gateway call or the local status/audit write happens.
  try {
    await assertRefundAuthorized(tenantId, actorRole, payment.businessUnitId, actorUserId ? { userId: actorUserId, propertyId: payment.propertyId } : undefined);
  } catch (error) {
    // WP-8B — a refused refund never commits anything, so the refusal is
    // recorded in its own write (recordDeniedAuditEvent) before the 403.
    if (error instanceof RefundNotAuthorizedError) {
      await recordDeniedAuditEvent(tenantId, {
        action: "payment.refund_denied",
        resourceType: "payment",
        resourceId: payment.id,
        propertyId: payment.propertyId,
        businessUnitId: payment.businessUnitId,
        metadata: { amount: payment.amount.toString(), method: payment.method, actorRole },
      });
    }
    throw error;
  }

  // P2-02 safety closure — a configured approval policy applies to EVERY refund path, not just one route. Runs after the
  // authorization above (an unauthorized caller keeps the plain refusal) and before anything with an external effect.
  await withTenant(tenantId, async (tx) => {
    if (options?.approvalId && (await isApprovedRefundExecution(tx, tenantId, options.approvalId, payment.id))) return;
    await assertRefundNotGated(tx, tenantId, payment);
  });

  // CASH never touched a gateway — nothing to reverse upstream, only
  // the local record. MPESA/CARD are real Razzo Pay payments now
  // (2026-09-15); a refund on those must actually reverse the charge,
  // not just flip a local flag.
  if (payment.gatewayPaymentId) {
    try {
      const providerRefund = await refundRazzoPayPayment(payment.gatewayPaymentId, { amount: Number(payment.amount), reason: input.reason });
      // P2-03 stabilization - money is reported returned ONLY when the provider says the refund succeeded.
      //   SUCCESS              -> fall through and record the refund locally
      //   FAILED               -> the provider refused: nothing was returned (certain failure)
      //   PENDING / PROCESSING / anything else -> the provider has accepted the request but not completed it: the payment stays
      //                           COMPLETED, the situation is audited, and it is settled later by the provider's own status
      //                           (webhook/sync) or by reconciliation. NEVER shown as refunded, NEVER retried blindly.
      const refundStatus = providerRefund?.status;
      if (refundStatus === "FAILED") throw new ProviderRefundRejectedError();
      if (refundStatus !== "SUCCESS") {
        await withTenant(tenantId, (tx) =>
          recordAuditEvent(tx, tenantId, {
            action: "payment.refund_pending",
            resourceType: "payment",
            resourceId: payment.id,
            propertyId: payment.propertyId,
            businessUnitId: payment.businessUnitId,
            metadata: { amount: payment.amount.toString(), gatewayPaymentId: payment.gatewayPaymentId, providerRefundStatus: refundStatus ?? "UNKNOWN" },
          }),
        );
        throw new RefundPendingAtProviderError();
      }
    } catch (error) {
      if (error instanceof ProviderRefundRejectedError || error instanceof RefundPendingAtProviderError) throw error;
      if (providerFailureIsCertain(error)) throw error; // nothing was refunded upstream: safe to fail plainly
      // The provider may or may not have refunded. Record it for investigation and refuse to guess or retry blindly.
      await withTenant(tenantId, (tx) =>
        recordAuditEvent(tx, tenantId, {
          action: "payment.refund_outcome_uncertain",
          resourceType: "payment",
          resourceId: payment.id,
          propertyId: payment.propertyId,
          businessUnitId: payment.businessUnitId,
          outcome: "FAILED",
          metadata: { amount: payment.amount.toString(), gatewayPaymentId: payment.gatewayPaymentId, error: error instanceof Error ? error.message.slice(0, 300) : String(error) },
        }),
      ).catch((auditError) => console.error("[payments] could not record an uncertain refund outcome", auditError));
      throw new RefundOutcomeUncertainError(error);
    }
  }

  return completeLocalRefund(tenantId, paymentId, input, "direct");
}

// P2-03: the provider explicitly refused the refund. Nothing was returned; a deliberate retry is safe.
export class ProviderRefundRejectedError extends Error {
  readonly exposeToClient = true;
  readonly httpStatus = 502;
  readonly code = "PROVIDER_REFUND_FAILED";
  constructor() {
    super("The payment provider refused the refund. Nothing was returned to the customer.");
  }
}

// P2-03: the provider accepted the refund request but has not confirmed it. The payment is NOT marked refunded. It is
// settled by the provider's own status (webhook/sync) or by approval reconciliation; do not repeat the request.
export class RefundPendingAtProviderError extends Error {
  readonly exposeToClient = true;
  readonly httpStatus = 202;
  readonly code = "REFUND_PENDING";
  constructor() {
    super("The refund was sent to the payment provider and is not confirmed yet. The payment stays completed until the provider confirms; do not repeat the request.");
  }
}

// P2-02 safety closure — the provider's refund call failed in a way that does NOT prove it was not executed.
export class RefundOutcomeUncertainError extends Error {
  readonly exposeToClient = true;
  readonly httpStatus = 502;
  readonly code = "REFUND_OUTCOME_UNKNOWN";
  constructor(public readonly causeError: unknown) {
    super("The payment provider's refund outcome is unknown. Check the provider record before trying again.");
  }
}

// The local half of a refund: status compare-and-swap + audit + event, in one transaction. Also used by reconciliation
// when the provider is verified to have ALREADY refunded (then no provider call is made — only the local record catches up).
export async function completeLocalRefund(
  tenantId: string,
  paymentId: string,
  input: { reason?: string; refundedByStaffId?: string },
  source: "direct" | "reconciled",
) {
  return withTenant(tenantId, async (tx) => {
    // WP-8A1 — compare-and-swap on status (same pattern as WP-4/WP-5): a
    // second concurrent refund of the same payment matches zero rows here
    // and fails cleanly instead of overwriting the first refund's actor
    // and timestamp.
    const flipped = await tx.payment.updateMany({
      where: { id: paymentId, status: "COMPLETED" },
      data: {
        status: "REFUNDED",
        refundReason: input.reason,
        refundedByStaffId: input.refundedByStaffId,
        refundedAt: new Date(),
      },
    });
    if (flipped.count === 0) throw new PaymentNotRefundableError();
    const refunded = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });

    // WP-8B — same transaction as the compare-and-swap: a losing concurrent
    // refund (count 0 above) throws first and writes no audit row; the
    // original receiver (receivedByStaffId) is untouched by a refund.
    await recordAuditEvent(tx, tenantId, {
      action: "payment.refunded",
      resourceType: "payment",
      resourceId: refunded.id,
      propertyId: refunded.propertyId,
      businessUnitId: refunded.businessUnitId,
      changes: [{ field: "status", from: "COMPLETED", to: "REFUNDED" }],
      reason: input.reason ?? null,
      metadata: {
        amount: refunded.amount.toString(),
        method: refunded.method,
        refundedByStaffId: input.refundedByStaffId ?? null,
        gatewayRefund: Boolean(refunded.gatewayPaymentId),
        receivedByStaffId: refunded.receivedByStaffId,
        source,
      },
    });

    // P2-04: if this payment had a receipt, the refund adds a linked note in the same transaction (the receipt is never edited).
    await recordRefundNoteIfReceipted(tx, tenantId, refunded.id, getRequestContext()?.staff?.userId ?? null);

    await publishEvent(tx, tenantId, "payment.refunded", {
      paymentId: refunded.id,
      businessUnitId: refunded.businessUnitId,
      amount: refunded.amount.toString(),
    });

    return refunded;
  });
}

// Restaurant Business Unit Program, Phase 16 (Master POS rollup) — every
// Business Unit's sale already lands in this one Payment table
// (recordGenericPayment/recordCashPayment above); what was missing was a
// single query that reads across all of them with a real description,
// not just a raw amount. The three F&B units (Kitchen, Bar, Coffee Shop
// — the "Restaurant + Bar + Coffee Shop" Master POS direction named in
// accountingService.ts's own comment) each get a real per-order lookup;
// every other referenceType (spa_appointment, gym_membership, ...) gets
// a plain prettified label rather than a per-BU join, and Accommodation
// (no referenceType at all — see Payment's schema comment) keeps using
// its existing reservation/guest/room include. Explicitly NOT attempted
// here: Laundry and Facilities never call recordGenericPayment at all
// today (their "revenue" only exists as a raw price column read directly
// off their own table in accountingService.getRevenueByDepartment) — a
// real gap, flagged rather than silently worked around, since wiring
// them onto Payment is its own change to two other Business Units, not
// something this pass should do as a side effect.
function prettifyReferenceType(referenceType: string): string {
  return referenceType
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

interface ListPaymentsForMasterPosFilters {
  propertyId?: string;
  businessUnitId?: string;
  status?: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  from?: Date;
  to?: Date;
}

export async function listPaymentsForMasterPos(tenantId: string, filters: ListPaymentsForMasterPosFilters = {}) {
  return withTenant(tenantId, async (tx) => {
    const payments = await tx.payment.findMany({
      where: {
        propertyId: filters.propertyId,
        businessUnitId: filters.businessUnitId,
        status: filters.status,
        createdAt: filters.from || filters.to ? { gte: filters.from, lte: filters.to } : undefined,
      },
      include: { reservation: { include: { guest: true, room: true } } },
      orderBy: { createdAt: "desc" },
    });

    const idsByType = new Map<string, string[]>();
    for (const p of payments) {
      if (!p.referenceType || !p.referenceId) continue;
      const list = idsByType.get(p.referenceType) ?? [];
      list.push(p.referenceId);
      idsByType.set(p.referenceType, list);
    }

    const [kitchenOrders, barOrders, coffeeShopOrders] = await Promise.all([
      idsByType.has("kitchen_order")
        ? tx.kitchenOrder.findMany({ where: { id: { in: idsByType.get("kitchen_order")! } }, select: { id: true, guestName: true } })
        : [],
      idsByType.has("bar_order")
        ? tx.barOrder.findMany({ where: { id: { in: idsByType.get("bar_order")! } }, select: { id: true, guestName: true } })
        : [],
      idsByType.has("coffee_shop_order")
        ? tx.coffeeShopOrder.findMany({ where: { id: { in: idsByType.get("coffee_shop_order")! } }, select: { id: true, guestName: true } })
        : [],
    ]);
    const kitchenById = new Map(kitchenOrders.map((o) => [o.id, o.guestName]));
    const barById = new Map(barOrders.map((o) => [o.id, o.guestName]));
    const coffeeShopById = new Map(coffeeShopOrders.map((o) => [o.id, o.guestName]));

    return payments.map((p) => {
      let description: string;
      if (p.referenceType === "kitchen_order") {
        description = (p.referenceId && kitchenById.get(p.referenceId)) || "Kitchen order";
      } else if (p.referenceType === "bar_order") {
        description = (p.referenceId && barById.get(p.referenceId)) || "Bar order";
      } else if (p.referenceType === "coffee_shop_order") {
        description = (p.referenceId && coffeeShopById.get(p.referenceId)) || "Coffee Shop order";
      } else if (p.reservation) {
        description = p.reservation.room ? `${p.reservation.guest.name} · Room ${p.reservation.room.label}` : p.reservation.guest.name;
      } else if (p.referenceType) {
        description = prettifyReferenceType(p.referenceType);
      } else {
        description = "Payment";
      }

      return {
        ...p,
        reservation: p.reservation ? { ...p.reservation, guest: toSafeGuest(p.reservation.guest) } : null,
        description,
      };
    });
  });
}

// The Master POS summary cards' data source — one COMPLETED-amount total
// per Business Unit, computed straight from Payment (groupBy), not from
// accountingService.getRevenueByDepartment (which is accrual-basis and
// reads each BU's own domain table instead — a deliberately different,
// already-documented tradeoff, see that function's own comment). This one
// is cash-basis and date-range-able, matching what a POS rollup screen
// actually needs (today's collected cash across units), not a full
// accounting report.
export async function getPaymentTotalsByBusinessUnit(tenantId: string, filters: { propertyId?: string; from?: Date; to?: Date } = {}) {
  return withTenant(tenantId, async (tx) => {
    const grouped = await tx.payment.groupBy({
      by: ["businessUnitId"],
      where: {
        propertyId: filters.propertyId,
        status: "COMPLETED",
        createdAt: filters.from || filters.to ? { gte: filters.from, lte: filters.to } : undefined,
      },
      _sum: { amount: true },
      _count: true,
    });
    return grouped
      .map((g) => ({ businessUnitId: g.businessUnitId, total: Number(g._sum.amount ?? 0), count: g._count }))
      .sort((a, b) => b.total - a.total);
  });
}

export class RazzoPayWebhookMetadataMissingError extends Error {
  constructor(gatewayPaymentId: string) {
    super(`Razzo Pay payment ${gatewayPaymentId} has no tenantId/paymentId metadata`);
  }
}

// The one place a Razzo Pay payment's real-world outcome (webhook OR a
// manual /verify poll — both funnel through here) gets applied to our
// own Payment row. Deliberately re-fetches the payment from Razzo Pay
// by id rather than trusting whatever a webhook body itself claims —
// a webhook is just a "something changed, go check" trigger; the
// re-fetch (authenticated with our own credentials) is the actual
// source of truth for amount/status. metadata.tenantId/paymentId (set
// when the payment was created — see initiateGatewayPayment/
// initiateMpesaPayment) is what lets this one merchant-wide webhook
// resolve which tenant's Payment row to update at all, since Razzo Pay
// itself has no idea "Razzo Stay" is a multi-tenant platform.
// Confirmed by direct observation (2026-09-17): two real webhook
// deliveries both re-fetched PENDING moments after Razzo Pay's own
// "payment.success" event fired, because their read path hadn't caught
// up with their own write yet — the update below then silently no-op'd
// (payment.status === status, both still PENDING) with nothing logged,
// even though the payment really had succeeded. A short, bounded retry
// closes that race without giving up the "never trust the webhook body"
// rule above — we still only act on what re-fetching tells us.
//
// Also confirmed the same day: pay-api.razzorisiti.com's connection is
// itself intermittently flaky from this environment (real
// ConnectTimeoutErrors, not just a slow read) — since we always ack a
// webhook with 200 regardless of outcome (see the route), a re-fetch
// that throws on attempt 1 would otherwise strand an already-succeeded
// real payment with no further retry from Razzo Pay's side. So retries
// below are on "haven't yet confirmed a terminal status," which covers
// both causes with one bounded loop instead of two.
const NON_TERMINAL_STATUSES: RazzoPayStatus[] = ["PENDING", "PROCESSING"];

// EMERGENCY HOTFIX PAY-03 (2026-10-15) — which local statuses a
// gateway-reported (re-fetched, authenticated) status may replace. This is
// the actual Payment state machine, not "terminal = never touch":
//   PENDING   — never written by the webhook path. A re-fetch that still
//               reads PENDING/PROCESSING (or a stale read) must not
//               un-complete, un-fail or un-refund anything.
//   COMPLETED — from PENDING (normal), or FAILED (the initiation call
//               errored/timed out locally but the gateway really took the
//               money — the gateway is the source of truth). NOT from
//               REFUNDED: a stale SUCCESS read must not resurrect a refund.
//   FAILED    — from PENDING only. A failure report never overwrites a
//               confirmed settlement or a refund; there is no supported
//               reconciliation process that does that automatically.
//   REFUNDED  — from COMPLETED (gateway-side refund), and from PENDING/
//               FAILED (the gateway settled then refunded before we saw the
//               success) — unchanged from before this hotfix.
const GATEWAY_STATUS_ALLOWED_FROM: Record<PaymentStatus, PaymentStatus[]> = {
  PENDING: [],
  COMPLETED: ["PENDING", "FAILED"],
  FAILED: ["PENDING"],
  REFUNDED: ["PENDING", "FAILED", "COMPLETED"],
};

export class RazzoPayGatewayPaymentMismatchError extends Error {
  constructor(gatewayPaymentId: string, paymentId: string) {
    super(`Razzo Pay payment ${gatewayPaymentId} does not match the gateway id stored on payment ${paymentId}`);
  }
}

const SETTLEMENT_RETRY_DELAYS_MS = [0, 300, 600, 1000, 1500, 2000];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchRazzoPayPaymentWithRetry(gatewayPaymentId: string): Promise<RazzoPayPayment> {
  let lastResult: RazzoPayPayment | undefined;
  let lastError: unknown;
  for (const waitMs of SETTLEMENT_RETRY_DELAYS_MS) {
    if (waitMs > 0) await delay(waitMs);
    try {
      lastResult = await getRazzoPayPayment(gatewayPaymentId);
      lastError = undefined;
      if (!NON_TERMINAL_STATUSES.includes(lastResult.status)) return lastResult;
    } catch (error) {
      lastError = error;
    }
  }
  // Every attempt either errored or kept reading a non-terminal status.
  // A real success we simply couldn't confirm in time is safest treated
  // as "still pending" (the no-op-on-unchanged-status guard below makes
  // that a harmless outcome) rather than surfaced as a hard failure —
  // unless we never got a single successful read at all, in which case
  // there's nothing safe to fall back to.
  if (lastResult) return lastResult;
  throw lastError;
}

export async function handleRazzoPayPaymentUpdate(gatewayPaymentId: string): Promise<void> {
  const gatewayPayment = await fetchRazzoPayPaymentWithRetry(gatewayPaymentId);
  const metadata = gatewayPayment.metadata as { tenantId?: string; paymentId?: string } | null;
  if (!metadata?.tenantId || !metadata?.paymentId) {
    throw new RazzoPayWebhookMetadataMissingError(gatewayPaymentId);
  }
  const tenantId = metadata.tenantId;
  const paymentId = metadata.paymentId;

  await withTenant(tenantId, async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    // PAY-03 — the gateway payment we re-fetched must be the one this row
    // is bound to. A row with no gateway id yet is the legitimate
    // webhook-before-stamp race (the stamp writes the id afterwards).
    if (payment.gatewayPaymentId && payment.gatewayPaymentId !== gatewayPayment.id) {
      throw new RazzoPayGatewayPaymentMismatchError(gatewayPayment.id, paymentId);
    }
    const status = toLocalPaymentStatus(gatewayPayment.status);
    // Webhooks can retry/redeliver — already-applied updates are a
    // no-op rather than re-settling an order or re-publishing an event.
    if (payment.status === status) return;

    // PAY-03 — only forward transitions of the real payment state machine
    // are applied (see GATEWAY_STATUS_ALLOWED_FROM). The in-memory check
    // is just a fast path; the guarantee is the compare-and-swap below.
    const allowedFrom = GATEWAY_STATUS_ALLOWED_FROM[status];
    if (!allowedFrom.includes(payment.status)) {
      console.warn(`[payments] ignored gateway status ${status} for payment ${paymentId} (local status ${payment.status} is not a valid predecessor)`);
      return;
    }

    const applied = await tx.payment.updateMany({
      where: { id: paymentId, tenantId, status: { in: allowedFrom } },
      data: {
        status,
        gatewayRail: gatewayPayment.provider,
        gatewayTxnReference: gatewayPayment.provider_reference || gatewayPayment.pesapal_order_tracking_id || gatewayPayment.mpesa_receipt_number || null,
        failureReason: status === "FAILED" ? gatewayPayment.mpesa_customer_message || "Payment failed" : null,
      },
    });
    // A concurrent writer (another webhook delivery, another app process)
    // moved the row first — it already did the settlement/event work.
    if (applied.count !== 1) return;

    // WP-8B — attributed to the payment provider (the status comes from the
    // authenticated re-fetch), never to a person. A provider update never
    // touches receivedByStaffId (and the database forbids changing it).
    await recordAuditEvent(tx, tenantId, {
      action: "payment.status_changed",
      resourceType: "payment",
      resourceId: paymentId,
      propertyId: payment.propertyId,
      businessUnitId: payment.businessUnitId,
      actor: { type: "PAYMENT_PROVIDER", label: "razzo_pay" },
      changes: [{ field: "status", from: payment.status, to: status }],
      metadata: { gatewayPaymentId: gatewayPayment.id, method: payment.method, amount: payment.amount.toString() },
    });

    if (status !== "COMPLETED") return;

    // MPESA/CARD payments used to always be reservation-based; both
    // initiateGatewayPayment and initiateMpesaPayment make a
    // non-reservation charge possible too, so this is guarded rather
    // than assumed — reservationId is nullable on Payment either way.
    const reservation = payment.reservationId
      ? await tx.reservation.findUnique({ where: { id: payment.reservationId }, include: { guest: true } })
      : null;

    // The CASH equivalent of this (kitchenService.payKitchenOrder,
    // barOrderService.payBarOrder, etc.) flips the order to PAID inline
    // the instant the payment completes — a gateway payment only
    // completes here, asynchronously, so this is the one place that
    // same "did this fully settle the order" check has to run for it.
    await settleReferencedOrderIfApplicable(tx, tenantId, payment.referenceType, payment.referenceId);

    await publishEvent(tx, tenantId, "payment.completed", {
      paymentId,
      reservationId: payment.reservationId,
      amount: payment.amount.toString(),
      method: payment.method,
      guestName: reservation?.guest.name ?? "Guest",
    });
  });
}

// EMERGENCY HOTFIX PAY-01 (2026-10-15) — handleMpesaCallback (the legacy
// direct-Daraja STK callback handler) has been deleted. It completed,
// failed or resurrected a payment on the say-so of an unauthenticated,
// unsigned request with no provider re-verification and no status
// precondition. Its route now unconditionally answers 410 (paymentRoutes.ts)
// and no code path can write a payment status from a Daraja callback.
// Historical legacy rows (non-null checkoutRequestId) are left exactly as
// they are; reconciling any still-PENDING ones is a manual, separately
// authorized finance task, not something an inbound request may do.
