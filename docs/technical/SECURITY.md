# Cybersecurity Documentation

Sources for every claim in this document: `backend/src/modules/auth/authRoutes.ts`,
`backend/src/modules/auth/authMiddleware.ts`,
`backend/src/shared/http/sessionCookieOptions.ts`,
`backend/src/modules/public/publicRoutes.ts`, `backend/src/config/env.ts`,
`backend/package.json`, `.gitignore` (root, `backend/`, `web/`),
`docs/PROJECT_DOCUMENTATION.md`, `docs/Server_Documentation.md`, and
`.github/workflows/ci.yml`. Part A states only what was directly
confirmed in these sources. Part B states, with equal directness, what
was searched for and not found.

---

## Part A — The real, implemented security posture

### A.1 Authentication

Confirmed by reading `backend/src/modules/auth/authRoutes.ts` and
`authMiddleware.ts` in full.

- **Password hashing**: `bcryptjs` (`^3.0.3` in `backend/package.json`)
  is genuinely used, not just installed. `authRoutes.ts`'s login handler
  calls `bcrypt.compare(parsed.data.password, user.passwordHash)`
  against the stored `passwordHash` — passwords are never compared or
  stored in plaintext.
- **Session mechanism**: a signed JWT (`jsonwebtoken`, `^9.0.3`),
  containing `{ sub: userId, tenantId, role }`, expiring after 8 hours
  (`SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000`, and `expiresIn: "8h"` on
  the token itself). The token is set as an **httpOnly cookie**
  (`hc_session`, via `res.cookie(...)`) and is deliberately **never
  echoed in the JSON response body** — a code comment in `authRoutes.ts`
  states this explicitly: "there's nothing for client-side JS to lift
  into localStorage even by accident." `authMiddleware.ts` also accepts
  a `Bearer` header as a fallback specifically for non-browser callers
  (the `AI_SERVICE` role hitting the API directly, which has no cookie
  jar) — this is a deliberate, narrow accommodation, not a general
  alternate auth path.
- **Cookie security attributes** (`backend/src/shared/http/sessionCookieOptions.ts`):
  `httpOnly: true` in every deployment shape the code handles. `secure`
  is `true` whenever cookies must cross sites (`CROSS_SITE_COOKIES=true`)
  or in production for the same-domain case (`secure:
  process.env.NODE_ENV === "production"`); it is `false` only for the
  `localhost` development case, where browsers require it. `sameSite`
  is `none` (cross-site) or `lax` (same-site/subdomain) depending on
  deployment shape, never the more permissive default.
- **Session revocation**: `role` is embedded in the token at login time
  and trusted for the token's full lifetime — a code comment in
  `authMiddleware.ts` states plainly that "role changes take effect on
  next login," which is a pre-existing property of the system, not a
  new gap. There is no server-side session/token revocation list found
  in the code; logout (`POST /auth/logout`) clears the cookie
  client-side but does not invalidate the JWT itself, so a copied token
  would remain valid until its own 8-hour expiry. This is a real,
  specific limitation worth naming rather than assuming away.
