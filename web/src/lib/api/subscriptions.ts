import { api } from "./client";

export type SubscriptionStatus = "TRIAL" | "PENDING" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED" | "EXPIRED";

export interface SubscriptionPlan {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: string;
  priceAmount: string | null;
  currency: string;
  billingInterval: string;
  maxBusinessUnits: number | null;
  maxProperties: number | null;
  displayOrder: number;
  isPubliclyOffered: boolean;
}

export interface SubscriptionEntitlement {
  id: string;
  businessUnitId: string;
  grantedAt: string;
  revokedAt: string | null;
}

export interface Subscription {
  id: string;
  tenantId: string;
  planId: string;
  status: SubscriptionStatus;
  startedAt: string;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  cancelledAt: string | null;
  plan: SubscriptionPlan;
  entitlements: SubscriptionEntitlement[];
}

export function listSubscriptionPlans() {
  return api.get<SubscriptionPlan[]>("/subscription-plans");
}

export function getMySubscription() {
  return api.get<Subscription | null>("/subscriptions/me");
}

export interface PlanChangeResult {
  subscription: { id: string; planId: string; status: SubscriptionStatus };
  additionalRoom: number | null;
}

export function changeMySubscriptionPlan(planId: string) {
  return api.patch<PlanChangeResult>("/subscriptions/me/plan", { planId });
}

export function grantMyEntitlement(businessUnitId: string) {
  return api.post<{ granted: true }>(`/subscriptions/me/entitlements/${businessUnitId}`);
}

export type SubscriptionInvoiceStatus = "OPEN" | "PAYMENT_PENDING" | "PAID" | "PAST_DUE" | "VOID";
export type SubscriptionPaymentAttemptStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "CANCELLED";

export interface SubscriptionPaymentAttempt {
  id: string;
  provider: string;
  providerReference: string | null;
  amount: string;
  currency: string;
  status: SubscriptionPaymentAttemptStatus;
  checkoutUrl: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface SubscriptionInvoice {
  id: string;
  planName: string;
  billingInterval: string;
  periodStart: string;
  periodEnd: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  currency: string;
  status: SubscriptionInvoiceStatus;
  dueAt: string;
  paidAt: string | null;
  paymentAttempts: SubscriptionPaymentAttempt[];
}

export function listMySubscriptionInvoices() {
  return api.get<SubscriptionInvoice[]>("/subscriptions/me/invoices");
}

export function createMySubscriptionInvoice(planId?: string) {
  return api.post<SubscriptionInvoice>("/subscriptions/me/invoices", { planId });
}

export function startMySubscriptionCheckout(invoiceId: string, input: { method: "MPESA" | "CARD"; customerName?: string; customerEmail?: string; customerPhone?: string }) {
  return api.post<SubscriptionPaymentAttempt & { checkoutUrl: string | null }>(`/subscriptions/me/invoices/${invoiceId}/checkout`, input);
}
