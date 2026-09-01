# Razzo Stay — Hospitality Core

Multi-Business-Unit hospitality management platform: guest booking,
front desk, housekeeping, and independent operational modules
(Restaurant, Bar, Café, Spa, Gym, Conference & Events, Laundry, Pool &
Recreation, Airport Transfers) alongside Accommodation, all under one
Organization / Branch structure with database-enforced tenant and
branch isolation.

This is the live codebase behind `stay.razzorisiti.com`.

## Repository layout

```
backend/   Node.js / TypeScript API — modular monolith, one module per domain
web/       TanStack Start frontend — guest site, owner/GM dashboard, staff apps
docs/      Server & deployment documentation
```

`backend/` and `web/` are independently versioned Node projects (their
own `package.json`, `node_modules`, lockfile) that happen to live in one
repository and deploy together. There is intentionally no shared
top-level `src/` or monorepo package manager — see
[docs/Server_Documentation.md](docs/Server_Documentation.md) for the
history of why this layout was chosen over the alternatives tried
earlier.

## Tech stack

- **Backend**: Node.js / TypeScript, Express, Prisma → PostgreSQL, Redis
  (holds, caching, event bus), transactional-outbox event bus for
  cross-module reactions.
- **Database**: PostgreSQL. Every tenant-scoped table carries a
  `tenant_id` enforced by Postgres row-level security — tenant and
  branch isolation are database guarantees, not just application-layer
  checks. The reservation ledger's no-double-booking rule is a Postgres
  exclusion constraint (`EXCLUDE USING gist`), rejected at the data
  layer itself.
- **Frontend**: TanStack Start (Vite + React 19 + TanStack Router/Query,
  TypeScript), shadcn/ui (Radix primitives), Tailwind CSS, GSAP for
  motion. Package manager: Bun.
- **Integrations**: WhatsApp Business API and the Anthropic API (AI
  Front Desk / Operations Intelligence), M-Pesa Daraja (Paybill/Till),
  KRA eTIMS, iCal/ICS OTA sync behind a Channel Adapter interface.

## Local development

### Backend

```bash
cd backend
npm install
cp .env.example .env   # fill in real values — never commit .env
npx prisma migrate deploy
npm run dev             # tsx watch src/server.ts, http://localhost:4001
```

### Frontend

```bash
cd web
bun install
cp .env.example .env
bun run dev              # vite dev, http://localhost:3000
```

## Building

```bash
cd backend && npm run build   # tsc → dist/
cd web && bun run build       # vite build → build/
```

## Deployment

Production runs on a single small server, both processes supervised by
PM2 behind Nginx and a Cloudflare Tunnel. The full deployment history,
every incident hit along the way and how it was fixed, and a technical
command reference (backup, PM2, Prisma migrations, the routine deploy
sequence) all live in
[docs/Server_Documentation.md](docs/Server_Documentation.md).

For a routine deploy of an already-tested change, see
[scripts/deploy.sh](scripts/deploy.sh) — the same sequence documented
there, as a runnable script.

## Safety rules for anyone changing this codebase

These apply to the production database and server, not just as
suggestions:

- Never run `prisma migrate reset` or a blind `prisma db push` against
  the real database.
- Never drop or truncate production tables directly.
- A migration that bulk-writes across existing tenants must set
  `app.current_tenant_id` per row (row-level security will otherwise
  reject it) — see the RLS section in
  [docs/Server_Documentation.md](docs/Server_Documentation.md).
- Back up before anything structurally risky:
  `sudo -u postgres pg_dump -d hospitality_core -F c > ~/backups/hospitality_core_$(date +%Y%m%d_%H%M%S).dump`
