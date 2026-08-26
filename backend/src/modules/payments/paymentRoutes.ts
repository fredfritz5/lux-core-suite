import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { initiateMpesaPayment, recordCashPayment, handleMpesaCallback } from "./paymentService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { toSafeGuest } from "../guests/guestService.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

const router = Router();

router.get(
  "/payments",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    // Phase D3 — propertyId now lives directly on Payment (every
    // payment has one), so this filters on the payment's own column
    // rather than through the reservation relation. That relation is
    // now optional too (a Bar order payment has no reservation at all),
    // so it's included only when present rather than assumed.
    //
    // Fixed alongside the D3 workforce/POS pass: this route was reading
    // only the raw ?propertyId= query string and never ran
    // attachPropertyContext, so it ignored the x-property-id header
    // every other list route in the app honors — a Front Desk/Accounting
    // user with a branch selected in the switcher was silently seeing
    // every branch's payments, not just their own. req.propertyContext
    // already resolves query/body/header in the right precedence order.
    const propertyId = req.propertyContext?.propertyId;
    const payments = await withTenant(tenantId, (tx) =>
      tx.payment.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: { reservation: { include: { guest: true, room: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(
      payments.map((p) => ({
        ...p,
        reservation: p.reservation ? { ...p.reservation, guest: toSafeGuest(p.reservation.guest) } : null,
      })),
    );
  }),
);

const mpesaPaymentSchema = z.object({
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX"),
  amount: z.coerce.number().positive(),
});

router.post(
  "/reservations/:id/pay/mpesa",
  requireAuth,
  requirePermission("payments"),
  asyncHandler(async (req, res) => {
    const parsed = mpesaPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const payment = await initiateMpesaPayment({
      tenantId: req.auth!.tenantId,
      reservationId: req.params.id,
      phoneNumber: parsed.data.phoneNumber,
      amount: parsed.data.amount,
      callbackBaseUrl: env.mpesa.callbackBaseUrl,
    });

    // 202: the push has been sent to the guest's phone, but the payment is
    // still PENDING — we don't know the real outcome until the callback.
    res.status(202).json(payment);
  }),
);

const cashPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
});

router.post(
  "/reservations/:id/pay/cash",
  requireAuth,
  requirePermission("payments"),
  asyncHandler(async (req, res) => {
    const parsed = cashPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const payment = await recordCashPayment(req.auth!.tenantId, req.params.id, parsed.data.amount);
    res.status(201).json(payment);
  }),
);

const stkCallbackSchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      MerchantRequestID: z.string(),
      CheckoutRequestID: z.string(),
      ResultCode: z.number(),
      ResultDesc: z.string(),
      CallbackMetadata: z
        .object({
          Item: z.array(
            z.object({ Name: z.string(), Value: z.union([z.string(), z.number()]).optional() }),
          ),
        })
        .optional(),
    }),
  }),
});

function extractMetadataValue(
  items: { Name: string; Value?: string | number }[] | undefined,
  name: string,
): string | undefined {
  const item = items?.find((i) => i.Name === name);
  return item?.Value !== undefined ? String(item.Value) : undefined;
}

// No requireAuth here — Safaricom calls this URL directly and has no way to
// send our JWT. Trust is established differently: see handleMpesaCallback's
// checkoutRequestId cross-check.
router.post(
  "/payments/mpesa/callback/:tenantId/:paymentId",
  asyncHandler(async (req, res) => {
    const parsed = stkCallbackSchema.safeParse(req.body);

    if (parsed.success) {
      const { stkCallback } = parsed.data.Body;
      try {
        await handleMpesaCallback({
          tenantId: req.params.tenantId,
          paymentId: req.params.paymentId,
          checkoutRequestId: stkCallback.CheckoutRequestID,
          resultCode: stkCallback.ResultCode,
          resultDesc: stkCallback.ResultDesc,
          mpesaReceiptNumber: extractMetadataValue(
            stkCallback.CallbackMetadata?.Item,
            "MpesaReceiptNumber",
          ),
        });
      } catch (error) {
        console.error("[payments] error processing M-Pesa callback", error);
      }
    } else {
      console.error("[payments] malformed M-Pesa callback body", parsed.error);
    }

    // Safaricom expects exactly this acknowledgment shape, regardless of
    // what we did internally — otherwise it may retry delivery repeatedly.
    res.json({ ResultCode: 0, ResultDesc: "Accepted" });
  }),
);

export default router;
