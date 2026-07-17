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

export async function initiateMpesaPayment(input: InitiateMpesaPaymentInput) {
  const payment = await withTenant(input.tenantId, (tx) =>
    tx.payment.create({
      data: {
        tenantId: input.tenantId,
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
    const payment = await tx.payment.create({
      data: { tenantId, reservationId, amount, method: "CASH", status: "COMPLETED" },
    });

    const reservation = await tx.reservation.findUnique({
      where: { id: reservationId },
      include: { guest: true },
    });

    await publishEvent(tx, tenantId, "payment.completed", {
      paymentId: payment.id,
      reservationId,
      amount: amount.toString(),
      method: "CASH",
      guestName: reservation?.guest.name ?? "Guest",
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

      const reservation = await tx.reservation.findUnique({
        where: { id: payment.reservationId },
        include: { guest: true },
      });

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
