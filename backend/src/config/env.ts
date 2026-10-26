import "dotenv/config";
import {
  RuntimeConfigError,
  assertStrongSigningSecret,
  parseBackgroundWorkersEnabled,
  parseBooleanFlag,
  parseCookiePrefix,
  parseEnvironmentName,
  parseIntegrationsMode,
} from "./runtimeMode.js";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

// P-Pilot-2 — runtime mode. All opt-in; unset means exactly today's behaviour (see runtimeMode.ts).
const integrationsMode = parseIntegrationsMode(process.env.INTEGRATIONS_MODE);
const live = integrationsMode === "live";
const environmentName = parseEnvironmentName(process.env.RAZZO_ENVIRONMENT);
const sessionCookiePrefix = parseCookiePrefix(process.env.SESSION_COOKIE_PREFIX);

// An integration's credentials are demanded only when integrations are live. When they are disabled
// nothing is demanded and nothing is read: no value is ever invented to imitate a working service.
function requiredWhenLive(name: string): string {
  return live ? required(name) : "";
}

// A staging deployment is the place a production .env is most likely to be copied into by mistake.
// These checks make that mistake stop the process instead of reaching real customers or real money.
if (environmentName === "staging") {
  if (live) {
    throw new RuntimeConfigError(
      "RAZZO_ENVIRONMENT=staging requires INTEGRATIONS_MODE=disabled. Staging must not reach payments, e-mail, media storage or the AI provider.",
    );
  }
  if (!sessionCookiePrefix) {
    throw new RuntimeConfigError("RAZZO_ENVIRONMENT=staging requires SESSION_COOKIE_PREFIX (for example stg_) so its cookies can never be confused with production's.");
  }
  assertStrongSigningSecret(required("JWT_SECRET"));
}

