# Hospitality Core — Backend

Node.js / TypeScript backend for Hospitality Core, structured as a modular
monolith: one folder per business domain under `src/modules/`, all reading
and writing through a single reservation ledger in PostgreSQL rather than
maintaining separate shadow copies of booking state.

See the [repo root README](../README.md) for the overall product and the
frontend it serves.

## Tech stack

- Node.js / TypeScript, Express
- PostgreSQL via Prisma — every table carries a `tenantId`, enforced by
  Postgres row-level security policies (see `prisma/migrations/`), and the
  reservation ledger's no-double-booking guarantee is a Postgres exclusion
  constraint (`EXCLUDE USING gist` on room + date range), not just an
  application-level check
- Redis (`ioredis`) — atomic room-night holds, caching, and the internal
  event bus (transactional outbox → Redis Streams)
- M-Pesa Daraja API — real STK Push + callback handling (`src/modules/payments`)
- Cloudinary — media/photo storage (`src/modules/media`)
- Resend — transactional email (`src/shared/email`)
- `node-ical` — polls OTA iCal/ICS feeds on a schedule and writes bookings
  into the same reservation ledger as walk-ins (`src/modules/channels`)
- Anthropic / Gemini / Groq SDKs — a provider-swappable LLM adapter layer
  (`src/modules/ai`); not yet called from any route

## Prerequisites

- Node.js
- A running PostgreSQL instance
- A running Redis instance

## Getting started

```bash
npm install
cp .env.example .env   # fill in real values — see below
```

Create the local database, then apply migrations:

```bash
npx prisma migrate deploy
npx prisma generate
```

Run the dev server (auto-restarts on change):

```bash
npm run dev
```

## Environment variables

All required values are listed in `.env.example`. Never commit real secrets —
`.env` is gitignored; only `.env.example` (placeholder values) is tracked.

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no (defaults to 4000) | |
| `DATABASE_URL` | yes | Prisma's pooled connection string |
| `DIRECT_DATABASE_URL` | yes | Prisma's direct (non-pooled) connection string, used for migrations |
| `REDIS_URL` | yes | |
| `JWT_SECRET` | yes | Long random value — never reuse the example |
| `SITE_DOMAIN` | no (defaults to `localhost`) | The platform's own bare domain; drives CORS + session cookie scoping |
| `FRONTEND_URL` | no (defaults to `http://localhost:8080`) | Used to build links *into* emails (portal activation, password resets) |
| `ADDITIONAL_ALLOWED_ORIGINS` | no | Comma-separated extra CORS origins, for zones deployed as separate Vercel projects |
| `CROSS_SITE_COOKIES` | no | Set `true` only if frontend and backend share no common domain at all |
| `MPESA_CONSUMER_KEY` / `MPESA_CONSUMER_SECRET` | yes | From `developer.safaricom.co.ke` |
| `MPESA_SHORTCODE` / `MPESA_PASSKEY` | yes | |
| `MPESA_ENVIRONMENT` | yes | `sandbox` or `production` |
| `MPESA_CALLBACK_BASE_URL` | yes | Publicly reachable base URL Safaricom calls back to |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | yes | From your Cloudinary dashboard |
| `RESEND_API_KEY` | yes | From `resend.com` |
| `RESEND_FROM_ADDRESS` | no | Defaults to Resend's own shared test sender, which can only deliver to the email on that Resend account until a real domain is verified |
| `LLM_PROVIDER` | no (defaults to `gemini`) | `gemini` \| `groq` \| `anthropic` — only the selected provider's key below is required |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | conditional | Required only if `LLM_PROVIDER=gemini` |
| `GROQ_API_KEY` / `GROQ_MODEL` | conditional | Required only if `LLM_PROVIDER=groq` |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | conditional | Required only if `LLM_PROVIDER=anthropic` |

## Database migrations

Standard Prisma workflow in a normal interactive terminal:

```bash
npx prisma migrate dev --name <description>
```

In a non-interactive environment (CI, some automation tools) `migrate dev`
will refuse to run. Use instead:

```bash
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script > migration.sql
# hand-create prisma/migrations/<UTC-timestamp>_<name>/migration.sql with that output
npx prisma migrate deploy
npx prisma generate
```

## Project structure

```
src/
├── config/         ← env loading/validation
├── modules/        ← one folder per business domain:
│   ├── reservations/    ← the ledger itself
│   ├── auth/, tenants/  ← staff auth, tenant provisioning
│   ├── guestAuth/, guestPortal/, guestServices/  ← guest self-service portal
│   ├── payments/        ← M-Pesa Daraja integration
│   ├── housekeeping/    ← room status state machine
│   ├── kitchen/, laundry/  ← Room Service / Laundry
│   ├── facilities/      ← Spa/Gym/Pool/Conference/Event/Restaurant-table bookings
│   ├── channels/        ← OTA iCal/ICS sync poller
│   ├── media/           ← Cloudinary uploads
│   ├── cms/             ← guest-site content (hero, footer, policies, FAQ)
│   ├── reporting/       ← occupancy/revenue/ADR/RevPAR aggregates
│   ├── superAdmin/      ← platform-level tenant management
│   └── ai/              ← LLM provider adapters (not yet wired to a feature)
├── shared/          ← cross-module utilities (db client, events, email)
└── server.ts        ← Express app wiring, startup
prisma/
├── schema.prisma    ← the full data model
└── migrations/      ← every applied migration, in order
```
