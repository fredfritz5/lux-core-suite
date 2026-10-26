import { Router, type Request } from "express";
import { integrationsDisabled } from "../../config/integrations.js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import { handleRazzoPayPaymentUpdate } from "./paymentService.js";
import { getRazzoPayPayment } from "./razzoPayClient.js";
import { handleSubscriptionGatewayUpdate } from "../subscriptions/subscriptionBillingService.js";

const router = Router();

// Confirmed against a real live delivery (2026-09-15) — Razzo Pay's own
// API docs never document this (checked directly against their OpenAPI
// schema), so this was reverse-engineered from an actual webhook: sign
// `${x-razzo-timestamp}.${rawBody}` with HMAC-SHA256 using the
// webhook's own secret (the `whsec_...` value returned once, at
// creation, from POST /api/v1/webhooks/), compared against
// `x-razzo-signature`. Byte-exact match confirmed (the reconstructed
// compact JSON's length equalled the delivery's own Content-Length).
// A 5-minute timestamp tolerance guards against a replayed old,
// otherwise-valid-looking delivery.
const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

class InvalidWebhookSignatureError extends Error {}

function verifySignature(req: Request): void {
  const signature = req.get("x-razzo-signature");
  const timestamp = req.get("x-razzo-timestamp");
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!signature || !timestamp || !rawBody) {
    throw new InvalidWebhookSignatureError("Missing signature, timestamp, or body");
  }

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS) {
    throw new InvalidWebhookSignatureError("Timestamp outside tolerance");
  }

  const expected = createHmac("sha256", env.razzoPay.webhookSecret).update(`${timestamp}.${rawBody.toString()}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");
  const gotBuf = Buffer.from(signature, "hex");
  // timingSafeEqual throws if lengths differ rather than returning
  // false — both are fixed-length SHA-256 hex digests normally, but a
  // malformed/forged header could be any length.
  if (expectedBuf.length !== gotBuf.length || !timingSafeEqual(expectedBuf, gotBuf)) {
    throw new InvalidWebhookSignatureError("Signature mismatch");
  }
}

// Deliberately no requireAuth — Razzo Pay calls this URL directly and
// has no way to send our JWT. Trust is the signature check above, not
// a session; additionally, handleRazzoPayPaymentUpdate never trusts
// this request's own body for amount/status regardless — it always
// re-fetches the payment from Razzo Pay's API using our own
// credentials first, so even a somehow-forged delivery couldn't inject
// a fake amount/status, only trigger a real re-check.
router.post("/payments/razzo-pay/webhook", async (req, res) => {
  // With integrations disabled the webhook secret is blank, and an HMAC keyed with an empty string can be
  // computed by anyone. Refuse before any signature logic so a blank secret can never authenticate a delivery.
  if (integrationsDisabled()) {
    res.status(503).json({ received: false, error: "Payments are turned off in this environment.", code: "INTEGRATION_DISABLED" });
    return;
  }
  try {
    verifySignature(req);
  } catch (error) {
    console.error("[razzo-pay webhook] signature verification failed", error);
    res.status(401).json({ received: false, error: "Invalid signature" });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const data = body.data as Record<string, unknown> | undefined;
  const gatewayPaymentId = data?.id as string | undefined;

  if (!gatewayPaymentId) {
    console.error("[razzo-pay webhook] could not find data.id in the delivered body", JSON.stringify(body));
    res.status(200).json({ received: true });
    return;
  }

  try {
    const gatewayPayment = await getRazzoPayPayment(gatewayPaymentId);
    const handledAsSubscription = await handleSubscriptionGatewayUpdate(gatewayPaymentId, gatewayPayment);
    if (!handledAsSubscription) await handleRazzoPayPaymentUpdate(gatewayPaymentId);
  } catch (error) {
    // Always 200 once the signature's verified — Razzo Pay's own retry
    // policy shouldn't hammer us over an error on our side. (The legacy
    // Daraja callback route that shared this reasoning was retired by the
    // PAY-01 hotfix — this signed webhook is the only gateway completion
    // path.)
    console.error("[razzo-pay webhook] error processing update", error);
  }

  res.status(200).json({ received: true });
});

export default router;
