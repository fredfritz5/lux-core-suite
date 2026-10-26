// P-Pilot-2 — how a deployment declares what it is allowed to do to the outside world.
//
// Everything here is OPT-IN and defaults to today's behaviour, so an existing production
// environment that sets none of these variables behaves byte-for-byte as before. The parsing
// is deliberately STRICT: a typo such as INTEGRATIONS_MODE=disable must stop the process at
// startup, never silently mean "live". No module in this file imports the environment loader,
// so it can be unit-tested with plain objects.

export type IntegrationsMode = "live" | "disabled";
export type EnvironmentName = "unspecified" | "development" | "staging" | "production";

export class RuntimeConfigError extends Error {}

// "live"     (default) payments, e-mail, media storage, the LLM and channel sync work as configured.
// "disabled" every one of them is OFF. Their credentials are not required, are ignored if present,
//            and any attempt to use one fails closed with IntegrationDisabledError (HTTP 503).
export function parseIntegrationsMode(value: string | undefined): IntegrationsMode {
  if (value === undefined || value === "") return "live";
  if (value === "live" || value === "disabled") return value;
  throw new RuntimeConfigError(`INTEGRATIONS_MODE must be "live" or "disabled" (got "${value}")`);
}

// Same default as today: unset means the background workers run. Only an explicit, correctly
// spelled "false" turns them off. "False", "0", "off" and typos are rejected instead of being
// read as "on", because for a guard whose job is to switch things OFF, a silent misread is the
// dangerous direction.
export function parseBackgroundWorkersEnabled(value: string | undefined): boolean {
  if (value === undefined || value === "") return true;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new RuntimeConfigError(`BACKGROUND_WORKERS_ENABLED must be "true" or "false" (got "${value}")`);
}

export function parseEnvironmentName(value: string | undefined): EnvironmentName {
  if (value === undefined || value === "") return "unspecified";
  if (value === "development" || value === "staging" || value === "production") return value;
  throw new RuntimeConfigError(`RAZZO_ENVIRONMENT must be "development", "staging" or "production" (got "${value}")`);
}

// Cookie-name prefix, e.g. "stg_". Restricted to characters that are always legal in a cookie
// name so a bad value cannot produce a header the browser silently drops.
export function parseCookiePrefix(value: string | undefined): string {
  if (value === undefined || value === "") return "";
  if (/^[A-Za-z0-9_-]{1,24}$/.test(value)) return value;
  throw new RuntimeConfigError("SESSION_COOKIE_PREFIX may contain only letters, digits, '_' and '-' (max 24 characters)");
}

export function parseBooleanFlag(name: string, value: string | undefined): boolean {
  if (value === undefined || value === "") return false;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new RuntimeConfigError(`${name} must be "true" or "false" (got "${value}")`);
}

const PLACEHOLDER_SECRET = /replace[_-]?me|change[_-]?me|example|placeholder|disabled|password/i;

// A staging deployment signs sessions with a secret of its own. This cannot prove the secret
// differs from production's (it never sees production's), but it refuses the obvious mistakes:
// a short value, a template placeholder, or an obviously guessable word.
export function assertStrongSigningSecret(secret: string): void {
  if (secret.length < 32) throw new RuntimeConfigError("JWT_SECRET must be at least 32 characters in a staging environment");
  if (PLACEHOLDER_SECRET.test(secret)) throw new RuntimeConfigError("JWT_SECRET looks like a placeholder; generate a fresh random secret for staging");
}

export const INTEGRATION_LABELS = {
  mpesa: "M-Pesa payments",
  razzoPay: "Card and mobile-money payments",
  cloudinary: "Photo and video storage",
  email: "E-mail sending",
  llm: "The AI assistant",
  channelSync: "Booking-channel calendar sync",
} as const;
export type IntegrationName = keyof typeof INTEGRATION_LABELS;

// Thrown wherever code is about to reach the outside world while integrations are disabled.
// It carries its own HTTP status so the global error handler can answer 503 with a clear,
// non-technical message instead of a generic 500.
export class IntegrationDisabledError extends Error {
  readonly status = 503;
  readonly code = "INTEGRATION_DISABLED";
  constructor(readonly integration: IntegrationName) {
    super(`${INTEGRATION_LABELS[integration]} is turned off in this environment. Nothing was sent or charged.`);
  }
}