export const env = {
    environmentName,
    integrationsMode,
    // Explicit "false" switches the event dispatcher, subscribers, channel poller and hold sweeper off.
    backgroundWorkersEnabled: parseBackgroundWorkersEnabled(process.env.BACKGROUND_WORKERS_ENABLED),
    // Prepended to the staff, guest and super-admin session cookie names. Production leaves it unset
    // (cookie names unchanged); staging sets e.g. "stg_" so the two environments' cookies can never
    // collide even if their domains overlap.
    sessionCookiePrefix,
    // When true the session cookies carry no Domain attribute, so the browser sends them only to the
    // exact host that set them (never to sibling or parent-domain hosts).
    sessionCookieHostOnly: parseBooleanFlag("SESSION_COOKIE_HOST_ONLY", process.env.SESSION_COOKIE_HOST_ONLY),
    port: Number(process.env.PORT ?? 4000),
    databaseUrl: required("DATABASE_URL"),
    redisUrl: required("REDIS_URL"),
    jwtSecret: required("JWT_SECRET"),
    // The platform's own bare domain (hotel-operations.com, say) — the
    // management console lives here directly, frontdesk./super. are its
    // only subdomains. Drives both which browser origins CORS accepts and
    // which domain the session cookie is scoped to, so a single login
    // works across the bare domain and its staff subdomains. A tenant's own
    // guest site is a completely separate domain, never a subdomain of
    // this one.
    siteDomain: process.env.SITE_DOMAIN ?? "localhost",
    // The one real frontend origin, for building links *into* emails
    // (portal activation, future password resets) — distinct from
    // siteDomain/additionalAllowedOrigins, which are about which origins
    // the backend accepts requests *from*, not which URL to point a guest
    // at from an email they open with no session at all.
    frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:8080",
    // Explicit CORS allowlist for frontend origins that aren't a subdomain
    // of siteDomain and aren't a tenant's own domain — the situation when
    // admin/frontdesk/super deploy as three separate Vercel projects (see
    // VITE_FORCE_ZONE), each with its own unrelated *.vercel.app hostname
    // no pattern match or DB lookup could ever recognize. Comma-separated,
    // full origins (e.g. "https://razzo-admin.vercel.app,https://razzo-frontdesk.vercel.app").
    additionalAllowedOrigins: (process.env.ADDITIONAL_ALLOWED_ORIGINS ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    // Set when the frontend deployment(s) share no domain at all with this
    // backend or each other (see sessionCookieOptions.ts for why that
    // changes the session cookie's SameSite/Domain settings).
    crossSiteCookies: process.env.CROSS_SITE_COOKIES === "true",
    mpesa: {
        consumerKey: requiredWhenLive("MPESA_CONSUMER_KEY"),
        consumerSecret: requiredWhenLive("MPESA_CONSUMER_SECRET"),
        shortcode: requiredWhenLive("MPESA_SHORTCODE"),
        passkey: requiredWhenLive("MPESA_PASSKEY"),
        environment: requiredWhenLive("MPESA_ENVIRONMENT"),
        callbackBaseUrl: requiredWhenLive("MPESA_CALLBACK_BASE_URL"),
    },
    // The one gateway MPESA and CARD payments now route through (see
    // razzoPayClient.ts) instead of calling Safaricom Daraja directly.
    // webhookSecret is intentionally optional here — it doesn't exist
    // yet on first setup (see razzoPayWebhookRoutes.ts for why).
    razzoPay: {
        baseUrl: requiredWhenLive("RAZZO_PAY_BASE_URL"),
        environment: requiredWhenLive("RAZZO_PAY_ENVIRONMENT"),
        refreshToken: requiredWhenLive("RAZZO_PAY_REFRESH_TOKEN"),
        webhookSecret: live ? (process.env.RAZZO_PAY_WEBHOOK_SECRET ?? "") : "",
    },
    // Every uploaded photo/video goes straight to Cloudinary now, not local
    // disk — Render's filesystem is wiped on every redeploy, which was
    // silently destroying every previously uploaded file (see
    // uploadStorage.ts).
    cloudinary: {
        cloudName: requiredWhenLive("CLOUDINARY_CLOUD_NAME"),
        apiKey: requiredWhenLive("CLOUDINARY_API_KEY"),
        apiSecret: requiredWhenLive("CLOUDINARY_API_SECRET"),
    },
    // Real transactional email (guest portal activation, password resets).
    // EMAIL_PROVIDER picks which one is live — the same one-line-env-change
    // pattern as llm.provider below. Currently "gmail": sends through a
    // real Gmail account's own SMTP (an App Password, not the account's
    // login password — Google blocks plain password auth for this) as a
    // stopgap, since neither Resend nor Brevo would deliver to arbitrary
    // guests without first verifying a domain we don't have yet. Swapping
    // back to "resend" (or to Brevo, once added) once a real domain is
    // verified is just changing this one var, no code change.
    email: {
        provider: (live ? (process.env.EMAIL_PROVIDER ?? "gmail") : "disabled") as "gmail" | "resend" | "brevo" | "disabled",
        gmail: {
            user: process.env.GMAIL_USER,
            appPassword: process.env.GMAIL_APP_PASSWORD,
            fromAddress: process.env.GMAIL_FROM_ADDRESS,
        },
        resend: {
            apiKey: process.env.RESEND_API_KEY,
            fromAddress: process.env.RESEND_FROM_ADDRESS ?? "Hospitality Core <onboarding@resend.dev>",
        },
        // Ported from main (Configure Brevo SMTP email integration,
        // 2026-08-17) — production runs on this provider. Host/port default
        // to Brevo's own standard values so only the account-specific
        // user/password/from-address need setting per environment.
        brevo: {
            host: process.env.BREVO_SMTP_HOST ?? "smtp-relay.brevo.com",
            port: Number(process.env.BREVO_SMTP_PORT ?? 587),
            user: process.env.BREVO_SMTP_USER,
            password: process.env.BREVO_SMTP_PASSWORD,
            fromAddress: process.env.BREVO_FROM_ADDRESS,
        },
    },
    // Whichever of these three is actually active is chosen by LLM_PROVIDER
    // alone — switching providers (e.g. when cost or quality tips the
    // balance) is a one-line env change, never a code change. Only the
    // selected provider's own API key is required; the other two stay
    // optional so setting up Gemini doesn't also demand a Groq/Anthropic key
    // nobody's using yet.
    llm: {
        provider: (live ? (process.env.LLM_PROVIDER ?? "gemini") : "disabled") as "gemini" | "groq" | "anthropic" | "disabled",
        gemini: {
            apiKey: process.env.GEMINI_API_KEY,
            model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
        },
        groq: {
            apiKey: process.env.GROQ_API_KEY,
            model: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b",
        },
        anthropic: {
            apiKey: process.env.ANTHROPIC_API_KEY,
            model: process.env.ANTHROPIC_MODEL ?? "claude-opus-4-8",
        },
    },
};