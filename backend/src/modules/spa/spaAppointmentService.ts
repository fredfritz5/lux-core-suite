import { assertVoidRefundsNotGated } from "../approvals/approvalGate.js";
import { recordRefundNoteIfReceipted } from "../receipts/receiptService.js";
import { SpaAppointmentStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidSpaAppointmentTransition } from "./spaAppointmentStateMachine.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { findOrCreateGuest } from "../guests/guestService.js";
import { recordMovement } from "../inventory/inventoryService.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Spa's own settings page
// (dashboard.spa.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "spa")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// Phase D3 — Spa's own Order model: a single scheduled appointment, not
// a cart (see schema.prisma's SpaAppointment comment).

export class TherapistOrRoomPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected therapist or room does not belong to property ${propertyId}`);
  }
}

export class AppointmentNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED appointment can be paid.");
  }
}

// EPIC1 Phase 7 gap-closure — same refusal Kitchen/Bar/Coffee Shop/
// Laundry/Transportation apply to a reservation-linked order: a
// room-charged appointment rides the guest's folio, settled at
// checkout, not paid here directly.
export class AppointmentNotPayableError extends Error {
  constructor() {
    super("This appointment is billed to the guest's room and settles at checkout.");
  }
}

// EPIC 1 gap-closure — Postgres's own no_overlapping_therapist_appointments/
// no_overlapping_room_appointments EXCLUDE constraints are the real
// guarantee (see schema.prisma), but a raw constraint-violation error is
// unhelpful to show a user — catch it and translate to a clear message.
export class AppointmentOverlapError extends Error {
  constructor() {
    super("This therapist or room is already booked for an overlapping time.");
  }
}

// A Postgres EXCLUDE constraint violation (code 23P01) surfaces through
// Prisma as an untyped PrismaClientUnknownRequestError — there is no
// `.code`/`.meta` to check (that's only populated for errors Prisma itself
// recognizes, like P2002 unique violations). The constraint name and "23P01"
// only show up in the raw error message text, so that's what we match on.
function isOverlapConstraintError(error: unknown): boolean {
  return error instanceof Error && /no_overlapping_(therapist|room)_appointments/.test(error.message);
}

export function listAppointments(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaAppointment.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        treatment: { select: { id: true, name: true } },
        therapist: { select: { id: true, name: true } },
        room: { select: { id: true, name: true } },
        accommodationRoom: { select: { id: true, label: true } },
        guest: { select: { id: true, name: true, phone: true } },
        staff: { select: { id: true, fullName: true } },
      },
      orderBy: { startTime: "desc" },
    }),
  );
}

interface CreateSpaAppointmentInput {
  treatmentId: string;
  therapistId?: string;
  roomId?: string;
  // EPIC1 Phase 7 gap-closure — bill this appointment to a hotel guest's
  // room, mirroring createBarOrder's roomId param exactly (auto-resolves
  // reservationId from whichever stay currently has the room checked
  // in). Named accommodationRoomId, not roomId, since that name is
  // already this model's own SpaTreatmentRoom reference.
  accommodationRoomId?: string;
  guestName?: string;
  guestPhone?: string;
  // Set directly by the guest portal (the caller already knows its own
  // guest identity from the session) — bypasses the phone-based
  // findOrCreateGuest lookup staff-facing bookings use.
  guestId?: string;
  staffId?: string;
  startTime: string;
  notes?: string;
  specialRequests?: string;
}

export class AccommodationRoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

export async function createSpaAppointment(tenantId: string, propertyId: string, input: CreateSpaAppointmentInput) {
  return withTenant(tenantId, async (tx) => {
    const treatment = await tx.spaTreatment.findUniqueOrThrow({ where: { id: input.treatmentId }, select: { propertyId: true, price: true, durationMinutes: true } });
    if (treatment.propertyId !== propertyId) throw new TherapistOrRoomPropertyMismatchError(propertyId);

    if (input.therapistId) {
      const therapist = await tx.spaTherapist.findUniqueOrThrow({ where: { id: input.therapistId }, select: { propertyId: true } });
      if (therapist.propertyId !== propertyId) throw new TherapistOrRoomPropertyMismatchError(propertyId);
    }
    if (input.roomId) {
      const room = await tx.spaTreatmentRoom.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
      if (room.propertyId !== propertyId) throw new TherapistOrRoomPropertyMismatchError(propertyId);
    }
    if (input.accommodationRoomId) {
      const room = await tx.room.findUniqueOrThrow({ where: { id: input.accommodationRoomId }, select: { propertyId: true } });
      if (room.propertyId !== propertyId) throw new AccommodationRoomPropertyMismatchError(input.accommodationRoomId, propertyId);
    }

    const currentStay = input.accommodationRoomId
      ? await tx.reservation.findFirst({ where: { roomId: input.accommodationRoomId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" } })
      : null;

    const guestId = input.guestId ?? (input.guestPhone ? (await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone })).id : undefined);
    const startTime = new Date(input.startTime);
    // EPIC 1 gap-closure — a real stored end time, required by the
    // double-booking exclusion constraints (see schema.prisma).
    const endsAt = new Date(startTime.getTime() + treatment.durationMinutes * 60000);

    try {
      return await tx.spaAppointment.create({
        data: {
          tenantId,
          propertyId,
          treatmentId: input.treatmentId,
          therapistId: input.therapistId,
          roomId: input.roomId,
          accommodationRoomId: input.accommodationRoomId,
          reservationId: currentStay?.id,
          guestName: input.guestName,
          guestId,
          staffId: input.staffId,
          startTime,
          endsAt,
          // Price snapshot at booking time, same convention as every other
          // unit's line-item price snapshot.
          price: treatment.price,
          notes: input.notes,
          specialRequests: input.specialRequests,
        },
        include: { treatment: true, therapist: true, room: true, guest: true },
      });
    } catch (error) {
      if (isOverlapConstraintError(error)) throw new AppointmentOverlapError();
      throw error;
    }
  });
}

// Phase D-inventory — Spa's own version of
// consumeRecipeIngredientsForBarOrderItems (barOrderService.ts), fired
// on COMPLETED rather than at booking time: a treatment's oils/wraps/
// disposables are genuinely used only once the session happens, not
// the moment it's booked (unlike a bar drink, made the instant the
// order is placed). Recipe rows reuse RecipeIngredient's existing
// itemType convention (itemType = "SPA_TREATMENT", itemId =
// treatmentId) — one appointment = one instance of the treatment, so
// quantityConsumed is just each ingredient's own quantityPerUnit.
async function consumeRecipeIngredientsForSpaAppointment(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  appointmentId: string,
  treatmentId: string,
) {
  const recipe = await tx.recipeIngredient.findMany({ where: { tenantId, itemType: "SPA_TREATMENT", itemId: treatmentId } });
  for (const line of recipe) {
    const quantityConsumed = Number(line.quantityPerUnit);
    const updated = await recordMovement(
      tx,
      tenantId,
      line.inventoryItemId,
      "CONSUMED",
      -quantityConsumed,
      { department: "SPA", note: "Recipe consumption: Spa Appointment" },
      propertyId,
    );
    await tx.spaTreatmentConsumption.create({
      data: {
        tenantId,
        spaAppointmentId: appointmentId,
        inventoryItemId: line.inventoryItemId,
        inventoryItemName: updated.name,
        unit: updated.unit,
        quantity: quantityConsumed,
      },
    });
  }
}

async function transitionAppointment(tenantId: string, appointmentId: string, to: SpaAppointmentStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const appointment = await tx.spaAppointment.findUniqueOrThrow({ where: { id: appointmentId } });
    assertPropertyContextMatch(appointment.propertyId, contextPropertyId);
    assertValidSpaAppointmentTransition(appointment.status, to);
    const updated = await tx.spaAppointment.update({ where: { id: appointmentId }, data: { status: to } });
    if (to === "COMPLETED") {
      await consumeRecipeIngredientsForSpaAppointment(tx, tenantId, appointment.propertyId, appointmentId, appointment.treatmentId);
    }
    return updated;
  });
}

export const confirmAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "CONFIRMED", contextPropertyId);

export const checkInAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "CHECKED_IN", contextPropertyId);

export const startAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "IN_PROGRESS", contextPropertyId);

export const completeAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "COMPLETED", contextPropertyId);

export const cancelAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "CANCELLED", contextPropertyId);

export const markNoShow = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "NO_SHOW", contextPropertyId);

// Settles through the shared, generalized Payment model
// (businessUnitId: "spa", referenceType: "spa_appointment") — same
// proof-of-standalone-POS pattern as payBarOrder/payCoffeeShopOrder.
export async function payAppointment(tenantId: string, appointmentId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  // Read + validate inside a short transaction; the CARD branch below
  // makes a slow external HTTP call to Razzo Pay (initiateGatewayPayment)
  // and must not hold a Prisma interactive transaction open for that —
  // same split payBarOrder/payKitchenOrder already use.
  const { appointment, amount } = await withTenant(tenantId, async (tx) => {
    const appointment = await tx.spaAppointment.findUniqueOrThrow({ where: { id: appointmentId } });
    assertPropertyContextMatch(appointment.propertyId, contextPropertyId);
    if (appointment.status !== "COMPLETED") throw new AppointmentNotCompletedForPaymentError();
    if (appointment.reservationId) throw new AppointmentNotPayableError();
    const amount = await applyTaxAndServiceCharge(tenantId, Number(appointment.price));
    return { appointment, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: appointment.propertyId,
      businessUnitId: "spa",
      referenceType: "spa_appointment",
      referenceId: appointment.id,
      amount,
      method: "CARD",
      transactionDesc: `Spa Appointment ${appointment.id}`,
    });
    // Stays COMPLETED (not yet PAID) until the gateway webhook confirms
    // payment, at which point settleSpaAppointmentIfCompleted (below)
    // flips it to PAID via the orderSettlementRegistry — mirrors the
    // CASH branch below, which does the same thing inline instead.
    return { ...appointment, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: appointment.propertyId,
      businessUnitId: "spa",
      amount,
      method: "CASH",
      referenceType: "spa_appointment",
      referenceId: appointment.id,
    });

    return tx.spaAppointment.update({ where: { id: appointmentId }, data: { status: "PAID" } });
  });
}

// Razzo Pay integration (2026-09-15) — closes the gap payAppointment's
// own CARD branch flags: a CARD payment only completes asynchronously
// (the gateway webhook), so this is what flips a still-COMPLETED
// appointment to PAID once it does, mirroring the CASH branch above.
// Idempotent/defensive (a re-delivered webhook, or one that arrives
// after a staff member already recorded a CASH payment by hand) —
// same shape as barOrderService.settleBarOrderIfFullyPaid.
async function settleSpaAppointmentIfCompleted(tx: Prisma.TransactionClient, tenantId: string, appointmentId: string): Promise<void> {
  const appointment = await tx.spaAppointment.findUnique({ where: { id: appointmentId } });
  if (!appointment || appointment.status !== "COMPLETED") return;
  await tx.spaAppointment.update({ where: { id: appointmentId }, data: { status: "PAID" } });
}

registerOrderSettlementHandler("spa_appointment", settleSpaAppointmentIfCompleted);

export class AppointmentNotVoidableError extends Error {
  constructor() {
    super("Only a paid appointment can be voided.");
  }
}

// EPIC 1 gap-closure — a reversal after payment, distinct from
// CANCELLED (struck before any payment) — same convention as
// voidKitchenOrder/voidBarOrder: refunds the COMPLETED payment tied to
// this appointment.
export async function voidAppointment(tenantId: string, appointmentId: string, input: { reason?: string; voidedByStaffId?: string }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const appointment = await tx.spaAppointment.findUniqueOrThrow({ where: { id: appointmentId } });
    assertPropertyContextMatch(appointment.propertyId, contextPropertyId);
    if (appointment.status !== "PAID") throw new AppointmentNotVoidableError();

    const payments = await tx.payment.findMany({ where: { referenceType: "spa_appointment", referenceId: appointmentId, status: "COMPLETED" } });
    // P2-02: a configured approval policy for these refunds stops the whole void before anything changes.
    await assertVoidRefundsNotGated(tx, tenantId, payments);
    for (const payment of payments) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "REFUNDED", refundReason: input.reason ?? "Appointment voided", refundedByStaffId: input.voidedByStaffId, refundedAt: new Date() },
      });
      await recordRefundNoteIfReceipted(tx, tenantId, payment.id, null);
    }

    return tx.spaAppointment.update({
      where: { id: appointmentId },
      data: { status: "CANCELLED", voidReason: input.reason, voidedByStaffId: input.voidedByStaffId, voidedAt: new Date() },
    });
  });
}

// --- Package purchases ---

export function listPackagePurchases(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaPackagePurchase.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { package: { select: { id: true, name: true, price: true } }, guest: { select: { id: true, name: true } } },
      orderBy: { purchasedAt: "desc" },
    }),
  );
}

export class PackagePropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected package does not belong to property ${propertyId}`);
  }
}

