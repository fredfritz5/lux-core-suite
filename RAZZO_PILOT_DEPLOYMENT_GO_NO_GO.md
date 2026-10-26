# Razzo — Pilot Deployment Go / No-Go

**Prepared:** 2026-10-26 · **Release candidate:** branch `release/accommodation-pilot-staging` (see the release plan for the exact commit) · **Nothing is deployed.**
Companion documents: `RAZZO_PRIVATE_STAGING_RELEASE_PLAN.md`, `RAZZO_PILOT_CLIENT_DATA_CONFIRMATION_CHECKLIST.md`, `RAZZO_PILOT_CLIENT_ONBOARDING_READINESS.md`.

---

## 1. The decision, in one table

| Question | Decision | Why |
|---|---|---|
| Stand up a **private staging** environment with **fictional data** for a supervised demonstration? | **GO — once approvals A1–A5 are given** | The release candidate builds, boots, migrates (fresh and upgrade) and passes a 20-check import acceptance; the restore procedure is rehearsed; integrations can be disabled by configuration. |
| Load the **client's confirmed room and apartment inventory** into staging? | **CONDITIONAL GO** | Only after (a) staging exists, (b) the client returns the confirmation workbook with the blocking questions answered, and (c) the client signs off the import preview. Today **none** of the blocking questions is answered. |
| Let the client run **real guests, real bookings or real money** through Razzo? | **NO-GO** | Not an inventory problem: payments/compliance approvals, accounting (A6) and the unfinished operating models are not delivered, and staging is not a production environment. |
| Import tenants, rent balances, arrears, deposits, past payments, guest records or past reservations? | **NO-GO** | Not implemented and/or blocked by A5/A6 and a data-protection decision. |
| Expose staging publicly or use it for anything other than the named pilot users? | **NO-GO** | Staging must stay behind an access policy. |
| Touch production, or migrate the shared development database, in this package? | **NO-GO (not done)** | Needs your explicit approval; the exact request is in the release plan §4.1. |

---

## 2. Technical go / no-go gates for launching private staging

| # | Gate | State | Evidence / what flips it |
|---|---|---|---|
| G1 | Release baseline identified and isolated | ✅ Done | Branch from the latest verified commit; production branch is an ancestor; clean worktree used for verification |
| G2 | Release compiles and builds | ✅ Done | Backend typecheck exit 0; frontend production build exit 0 (clean release worktree) |
| G3 | All required migrations present, ordered, safe | ✅ Done | 7 additive migrations on top of 118; rehearsed (backfills exact, nothing lost, RLS intact) |
| G4 | Fresh install and upgrade converge | ✅ Done | Identical schema shape (1,894 columns / 711 constraints / 444 indexes / 32 triggers / 161 policies) |
| G5 | Backup and restore rehearsed | ✅ Done (local) | 148 / 148 tables identical after restore. **Not yet done on the staging host.** |
| G6 | Import acceptance on the release candidate | ✅ Done | 20 / 20; 30 units in 2.6 s; limits behave as designed |
| G7 | Tenant and property isolation | ✅ Done | Second organization: 404 on job, result file, confirm and foreign property id; RLS verified as `app_user` |
| G8 | Integrations cannot reach the outside world | ✅ By configuration | Backend started and served with fake credentials and a closed-port gateway; no e-mail/LLM credentials |
| G9 | Staging environment exists | ⬜ **Blocked on A3** | Container not provisioned |
| G10 | Domain and cookie isolation decided | ⬜ **Blocked on A2** | Risk R1 in the release plan |
| G11 | Staging secrets generated on the server | ⬜ **Blocked on A5** | — |
| G12 | Access restricted to named users | ⬜ **Blocked on A2/A3** | Cloudflare Access policy before the DNS record is published |
| G13 | Background-worker behaviour decided | ⬜ **Blocked on A4** | Release always starts workers; they are idle without integrations |
| G14 | Code can reach the server | ⬜ **Blocked on A1** | No pushed branch contains this work |
| G15 | On-host restore check, monitoring, nightly backup | ⬜ After G9 | Part of the runbook |
| G16 | CI runs the tests | ⬜ Recommended, not required for staging | Today CI only typechecks and builds |

**Staging can be launched when G9–G14 are ticked.** G1–G8 are already satisfied.

---

## 3. Prioritised readiness checklist

Legend: ✅ ready · 🟡 ready for a controlled pilot · ⬜ not started/not possible · ⛔ blocked.

### 3.1 Safe to configure now (no client data, fictional or no records)

| Priority | Item | State |
|---|---|---|
| P0 | Private staging environment build-out (once approved) | ⬜ awaiting A1–A5 |
| P0 | Owner registration, property, guided setup, choose "Hotel / Lodge" | 🟡 browser-verified |
| P0 | Add units by count (e.g. 12 + 8) and review in Units | 🟡 browser-verified |
| P0 | Excel template download → upload → preview → confirm → verify (fictional) | 🟡 browser- and HTTP-verified, ~30 and 500 rows |
| P1 | Roles and permissions walk-through (Front Desk, Housekeeping, Accounting) with **fictional** staff | 🟡 earlier UX-4 sweep covered navigation; not re-run on staging |
| P1 | Hotel / Lodge reservation → folio flow with **fictional guests** | 🟡 automated suites pass; not re-demonstrated in this package |
| P1 | Setting an uptime check, log review routine, and the weekly restore check | ⬜ with the environment |
| P2 | Rate plans and commercial policies (A3b) with fictional values | 🟡 migrations rehearsed; screens not re-verified here |

