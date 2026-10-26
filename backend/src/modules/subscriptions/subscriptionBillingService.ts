import { createHash } from "node:crypto";
import { assertIntegrationEnabled } from "../../config/integrations.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createRazzoPayPayment, getRazzoPayPayment, type RazzoPayPayment } from "../payments/razzoPayClient.js";

export class SubscriptionBillingError extends Error {}

function periodEnd(start: Date, interval: string): Date {
  const end = new Date(start);
  if (interval === "YEARLY") end.setUTCFullYear(end.getUTCFullYear() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  return end;
}

export async function listSubscriptionInvoices(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.subscriptionInvoice.findMany({
    where: { tenantId },
    include: { paymentAttempts: { orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" },
  }));
}

export async function createCurrentSubscriptionInvoice(tenantId: string, requestedPlanId?: string) {
  return withTenant(tenantId, async (tx) => {
    const subscription = await tx.subscription.findUnique({ where: { tenantId }, include: { plan: true, entitlements: true } });
    if (!subscription) throw new SubscriptionBillingError("Subscription not found");
    const plan = requestedPlanId
      ? await tx.subscriptionPlan.findFirst({ where: { id: requestedPlanId, status: "ACTIVE", isPubliclyOffered: true } })
      : subscription.plan;
    if (!plan) throw new SubscriptionBillingError("Subscription plan not found");
    if (plan.priceAmount === null) throw new SubscriptionBillingError("This plan requires a custom quote");
    const entitlementCount = subscription.entitlements.filter((item) => item.revokedAt === null).length;
    if (plan.maxBusinessUnits !== null && entitlementCount > plan.maxBusinessUnits) throw new SubscriptionBillingError("This plan cannot hold the organization's current Business Units");

    const existing = await tx.subscriptionInvoice.findFirst({
      where: { tenantId, subscriptionId: subscription.id, planId: plan.id, status: { in: ["OPEN", "PAYMENT_PENDING"] } },
      orderBy: { createdAt: "desc" },
    });
    if (existing) return existing;

    const start = subscription.currentPeriodEnd && subscription.currentPeriodEnd > new Date()
      ? subscription.currentPeriodEnd
      : new Date();
    const end = periodEnd(start, plan.billingInterval);
    return tx.subscriptionInvoice.create({
      data: {
        tenantId,
        subscriptionId: subscription.id,
        planId: plan.id,
        planName: plan.name,
        billingInterval: plan.billingInterval,
        periodStart: start,
        periodEnd: end,
        subtotal: plan.priceAmount,
        totalAmount: plan.priceAmount,
        currency: plan.currency,
        dueAt: start,
      },
    });
  });
}

export async function startSubscriptionCheckout(
  tenantId: string,
  invoiceId: string,
  input: { method: "MPESA" | "CARD"; customerName?: string; customerEmail?: string; customerPhone?: string },
) {
  // Refuse BEFORE anything is written: with the gateway disabled, a payment attempt and a PAYMENT_PENDING invoice
  // would otherwise be created for a charge that can never be attempted.
  assertIntegrationEnabled("razzoPay");
  const attempt = await withTenant(tenantId, async (tx) => {
    const invoice = await tx.subscriptionInvoice.findFirst({ where: { id: invoiceId, tenantId } });
    if (!invoice) throw new SubscriptionBillingError("Invoice not found");
    if (invoice.status === "PAID" || invoice.status === "VOID") throw new SubscriptionBillingError("This invoice is not payable");
    const created = await tx.subscriptionPaymentAttempt.create({
      data: { tenantId, invoiceId, provider: "RAZZO_PAY", amount: invoice.totalAmount, currency: invoice.currency },
    });
    await tx.subscriptionInvoice.update({ where: { id: invoice.id }, data: { status: "PAYMENT_PENDING" } });
    return { ...created, invoice };
  });

  try {
    const gateway = await createRazzoPayPayment({
      amount: Number(attempt.amount),
      currency: attempt.currency,
      method: input.method,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerPhone: input.customerPhone,
      description: `Hospitality Core subscription: ${attempt.invoice.planName}`,
      idempotencyKey: attempt.id,
      metadata: { tenantId, subscriptionPaymentAttemptId: attempt.id, subscriptionInvoiceId: invoiceId },
    });
    return withTenant(tenantId, async (tx) => {
      const updated = await tx.subscriptionPaymentAttempt.update({
        where: { id: attempt.id },
        data: { providerReference: gateway.id, checkoutUrl: gateway.checkout_url || null },
      });
      return { ...updated, checkoutUrl: gateway.checkout_url || null };
    });
  } catch (error) {
    await withTenant(tenantId, async (tx) => {
      await tx.subscriptionPaymentAttempt.update({ where: { id: attempt.id }, data: { status: "FAILED", failureReason: error instanceof Error ? error.message : "Gateway request failed" } });
      await tx.subscriptionInvoice.update({ where: { id: invoiceId }, data: { status: "OPEN" } });
    });
    throw error;
  }
}

export async function handleSubscriptionGatewayUpdate(gatewayPaymentId: string, gatewayPayment?: RazzoPayPayment): Promise<boolean> {
  const payment = gatewayPayment ?? await getRazzoPayPayment(gatewayPaymentId);
  const tenantId = String(payment.metadata?.tenantId ?? "");
  const attemptId = String(payment.metadata?.subscriptionPaymentAttemptId ?? "");
  if (!tenantId || !attemptId) return false;

  await withTenant(tenantId, async (tx) => {
    const attempt = await tx.subscriptionPaymentAttempt.findFirst({ where: { id: attemptId, tenantId }, include: { invoice: true } });
    if (!attempt) throw new SubscriptionBillingError("Subscription payment attempt not found");
    if (attempt.providerReference && attempt.providerReference !== payment.id) throw new SubscriptionBillingError("Gateway reference mismatch");
    if (Number(attempt.amount) !== Number(payment.amount) || attempt.currency !== payment.currency) throw new SubscriptionBillingError("Gateway amount or currency mismatch");

    const eventId = `${payment.id}:${payment.status}`;
    const payloadHash = createHash("sha256").update(JSON.stringify(payment)).digest("hex");
    const duplicate = await tx.subscriptionWebhookEvent.findUnique({ where: { provider_providerEventId: { provider: "RAZZO_PAY", providerEventId: eventId } } });
    if (duplicate) return;
    await tx.subscriptionWebhookEvent.create({ data: { tenantId, provider: "RAZZO_PAY", providerEventId: eventId, payloadHash, payload: payment as object } });

    if (payment.status === "SUCCESS") {
      if (attempt.status !== "SUCCEEDED") {
        const now = new Date();
        await tx.subscriptionPaymentAttempt.update({ where: { id: attempt.id }, data: { status: "SUCCEEDED", completedAt: now } });
        await tx.subscriptionInvoice.update({ where: { id: attempt.invoiceId }, data: { status: "PAID", paidAt: now } });
        const subscription = await tx.subscription.update({ where: { id: attempt.invoice.subscriptionId }, data: { planId: attempt.invoice.planId, status: "ACTIVE", currentPeriodEnd: attempt.invoice.periodEnd } });
        await tx.subscriptionEvent.create({ data: { tenantId, subscriptionId: subscription.id, type: "invoice_paid", toStatus: "ACTIVE", note: `Invoice ${attempt.invoiceId} paid through Razzo Pay` } });
      }
    } else if (["FAILED", "CANCELLED"].includes(payment.status)) {
      const terminalStatus = payment.status === "CANCELLED" ? "CANCELLED" : "FAILED";
      await tx.subscriptionPaymentAttempt.update({ where: { id: attempt.id }, data: { status: terminalStatus, failureReason: `Razzo Pay status: ${payment.status}`, completedAt: new Date() } });
      await tx.subscriptionInvoice.update({ where: { id: attempt.invoiceId }, data: { status: "OPEN" } });
    }
    await tx.subscriptionWebhookEvent.update({ where: { provider_providerEventId: { provider: "RAZZO_PAY", providerEventId: eventId } }, data: { outcome: payment.status, processedAt: new Date() } });
  });
  return true;
}
