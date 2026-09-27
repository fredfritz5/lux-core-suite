import { LaundryOrderStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { findOrCreateGuest } from "../guests/guestService.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Laundry Services' own settings page
// (dashboard.laundry-services.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "laundry_services")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// EPIC 1 gap-closure — Laundry Services' real order model. Distinguishes
// the guest-facing "request" from the operational "order" as one row
// with a phase boundary: REQUESTED is the request phase (a guest
// submitted it, or a staff member logged a walk-in drop-off that
// hasn't physically been collected/inspected yet); RECEIVED onward is
// the real multi-stage production pipeline the brief explicitly calls
// for — "do not leave Laundry as merely a page where staff receive
// requests."

export class ItemPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`One of the selected services does not belong to property ${propertyId}`);
  }
}

export function listOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.laundryOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        items: { include: { service: { select: { id: true, name: true } } } },
        guest: { select: { id: true, name: true, phone: true } },
        room: { select: { id: true, label: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateLaundryOrderItemInput {
  serviceId: string;
  quantity: number;
}

interface CreateLaundryOrderInput {
  guestName?: string;
  guestPhone?: string;
  guestId?: string;
  staffId?: string;
  notes?: string;
  roomId?: string;
  items: CreateLaundryOrderItemInput[];
  // Staff logging an already-collected walk-in drop-off can create
  // directly at RECEIVED, skipping the REQUESTED "not yet picked up"
  // phase; a guest self-submitting always lands at REQUESTED (default).
  startAtReceived?: boolean;
}

export async function createOrder(tenantId: string, propertyId: string, input: CreateLaundryOrderInput) {
  return withTenant(tenantId, async (tx) => {
    const itemsData = await Promise.all(
      input.items.map(async (item) => {
        const service = await tx.laundryService.findUniqueOrThrow({ where: { id: item.serviceId }, select: { propertyId: true, price: true } });
        if (service.propertyId !== propertyId) throw new ItemPropertyMismatchError(propertyId);
        return { tenantId, serviceId: item.serviceId, quantity: item.quantity, unitPrice: service.price };
      }),
    );

    const guestId = input.guestId ?? (input.guestPhone ? (await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone })).id : undefined);

    let reservationId: string | undefined;
    if (input.roomId) {
      const reservation = await tx.reservation.findFirst({ where: { roomId: input.roomId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" } });
      reservationId = reservation?.id;
    }

    return tx.laundryOrder.create({
      data: {
        tenantId,
        propertyId,
        guestName: input.guestName,
        guestId,
        staffId: input.staffId,
        notes: input.notes,
        roomId: input.roomId,
        reservationId,
        status: input.startAtReceived ? "RECEIVED" : "REQUESTED",
        items: { create: itemsData },
      },
      include: { items: { include: { service: true } }, guest: true, room: true },
    });
  });
}

// The real multi-stage production pipeline — a linear chain, walked one
// step at a time via advanceStage. READY branches to either COLLECTED
// (guest picked it up) or DELIVERED (staff brought it to the room), not
// a further pipeline step.
const PIPELINE: LaundryOrderStatus[] = ["RECEIVED", "INSPECTION", "SORTING", "WASHING", "DRYING", "IRONING", "FOLDING", "QUALITY_CHECK", "READY"];

const VALID_TRANSITIONS: Record<LaundryOrderStatus, LaundryOrderStatus[]> = {
  REQUESTED: ["RECEIVED", "CANCELLED"],
  RECEIVED: ["INSPECTION", "CANCELLED"],
  INSPECTION: ["SORTING", "CANCELLED"],
  SORTING: ["WASHING", "CANCELLED"],
  WASHING: ["DRYING", "CANCELLED"],
  DRYING: ["IRONING", "CANCELLED"],
  IRONING: ["FOLDING", "CANCELLED"],
  FOLDING: ["QUALITY_CHECK", "CANCELLED"],
  QUALITY_CHECK: ["READY", "CANCELLED"],
  READY: ["COLLECTED", "DELIVERED", "CANCELLED"],
  COLLECTED: [],
  DELIVERED: [],
  CANCELLED: [],
};

export class InvalidLaundryOrderTransitionError extends Error {
  constructor(from: LaundryOrderStatus, to: LaundryOrderStatus) {
    super(`Cannot move a laundry order from ${from} to ${to}`);
  }
}

async function transitionOrder(tenantId: string, orderId: string, to: LaundryOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.laundryOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (!VALID_TRANSITIONS[order.status].includes(to)) throw new InvalidLaundryOrderTransitionError(order.status, to);
    return tx.laundryOrder.update({ where: { id: orderId }, data: { status: to } });
  });
}

// REQUESTED -> RECEIVED — staff physically collects/confirms the drop-off.
export const receiveOrder = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionOrder(tenantId, orderId, "RECEIVED", contextPropertyId);

// Walks exactly one step forward through the fixed production pipeline.
export async function advanceStage(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.laundryOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    const currentIndex = PIPELINE.indexOf(order.status);
    if (currentIndex === -1 || currentIndex === PIPELINE.length - 1) {
      throw new InvalidLaundryOrderTransitionError(order.status, order.status);
    }
    const next = PIPELINE[currentIndex + 1];
    return tx.laundryOrder.update({ where: { id: orderId }, data: { status: next } });
  });
}

