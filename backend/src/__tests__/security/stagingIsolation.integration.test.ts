import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// P-Pilot-2 — a process configured as STAGING (integrations disabled, own cookie prefix, host-only cookies, own
// signing secret) must be unable to (a) reach payments, e-mail, media storage, the AI provider or external calendars,
// and (b) share a login with production. Real PostgreSQL (disposable test DB), real middleware, real error handler.
// The environment is set BEFORE any application module loads (vi.hoisted runs first), exactly as a staging process
// would see it. Anything that tries to leave the machine trips a spy and fails the test.

const hoisted = vi.hoisted(() => {
  const keys = ["INTEGRATIONS_MODE", "RAZZO_ENVIRONMENT", "SESSION_COOKIE_PREFIX", "SESSION_COOKIE_HOST_ONLY", "BACKGROUND_WORKERS_ENABLED", "JWT_SECRET", "SITE_DOMAIN",
    "MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY", "MPESA_ENVIRONMENT", "MPESA_CALLBACK_BASE_URL",
    "RAZZO_PAY_BASE_URL", "RAZZO_PAY_ENVIRONMENT", "RAZZO_PAY_REFRESH_TOKEN", "RAZZO_PAY_WEBHOOK_SECRET", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET",
    "EMAIL_PROVIDER", "LLM_PROVIDER", "GMAIL_USER", "GMAIL_APP_PASSWORD", "GEMINI_API_KEY"];
  const original: Record<string, string | undefined> = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const stagingSecret = "Zr7pQ2vLm9XcT4wHb8NdKs1JfGe6YaUo-3RiVxPq5MtB";
  process.env.INTEGRATIONS_MODE = "disabled";
  process.env.RAZZO_ENVIRONMENT = "staging";
  process.env.SESSION_COOKIE_PREFIX = "stg_";
  process.env.SESSION_COOKIE_HOST_ONLY = "true";
  process.env.BACKGROUND_WORKERS_ENABLED = "false";
  process.env.JWT_SECRET = stagingSecret;
  process.env.SITE_DOMAIN = "staging.example.test";
  // Deliberately leave every payment / media / e-mail / AI variable UNSET. If they were still required, the app
  // modules below could not even be imported.
  for (const k of ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY", "MPESA_ENVIRONMENT", "MPESA_CALLBACK_BASE_URL",
    "RAZZO_PAY_BASE_URL", "RAZZO_PAY_ENVIRONMENT", "RAZZO_PAY_REFRESH_TOKEN", "RAZZO_PAY_WEBHOOK_SECRET", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET",
    "EMAIL_PROVIDER", "LLM_PROVIDER", "GMAIL_USER", "GMAIL_APP_PASSWORD", "GEMINI_API_KEY"]) delete process.env[k];
  process.env.DOTENV_CONFIG_PATH = "__no_such_env_file__"; // keep a developer .env from re-filling what staging omits
  return { original, stagingSecret, keys };
});

const spies = vi.hoisted(() => ({
  createTransport: vi.fn(() => { throw new Error("nodemailer transport created while integrations are disabled"); }),
  upload_stream: vi.fn(() => { throw new Error("cloudinary upload attempted while integrations are disabled"); }),
  destroy: vi.fn(async () => { throw new Error("cloudinary delete attempted while integrations are disabled"); }),
  fromURL: vi.fn(async () => { throw new Error("external calendar fetched while integrations are disabled"); }),
}));
vi.mock("nodemailer", () => ({ default: { createTransport: spies.createTransport } }));
vi.mock("cloudinary", () => ({ v2: { config: vi.fn(), uploader: { upload_stream: spies.upload_stream, destroy: spies.destroy } } }));
vi.mock("node-ical", () => ({ default: { fromURL: spies.fromURL } }));

