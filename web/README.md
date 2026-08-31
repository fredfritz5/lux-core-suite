# Hospitality Core

An agentic, AI-powered hotel operations platform — reservations, front desk,
housekeeping, payments, guest self-service, OTA channel sync, and operational
reporting, all built around one central reservation ledger so every module
reads and writes through the same source of truth instead of keeping its own
shadow copy of booking state.

This repo is a monorepo: the TanStack Start frontend lives at the repo root,
the Node/Express backend lives in [`backend/`](backend/README.md).

## Tech stack

**Frontend** (this folder)
- [TanStack Start](https://tanstack.com/start) (Vite + React 19 + TanStack Router/Query, TypeScript)
- [Bun](https://bun.sh) as the package manager
- [shadcn/ui](https://ui.shadcn.com) (Radix UI primitives + `class-variance-authority` + `tailwind-merge`)
- Tailwind CSS
- GSAP for animation

**Backend** ([`backend/`](backend/README.md))
- Node.js / TypeScript, modular monolith (one module per business domain), Express
- Prisma ORM over PostgreSQL
- Redis for atomic room-night holds, caching, and an internal event bus (transactional outbox → Redis Streams)

**Data layer**
- PostgreSQL, with row-level security enforcing tenant isolation at the database level, and a Postgres exclusion constraint (`EXCLUDE USING gist`) making an overlapping room-night booking impossible to write, not just something application code checks for after the fact
- Redis for the atomic hold that closes the gap between "guest picked dates" and "booking is written"

**Integrations**
- M-Pesa Daraja API (STK Push, Paybill/Till) for payments
- Cloudinary for media/photo storage
- Resend for transactional email (guest portal activation, etc.)
- iCal/ICS polling for OTA calendar sync, built against a channel-adapter interface so a certified OTA API (Booking.com, Jumia Travel) is a drop-in adapter later, not a redesign
- Anthropic / Gemini / Groq LLM adapters (`backend/src/modules/ai`) — provider-swappable via one env var; the adapter layer is real, but no route or feature calls it yet (no AI Front Desk / WhatsApp conversation flow exists yet)

## Repo structure

```
web/                    ← this folder: the TanStack Start frontend
├── src/
│   ├── routes/         ← file-based routes (TanStack Router)
│   ├── components/     ← shared UI, incl. shadcn/ui components
│   ├── hooks/          ← React Query hooks per domain
│   └── lib/api/        ← typed API client functions per domain
└── backend/            ← the Node/Express backend (see backend/README.md)
    ├── src/modules/    ← one folder per business domain
    └── prisma/         ← schema + migrations
```

### Route zones

- **Public marketing**: `/`, `/portal` (tenant onboarding)
- **Guest booking site** (public, per-tenant): `/{tenantSlug}/guest`, and `/rooms`, `/book`, `/checkout`, `/facilities`, `/dining`, `/spa`, `/experiences`, `/gallery`, `/faq`, `/policies`, `/contact` underneath it
- **Guest self-service portal** (public, not path-scoped): `/account`, `/account/login`, `/account/register`, plus room service / laundry / housekeeping / concierge / facilities / support pages once a stay grants access
- **Staff/Owner dashboard** (requires login): `/dashboard-login`, then `/dashboard` and its per-domain pages (reservations, frontdesk, housekeeping, kitchen, laundry, payments, reports, etc.), plus `/dashboard/owner/*` for owner-only cross-property views
- **Razzo Super Admin** (separate login/session entirely): `/platform-login`, `/platform`

## Getting started

Prerequisites: Node.js, [Bun](https://bun.sh), PostgreSQL, Redis (see [`backend/README.md`](backend/README.md) for backend setup first).

```bash
bun install
cp .env.example .env   # fill in VITE_API_URL to point at your running backend
bun run dev
```

Runs the frontend dev server (default `http://localhost:8080` — see the `dev` script in `package.json` for the actual port).

## Working agreement

This project is developed with tight tenant-isolation and no-double-booking
guarantees enforced at the database layer, not just in application code — see
`backend/prisma/schema.prisma` and `backend/prisma/migrations/` for the row-level
security policies and the exclusion constraint. The intended design principle
for any future AI-driven module is draft-and-approve — an AI agent proposes,
a human confirms, until that specific action type has a proven accuracy track
record — but no AI-driven feature is wired into a live user flow yet.