export const markCollected = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionOrder(tenantId, orderId, "COLLECTED", contextPropertyId);

export const markDelivered = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionOrder(tenantId, orderId, "DELIVERED", contextPropertyId);

export const cancelOrder = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionOrder(tenantId, orderId, "CANCELLED", contextPropertyId);

function computeOrderAmount(items: { unitPrice: Prisma.Decimal; quantity: number }[]): number {
  return items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
}

export class OrderNotReadyForPaymentError extends Error {
  constructor() {
    super("Only an order at READY, COLLECTED, or DELIVERED can be paid.");
  }
}

export class OrderNotPayableError extends Error {
  constructor() {
    super("This order is billed to the guest's room and settles at checkout.");
  }
}

const PAYABLE_STATUSES: LaundryOrderStatus[] = ["READY", "COLLECTED", "DELIVERED"];

export async function payOrder(tenantId: string, orderId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  // Read + validate inside a short transaction; the CARD branch below
  // makes a slow external HTTP call to Razzo Pay (initiateGatewayPayment)
  // and must not hold a Prisma interactive transaction open for that —
  // same split payBarOrder/payKitchenOrder already use.
  const { order, amount } = await withTenant(tenantId, async (tx) => {
    const order = await tx.laundryOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (!PAYABLE_STATUSES.includes(order.status)) throw new OrderNotReadyForPaymentError();
    if (order.reservationId) throw new OrderNotPayableError();
    const amount = await applyTaxAndServiceCharge(tenantId, computeOrderAmount(order.items));
    return { order, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: order.propertyId,
      businessUnitId: "laundry_services",
      referenceType: "laundry_order",
      referenceId: order.id,
      amount,
      method: "CARD",
      transactionDesc: "Laundry order payment",
    });
    return { ...order, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  await recordGenericPayment(tenantId, {
    propertyId: order.propertyId,
    businessUnitId: "laundry_services",
    amount,
    method: "CASH",
    referenceType: "laundry_order",
    referenceId: order.id,
  });

  return order;
}

export class MpesaPhoneRequiredError extends Error {
  constructor() {
    super("A phone number and callback URL are required for M-Pesa.");
  }
}

export async function initiateMpesaPaymentForOrder(
  tenantId: string,
  orderId: string,
  // callbackBaseUrl is now vestigial — Razzo Pay (2026-09-15) has its own
  // configured webhook, not a per-call callback URL — but the field stays
  // on this input type because laundryOrderRoutes.ts (outside this pass's
  // scope) still passes it in; it's simply not forwarded below anymore.
  input: { phoneNumber: string; callbackBaseUrl: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.laundryOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (!PAYABLE_STATUSES.includes(order.status)) throw new OrderNotReadyForPaymentError();
    if (order.reservationId) throw new OrderNotPayableError();
    if (!input.phoneNumber || !input.callbackBaseUrl) throw new MpesaPhoneRequiredError();

    const amount = await applyTaxAndServiceCharge(tenantId, computeOrderAmount(order.items));

    return initiateGatewayPayment({
      tenantId,
      propertyId: order.propertyId,
      businessUnitId: "laundry_services",
      referenceType: "laundry_order",
      referenceId: order.id,
      amount,
      method: "MPESA",
      phoneNumber: input.phoneNumber,
      transactionDesc: "Laundry order payment",
    });
  });
}

// Invoked by the M-Pesa callback (via orderSettlementRegistry) — a
// laundry order's "paid" state isn't a status transition of its own
// (unlike Bar/Coffee/Pool, which have a real PAID terminal state) since
// payment doesn't gate the production pipeline here; this handler is
// deliberately a no-op beyond what recordGenericPayment/
// initiateGatewayPayment already record on the Payment row itself
// — kept only so the registry has a handler to call without erroring.
export async function settleLaundryOrderIfApplicable(_tx: Prisma.TransactionClient, _tenantId: string, _orderId: string): Promise<void> {
  return;
}

registerOrderSettlementHandler("laundry_order", settleLaundryOrderIfApplicable);