interface SellPackageInput {
  packageId: string;
  guestName?: string;
  guestPhone?: string;
  staffId?: string;
  method: "CASH" | "CARD";
  expiresAt?: string;
}

// EPIC 1 gap-closure — a real POS transaction distinct from booking an
// appointment: a guest buys a package once (e.g. "5x 60-min Massage"),
// redeemed against future appointments via redeemPackageForAppointment.
export async function sellPackage(tenantId: string, propertyId: string, input: SellPackageInput) {
  // The purchase row is created inside the transaction as before; the
  // CARD branch below makes a slow external HTTP call to Razzo Pay
  // (initiateGatewayPayment) and must happen outside it — same split
  // payBarOrder/payKitchenOrder already use.
  const { purchase, amount } = await withTenant(tenantId, async (tx) => {
    const pkg = await tx.spaPackage.findUniqueOrThrow({ where: { id: input.packageId }, include: { items: true } });
    if (pkg.propertyId !== propertyId) throw new PackagePropertyMismatchError(propertyId);

    const guest = input.guestPhone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone }) : null;
    const totalRedemptions = pkg.items.reduce((sum, item) => sum + item.quantity, 0);

    const purchase = await tx.spaPackagePurchase.create({
      data: {
        tenantId,
        propertyId,
        packageId: pkg.id,
        guestName: input.guestName,
        guestId: guest?.id,
        staffId: input.staffId,
        redemptionsRemaining: totalRedemptions,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
      },
      include: { package: true, guest: true },
    });

    const amount = await applyTaxAndServiceCharge(tenantId, Number(pkg.price));
    return { purchase, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId,
      businessUnitId: "spa",
      referenceType: "spa_package_purchase",
      referenceId: purchase.id,
      amount,
      method: "CARD",
      transactionDesc: `Spa Package Purchase ${purchase.id}`,
    });
    // The purchase row (and its redemptionsRemaining) is already created
    // above, same as CASH — only the payment itself is pending until the
    // gateway confirms it (mirrors gymMemberService.sellMembership's
    // equivalent choice).
    return { ...purchase, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  await recordGenericPayment(tenantId, {
    propertyId,
    businessUnitId: "spa",
    amount,
    method: "CASH",
    referenceType: "spa_package_purchase",
    referenceId: purchase.id,
  });

  return purchase;
}

