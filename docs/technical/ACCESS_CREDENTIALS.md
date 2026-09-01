# Access and Credential Management

Status of this document: **Part A is code-derived and can be trusted as
accurate to the codebase at the time of writing. Part B is a live
register — its technical columns are code-derived, its organizational
columns are explicitly unfilled and marked `NEEDS INPUT`.** Neither part
should be read as a completed compliance artifact; see
[`SECURITY.md`](SECURITY.md) for what security controls do and do not
exist around these credentials.

Sources: `backend/.env.example`, `web/.env.example`,
`backend/src/config/env.ts`, `docs/PROJECT_DOCUMENTATION.md` (permissions
model, §2.7; branch isolation, §2.2), and
`docs/Server_Documentation.md` (server access facts, Appendix A). Every
claim below traces to one of these; nothing here is inferred from naming
conventions alone.

---

## Part A — What the code actually shows

### A.1 Credential inventory

Every category below is read directly from `backend/.env.example` (the
backend's full credential surface — the file the real, non-example
`.env` on the server is a filled-in copy of) and `web/.env.example` (the
frontend's, which carries no secrets at all — see A.2). "Sensitivity" is
a rough, code-derived judgment: whether the value alone grants a
capability an attacker could exploit (payment forgery, data access,
impersonation), versus a value that is public-facing configuration with
no exploit value on its own.

| Category | Credential(s) | What it's for | Sensitivity | Consumed in |
|---|---|---|---|---|
| **Database** | `DATABASE_URL` (app_user, RLS-scoped), `DIRECT_DATABASE_URL` (postgres superuser, used by Prisma migrations) | Connects the backend to PostgreSQL. `DIRECT_DATABASE_URL` carries superuser credentials capable of bypassing row-level security entirely. | High — `DIRECT_DATABASE_URL` in particular is effectively a master key to every tenant's data at once | `backend/src/config/env.ts` (`required("DATABASE_URL")`); Prisma reads `DIRECT_DATABASE_URL` via `prisma/schema.prisma`'s `directUrl` |
| **Cache / event bus** | `REDIS_URL` | Room/facility booking locks, permission/role/business-unit caches, the domain-events Stream | Medium — compromise could disrupt booking-lock integrity or leak cached permission data, but Redis holds no durable guest PII on its own | `backend/src/config/env.ts` |
| **Auth / session** | `JWT_SECRET` | Signs and verifies every staff session token (see `SECURITY.md` §A.1) | Critical — anyone holding this value can mint a valid session for any user, any tenant, any role | `backend/src/config/env.ts`, `backend/src/modules/auth/authRoutes.ts`, `backend/src/modules/auth/authMiddleware.ts` |
| **Payment provider — M-Pesa Daraja** | `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_ENVIRONMENT`, `MPESA_CALLBACK_BASE_URL` | Authenticates to Safaricom's Daraja API to initiate and confirm M-Pesa payments | High — consumer secret and passkey together can forge or intercept payment requests against the configured shortcode | `backend/src/config/env.ts` (`mpesa` block); `backend/src/modules/payments/mpesaClient.ts`, `paymentService.ts` |
| **Email provider — Gmail SMTP** | `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `GMAIL_FROM_ADDRESS` | Sends guest portal activation and password-reset emails (current default provider) | Medium-High — an app password can send email as the configured Gmail account, including to guests, which has phishing/impersonation potential | `backend/src/config/env.ts` (`email.gmail`); `backend/src/shared/email/email.ts` |
| **Email provider — Resend** | `RESEND_API_KEY`, `RESEND_FROM_ADDRESS` | Alternate transactional email transport, selected via `EMAIL_PROVIDER=resend` | Medium-High — same impersonation/send-as-domain risk as any email API key | `backend/src/config/env.ts` (`email.resend`); `backend/src/shared/email/email.ts` |
| **Email provider — Brevo SMTP** | `BREVO_SMTP_HOST`, `BREVO_SMTP_PORT`, `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD`, `BREVO_FROM_ADDRESS` | Production's actual email transport (per `docs/Server_Documentation.md`, "Fix 1" of the migration) | Medium-High — same category as Gmail/Resend above | `backend/src/config/env.ts` (`email.brevo`); `backend/src/shared/email/email.ts` |
| **AI/LLM provider — Gemini** | `GEMINI_API_KEY`, `GEMINI_MODEL` | Powers AI Operations Intelligence (daily ops summary, housekeeping priority) when `LLM_PROVIDER=gemini`, the current default | Medium — a leaked key allows spending against the account's Google AI Studio quota/billing, and could be used to exfiltrate whatever data is sent to it (see `SECURITY.md` for what data actually is/isn't sent) | `backend/src/config/env.ts` (`llm.gemini`); `backend/src/modules/ai/providers/geminiAdapter.ts` |
| **AI/LLM provider — Groq** | `GROQ_API_KEY`, `GROQ_MODEL` | Alternate LLM provider, selectable via `LLM_PROVIDER=groq` | Medium — same category as Gemini | `backend/src/config/env.ts` (`llm.groq`); `backend/src/modules/ai/providers/groqAdapter.ts` |
| **AI/LLM provider — Anthropic** | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Alternate LLM provider, selectable via `LLM_PROVIDER=anthropic` | Medium — same category as Gemini | `backend/src/config/env.ts` (`llm.anthropic`); `backend/src/modules/ai/providers/anthropicAdapter.ts` |
| **Media** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Uploads/serves guest-facing and staff-uploaded photos/media (replaced local-disk storage specifically because Render's filesystem doesn't persist across redeploys, per a code comment in `env.ts`) | Medium — a leaked API secret allows uploading/deleting media under this Cloudinary account | `backend/src/config/env.ts` (`cloudinary`); the media module referenced there |
| **CORS / domain config** | `SITE_DOMAIN`, `FRONTEND_URL`, `ADDITIONAL_ALLOWED_ORIGINS`, `CROSS_SITE_COOKIES` | Which browser origins the backend accepts, and how the session cookie's `Domain`/`SameSite` are scoped (see `backend/src/shared/http/sessionCookieOptions.ts`) | Low — public-facing configuration, not a secret; misconfiguration is a functional/security-hygiene risk, not a credential leak | `backend/src/config/env.ts` |
| **Frontend build-time config** | `VITE_API_URL`, `VITE_SITE_DOMAIN`, `VITE_FORCE_ZONE` | Which backend the built frontend talks to, and which UI "zone" (admin/frontdesk/super) it renders as | None — these are baked into the public JS bundle at build time; there is nothing secret about them by design | `web/.env.example`; consumed throughout `web/src` |

### A.2 A finding worth flagging: `web/.env.example` carries no secrets at all

This was confirmed directly by reading the file in full. It contains
only `VITE_API_URL`, `VITE_SITE_DOMAIN`, and a commented-out
`VITE_FORCE_ZONE`. This is expected and correct for a Vite/TanStack
Start frontend — anything prefixed `VITE_` is bundled into the public
JS shipped to every browser, so no real secret should ever live there.
All genuine secrets in this system live exclusively in `backend/.env`.

### A.3 A discrepancy worth the owner's attention: Brevo isn't in `backend/.env.example`

`backend/src/config/env.ts` reads `BREVO_SMTP_HOST`,
`BREVO_SMTP_PORT`, `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD`, and
`BREVO_FROM_ADDRESS`, and `docs/Server_Documentation.md` states
production actually sends email through Brevo. But
`backend/.env.example` (read in full for this document) lists only
`EMAIL_PROVIDER`, the `gmail` block, and the `resend` block — it does
not list any `BREVO_*` variable as a template entry. A developer setting
up a fresh environment from `.env.example` alone would have no
indication Brevo is an option, let alone the production default. This
is a documentation/template gap, not a security issue, but it's exactly
the kind of thing this register exists to surface.

### A.4 Application-level access model (summary — see `PROJECT_DOCUMENTATION.md` for full depth)

This system's access control is **role-based and tenant-data-driven**,
not a hardcoded enum. Full mechanics live in
[`../PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) §2.7
(permissions model) and §2.2 (branch isolation) — summarized here only
to the depth this credential register needs:

