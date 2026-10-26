# Razzo — Pilot Deployment Go / No-Go (v2: after P-Pilot-2 hardening)

**Prepared:** 2026-10-26 · **Release candidate:** `release/accommodation-pilot-staging` at `ef38f69` · **Nothing is deployed, pushed, or changed in any shared system.**
Companions: `RAZZO_PRIVATE_STAGING_RELEASE_PLAN.md` (v2: runbook, resources, secrets), `RAZZO_PILOT_CLIENT_DATA_CONFIRMATION_CHECKLIST.md`, `RAZZO_PILOT_CLIENT_DATA_CONFIRMATION_WORKBOOK.xlsx`, `RAZZO_PILOT_CLIENT_EXPLAINER.md`.

---

## 1. The decision

| Question | Decision | Why |
|---|---|---|
| Launch a **private staging** environment with **fictional data**? | **GO — once the four approvals S1–S4 below are given** | The release is hardened, tested and rehearsed. The remaining blockers are all external actions that need your approval, not engineering work. |
| Could staging accidentally charge a customer, send an STK prompt, or e-mail someone? | **No** | Integrations are switched off **fail-closed**; payments refuse before any record is written; the process **refuses to start** in staging if they are on. Tested with spies that fail on any outbound call. |
| Could staging and production share a login or signing secret? | **No, by construction and by test** | Own cookie names, host-only cookies, own signing secret (startup rejects weak/placeholder ones). A separate registrable domain is still recommended (§3 of the plan). |
| Will the existing production branch or servers change? | **No** | Verified: production branch unchanged; `deploy.sh` and CI identical; nothing in this work touches a server. |
| Load the **client's confirmed inventory** into staging? | **CONDITIONAL GO** | After staging exists, the client has answered the blocking questions and signed off the preview. None is answered today. |
| Real guests, bookings or money; tenants, rent, arrears, deposits, past records? | **NO-GO** | Not implemented and/or blocked by A5/A6 and payment/compliance approvals. The pilot is explicitly inventory-first. |
| Make staging public, or use it for anything but the named pilot users? | **NO-GO** | It stays behind an access policy. |

---

## 2. Technical gates

| # | Gate | State | Evidence |
|---|---|---|---|
| G1 | Release baseline isolated and complete | ✅ | Branch from `ea2b10e`; 125 migrations; production branch is an ancestor and unchanged |
| G2 | Builds | ✅ | Backend and frontend **clean** production builds exit 0 (140 s / 154 s); backend and frontend typechecks clean |
| G3 | Worker guard implemented | ✅ | `BACKGROUND_WORKERS_ENABLED=false` stops every background consumer; strict parsing; unit-tested |
| G4 | No real-world side effects when disabled | ✅ | Payments, webhook, e-mail, media upload/delete, AI, calendar sync all fail closed; zero outbound calls; no pending payment written |
| G5 | Cookie and signing isolation | ✅ | Prefix + host-only + strong-secret check; collision case tested; defaults unchanged |
| G6 | Startup validation | ✅ | Disabled mode needs no payment/media credentials and invents none; staging refuses live integrations |
| G7 | Security-sensitive and full regression | ✅ | Full backend suite 688 passed / 0 failed (37 files); frontend 258 passed; 17 + 14 new tests; 13/13 staging smoke on the compiled build; runbook role SQL and a non-superuser migrator verified |
| G8 | Migrations rehearsed (upgrade, fresh, restore) | ✅ | 118→125 and fresh 125 on PostgreSQL 16; restore 148/148 tables identical |
| G9 | Import acceptance on the release candidate | ✅ | 20/20 (previous package) |
| G10 | Runbook with exact commands | ✅ | Plan §7 (prepared; the Prisma-runner step and the Cloudflare steps are not executable until approved) |
| G11 | Resource plan | ✅ | Measured figures and a sizing recommendation, plan §4 |
| G12 | Client materials | ✅ | Workbook, checklist, explainer finalised (not sent) |
| G13 | Code can reach the server | ⬜ **S1** | Release branch is local only |
| G14 | Domain, tunnel, Access policy | ⬜ **S2** | Not created |
| G15 | Staging container provisioned | ⬜ **S3** | Does not exist |
| G16 | Secrets generated on the server | ⬜ **S4** | Not generated (none exists anywhere) |
| G17 | On-host backup, restore check, smoke tests | ⬜ after G15 | Part of the runbook |

**Staging can launch when G13–G16 (approvals S1–S4) are ticked.** Everything above them is done.

---

## 3. Prioritised readiness checklist

