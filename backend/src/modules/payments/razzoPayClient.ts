import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { assertIntegrationEnabled } from "../../config/integrations.js";

const BASE_URL = env.razzoPay.baseUrl;

// Razzo Pay rotates AND blacklists the refresh token on every use (a
// static .env value stops working after the very first refresh — see
// the RazzoPayCredential schema comment). The row's own refreshToken
// column is always the current one; env.razzoPay.refreshToken only
// seeds the row the first time this ever runs.
async function getCredentialRow() {
  assertIntegrationEnabled("razzoPay");
  const existing = await prisma.razzoPayCredential.findFirst();
  if (existing) return existing;
  return prisma.razzoPayCredential.create({ data: { refreshToken: env.razzoPay.refreshToken } });
}

// P2-02 safety closure — typed failures so a caller can tell "the request definitely never reached the provider's
// ledger" from "we do not know". The message formats are unchanged (existing logs and tests still match).
export class RazzoPayPreflightError extends Error {} // failed BEFORE the operation request was sent (e.g. token refresh)
export class RazzoPayHttpError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

// Was a failed provider call certainly NOT executed? Only these are certain: the integration is disabled (nothing is
// built or sent), a failure before the request (token), or an explicit 4xx rejection. A timeout, dropped connection,
// 5xx or unparsable reply may have happened on the provider's side and is UNCERTAIN — never retried blindly.
export function providerFailureIsCertain(error: unknown): boolean {
  if (error instanceof RazzoPayPreflightError) return true;
  if (error instanceof RazzoPayHttpError) return error.status >= 400 && error.status < 500;
  return error instanceof Error && (error as { code?: unknown }).code === "INTEGRATION_DISABLED";
}

interface RefreshResponse {
  success: boolean;
  message: string;
  data: { access: string; refresh: string } | null;
  errors: unknown;
}

async function refreshTokens(refreshToken: string): Promise<{ access: string; refresh: string }> {
  assertIntegrationEnabled("razzoPay");
  const response = await fetch(`${BASE_URL}/api/v1/auth/token/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: refreshToken }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await response.json()) as RefreshResponse;
  if (!response.ok || !data.success || !data.data) {
    throw new RazzoPayPreflightError(`Razzo Pay token refresh failed: ${response.status} ${JSON.stringify(data)}`);
  }
  return data.data;
}

// Single-flight guard — without it, two payment requests racing past an
// expired access token at the same moment would both try to refresh
// with the same (about-to-be-blacklisted-on-first-use) refresh token;
// the second call would fail outright. Only covers this one process
// (fine for the current single-instance deployment; a multi-instance
// deployment would need a DB-level lock instead — not needed yet).
let inFlightRefresh: Promise<string> | null = null;

async function getAccessToken(): Promise<string> {
  const row = await getCredentialRow();
  if (row.accessToken && row.accessTokenExpiresAt && row.accessTokenExpiresAt.getTime() > Date.now()) {
    return row.accessToken;
  }

  if (!inFlightRefresh) {
    inFlightRefresh = (async () => {
      const { access, refresh } = await refreshTokens(row.refreshToken);
      // Razzo Pay's access tokens last 1 hour (see the JWT's own exp/iat
      // delta) — refresh a minute early, same margin mpesaClient.ts uses.
      const accessTokenExpiresAt = new Date(Date.now() + (3600 - 60) * 1000);
      await prisma.razzoPayCredential.update({
        where: { id: row.id },
        data: { accessToken: access, accessTokenExpiresAt, refreshToken: refresh },
      });
      return access;
    })().finally(() => {
      inFlightRefresh = null;
    });
  }

  return inFlightRefresh;
}

interface RazzoPayEnvelope<T> {
  success: boolean;
  message: string;
  data: T | null;
  errors: unknown;
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  assertIntegrationEnabled("razzoPay");
  let token: string;
  try {
    token = await getAccessToken();
  } catch (error) {
    // Nothing has been sent for this operation yet, whatever went wrong getting a token (network, credentials, ...).
    if (error instanceof RazzoPayPreflightError || (error as { code?: unknown })?.code === "INTEGRATION_DISABLED") throw error;
    throw new RazzoPayPreflightError(`Razzo Pay token unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json()) as RazzoPayEnvelope<T>;
  if (!response.ok || !body.success || body.data === null) {
    throw new RazzoPayHttpError(`Razzo Pay request failed (${path}): ${response.status} ${JSON.stringify(body)}`, response.status);
  }
  return body.data;
}