import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { withTenant } from "../../shared/db/tenantContext.js";
import { env } from "../../config/env.js";
import { IntegrationDisabledError } from "../../config/runtimeMode.js";
import authRoutes from "../../modules/auth/authRoutes.js";
import razzoPayWebhookRoutes from "../../modules/payments/razzoPayWebhookRoutes.js";
import { errorHandler } from "../../shared/http/errorHandler.js";
import { initiateGatewayPayment, initiateMpesaPayment } from "../../modules/payments/paymentService.js";
import { startSubscriptionCheckout } from "../../modules/subscriptions/subscriptionBillingService.js";
import { createRazzoPayPayment, getRazzoPayPayment, refundRazzoPayPayment } from "../../modules/payments/razzoPayClient.js";
import { initiateStkPush } from "../../modules/payments/mpesaClient.js";
import { sendEmail } from "../../shared/email/email.js";
import { deleteCloudinaryAsset, uploadBufferToCloudinary } from "../../modules/media/uploadStorage.js";
import { createMediaAsset, deleteMediaAsset } from "../../modules/media/mediaService.js";
import { getActiveLlmAdapter } from "../../modules/ai/llmAdapter.js";
import { startOtaSyncPoller, syncAllChannels } from "../../modules/channels/otaSyncPoller.js";
import { createTestTenant, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";
import { prisma } from "../../shared/db/prisma.js";

let server: Server;
let baseUrl = "";
const outbound: string[] = [];
let realFetch: typeof fetch;
let tenant: TestTenant;
let email = "";
let userId = "";

async function http(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("Cookie", init.cookie);
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}

describe("staging isolation (disabled integrations, own cookies, own signing secret)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    realFetch = globalThis.fetch;
    // Record any request that is not to our own in-process test server.
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith(baseUrl) || baseUrl === "") outbound.push(url);
      return realFetch(input, init);
    }) as typeof fetch;

    tenant = await createTestTenant(1);
    userId = await createTestUser(tenant.tenantId, "OWNER");
    email = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).email;

    const app = express();
    app.use(cookieParser());
    app.use(express.json({ verify: (req, _res, buf) => { (req as express.Request & { rawBody?: Buffer }).rawBody = buf; } }));
    app.use(authRoutes);
    app.use(razzoPayWebhookRoutes);
    app.get("/boom/email", () => { throw new IntegrationDisabledError("email"); });
    app.get("/boom/plain", () => { throw new Error("secret internal detail"); });
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (tenant) await destroyTestTenant(tenant.tenantId);
    for (const key of hoisted.keys) {
      if (hoisted.original[key] === undefined) delete process.env[key];
      else process.env[key] = hoisted.original[key];
    }
    delete process.env.DOTENV_CONFIG_PATH;
  }, 120_000);

  it("the process really is configured as staging", () => {
    expect(env.environmentName).toBe("staging");
    expect(env.integrationsMode).toBe("disabled");
    expect(env.backgroundWorkersEnabled).toBe(false);
    expect(env.sessionCookiePrefix).toBe("stg_");
    expect(env.mpesa.consumerKey).toBe("");
    expect(env.razzoPay.refreshToken).toBe("");
  });

  // ------------------------------------------------------------------------------ cookies and signing secret

  describe("authentication cookies and signing secret", () => {
    async function login() {
      const res = await http("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "password123" }) });
      expect(res.status).toBe(200);
      const cookies = res.headers.getSetCookie();
      return { cookies, token: cookies[0].split(";")[0].split("=").slice(1).join("=") };
    }

    it("login sets only the prefixed, host-only, HttpOnly cookie", async () => {
      const { cookies } = await login();
      expect(cookies).toHaveLength(1);
      expect(cookies[0].startsWith("stg_hc_session=")).toBe(true);
      expect(cookies.some((c) => c.startsWith("hc_session="))).toBe(false);
      expect(cookies[0]).toMatch(/HttpOnly/i);
      expect(cookies[0]).toMatch(/SameSite=Lax/i);
      expect(cookies[0]).not.toMatch(/Domain=/i); // host-only: never sent to a parent or sibling host
    });

    it("the staging cookie authenticates; the production-named cookie does not, even if its token is valid here", async () => {
      const { token } = await login();
      expect((await http("/auth/me", { cookie: `stg_hc_session=${token}` })).status).toBe(200);
      // The same valid token under production's cookie name is simply not read.
      expect((await http("/auth/me", { cookie: `hc_session=${token}` })).status).toBe(401);
    });

    it("a token signed with a DIFFERENT secret (e.g. production's) is rejected", async () => {
      const { token } = await login();
      const claims = jwt.decode(token) as Record<string, unknown>;
      const foreign = jwt.sign({ sub: claims.sub, tenantId: claims.tenantId, role: claims.role, sid: claims.sid }, "a-completely-different-production-signing-secret-0123456789", { expiresIn: "1h" });
      expect((await http("/auth/me", { cookie: `stg_hc_session=${foreign}` })).status).toBe(401);
    });

    it("the collision case: a browser holding BOTH cookies still logs in correctly and is not disturbed by production's", async () => {
      const { token } = await login();
      const productionToken = jwt.sign({ sub: "someone-in-production", tenantId: "t", role: "OWNER", sid: "s" }, "production-secret-that-staging-has-never-seen-0123456789", { expiresIn: "1h" });
      const res = await http("/auth/me", { cookie: `hc_session=${productionToken}; stg_hc_session=${token}` });
      expect(res.status).toBe(200);
    });
  });

  // ------------------------------------------------------------------------------ fail closed

  describe("every real-world side effect fails closed", () => {
    it("payment initiation refuses BEFORE writing anything (no phantom PENDING payment, no audit row)", async () => {
      const before = await withTenant(tenant.tenantId, async (tx) => ({ payments: await tx.payment.count(), audits: await tx.auditLog.count({ where: { action: "payment.gateway_initiated" } }) }));
      await expect(initiateMpesaPayment({ tenantId: tenant.tenantId, reservationId: "none", amount: 1000, phoneNumber: "254700000000", method: "MPESA" } as never)).rejects.toBeInstanceOf(IntegrationDisabledError);
      await expect(initiateGatewayPayment({ tenantId: tenant.tenantId, amount: 1000, method: "MPESA", phoneNumber: "254700000000", businessUnitId: "accommodation", referenceType: "x", referenceId: "y", transactionDesc: "z" } as never)).rejects.toBeInstanceOf(IntegrationDisabledError);
      const after = await withTenant(tenant.tenantId, async (tx) => ({ payments: await tx.payment.count(), audits: await tx.auditLog.count({ where: { action: "payment.gateway_initiated" } }) }));
      expect(after).toEqual(before);
    });

    it("subscription checkout refuses before creating an attempt or marking an invoice pending", async () => {
      const before = await withTenant(tenant.tenantId, (tx) => tx.subscriptionPaymentAttempt.count());
      await expect(startSubscriptionCheckout(tenant.tenantId, "no-such-invoice", { method: "MPESA" })).rejects.toBeInstanceOf(IntegrationDisabledError);
      expect(await withTenant(tenant.tenantId, (tx) => tx.subscriptionPaymentAttempt.count())).toBe(before);
    });

    it("the gateway clients refuse at their lowest level (create / read / refund, and the direct M-Pesa STK push)", async () => {
      await expect(createRazzoPayPayment({ amount: 1, method: "MPESA", customerPhone: "254700000000", description: "x", idempotencyKey: "k", metadata: {} } as never)).rejects.toBeInstanceOf(IntegrationDisabledError);
      await expect(getRazzoPayPayment("gw_1")).rejects.toBeInstanceOf(IntegrationDisabledError);
      await expect(refundRazzoPayPayment("gw_1", { amount: 1 })).rejects.toBeInstanceOf(IntegrationDisabledError);
      await expect(initiateStkPush({ phoneNumber: "254700000000", amount: 1, accountReference: "a", transactionDesc: "b", callbackBaseUrl: "http://127.0.0.1:9", tenantId: "t", paymentId: "p" } as never)).rejects.toBeInstanceOf(IntegrationDisabledError);
    });

    it("the payment webhook is closed — including to a signature forged with the BLANK secret an attacker could compute", async () => {
      const body = JSON.stringify({ data: { id: "gw_forged" } });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const forged = createHmac("sha256", "").update(`${timestamp}.${body}`).digest("hex");
      const res = await http("/payments/razzo-pay/webhook", { method: "POST", headers: { "Content-Type": "application/json", "x-razzo-signature": forged, "x-razzo-timestamp": timestamp }, body });
      expect(res.status).toBe(503);
      expect(((await res.json()) as { received: boolean }).received).toBe(false);
    });

    it("e-mail is not sent and no transport is even created", async () => {
      const result = await sendEmail({ to: "guest@example.test", subject: "Hello", html: "<p>Hello</p>" });
      expect(result.delivered).toBe(false);
      expect(result.error).toMatch(/turned off/);
      expect(spies.createTransport).not.toHaveBeenCalled();
    });

    it("media upload, the AI provider and external calendar sync all refuse; the calendar poller never starts", async () => {
      await expect(Promise.resolve().then(() => uploadBufferToCloudinary(Buffer.from("x"), tenant.tenantId, "rooms"))).rejects.toBeInstanceOf(IntegrationDisabledError);
      expect(spies.upload_stream).not.toHaveBeenCalled();
      await expect(getActiveLlmAdapter()).rejects.toBeInstanceOf(IntegrationDisabledError);
      await expect(syncAllChannels()).rejects.toBeInstanceOf(IntegrationDisabledError);
      expect(spies.fromURL).not.toHaveBeenCalled();
      const interval = vi.spyOn(globalThis, "setInterval");
      startOtaSyncPoller();
      expect(interval).not.toHaveBeenCalled();
      interval.mockRestore();
    });

    it("deleting media removes the local record but never contacts the remote store", async () => {
      await expect(deleteCloudinaryAsset("remote-id")).rejects.toBeInstanceOf(IntegrationDisabledError);
      const asset = await createMediaAsset(tenant.tenantId, { category: "GALLERY", url: "https://example.test/x.jpg", publicId: "remote-x" });
      const deleted = await deleteMediaAsset(tenant.tenantId, asset.id, undefined, true);
      expect(deleted.id).toBe(asset.id);
      expect(await withTenant(tenant.tenantId, (tx) => tx.mediaAsset.findUnique({ where: { id: asset.id } }))).toBeNull();
      expect(spies.destroy).not.toHaveBeenCalled();
    });

    it("a disabled integration reaching a route is a calm 503, while a real bug stays a generic 500 with no internals", async () => {
      const disabled = await http("/boom/email");
      expect(disabled.status).toBe(503);
      expect(await disabled.json()).toMatchObject({ code: "INTEGRATION_DISABLED", integration: "email" });
      const plain = await http("/boom/plain");
      expect(plain.status).toBe(500);
      expect(JSON.stringify(await plain.json())).not.toMatch(/secret internal detail/);
    });

    it("across all of the above, nothing ever tried to reach an external host", () => {
      expect(outbound).toEqual([]);
    });
  });
});
