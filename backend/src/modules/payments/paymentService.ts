import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { initiateStkPush } from "./mpesaClient.js";
import { toSafeGuest } from "../guests/guestService.js";
import { settleReferencedOrderIfApplicable } from "./orderSettlementRegistry.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { hasPermission } from "../permissions/permissionService.js";
import type { Resource } from "../permissions/permissionCatalog.js";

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
const BU_REFUND_RESOURCE: Partial<Record<string, Resource>> = {
  restaurant: "restaurant.pos.refund",
  bar: "bar.pos.refund",
  coffee_shop: "coffeeShop.pos.refund",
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
export async function assertRefundAuthorized(tenantId: string, role: string, businessUnitId: string): Promise<void> {
  if (await hasPermission(tenantId, role, "payments")) return;
  const buResource = BU_REFUND_RESOURCE[businessUnitId];
  if (buResource && (await hasPermission(tenantId, role, buResource))) return;
  throw new RefundNotAuthorizedError();
}

// Razzo Pay integration (2026-09-15) — shared by every initiate*
// function below: the Payment row already exists (status PENDING) by
// the time this runs; this calls Razzo Pay and stamps the result onto
// that same row — gateway* fields + checkoutUrl on success, status:
// FAILED with a reason on failure — so initiateMpesaPayment
// (reservations) and initiateGatewayPayment (everything else) share
// one create/call/stamp/fail sequence instead of drifting apart.
async function stampGatewayResultOrFail(tenantId: string, paymentId: string, callRazzoPay: () => Promise<RazzoPayPayment>) {
  try {
    const result = await callRazzoPay();
    return await withTenant(tenantId, (tx) =>
      tx.payment.update({
        where: { id: paymentId },
        data: {
          gatewayPaymentId: result.id,
          gatewayReference: result.reference,
          gatewayRail: result.provider,
          checkoutUrl: result.checkout_url || null,
          status: toLocalPaymentStatus(result.status),
        },
      }),
    );
  } catch (error) {
    await withTenant(tenantId, (tx) =>
      tx.payment.update({
        where: { id: paymentId },
        data: { status: "FAILED", failureReason: (error as Error).message },
      }),
    );
    throw error;
  }
}

interface InitiateMpesaPaymentInput {
  tenantId: string;
  reservationId: string;
  phoneNumber: string;
  amount: number;
  callbackBaseUrl: string;
}

// Reservation-based payments (room charges) keep their original, simpler
// signature — propertyId/businessUnitId are inferred from the
// reservation itself ("accommodation" is always the unit for a room
// charge), so every existing call site keeps working unchanged after the
// Phase D3 Payment generalization. Non-reservation charges (Bar, and any
// future unit's own order) go through recordGenericPayment below
// instead, where the caller supplies propertyId/businessUnitId directly.
export async function initiateMpesaPayment(input: InitiateMpesaPaymentInput) {
  const reservation = await withTenant(input.tenantId, (tx) =>
    tx.reservation.findUniqueOrThrow({ where: { id: input.reservationId }, select: { propertyId: true } }),
  );

  const payment = await withTenant(input.tenantId, (tx) =>
    tx.payment.create({
      data: {
        tenantId: input.tenantId,
        propertyId: reservation.propertyId,
        businessUnitId: "accommodation",
        reservationId: input.reservationId,
        amount: input.amount,
        method: "MPESA",
        phoneNumber: input.phoneNumber,
      },
    }),
  );

  try {
    const { checkoutRequestId, merchantRequestId } = await initiateStkPush({
      phoneNumber: input.phoneNumber,
      amount: input.amount,
      accountReference: input.reservationId,
      transactionDesc: `Reservation ${input.reservationId}`,
      callbackUrl: `${input.callbackBaseUrl}/payments/mpesa/callback/${input.tenantId}/${payment.id}`,
    });

    return await withTenant(input.tenantId, (tx) =>
      tx.payment.update({
        where: { id: payment.id },
        data: { checkoutRequestId, merchantRequestId },
      }),
    );
  } catch (error) {
    await withTenant(input.tenantId, (tx) =>
      tx.payment.update({
        where: { id: payment.id },
        data: { status: "FAILED", failureReason: (error as Error).message },
      }),
    );
    throw error;
  }
}

export async function recordCashPayment(tenantId: string, reservationId: string, amount: number) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, include: { guest: true } });

    const payment = await tx.payment.create({
      data: {
        tenantId,
        propertyId: reservation.propertyId,
        businessUnitId: "accommodation",
        reservationId,
        amount,
        method: "CASH",
        status: "COMPLETED",
      },
    });

    await publishEvent(tx, tenantId, "payment.completed", {
      paymentId: payment.id,
      reservationId,
      amount: amount.toString(),
      method: "CASH",
      guestName: reservation.guest.name ?? "Guest",
    });

    return payment;
  });
}

interface RecordGenericPaymentInput {
  propertyId: string;
  businessUnitId: string;
  amount: number;
  method: "CASH" | "CARD";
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
}

// The non-reservation counterpart to recordCashPayment — for a sale that
// isn't a room charge (a Bar order today, any future unit's order next).
// referenceType/referenceId is the soft link back to whichever order
// generated the charge (see Payment's schema comment for why it isn't a
// hard FK). No MPESA variant yet — initiateStkPush's accountReference/
// transactionDesc are currently reservation-shaped; generalizing MPESA
// for non-reservation charges is follow-up work, not part of this pass.
export async function recordGenericPayment(tenantId: string, input: RecordGenericPaymentInput) {
  return withTenant(tenantId, async (tx) => {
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
      },
    });

    await publishEvent(tx, tenantId, "payment.completed", {
      paymentId: payment.id,
      businessUnitId: input.businessUnitId,
      amount: input.amount.toString(),
      method: input.method,
    });

    return payment;
  });
}