### 3.1 Safe to configure now (fictional or no data)
| Item | State |
|---|---|
| Owner registration → guided setup → Hotel / Lodge | 🟡 browser-verified earlier |
| Add units by count; review in Units | 🟡 browser-verified |
| Excel template → upload → preview → confirm (30 units in ~3 s) | 🟡 browser- and HTTP-verified |
| Hotel / Lodge booking and guest bill with **fictional guests** | 🟡 automated suites pass; demonstrate on staging |
| Roles and permissions with fictional staff | 🟡 navigation swept earlier |

### 3.2 Safe to import once the client has approved (inventory only)
Unit numbers, unit types and categories, capacities, **approved** per-night prices — gated on the client returning the workbook with the blocking answers (units 25/26, `29 A` spelling, `RESTA`/`BAR`, conference room / executive suite, buildings, prices). Buildings, furnishing, bedrooms, eligibility and any composite unit are added **by hand** afterwards. See the checklist.

### 3.3 Requires A4 (operational functionality for the other accommodation models)
Short-stay rental, serviced apartment and extended-stay **workflows** are unfinished (hand-over, turnover planning, service schedules, extensions, interim billing). They are described to the client as **in development** and are not demonstrated as working. Only hotel-style bookings are operational.

### 3.4 Requires A5 (tenancy functionality)
Residential rental: tenant and lease records, rent schedules, receipts, renewals, move-in/out. **Not implemented**; the client's monthly rent roll stays in their own records.

### 3.5 Requires A6 (accounting functionality)
Opening balances, arrears as receivables, deposits as liabilities (never revenue), historical payments, reports. **Not implemented**; rent arrears are never turned into guest-bill charges.

### 3.6 Requires payment and compliance approval
Live M-Pesa / Razzo Pay, eTIMS/VAT, a lawful basis and retention rule for guest ID data, any registration or notification obligations (legal advice, not assessed here), and the terms between Razzo and the client for a pilot holding their data. All **off** in staging.

---

## 4. Client onboarding readiness

| Item | State |
|---|---|
| Confirmation workbook | ✅ Final: 6 sheets; only the 30 unit numbers pre-filled (as the client writes them, `29 A`/`29 B`); dropdowns; no formulas; asks the eight things in the brief plus who can approve; rental terms explained in plain words (short stay / extended stay / residential rental); price column requires "confirmed correct today"; a sheet shows exactly what will and will **not** be loaded, with a per-item approval |
| Client-facing explainer | ✅ One page: what can be shown today, what is in development, what is off on purpose, what we need, what we will not do |
| Questions finalised | ✅ 12 questions, none answered by inference |
| Sending anything to the client | ⬜ **Not done — needs your separate approval (optional for staging)** |
| Client data received | ❌ None. No guest, tenancy or financial record has been read, copied or loaded anywhere; the only client-file content used is the unit-number column of their empty check-in template. |

**What the client is told:** Razzo can show their units set up properly, hotel-style bookings and guest bills (with made-up guests), and an easy way to get their list in; it cannot yet run tenants and rent, money owed, deposits, or the extended/short-stay rental workflows, and payments, e-mail, photos and booking-site links are switched off in the test copy on purpose.

---

## 5. Limited pilot scope (unchanged and still the recommendation)

**"Inventory-first pilot."** In: a private test copy; the client's confirmed rooms, types, capacities and approved prices; review and correction by the client; a supervised demonstration of hotel-style booking with fictional guests. Out: real guests, bookings, payments or cash; replacing any of the client's own records; tenants, rent, arrears, deposits; the unfinished rental models; production use.

**Stop conditions:** staging reachable by anyone off the allow-list; real personal or financial data entered; an inconsistent import (restore the pre-load backup into a new database and re-run).

---

## 6. The smallest set of approvals to launch private staging (S1–S4)

| # | Approval |
|---|---|
| **S1** | Push **only** `release/accommodation-pilot-staging` to the GitHub remote, plus a **read-only deploy key** for the server |
| **S2** | The staging **domain** (a separate registrable domain recommended), a **new** Cloudflare tunnel, and an **Access allow-list** of named e-mail addresses |
| **S3** | Provision the staging container (**4 GB RAM / 2 vCPU / 30 GB disk** recommended; paid hosting if applicable) and name its administrator |
| **S4** | A named operator generates all staging secrets **on the server**; no production secret is reused |

**Separate, optional, not required for staging:** sending the workbook and explainer to the client; migrating the shared development database (plan §8); fixing the live-mode blank webhook-secret weakness (plan §2.3, R1); adding the tests to CI.