- **Password reset flow**: a guest-facing password reset flow exists —
  `backend/src/modules/guestAuth/passwordResetEmailTemplate.ts` and
  logic in `guestAuthService.ts` — sending a reset link by email via
  whichever email provider is configured. A repo search for
  staff-facing password reset (as opposed to the guest portal's) found
  no dedicated staff "forgot password" route or service; staff account
  credential recovery, if needed, was not located in code during this
  review and should be confirmed directly with whoever administers
  staff accounts rather than assumed to exist.

### A.2 Authorization

The full mechanics — Postgres row-level security for tenant isolation,
`attachPropertyContext` for branch isolation, and the role/permission
model — are documented in depth in
[`../PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) §2.1–2.2 and
§2.7, and are not re-derived here. The one claim worth stating plainly
in a security document, because it is the single most security-relevant
architectural fact about this system:

> **Cross-tenant data leakage is a database-enforced impossibility in
> this system, not just an application discipline.** Every tenant-scoped
> table has Postgres row-level security enabled with `FORCE ROW LEVEL
> SECURITY`, comparing each row's `tenantId` against a session-scoped
> Postgres variable (`app.current_tenant_id`) that the application sets
> once per transaction via `withTenant()`. Even a missing `WHERE
> tenantId = ...` clause in application code — a real, ordinary class of
> bug — cannot leak another tenant's rows, because Postgres itself, not
> application code, is what's filtering. See `PROJECT_DOCUMENTATION.md`
> §2.1 for the exact migration SQL and code path.

Branch-level isolation (`attachPropertyContext`, restricting an
ordinary staff member to their own `Staff.primaryPropertyId`) is an
**application-layer** control, not a database-level one — this
distinction matters and is stated explicitly in
`PROJECT_DOCUMENTATION.md` §2.2. That document is also the source for
the real cross-branch security bug found and fixed this session,
summarized in A.4 below as a case study.

### A.3 Input validation

Confirmed via direct code search: `zod` (`^4.4.3` in
`backend/package.json`) is genuinely used for request validation, not
just installed. A non-exhaustive but representative sample of routers
importing `z` from `"zod"` and parsing request bodies against a schema
before touching the database: `authRoutes.ts` (`loginSchema`),
`tenantRoutes.ts`, `permissionRoutes.ts`, `pricingRoutes.ts`,
`guestPortalRoutes.ts`, `businessUnitRoutes.ts`, `equipmentRoutes.ts`,
`inventoryTransferRoutes.ts`, `recipeRoutes.ts`, and `publicRoutes.ts`
(the unauthenticated guest-booking router — see A.4). The pattern is
consistent: `schema.safeParse(req.body)`, returning a `400` with
`parsed.error.flatten()` on failure rather than letting malformed input
reach service/database code. This is a real, applied pattern across the
backend, not an isolated instance.

### A.4 Rate limiting

Confirmed via direct code read: `express-rate-limit` (`^8.5.2` in
`backend/package.json`) is configured in
`backend/src/modules/public/publicRoutes.ts` — the router handling
unauthenticated guest browsing and booking, which a code comment there
explains is rate-limited "on top of the room-lock + exclusion-constraint
protection that `createReservation` already guarantees regardless of
caller":

```ts
const browseLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300 });
const writeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
```

That is, read-only public browsing is capped at 300 requests per 15
minutes per limiter key, and writes (bookings) at 20 per 15 minutes.

Regarding a production `X-Forwarded-For`/trust-proxy warning:
`docs/Server_Documentation.md` was read in full for this document, and
no such warning, log excerpt, or `trust proxy` configuration appears
anywhere in it, nor does `app.set("trust proxy", ...)` appear anywhere
in `backend/src`. **This claim could not be verified and is not
repeated here as fact.** If such a warning exists in a production log
the repository does not currently capture, that log evidence — not this
document — is the place to record it; until then, whether
`express-rate-limit`'s IP-keying is correctly trust-proxy-aware behind
the Cloudflare Tunnel + Nginx chain described in A.6 is an open
question worth the owner confirming directly (a misconfigured trust
proxy setting would cause the rate limiter to key on Nginx's own
internal address rather than the real client IP, effectively merging
every visitor into one shared limit).

### A.5 Transport security

Per `docs/Server_Documentation.md` §3 and
[`docs/technical/INFRASTRUCTURE.md`](INFRASTRUCTURE.md) §2.3–2.4
(reproduced here, not re-derived): the site is reached exclusively
through a **Cloudflare Tunnel** (`cloudflared.service`, an
outbound-only connection from the server to Cloudflare's edge) — the
container has no public inbound port for these domains at all.
`INFRASTRUCTURE.md` states plainly that Nginx "is not, itself, doing
TLS termination for public internet traffic, because public traffic
never reaches this container directly." Based on what is actually
documented: **TLS termination for the public-facing connection happens
at Cloudflare's edge**, not at Nginx on this server. This is stated as
what the documentation shows, not assumed from how such setups usually
work.

### A.6 Secrets handling

- `.env` is excluded from git in both `backend/.gitignore` and
  `web/.gitignore`, confirmed by reading both files directly. Only
  `.env.example` (placeholder values) is tracked.
- `git ls-files` was run against this repository for this document and
  returned no `.env` file anywhere in the tracked file list — only the
  two `.env.example` files.
- A direct code read of `backend/src/config/env.ts` (all credentials
  pulled through `process.env`, most via a `required(name)` helper that
  throws if the variable is missing) confirms every secret category
  listed in [`ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md) is sourced
  from the environment, not hardcoded.
- A targeted search of `backend/src` for hardcoded API-key- or
  secret-shaped string literals returned no matches.
- **One real finding worth flagging plainly, though it is not a leaked
  production secret**: `backend/.env.example` line 18 sets
  `MPESA_PASSKEY=bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919`
  and line 17 sets `MPESA_SHORTCODE=174379` — real-looking values,
  unlike every other credential field in the same file, which is a
  placeholder string like `get-from-developer.safaricom.co.ke`. These
  two specific values match Safaricom's own publicly published Daraja
  **sandbox** test credentials (the same shortcode and passkey appear
  throughout Safaricom's own developer documentation and virtually
  every public M-Pesa sandbox tutorial) — they are not believed to be a
  live production secret. That said, this is a real inconsistency in
  the template file worth the owner's attention: every other field in
  `.env.example` is a placeholder instructing the reader where to get a
  real value, and these two are not, which is exactly the kind of
  pattern that can normalize committing a real value to the same file
  later without anyone noticing the difference.