interface InitiateGenericMpesaPaymentInput {
  tenantId: string;
  propertyId: string;
  businessUnitId: string;
  referenceType: string;
  referenceId: string;
  amount: number;
  phoneNumber: string;
  callbackBaseUrl: string;
  transactionDesc: string;
  subtotal?: number;
  discountAmount?: number;
  discountReason?: string;
  discountedByStaffId?: string;
  taxAmount?: number;
  serviceChargeAmount?: number;
}

// The M-Pesa counterpart to recordGenericPayment — for a non-reservation
// charge (a Kitchen order today, any future unit's order next) paid via
// STK push rather than cash/card. Deliberately separate from
// initiateMpesaPayment (reservation-only, unchanged) rather than a
// shared function with an optional reservationId bolted on — the two
// have genuinely different required inputs (a reservation's propertyId/
// businessUnitId are inferred from the reservation itself; a generic
// charge's caller must supply them directly, same split
// recordCashPayment/recordGenericPayment already made). Creates a
// PENDING Payment immediately (same reasoning as initiateMpesaPayment:
// the checkout attempt itself is a real fact worth recording even before
// Safaricom confirms anything), then requests the STK push; on failure
// the payment is marked FAILED rather than left dangling PENDING forever.
export async function initiateGenericMpesaPayment(input: InitiateGenericMpesaPaymentInput) {
  const payment = await withTenant(input.tenantId, (tx) =>
    tx.payment.create({
      data: {
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        businessUnitId: input.businessUnitId,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        amount: input.amount,
        method: "MPESA",
        phoneNumber: input.phoneNumber,
        subtotal: input.subtotal,
        discountAmount: input.discountAmount ?? 0,
        discountReason: input.discountReason,
        discountedByStaffId: input.discountedByStaffId,
        taxAmount: input.taxAmount ?? 0,
        serviceChargeAmount: input.serviceChargeAmount ?? 0,
      },
    }),
  );

  try {
    const { checkoutRequestId, merchantRequestId } = await initiateStkPush({
      phoneNumber: input.phoneNumber,
      amount: input.amount,
      accountReference: input.referenceId,
      transactionDesc: input.transactionDesc,
      callbackUrl: `${input.callbackBaseUrl}/payments/mpesa/callback/${input.tenantId}/${payment.id}`,
    });

    return await withTenant(input.tenantId, (tx) =>
      tx.payment.update({ where: { id: payment.id }, data: { checkoutRequestId, merchantRequestId } }),
    );
  } catch (error) {
    await withTenant(input.tenantId, (tx) =>
      tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: (error as Error).message } }),
    );
    throw error;
  }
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
  await assertRefundAuthorized(tenantId, actorRole, payment.businessUnitId);

  // CASH never touched a gateway — nothing to reverse upstream, only
  // the local record. MPESA/CARD are real Razzo Pay payments now
  // (2026-09-15); a refund on those must actually reverse the charge,
  // not just flip a local flag.
  if (payment.gatewayPaymentId) {
    await refundRazzoPayPayment(payment.gatewayPaymentId, { amount: Number(payment.amount), reason: input.reason });
  }

  return withTenant(tenantId, async (tx) => {
    const refunded = await tx.payment.update({
      where: { id: paymentId },
      data: {
        status: "REFUNDED",
        refundReason: input.reason,
        refundedByStaffId: input.refundedByStaffId,
        refundedAt: new Date(),
      },
    });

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

interface MpesaCallbackInput {
  tenantId: string;
  paymentId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  mpesaReceiptNumber?: string;
}

export async function handleMpesaCallback(input: MpesaCallbackInput): Promise<void> {
  await withTenant(input.tenantId, async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: input.paymentId } });

    // The tenantId/paymentId in the callback URL aren't secret on their own —
    // this check, against the checkoutRequestId only we and Safaricom know,
    // is what actually confirms this callback belongs to this payment.
    if (payment.checkoutRequestId !== input.checkoutRequestId) {
      throw new Error("Callback checkoutRequestId does not match payment record");
    }

    if (input.resultCode === 0) {
      await tx.payment.update({
        where: { id: input.paymentId },
        data: { status: "COMPLETED", mpesaReceiptNumber: input.mpesaReceiptNumber },
      });

      // MPESA payments used to always be reservation-based (see
      // initiateMpesaPayment above); initiateGenericMpesaPayment now
      // makes a non-reservation charge (a Kitchen order, e.g.) possible
      // too, so both are guarded rather than assumed — reservationId is
      // nullable on Payment either way.
      const reservation = payment.reservationId
        ? await tx.reservation.findUnique({ where: { id: payment.reservationId }, include: { guest: true } })
        : null;

      // The CASH/CARD equivalent of this (kitchenService.payKitchenOrder,
      // barOrderService.payBarOrder, etc.) flips the order to PAID inline
      // the instant the payment completes — an M-Pesa payment only
      // completes here, asynchronously, so this is the one place that
      // same "did this fully settle the order" check has to run for it.
      await settleReferencedOrderIfApplicable(tx, input.tenantId, payment.referenceType, payment.referenceId);

      await publishEvent(tx, input.tenantId, "payment.completed", {
        paymentId: input.paymentId,
        reservationId: payment.reservationId,
        amount: payment.amount.toString(),
        method: "MPESA",
        guestName: reservation?.guest.name ?? "Guest",
      });
    } else {
      await tx.payment.update({
        where: { id: input.paymentId },
        data: { status: "FAILED", failureReason: input.resultDesc },
      });
    }
  });
}