### 3.2 Safe to import **once the client has approved** (inventory only)

| Priority | Item | Gate before it is entered |
|---|---|---|
| P0 | Room Types: name, category, nightly price, adults/children | Client-confirmed types and per-night prices (PQ-09) |
| P0 | Rooms: label, type, floor | Client-confirmed list (PQ-01, PQ-06), spelling of `29 A`/`29 B`, outcome of 25/26 (PQ-03), `RESTA`/`BAR` and conference room decisions (PQ-04/05) |
| P1 | Buildings and units assigned to them (by hand) | PQ-02 answered |
| P1 | Furnishing, bedrooms, bathrooms, eligibility per unit (by hand) | Per-unit answers; only Hotel / Lodge is bookable |
| P1 | Composite unit for 25/26 (by hand), if applicable | PQ-03 answered |

### 3.3 Requires A4 (operational functionality for the other accommodation models)

Short-Stay Rental, Serviced Apartment and Extended Stay: booking and attribution, arrival/handoff, turnover planning, service schedules, stay extensions and interim billing, OTA confirmation. **These workflows are unfinished.** Razzo labels those models "not operational yet", and nothing in this pilot may present them as working. A client unit that is let by the month, or as a serviced stay, is **not** supported for bookings today. ⛔

### 3.4 Requires A5 (tenancy functionality)

Tenant and lease records, rent schedules, receipts, residential rental workflows, renewal/notice/move-in/move-out, deposit liability tracking. The client's monthly rent roll and "unfurnished rental" rows belong here. **Not implemented.** ⛔ Hotel reservations and guest bills must not be used as a stand-in for a tenancy or rent ledger.

### 3.5 Requires A6 (accounting functionality)

Opening balances, arrears as receivables, deposits as liabilities (never revenue), historical payments, reconciliation, financial and expenditure reports, VAT. **Not implemented**; depends on approved accounting policies (PQ-13/14/15/23/25/26). Rent arrears must never be turned into guest-bill charges. ⛔

### 3.6 Requires payment and compliance approval

| Item | State |
|---|---|
| Live M-Pesa (Paybill/Till) and Razzo Pay credentials | ⛔ disabled by design in staging; separate approval and merchant-side testing needed |
| KRA eTIMS receipts / VAT treatment | ⛔ client's status unknown (PQ-18) |
| Lawful basis, retention and access rules for guest ID/passport/phone/vehicle data | ⛔ undecided (PQ-11); needed before any guest register or reservation is entered, even in staging with real people |
| Whether the platform must be registered or notified under data-protection rules | ⛔ obtain legal advice; not assessed here |
| Terms between Razzo and the client for a pilot that holds their business data | ⬜ not addressed |

---

## 4. A limited pilot scope that can be shown safely

**Name:** "Inventory-first pilot" — Razzo holds the client's *rooms, room types and list prices* in a private staging environment, and the client's existing records and processes **continue unchanged**.

**In scope**
1. The client's Owner (and a small, named group) sign in to private staging.
2. The confirmed inventory is loaded through the approved Excel template, previewed and signed off.
3. The client reviews and corrects it on the Units screen; buildings, furnishing and capacities are added by hand.
4. A Razzo operator demonstrates Hotel / Lodge booking and the guest folio using **fictional guests and fictional payments only**.
5. The client reviews the screens against their own daily routine and writes down gaps.

**Out of scope (stated to the client up front)**
- Entering real guests, real bookings, real payments or real cash.
- Replacing the client's check-in list, rent roll, daily report or sales sheet.
- Any tenant, rent, arrears or deposit information.
- The other accommodation models as live products.
- Production use. Staging has no uptime promise and may be reset.

**Success criteria:** the client confirms the unit list and types in Razzo match their reality; they can find and understand every unit; the operator can reproduce the load from the signed-off workbook; the client lists the gaps that A4/A5/A6 must close.
**Stop conditions:** any suspicion that staging data is reachable by someone not on the allow-list; real personal or financial data entered by mistake (stop, remove it, record it); a failed or inconsistent import (restore the pre-load backup into a new database and re-run).

**Next step after this pilot** (not now): a parallel run with real bookings only after A6 and the payment/compliance approvals, on a production-grade environment, with a written data-protection basis.

---

## 5. What I am asking you to decide (in order)

1. **A2 — domain:** which registrable domain/host staging will use (recommended: a separate domain; see the cookie risk R1).
2. **A3 — environment:** approve provisioning a staging container (≥ 2 GB) and name who administers it.
3. **A4 — workers:** include the one-line `BACKGROUND_WORKERS_ENABLED` guard in the release (recommended: yes).
4. **A1 — code delivery:** approve pushing `release/accommodation-pilot-staging` (only that branch) to the GitHub remote, or name another delivery route.
5. **A5 — secrets:** confirm a named operator generates staging secrets on the server and that no production secret is reused.
6. **A8 — client:** approve sending the confirmation workbook to the client, and who talks them through it.
7. Optional: **A6 — dev database migration** (release plan §4.1) and the CI test job.

Until then the answer to "can we put this online for the client?" is: **prepared, verified locally, and waiting for those decisions.**
