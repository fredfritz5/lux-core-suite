-- Razzo Pay integration (2026-09-15) — additive Payment fields for
-- routing MPESA/CARD payments through Razzo Pay instead of calling
-- Safaricom Daraja directly. All nullable/unbackfilled: every existing
-- Payment row (including the M-Pesa-specific checkoutRequestId/
-- merchantRequestId/mpesaReceiptNumber fields already on this table)
-- stays exactly as it is.
ALTER TABLE "payments" ADD COLUMN "gatewayPaymentId" TEXT;
ALTER TABLE "payments" ADD COLUMN "gatewayReference" TEXT;
ALTER TABLE "payments" ADD COLUMN "gatewayRail" TEXT;
ALTER TABLE "payments" ADD COLUMN "gatewayTxnReference" TEXT;
ALTER TABLE "payments" ADD COLUMN "checkoutUrl" TEXT;

CREATE UNIQUE INDEX "payments_gatewayPaymentId_key" ON "payments"("gatewayPaymentId");