// --- Retail sales ---

export function listRetailSales(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaRetailSale.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { inventoryItem: { select: { id: true, name: true, unit: true } }, guest: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export class RetailItemPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected product does not belong to property ${propertyId}`);
  }
}

interface SellRetailInput {
  inventoryItemId: string;
  quantity: number;
  guestName?: string;
  guestPhone?: string;
  staffId?: string;
  method: "CASH" | "CARD";
  unitPrice: number;
}

// EPIC 1 gap-closure — a retail product sale (oils, creams, gift sets),
// distinct from a treatment/appointment sale. Decrements the shared
// Inventory ledger, same choke point (recordMovement) Bar/Coffee Shop
// recipe consumption already uses.
export async function sellRetailProduct(tenantId: string, propertyId: string, input: SellRetailInput) {
  // Inventory movement + sale row are created inside the transaction as
  // before; the CARD branch below makes a slow external HTTP call to
  // Razzo Pay (initiateGatewayPayment) and must happen outside it — same
  // split payBarOrder/payKitchenOrder already use.
  const { sale, amount } = await withTenant(tenantId, async (tx: Prisma.TransactionClient) => {
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: input.inventoryItemId }, select: { propertyId: true } });
    if (item.propertyId !== propertyId) throw new RetailItemPropertyMismatchError(propertyId);

    const guest = input.guestPhone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone }) : null;

    await recordMovement(tx, tenantId, input.inventoryItemId, "CONSUMED", -Math.abs(input.quantity), { department: "SPA", note: "Spa retail sale" }, propertyId);

    const sale = await tx.spaRetailSale.create({
      data: {
        tenantId,
        propertyId,
        inventoryItemId: input.inventoryItemId,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        guestName: input.guestName,
        guestId: guest?.id,
        staffId: input.staffId,
      },
      include: { inventoryItem: true, guest: true },
    });

    const amount = await applyTaxAndServiceCharge(tenantId, input.unitPrice * input.quantity);
    return { sale, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId,
      businessUnitId: "spa",
      referenceType: "spa_retail_sale",
      referenceId: sale.id,
      amount,
      method: "CARD",
      transactionDesc: `Spa Retail Sale ${sale.id}`,
    });
    // Inventory is already decremented and the sale row already created
    // above, same as CASH — only the payment itself is pending until the
    // gateway confirms it (mirrors gymRetailSaleService.sellRetailProduct's
    // equivalent choice).
    return { ...sale, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  await recordGenericPayment(tenantId, {
    propertyId,
    businessUnitId: "spa",
    amount,
    method: "CASH",
    referenceType: "spa_retail_sale",
    referenceId: sale.id,
  });

  return sale;
}
