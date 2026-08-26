import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { initiateStkPush } from "./mpesaClient.js";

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

      // MPESA payments are currently always reservation-based (see
      // initiateMpesaPayment above), but guard anyway rather than assume —
      // reservationId is nullable on Payment now.
      const reservation = payment.reservationId
        ? await tx.reservation.findUnique({ where: { id: payment.reservationId }, include: { guest: true } })
        : null;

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
