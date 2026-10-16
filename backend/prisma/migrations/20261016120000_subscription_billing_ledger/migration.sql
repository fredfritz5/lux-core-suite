CREATE TYPE "SubscriptionInvoiceStatus" AS ENUM ('OPEN', 'PAYMENT_PENDING', 'PAID', 'PAST_DUE', 'VOID');
CREATE TYPE "SubscriptionPaymentAttemptStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

CREATE TABLE "subscription_invoices" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "planName" TEXT NOT NULL,
  "billingInterval" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "subtotal" DECIMAL(12,2) NOT NULL,
  "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "status" "SubscriptionInvoiceStatus" NOT NULL DEFAULT 'OPEN',
  "dueAt" TIMESTAMP(3) NOT NULL,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "subscription_invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "subscription_payment_attempts" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerReference" TEXT,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "status" "SubscriptionPaymentAttemptStatus" NOT NULL DEFAULT 'PENDING',
  "checkoutUrl" TEXT,
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "subscription_payment_attempts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "subscription_webhook_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "outcome" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  CONSTRAINT "subscription_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "subscription_invoices_subscriptionId_periodStart_periodEnd_key" ON "subscription_invoices"("subscriptionId", "periodStart", "periodEnd");
CREATE INDEX "subscription_invoices_tenantId_status_idx" ON "subscription_invoices"("tenantId", "status");
CREATE UNIQUE INDEX "subscription_payment_attempts_providerReference_key" ON "subscription_payment_attempts"("providerReference");
CREATE INDEX "subscription_payment_attempts_tenantId_invoiceId_idx" ON "subscription_payment_attempts"("tenantId", "invoiceId");
CREATE UNIQUE INDEX "subscription_webhook_events_provider_providerEventId_key" ON "subscription_webhook_events"("provider", "providerEventId");
CREATE INDEX "subscription_webhook_events_tenantId_receivedAt_idx" ON "subscription_webhook_events"("tenantId", "receivedAt");

ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_payment_attempts" ADD CONSTRAINT "subscription_payment_attempts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_payment_attempts" ADD CONSTRAINT "subscription_payment_attempts_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_webhook_events" ADD CONSTRAINT "subscription_webhook_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "subscription_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscription_invoices" USING ("tenantId" = current_setting('app.current_tenant_id', true));
ALTER TABLE "subscription_payment_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_payment_attempts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscription_payment_attempts" USING ("tenantId" = current_setting('app.current_tenant_id', true));
ALTER TABLE "subscription_webhook_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_webhook_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscription_webhook_events" USING ("tenantId" = current_setting('app.current_tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "subscription_invoices" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "subscription_payment_attempts" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "subscription_webhook_events" TO app_user;
