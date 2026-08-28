import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import {
  initiateMpesaPayment,
  recordCashPayment,
  handleMpesaCallback,
  listPaymentsForMasterPos,
  getPaymentTotalsByBusinessUnit,
} from "./paymentService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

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