### A.7 Case study — the real cross-branch access bug found this session

This is documented in full in `docs/PROJECT_DOCUMENTATION.md` §2.2 and
`docs/Server_Documentation.md`; summarized here as a concrete,
real example of the SDLC catching a genuine security defect through
testing rather than assumption:

Three routes in `backend/src/modules/businessUnits/businessUnitRoutes.ts`
(`GET /my-business-units`, `POST /business-units/:id/install`,
`PATCH /business-units/:id`) predated the `attachPropertyContext`
mechanism and had never been migrated onto it — they still used an
older helper (`resolvePropertyContext`) that confirmed a requested
branch belonged to the caller's own **tenant**, but never checked it
belonged to the caller's own **branch**. Found through live testing on
a side-by-side test deployment: a Front Desk staff account, restricted
to one branch, could successfully request a *different* branch's active
Business Unit list — and install or change Business Unit status at that
other branch — by simply passing that branch's `propertyId` directly,
receiving a genuine `200` with real data instead of a refusal.

This is precisely the class of defect Postgres row-level security
**cannot** catch: the requester genuinely belonged to the correct
tenant, so RLS's tenant-scoping was fully satisfied at every step; only
branch-scoping (a deliberate application-layer check, not a database
constraint) could have caught it, and until this fix, three routes
never called it. Root-caused, fixed by switching all three routes to
`attachPropertyContext` (matching the pattern already used everywhere
else in the backend), and verified: a follow-up search confirmed no
other backend route still called the older `resolvePropertyContext`
directly, so this was an isolated gap, not a systemic pattern; the fix
was also confirmed not to break the normal case (a staff member
checking their own branch still works); and asking for a different
branch is now flatly refused with a `403` and a clear message.

---

## Part B — What's explicitly NOT yet in place

**Status: NOT YET IN PLACE.** Everything below was searched for
directly in this repository. Where the search found nothing, that is
stated as a real, current gap — not softened, and not filled in with
invented policy.

- **Automated dependency-vulnerability scanning: not yet in place.**
  `.github/workflows/` contains exactly one file, `ci.yml`, and it runs
  only typecheck/build steps (`npx prisma generate`, `npm run build` for
  the backend; `bunx tsc --noEmit`, `bun run build` for the frontend) —
  no `npm audit`, no Dependabot config (`.github/dependabot.yml` does
  not exist in this repository), no Snyk or equivalent step. Neither
  `backend/package.json` nor `web/package.json` defines an `audit`
  script. This is a real, current gap: a known-vulnerable dependency
  would not be flagged by anything currently running in this
  repository's CI.
- **Formal penetration test: no record found.** No penetration-test
  report, findings document, or reference to one exists anywhere in
  this repository or in either of the two documents this review is
  grounded in.
- **Documented incident response plan: not yet in place.** No
  incident-response document, on-call rotation, or contact list exists
  in this repository. This is a real gap the business should close —
  today, if a security incident occurred, there is no written procedure
  in this codebase for who gets notified, in what order, or what steps
  to take first.
- **Documented security policy / vulnerability-disclosure process: not
  yet in place.** No `SECURITY.md` existed at the repository root
  before this document (this file lives under `docs/technical/`, as an
  internal technical reference, not a public disclosure policy), and no
  vulnerability-disclosure email, form, or process is referenced
  anywhere in the repository.
- **No CISO, named security contact, incident-response phone tree, or
  compliance certification (SOC 2, ISO 27001, PCI-DSS, or otherwise)
  exists anywhere in this repository.** None is invented here. If any
  of these exist as real, external-to-this-repo facts (an actual named
  security lead, an actual certification in progress), that is
  information only the business can supply — see the `NEEDS INPUT`
  rows in [`ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md) for the
  matching register entries once that information exists.
- **Security headers (e.g. a `helmet`-equivalent middleware): not
  found.** `backend/package.json` does not list `helmet` or an
  equivalent security-headers package among its dependencies, and no
  manual `Content-Security-Policy`/`X-Frame-Options`/etc. header-setting
  code was found in `backend/src/server.ts`. This is worth the owner's
  attention as a low-effort, real hardening gap — distinct from, and in
  addition to, the transport-layer protection Cloudflare already
  provides (A.5).
- **No automated secret-scanning (e.g. gitleaks, truffleHog) found** in
  `.github/workflows/` or as a pre-commit hook in the repository. The
  spot-check in A.6 was a manual, one-time check performed for this
  document, not a running, repeatable control.