// Our own PaymentMethod enum stays MPESA/CASH/CARD (see Payment's
// schema comment) — Razzo Pay's own enum is CARD/BANK_TRANSFER/
// MOBILE_MONEY/WALLET/USSD. Translated at this one boundary so nothing
// upstream of this file needs to know Razzo Pay's vocabulary.
export type RazzoPayMethod = "CARD" | "MOBILE_MONEY";

export function toRazzoPayMethod(method: "MPESA" | "CARD"): RazzoPayMethod {
  return method === "MPESA" ? "MOBILE_MONEY" : "CARD";
}

export type RazzoPayStatus = "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "CANCELLED";

export interface RazzoPayPayment {
  id: string;
  reference: string;
  status: RazzoPayStatus;
  payment_method: RazzoPayMethod;
  provider: string;
  provider_reference: string;
  checkout_url: string;
  mpesa_checkout_request_id: string;
  mpesa_receipt_number: string;
  mpesa_customer_message: string;
  pesapal_order_tracking_id: string;
  amount: string;
  currency: string;
  metadata: Record<string, unknown>;
}

export interface CreatePaymentInput {
  amount: number;
  currency?: string;
  method: "MPESA" | "CARD";
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  description?: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

// customer_phone is required by Razzo Pay's own API for MOBILE_MONEY
// (there's no STK push without a phone to push to) but meaningless for
// CARD (a hosted Pesapal page collects it there instead).
export async function createRazzoPayPayment(input: CreatePaymentInput): Promise<RazzoPayPayment> {
  assertIntegrationEnabled("razzoPay");
  return request<RazzoPayPayment>("/api/v1/payments/", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amount.toFixed(2),
      currency: input.currency ?? "KES",
      payment_method: toRazzoPayMethod(input.method),
      customer_name: input.customerName,
      customer_email: input.customerEmail,
      customer_phone: input.customerPhone,
      description: input.description,
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata,
    }),
  });
}

export async function getRazzoPayPayment(gatewayPaymentId: string): Promise<RazzoPayPayment> {
  return request<RazzoPayPayment>(`/api/v1/payments/${gatewayPaymentId}/`, { method: "GET" });
}

export async function verifyRazzoPayPayment(gatewayPaymentId: string): Promise<RazzoPayPayment> {
  return request<RazzoPayPayment>(`/api/v1/payments/${gatewayPaymentId}/verify/`, { method: "POST", body: JSON.stringify({}) });
}

export interface RazzoPayRefund {
  id: string;
  payment: string;
  reference: string;
  amount: string;
  status: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED";
}

export async function refundRazzoPayPayment(gatewayPaymentId: string, input: { amount?: number; reason?: string }): Promise<RazzoPayRefund> {
  return request<RazzoPayRefund>(`/api/v1/payments/${gatewayPaymentId}/refund/`, {
    method: "POST",
    body: JSON.stringify({ amount: input.amount?.toFixed(2), reason: input.reason }),
  });
}

// Maps Razzo Pay's richer status vocabulary onto our own PaymentStatus
// enum (PENDING/COMPLETED/FAILED/REFUNDED) — see Payment's schema
// comment for why every revenue query in this codebase already filters
// on exactly those four values and shouldn't need to learn new ones.
export function toLocalPaymentStatus(status: RazzoPayStatus): "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED" {
  switch (status) {
    case "SUCCESS":
      return "COMPLETED";
    case "FAILED":
    case "CANCELLED":
      return "FAILED";
    case "REFUNDED":
    case "PARTIALLY_REFUNDED":
      return "REFUNDED";
    case "PENDING":
    case "PROCESSING":
    default:
      return "PENDING";
  }
}
