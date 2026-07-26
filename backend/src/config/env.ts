import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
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
        consumerKey: required("MPESA_CONSUMER_KEY"),
        consumerSecret: required("MPESA_CONSUMER_SECRET"),
        shortcode: required("MPESA_SHORTCODE"),
        passkey: required("MPESA_PASSKEY"),
        environment: required("MPESA_ENVIRONMENT"),
        callbackBaseUrl: required("MPESA_CALLBACK_BASE_URL"),
    },
    // Every uploaded photo/video goes straight to Cloudinary now, not local
    // disk — Render's filesystem is wiped on every redeploy, which was
    // silently destroying every previously uploaded file (see
    // uploadStorage.ts).
    cloudinary: {
        cloudName: required("CLOUDINARY_CLOUD_NAME"),
        apiKey: required("CLOUDINARY_API_KEY"),
        apiSecret: required("CLOUDINARY_API_SECRET"),
    },
    // Real transactional email (guest portal activation, password resets).
    // Defaults to Resend's own shared test address — works immediately with
    // zero setup, but that sender can only deliver to the email on the
    // Resend account itself until a real domain is verified (a provider-side
    // anti-spam restriction, not something we control). Swapping in a
    // verified domain later is just changing RESEND_FROM_ADDRESS, no code
    // change.
    resend: {
        apiKey: required("RESEND_API_KEY"),
        fromAddress: process.env.RESEND_FROM_ADDRESS ?? "Hospitality Core <onboarding@resend.dev>",
    },
    // Whichever of these three is actually active is chosen by LLM_PROVIDER
    // alone — switching providers (e.g. when cost or quality tips the
    // balance) is a one-line env change, never a code change. Only the
    // selected provider's own API key is required; the other two stay
    // optional so setting up Gemini doesn't also demand a Groq/Anthropic key
    // nobody's using yet.
    llm: {
        provider: (process.env.LLM_PROVIDER ?? "gemini") as "gemini" | "groq" | "anthropic",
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