- **`Role`** and **`RolePermission`** (Postgres tables) define, per
  tenant, which of nine seeded roles (`OWNER`, `GM`, `FRONT_DESK`,
  `HOUSEKEEPING`, `KITCHEN`, `LAUNDRY`, `SECURITY`, `ACCOUNTING`,
  `AI_SERVICE`) can act on which resource. This is configured per
  tenant by that tenant's own Owner, not by a platform-wide constant.
- **`bypassesPermissionChecks`** is a flag on the `Role` row itself.
  Today it is set for exactly two roles: **`OWNER`** (so an Owner can
  never lock themselves out of their own organization by misconfiguring
  the permission grid) and **`AI_SERVICE`** (the account backing the AI
  Operations Intelligence features — not a human staff account an Owner
  provisions through the ordinary staff form, so it is deliberately kept
  out of the configurable grid entirely).
- **`attachPropertyContext`** (`backend/src/shared/http/propertyContext.ts`)
  is the middleware that scopes an ordinary staff member to exactly one
  branch (`Staff.primaryPropertyId`) once that assignment exists, and
  flatly refuses (`403`) a request for any other branch rather than
  silently substituting the correct one. Any user whose Role
  bypasses permission checks, or who has no branch assignment at all,
  is unrestricted. See `PROJECT_DOCUMENTATION.md` §2.2 for the full
  mechanism, including the real cross-branch access bug found and fixed
  this session (also covered from the security angle in
  [`SECURITY.md`](SECURITY.md)).

### A.5 Server access (known facts, from `Server_Documentation.md`)

Reproduced here, not re-derived — `docs/Server_Documentation.md`
Appendix A is the source of truth:

