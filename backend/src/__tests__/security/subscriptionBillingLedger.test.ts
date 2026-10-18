import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import {
  SubscriptionBillingError,
  createCurrentSubscriptionInvoice,
  handleSubscriptionGatewayUpdate,
  listSubscriptionInvoices,
} from "../../modules/subscriptions/subscriptionBillingService.js";
import type { RazzoPayPayment } from "../../modules/payments/razzoPayClient.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "./testTenant.js";

function gatewayPayment(input: {
  id: string;
  tenantId: string;
  attemptId: string;
  invoiceId: string;
  amount?: string;
  status?: RazzoPayPayment["status"];
}): RazzoPayPayment {
  return {
    id: input.id,
    reference: input.id,
    status: input.status ?? "SUCCESS",
    payment_method: "CARD",
    provider: "PESAPAL",
    provider_reference: input.id,
    checkout_url: "",
    mpesa_checkout_request_id: "",
    mpesa_receipt_number: "",
    mpesa_customer_message: "",
    pesapal_order_tracking_id: input.id,
    amount: input.amount ?? "12500.00",
    currency: "KES",
    metadata: {
      tenantId: input.tenantId,
      subscriptionPaymentAttemptId: input.attemptId,
      subscriptionInvoiceId: input.invoiceId,
    },
  };
}

describe("subscription billing ledger", { timeout: 30_000 }, () => {
  let tenantA: TestTenant;
  let tenantB: TestTenant;
  let planId: string;
  let planAmount: string;
  let invoiceId: string;
  let attemptId: string;

  beforeAll(async () => {
    tenantA = await createTestTenant(1);
    tenantB = await createTestTenant(1);
    // Plans are platform configuration. The application database role has
    // SELECT only by design, so use the plan seeded by the committed
    // migration instead of granting tests authority production code lacks.
    const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { key: "starter" } });
    planId = plan.id;
    planAmount = plan.priceAmount!.toString();
    await withTenant(tenantA.tenantId, async (tx) => {
      await tx.subscription.create({ data: { tenantId: tenantA.tenantId, planId, status: "TRIAL" } });
    });
  });

  afterAll(async () => {
    await destroyTestTenant(tenantA.tenantId);
    await destroyTestTenant(tenantB.tenantId);
  });

  it("creates one durable invoice and returns the same open invoice on retry", async () => {
    const first = await createCurrentSubscriptionInvoice(tenantA.tenantId);
    const retry = await createCurrentSubscriptionInvoice(tenantA.tenantId);
    invoiceId = first.id;
    expect(retry.id).toBe(first.id);
    expect(first.status).toBe("OPEN");
    expect(first.totalAmount.toString()).toBe(planAmount);
  });

  it("keeps another tenant from reading the invoice through forced RLS", async () => {
    expect(await listSubscriptionInvoices(tenantB.tenantId)).toEqual([]);
  });

  it("rejects a gateway amount mismatch before changing subscription access", async () => {
    const attempt = await withTenant(tenantA.tenantId, (tx) =>
      tx.subscriptionPaymentAttempt.create({
        data: {
          tenantId: tenantA.tenantId,
          invoiceId,
          provider: "RAZZO_PAY",
          providerReference: "gateway-tampered",
          amount: planAmount,
          currency: "KES",
        },
      }),
    );
    await expect(
      handleSubscriptionGatewayUpdate(
        "gateway-tampered",
        gatewayPayment({ id: "gateway-tampered", tenantId: tenantA.tenantId, attemptId: attempt.id, invoiceId, amount: "1.00" }),
      ),
    ).rejects.toBeInstanceOf(SubscriptionBillingError);
    const unchanged = await withTenant(tenantA.tenantId, (tx) => tx.subscription.findUniqueOrThrow({ where: { tenantId: tenantA.tenantId } }));
    expect(unchanged.status).toBe("TRIAL");
  });

  it("settles once, activates the subscription, and treats a duplicate webhook as idempotent", async () => {
    const attempt = await withTenant(tenantA.tenantId, (tx) =>
      tx.subscriptionPaymentAttempt.create({
        data: {
          tenantId: tenantA.tenantId,
          invoiceId,
          provider: "RAZZO_PAY",
          providerReference: "gateway-success",
          amount: planAmount,
          currency: "KES",
        },
      }),
    );
    attemptId = attempt.id;
    const payload = gatewayPayment({ id: "gateway-success", tenantId: tenantA.tenantId, attemptId, invoiceId, amount: planAmount });
    expect(await handleSubscriptionGatewayUpdate(payload.id, payload)).toBe(true);
    expect(await handleSubscriptionGatewayUpdate(payload.id, payload)).toBe(true);

    const result = await withTenant(tenantA.tenantId, async (tx) => ({
      invoice: await tx.subscriptionInvoice.findUniqueOrThrow({ where: { id: invoiceId } }),
      attempt: await tx.subscriptionPaymentAttempt.findUniqueOrThrow({ where: { id: attemptId } }),
      subscription: await tx.subscription.findUniqueOrThrow({ where: { tenantId: tenantA.tenantId } }),
      webhookCount: await tx.subscriptionWebhookEvent.count({ where: { providerEventId: "gateway-success:SUCCESS" } }),
      paidEventCount: await tx.subscriptionEvent.count({ where: { type: "invoice_paid" } }),
    }));
    expect(result.invoice.status).toBe("PAID");
    expect(result.attempt.status).toBe("SUCCEEDED");
    expect(result.subscription.status).toBe("ACTIVE");
    expect(result.webhookCount).toBe(1);
    expect(result.paidEventCount).toBe(1);
  });
});
