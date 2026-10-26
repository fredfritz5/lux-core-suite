import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IntegrationDisabledError,
  RuntimeConfigError,
  assertStrongSigningSecret,
  parseBackgroundWorkersEnabled,
  parseBooleanFlag,
  parseCookiePrefix,
  parseEnvironmentName,
  parseIntegrationsMode,
} from "../../config/runtimeMode.js";

// P-Pilot-2 — the opt-in runtime modes. The two properties that matter most:
//   1. UNSET changes nothing (production keeps behaving exactly as today), and
//   2. a TYPO never silently means "on" for a switch whose job is to turn things off.

describe("strict parsing (pure)", () => {
  it("INTEGRATIONS_MODE: unset is live; only 'live' and 'disabled' are accepted", () => {
    expect(parseIntegrationsMode(undefined)).toBe("live");
    expect(parseIntegrationsMode("")).toBe("live");
    expect(parseIntegrationsMode("live")).toBe("live");
    expect(parseIntegrationsMode("disabled")).toBe("disabled");
    for (const typo of ["disable", "Disabled", "off", "false", "0", "sandbox"]) {
      expect(() => parseIntegrationsMode(typo), typo).toThrow(RuntimeConfigError);
    }
  });

  it("BACKGROUND_WORKERS_ENABLED: unset is ON; only exactly 'false' turns it off; misspellings stop the server", () => {
    expect(parseBackgroundWorkersEnabled(undefined)).toBe(true);
    expect(parseBackgroundWorkersEnabled("")).toBe(true);
    expect(parseBackgroundWorkersEnabled("true")).toBe(true);
    expect(parseBackgroundWorkersEnabled("false")).toBe(false);
    for (const typo of ["False", "FALSE", "0", "off", "no", "disabled"]) {
      expect(() => parseBackgroundWorkersEnabled(typo), typo).toThrow(RuntimeConfigError);
    }
  });

  it("RAZZO_ENVIRONMENT, cookie prefix and boolean flags are validated", () => {
    expect(parseEnvironmentName(undefined)).toBe("unspecified");
    expect(parseEnvironmentName("staging")).toBe("staging");
    expect(() => parseEnvironmentName("stage")).toThrow(RuntimeConfigError);
    expect(parseCookiePrefix(undefined)).toBe("");
    expect(parseCookiePrefix("stg_")).toBe("stg_");
    for (const bad of ["a b", "stg;", "stg=", "x".repeat(25), "é"]) expect(() => parseCookiePrefix(bad), bad).toThrow(RuntimeConfigError);
    expect(parseBooleanFlag("X", undefined)).toBe(false);
    expect(parseBooleanFlag("X", "true")).toBe(true);
    expect(() => parseBooleanFlag("X", "yes")).toThrow(RuntimeConfigError);
  });

  it("a staging signing secret must be long and not a placeholder", () => {
    expect(() => assertStrongSigningSecret("short")).toThrow(/32/);
    expect(() => assertStrongSigningSecret("REPLACE_ME_FRESH_RANDOM_SECRET_123456789")).toThrow(/placeholder/);
    expect(() => assertStrongSigningSecret("change-me-change-me-change-me-change-me")).toThrow(/placeholder/);
    expect(() => assertStrongSigningSecret("k3J9vQ2mZpX7aLw0RtYb5NcHd8GfUe1S-4oIiMxPq6VT")).not.toThrow();
  });

  it("IntegrationDisabledError is a 503 with a plain-language message", () => {
    const error = new IntegrationDisabledError("razzoPay");
    expect(error.status).toBe(503);
    expect(error.code).toBe("INTEGRATION_DISABLED");
    expect(error.message).toMatch(/turned off/);
    expect(error.message).toMatch(/Nothing was sent or charged/);
  });
});

// ---------------------------------------------------------------------------------------------
// The real environment loader, loaded fresh for each scenario.
// ---------------------------------------------------------------------------------------------
const LIVE_VARS = {
  DATABASE_URL: "postgresql://x:y@127.0.0.1:1/z",
  REDIS_URL: "redis://127.0.0.1:1/0",
  JWT_SECRET: "k3J9vQ2mZpX7aLw0RtYb5NcHd8GfUe1S-4oIiMxPq6VT",
  MPESA_CONSUMER_KEY: "k", MPESA_CONSUMER_SECRET: "s", MPESA_SHORTCODE: "1", MPESA_PASSKEY: "p", MPESA_ENVIRONMENT: "sandbox", MPESA_CALLBACK_BASE_URL: "http://127.0.0.1:9",
  RAZZO_PAY_BASE_URL: "http://127.0.0.1:9", RAZZO_PAY_ENVIRONMENT: "sandbox", RAZZO_PAY_REFRESH_TOKEN: "t",
  CLOUDINARY_CLOUD_NAME: "c", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s",
} as Record<string, string>;
const MANAGED = [
  ...Object.keys(LIVE_VARS), "INTEGRATIONS_MODE", "RAZZO_ENVIRONMENT", "SESSION_COOKIE_PREFIX", "SESSION_COOKIE_HOST_ONLY", "BACKGROUND_WORKERS_ENABLED",
  "EMAIL_PROVIDER", "LLM_PROVIDER", "RAZZO_PAY_WEBHOOK_SECRET", "SITE_DOMAIN", "CROSS_SITE_COOKIES", "GMAIL_USER", "GMAIL_APP_PASSWORD",
  "DOTENV_CONFIG_PATH",
];
let saved: Record<string, string | undefined>;