| Fact | Detail |
|---|---|
| Server | Proxmox LXC container `razzo-stays` (~1GB RAM, ~20GB disk); hosts other, unrelated projects too — `razzo-stays` is the only one relevant here |
| Linux user | `razzo` — the account the application code is owned by (`sudo chown -R razzo:razzo razzo-hms-new` was used when cloning the new code onto the server) and that runs the routine deploy sequence |
| `sudo` usage | Used for specific admin operations: moving directories during the folder swap (`sudo mv /var/www/razzo-hms ...`), and invoking the Postgres superuser for backups and for the temporary `BYPASSRLS` grant during migration replay (`sudo -u postgres pg_dump ...`, `ALTER ROLE app_user BYPASSRLS` / `NOBYPASSRLS`) |
| Postgres application role | `app_user` — subject to row-level security, not a superuser; this is the role the running application actually connects as |
| Postgres superuser | Used only for specific, documented operations: the `pg_dump` backups, and the one `BYPASSRLS` incident during migration (granted, used for one `prisma migrate deploy`, immediately revoked, verified with `rolbypassrls = f` afterward) |
| Process manager | PM2, running two processes (`razzo-hms-backend` on port 4001, `razzo-hms-frontend` on port 3000) as the `razzo` user |
| Web server | Nginx, config at `/etc/nginx/sites-enabled/` |
| Public reachability | No direct public inbound port on the container — traffic reaches it only via a Cloudflare Tunnel (`cloudflared.service`); the tunnel-to-domain mapping is configured in Cloudflare's own dashboard, which this session did not have login access to |

No further detail on *who* holds the `razzo` Linux account's login
credentials, the Postgres superuser password, or Cloudflare dashboard
access exists in either source document — those are exactly the facts
Part B below asks the business to supply.

---

## Part B — Access & Credential Register (live document — fill in as owners are assigned)

> **This is a live document, not a one-time snapshot.** The three
> code-derived columns below (`Credential/System`, `Category`, `Where
> stored`) will stay accurate as long as the codebase does. The four
> `NEEDS INPUT` columns are intentionally left blank with that literal
> placeholder text — they describe organizational facts (who has
> access, how often to rotate, when it was last rotated, who owns it)
> that only the business can supply, and this document does not guess
> at them.
>
> **A security- or audit-worthy version of this register must never
> contain the actual secret values themselves** — only pointers to
> where they live (the server's `backend/.env` file, a password
> manager entry, a provider dashboard). Nothing in the table below is a
> real credential value; every "Where stored" entry names an
> environment-variable key or a location, never a value.

| Credential/System | Category | Where stored (env var name) | Who currently has access | Rotation schedule | Last rotated | Owner/responsible person |
|---|---|---|---|---|---|---|
| Database (app role) | Database | `DATABASE_URL` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Database (superuser / direct) | Database | `DIRECT_DATABASE_URL` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Redis | Cache / event bus | `REDIS_URL` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Session signing key | Auth / session | `JWT_SECRET` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| M-Pesa Daraja | Payment provider | `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Gmail SMTP | Email provider | `GMAIL_USER`, `GMAIL_APP_PASSWORD` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Resend | Email provider | `RESEND_API_KEY` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Brevo SMTP | Email provider (production default, per `Server_Documentation.md`) | `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD` (backend `.env` — not currently templated in `.env.example`, see A.3) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Gemini (Google AI Studio) | AI/LLM provider | `GEMINI_API_KEY` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Groq | AI/LLM provider | `GROQ_API_KEY` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Anthropic | AI/LLM provider | `ANTHROPIC_API_KEY` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Cloudinary | Media | `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (backend `.env`) | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Server SSH / Linux login (`razzo` user) | Server access | Not an env var — server-side credential | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Postgres superuser password | Server / database access | Not an env var — server-side credential, used via `sudo -u postgres` | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| Cloudflare dashboard | Infrastructure / DNS-tunnel routing | Not an env var — third-party dashboard login | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| GitHub — `fredfritz5/lux-core-suite` | Source control | Not an env var — GitHub account/org access | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |
| GitHub — `Razzo-Africa-Ltd/razzo-hms` and `Razzo-Africa-Ltd/Razzo-Stay` | Source control | Not an env var — GitHub org access | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT | NEEDS INPUT |

### What "Owner" should mean once filled in

Not a guess at process — a note on what each column is asking for, so
whoever fills this in fills it in consistently:

- **Who currently has access**: named individuals or roles (e.g. "CTO,
  lead backend engineer"), not "the team."
- **Rotation schedule**: how often this credential should be rotated as
  a matter of policy (e.g. "every 90 days," "on staff departure only").
  No schedule exists today for anything in this system — none should be
  invented here.
- **Last rotated**: a real date, updated every time it actually happens.
- **Owner/responsible person**: the one person accountable for this
  credential existing safely and being rotated on schedule — not a
  team name.
