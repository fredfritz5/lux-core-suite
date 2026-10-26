import { env } from "../../config/env.js";
import { assertIntegrationEnabled } from "../../config/integrations.js";

const BASE_URL =
  env.mpesa.environment === "production"
    ? "https://api.safaricom.co.ke"
    : "https://sandbox.safaricom.co.ke";

interface CachedToken {
  token: string;
  expiresAt: number;
}

let cachedToken: CachedToken | null = null;

interface OAuthResponse {
  access_token: string;
  expires_in: string;
}

async function getAccessToken(): Promise<string> {
  assertIntegrationEnabled("mpesa");
  if (cachedToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken.token;
  }

  const credentials = Buffer.from(`${env.mpesa.consumerKey}:${env.mpesa.consumerSecret}`).toString(
    "base64",
  );

  const response = await fetch(`${BASE_URL}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` },
    // Without this, a slow/unresponsive Safaricom endpoint hangs the
    // request forever — no error, no resolution — which is indistinguishable
    // from the app being broken from the guest's side (an STK push button
    // that spins endlessly with no feedback either way).
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`M-Pesa OAuth failed: ${response.status} ${await response.text()}`);
  }

  const data = (await response.json()) as OAuthResponse;

  cachedToken = {
    token: data.access_token,
    // Refresh a minute before actual expiry, not right at the edge.
    expiresAt: Date.now() + (Number(data.expires_in) - 60) * 1000,
  };

  return cachedToken.token;
}

function buildTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    now.getFullYear().toString() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    pad(now.getSeconds())
  );
}

export interface StkPushInput {
  phoneNumber: string;
  amount: number;
  accountReference: string;
  transactionDesc: string;
  callbackUrl: string;
}

export interface StkPushResult {
  merchantRequestId: string;
  checkoutRequestId: string;
}

interface StkPushResponse {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage: string;
}

export async function initiateStkPush(input: StkPushInput): Promise<StkPushResult> {
  assertIntegrationEnabled("mpesa");
  const token = await getAccessToken();
  const timestamp = buildTimestamp();
  const password = Buffer.from(`${env.mpesa.shortcode}${env.mpesa.passkey}${timestamp}`).toString(
    "base64",
  );

  const response = await fetch(`${BASE_URL}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      BusinessShortCode: env.mpesa.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: Math.round(input.amount),
      PartyA: input.phoneNumber,
      PartyB: env.mpesa.shortcode,
      PhoneNumber: input.phoneNumber,
      CallBackURL: input.callbackUrl,
      AccountReference: input.accountReference,
      TransactionDesc: input.transactionDesc,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await response.json()) as StkPushResponse;

  if (!response.ok || data.ResponseCode !== "0") {
    throw new Error(`M-Pesa STK push failed: ${JSON.stringify(data)}`);
  }

  return {
    merchantRequestId: data.MerchantRequestID,
    checkoutRequestId: data.CheckoutRequestID,
  };
}