async function loadEnv(vars: Record<string, string | undefined>) {
  for (const key of MANAGED) delete process.env[key];
  // env.ts imports "dotenv/config"; point it at a file that does not exist so it cannot silently re-fill the
  // variables a scenario deliberately leaves out.
  process.env.DOTENV_CONFIG_PATH = "__no_such_env_file__";
  for (const [key, value] of Object.entries(vars)) if (value !== undefined) process.env[key] = value;
  vi.resetModules();
  return (await import("../../config/env.js")).env;
}

beforeEach(() => {
  saved = Object.fromEntries(MANAGED.map((k) => [k, process.env[k]]));
});
afterEach(() => {
  for (const key of MANAGED) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  vi.resetModules();
});

describe("environment loader", () => {
  it("LIVE (default): behaves as before — all integration credentials are required", async () => {
    const env = await loadEnv({ ...LIVE_VARS });
    expect(env.integrationsMode).toBe("live");
    expect(env.backgroundWorkersEnabled).toBe(true);
    expect(env.sessionCookiePrefix).toBe("");
    expect(env.sessionCookieHostOnly).toBe(false);
    expect(env.mpesa.consumerKey).toBe("k");
    expect(env.razzoPay.refreshToken).toBe("t");
    expect(env.email.provider).toBe("gmail");

    for (const missing of ["MPESA_CONSUMER_KEY", "RAZZO_PAY_REFRESH_TOKEN", "CLOUDINARY_API_SECRET"]) {
      const vars = { ...LIVE_VARS };
      delete vars[missing];
      await expect(loadEnv(vars), missing).rejects.toThrow(`Missing required environment variable: ${missing}`);
    }
  });

  it("DISABLED: no payment or storage credential is required, and none is invented", async () => {
    const env = await loadEnv({ DATABASE_URL: LIVE_VARS.DATABASE_URL, REDIS_URL: LIVE_VARS.REDIS_URL, JWT_SECRET: LIVE_VARS.JWT_SECRET, INTEGRATIONS_MODE: "disabled" });
    expect(env.integrationsMode).toBe("disabled");
    expect(env.mpesa).toEqual({ consumerKey: "", consumerSecret: "", shortcode: "", passkey: "", environment: "", callbackBaseUrl: "" });
    expect(env.razzoPay).toEqual({ baseUrl: "", environment: "", refreshToken: "", webhookSecret: "" });
    expect(env.cloudinary).toEqual({ cloudName: "", apiKey: "", apiSecret: "" });
    expect(env.email.provider).toBe("disabled");
    expect(env.llm.provider).toBe("disabled");
  });

  it("DISABLED: credentials that ARE present are ignored, not honoured (fail closed)", async () => {
    const env = await loadEnv({ ...LIVE_VARS, INTEGRATIONS_MODE: "disabled", EMAIL_PROVIDER: "gmail", GMAIL_USER: "a@b.c", GMAIL_APP_PASSWORD: "x", LLM_PROVIDER: "gemini", RAZZO_PAY_WEBHOOK_SECRET: "whsec" });
    expect(env.mpesa.consumerKey).toBe("");
    expect(env.razzoPay.refreshToken).toBe("");
    expect(env.razzoPay.webhookSecret).toBe("");
    expect(env.cloudinary.apiSecret).toBe("");
    expect(env.email.provider).toBe("disabled");
    expect(env.llm.provider).toBe("disabled");
  });

  it("a misspelt INTEGRATIONS_MODE or BACKGROUND_WORKERS_ENABLED stops startup", async () => {
    await expect(loadEnv({ ...LIVE_VARS, INTEGRATIONS_MODE: "disable" })).rejects.toThrow(/INTEGRATIONS_MODE/);
    await expect(loadEnv({ ...LIVE_VARS, BACKGROUND_WORKERS_ENABLED: "False" })).rejects.toThrow(/BACKGROUND_WORKERS_ENABLED/);
    expect((await loadEnv({ ...LIVE_VARS, BACKGROUND_WORKERS_ENABLED: "false" })).backgroundWorkersEnabled).toBe(false);
  });

  const STAGING = { DATABASE_URL: LIVE_VARS.DATABASE_URL, REDIS_URL: LIVE_VARS.REDIS_URL, JWT_SECRET: LIVE_VARS.JWT_SECRET, RAZZO_ENVIRONMENT: "staging", INTEGRATIONS_MODE: "disabled", SESSION_COOKIE_PREFIX: "stg_" };

  it("STAGING: a complete, correct configuration starts", async () => {
    const env = await loadEnv({ ...STAGING, SESSION_COOKIE_HOST_ONLY: "true", BACKGROUND_WORKERS_ENABLED: "false" });
    expect(env.environmentName).toBe("staging");
    expect(env.sessionCookiePrefix).toBe("stg_");
    expect(env.sessionCookieHostOnly).toBe(true);
    expect(env.backgroundWorkersEnabled).toBe(false);
  });

  it("STAGING refuses to start with live integrations — the 'production .env copied into staging' mistake", async () => {
    await expect(loadEnv({ ...LIVE_VARS, RAZZO_ENVIRONMENT: "staging", SESSION_COOKIE_PREFIX: "stg_" })).rejects.toThrow(/INTEGRATIONS_MODE=disabled/);
    await expect(loadEnv({ ...STAGING, INTEGRATIONS_MODE: "live", ...LIVE_VARS, RAZZO_ENVIRONMENT: "staging" })).rejects.toThrow(/INTEGRATIONS_MODE=disabled/);
  });

  it("STAGING requires its own cookie prefix and a strong, non-placeholder signing secret", async () => {
    await expect(loadEnv({ ...STAGING, SESSION_COOKIE_PREFIX: undefined })).rejects.toThrow(/SESSION_COOKIE_PREFIX/);
    await expect(loadEnv({ ...STAGING, JWT_SECRET: "tooshort" })).rejects.toThrow(/32 characters/);
    await expect(loadEnv({ ...STAGING, JWT_SECRET: "REPLACE_ME_FRESH_RANDOM_SECRET_0123456789abcdef" })).rejects.toThrow(/placeholder/);
  });

  it("an environment that sets none of the new variables is unchanged (production safety)", async () => {
    const env = await loadEnv({ ...LIVE_VARS, JWT_SECRET: "short" }); // production may legitimately have any secret: only staging is policed
    expect(env.environmentName).toBe("unspecified");
    expect(env.integrationsMode).toBe("live");
    expect(env.backgroundWorkersEnabled).toBe(true);
    expect(env.sessionCookiePrefix).toBe("");
  });
});

