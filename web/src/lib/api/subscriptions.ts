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