describe("session cookie names and options", () => {
  it("default names are unchanged (so existing production sessions keep working)", async () => {
    await loadEnv({ ...LIVE_VARS, SITE_DOMAIN: "example.test" });
    const { SESSION_COOKIE_NAME } = await import("../../modules/auth/authMiddleware.js");
    const { GUEST_SESSION_COOKIE_NAME } = await import("../../modules/guestAuth/guestAuthMiddleware.js");
    const { SUPER_SESSION_COOKIE_NAME } = await import("../../modules/superAdmin/superAdminMiddleware.js");
    expect([SESSION_COOKIE_NAME, GUEST_SESSION_COOKIE_NAME, SUPER_SESSION_COOKIE_NAME]).toEqual(["hc_session", "hc_guest_session", "hc_super_session"]);
    const { sessionCookieOptions } = await import("../../shared/http/sessionCookieOptions.js");
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", domain: ".example.test" });
  });

  it("with a prefix, all three session cookies are renamed so they cannot collide with production's", async () => {
    await loadEnv({ ...LIVE_VARS, SITE_DOMAIN: "example.test", SESSION_COOKIE_PREFIX: "stg_" });
    const { SESSION_COOKIE_NAME } = await import("../../modules/auth/authMiddleware.js");
    const { GUEST_SESSION_COOKIE_NAME } = await import("../../modules/guestAuth/guestAuthMiddleware.js");
    const { SUPER_SESSION_COOKIE_NAME } = await import("../../modules/superAdmin/superAdminMiddleware.js");
    expect([SESSION_COOKIE_NAME, GUEST_SESSION_COOKIE_NAME, SUPER_SESSION_COOKIE_NAME]).toEqual(["stg_hc_session", "stg_hc_guest_session", "stg_hc_super_session"]);
  });

  it("host-only mode sends no Domain attribute, so the cookie never reaches a parent or sibling host", async () => {
    await loadEnv({ ...LIVE_VARS, SITE_DOMAIN: "example.test", SESSION_COOKIE_HOST_ONLY: "true" });
    const { sessionCookieOptions } = await import("../../shared/http/sessionCookieOptions.js");
    const options = sessionCookieOptions() as Record<string, unknown>;
    expect(options).not.toHaveProperty("domain");
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax" });
  });

  it("local development behaviour is unchanged", async () => {
    await loadEnv({ ...LIVE_VARS });
    const { sessionCookieOptions } = await import("../../shared/http/sessionCookieOptions.js");
    expect(sessionCookieOptions()).toEqual({ httpOnly: true, secure: false, sameSite: "lax" });
  });
});
