# Razzo — Pilot Client Onboarding Readiness

**Assessment date:** 2026-10-25 · **Branch:** `codex/accommodation-completion` · **Commits assessed:** `9465c1f` (backend), `45d7fd7` (frontend) on top of UX-4 `c869da8`
**Nothing in this document has been deployed, pushed, or run against the shared development database or any production database.** Every "tested" statement below means: tested on the isolated local stack (frontend `localhost:8083`, API `127.0.0.1:4002`, disposable database `hospitality_core_test`, integrations disabled, background workers off), with fictional data only.

---

## 0. The answer in five lines

1. **Physical inventory (room types and rooms): READY FOR CONTROLLED PILOT.** An authorized Owner can populate it either by typing counts ("12 Standard, 8 Deluxe") or by uploading the Accommodation Excel template, and sees the same persisted records either way. Proven end to end in a browser and in the database on the disposable stack.
2. **Everything financial or contractual about the client's current operation is NOT importable and must stay that way for now:** tenancies, rent balances and arrears, deposits, historical payments, past reservations, guest identities. Those are blocked by A5 (residential tenancy) and A6 (receivables, deposits, accounting policy), by open client questions, or are simply not implemented.
3. **Nothing has been deployed.** A private online pilot needs a deployable candidate, a staging database, and approvals listed in §8. The code is not on any branch the production deploy script pulls (§8.1).
4. **Daily operations are not yet ready to be run on Razzo by this client** (§9). The inventory can be loaded; running the business on it needs rate confirmation, the open client answers, and a deployment.
5. **Passing automated tests did not by itself produce any rating below.** READY / READY FOR CONTROLLED PILOT is claimed only where a browser run and a database check also exist.

### Classification key

| Label | Meaning |
|---|---|
| **READY** | Implemented, tested (automated **and** browser/database), safe to rely on without conditions for its stated scope. |
| **READY FOR CONTROLLED PILOT** | Works and was verified on the isolated stack; use only with a named operator watching, a backup, and the limits in the notes. Not yet hardened by real-world use or a production-like deployment. |
| **BLOCKED** | Cannot proceed until a named dependency (A4/A5/A6, a client answer, an approval) is resolved. |
| **NOT IMPLEMENTED** | No code exists, or the code deliberately refuses. |

---

## 1. Capabilities matrix

### 1.1 Capabilities working today

| # | Capability | Rating | Evidence |
|---|---|---|---|
| W1 | Three-step Owner registration, guided setup guide (UX-3) | READY FOR CONTROLLED PILOT | Browser: registered two fictional organizations from a clean browser; landed on the guide with "1 of 6 done". |
| W2 | Add units by count ("Add rooms or apartments"): several types, numbering preview, all-or-nothing | READY FOR CONTROLLED PILOT | Browser: 12 Standard + 8 Deluxe created; Units page showed 20; database showed 12/8 with the typed rates; guide moved to "20 rooms and apartments added" and "Open for bookings: Hotel / Lodge can take bookings now". 9 integration tests on real PostgreSQL. |
| W3 | Excel import of **Room Types and Rooms**: download template, upload, preview, confirm, result, history | READY FOR CONTROLLED PILOT | Browser: 6 records previewed (database unchanged), confirmed, database showed exactly the 2 types and 4 rooms in the right property with floor/wing, job `COMPLETED`, Units page 20 → 24. 15 integration tests on real PostgreSQL. |
| W4 | Duplicate protection on re-import | READY FOR CONTROLLED PILOT | Browser: same file again previewed "Would create 0 / Already exist 6", no Import button; database unchanged (4 rooms, 2 types). |
| W5 | Bad rows are never written; confirmation needs explicit acknowledgement | READY FOR CONTROLLED PILOT | Browser: button disabled until acknowledged; 3 valid rows created, the row with a missing room type shown "Not imported" with the reason. |
| W6 | Atomic batches, per-row ledger, retry/continue, exactly-once confirm, re-validation at confirm | READY FOR CONTROLLED PILOT | Automated only for failure injection (forced failure rolled the batch back, other rows imported, resume fixed only the failed row, no duplicates; concurrent double-confirm created records once). **Not** exercised in a browser. |
| W7 | Tenant and property isolation of imported data and of the import ledger | READY FOR CONTROLLED PILOT | Browser: a second organization saw 0 rooms/types/jobs and got 404 on the first organization's job, issues, result CSV and confirm. Integration tests: wrong branch, wrong permission, suspended business unit, forced foreign tenant insert refused by row-level security. **Cross-property inside one organization was proven by integration tests only** (a one-branch plan cannot host two branches in the browser). |
| W8 | Audit trail for room types, units, import confirmation and completion | READY FOR CONTROLLED PILOT | Integration tests assert the events; database showed `import.confirmed` / `import.completed` for the browser jobs. The Audit Log screen itself was not opened. |
| W9 | Hotel / Lodge compatibility of manual creation | READY FOR CONTROLLED PILOT | `POST /room-types`, `/rooms`, `/rooms/bulk` re-tested (201 / 409 on duplicate / 403 on forged branch); existing p2 inventory suites pass. |

### 1.2 Capabilities requiring code completion

| # | Capability | Rating | Detail |
|---|---|---|---|
| C1 | Import **buildings / locations** | NOT IMPLEMENTED | The approved template has no building column. Buildings are created manually on "Buildings & Locations"; units can then be assigned. Adding a column is a template version change (`ACCOMMODATION-2`) and needs its own approval. |
| C2 | Import **unit eligibility** (which models a unit may serve) | NOT IMPLEMENTED | Imported and quick-added units are Hotel / Lodge by default. Eligibility is set per unit in the existing editor. |
| C3 | Furnishing, bedrooms, bathrooms, size, composite parent via import or quick add | NOT IMPLEMENTED | Per-unit editor only. |
| C4 | Importing from the **master onboarding workbook** | NOT IMPLEMENTED | Master jobs still validate only; confirming one is refused with `NOT_EXECUTABLE`. Use the individual Accommodation template. |
| C5 | Import of any workbook other than Accommodation | NOT IMPLEMENTED | Twelve workbooks remain validate-only (server says so; the page shows "Import: not yet"). |
| C6 | A way to **undo** an import | NOT IMPLEMENTED (by policy, see §3) | There is a defined recovery policy but no one-click rollback. |
| C7 | Room type deletion | NOT IMPLEMENTED | There is no delete for a Room Type anywhere (only edit). A mistaken imported type can be renamed or hidden, not removed. |
| C8 | Performance limits | NOT BENCHMARKED | 500 rows / 5 MB are still provisional (approval spec §22). Largest file run: 6 rows in browser, 12 rows in tests. |

### 1.3 Capabilities requiring client clarification

These come from `HOSPITALITY_CORE_PILOT_ACCOMMODATION_RECONCILIATION.md`; the question IDs are its IDs. No answer has been assumed anywhere in code.

| Open question | Blocks | Rating |
|---|---|---|
| PQ-01 authoritative unit master list (id, building, floor, type, bedrooms, bathrooms, furnishing) | Filling the template with confidence | BLOCKED (client) |
| PQ-02 one compound or several | Buildings / properties; subscription branch count | BLOCKED (client) |
| PQ-03 are 25 and 26 one combined unit | Whether to create two units or one composite parent with two components | BLOCKED (client) |
| PQ-05/06 conference room, executive suite, "21 rooms" vs 30 identifiers | Whether all 30 identifiers are current, active units | BLOCKED (client) |
| PQ-09 current nightly/weekly rates | Room type prices; **no rate may be taken from the rent roll** | BLOCKED (client) |
| PQ-19 which model each unit is run under | Eligibility; which operating models to switch on | BLOCKED (client) |

### 1.4 Capabilities blocked by A4 / A5 / A6

| Capability | Dependency | Rating |
|---|---|---|
| Residential **tenants and agreements** | A5 | BLOCKED |
| **Rent balances and arrears** as receivables | A6 + accounting policy (PQ-13, PQ-14, PQ-15) | BLOCKED |
| **Deposits held** | A6; deposits are a liability, never revenue (PQ-26) | BLOCKED |
| Historical payments and previous financial reports | A6; Import-VII program | BLOCKED / NOT IMPLEMENTED |
| Existing / historical **reservations** | Import-VII (separately approved; needs rate-snapshot bypass and its own service) | NOT IMPLEMENTED |
| Serviced Apartment, Extended Stay, Residential Rental, Short-Stay **booking and operations** | A4 and later packages; the product already labels these "not operational yet" | NOT IMPLEMENTED |

---

## 2. Data that can and cannot be imported

### 2.1 Can be imported safely now (physical inventory only)

| Data | How | Constraints |
|---|---|---|
| Room Types: name, nightly rate, category, max adults, max children, description | Accommodation template, or "Add rooms or apartments" | Name is the reference key; a name that already exists is skipped, never changed. The rate is a **list price per night**, not a rent. |
| Rooms / units: label, room type, floor, wing | Accommodation template, or "Add rooms or apartments" | Label unique per property (database constraint). Create-only. |

### 2.2 Can be prepared but is done by hand afterwards

Buildings and locations; furnishing, bedrooms, bathrooms; eligibility per model; composite units (for 25/26 if confirmed); individual unit overrides and operational status. All exist as screens; none is imported.

### 2.3 Cannot be imported (and must not be forced in)

Tenants and agreements; reservations (past or future); rent balances, arrears and "FOR LAST MONTH" amounts; deposits; historical payments; guest names, phone numbers, ID/passport numbers, vehicle registrations; previous financial reports; the restaurant/bar rent lines (`RESTA`, `BAR`) which may be commercial lettings and are outside this inventory.

Hard rules kept in the design:
- **Rent arrears are never converted into guest-bill charges.** No code path does this.
- **Refundable deposits are never counted as earned revenue.** No code path imports or records them.
- The client's original spreadsheets were **not** opened by this work beyond the existing reconciliation report, **not** imported anywhere, and **no** real guest, payment, arrears or deposit value appears in any test fixture. Test data is fictional ("Lakeview", "Garden Twin", "pilot.owner@razzo-isolated.example").

---

## 3. Recovery policy for an Excel import (defined; no automatic rollback)

Automatic rollback after records exist is **not** offered, because an imported room can become referenced by reservations, folios and housekeeping within minutes.

| Moment | What happens | What the operator does |
|---|---|---|
| Before **Import** is pressed | Nothing exists. | Discard the preview; fix the file; upload again. |
| While running | Each batch of 10 rows is one transaction; a failed batch rolls back completely and its rows are retried one at a time, so one bad row cannot damage its neighbours. | Nothing; the result shows which rows failed and why. |
| Interrupted (browser closed, server restart) | Job stays "Importing… (can be continued)". Rows already created are recorded in the ledger. | Press **Continue import**. Already-created rows are skipped, never repeated. |
| Finished with some failed rows | "Imported, with some rows left out". | **Retry failed rows** (up to 3 attempts per row) or fix and re-upload; existing rooms are skipped, never duplicated. |
| Finished but the data was wrong | Imports are **create-only**, so the blast radius is exactly the rows listed as "Created" (download the result CSV). Nothing pre-existing was changed. | Remove a mistaken room on Accommodation Units. A room with reservation history cannot be deleted (409); mark it Out of Service. A mistaken room **type** cannot be deleted at all (C7): rename or hide it. **Never** delete through the database. |

Before any pilot import of real data: take a database backup first (§8.5).

---

## 4. Client-specific migration checklist (workbook → platform)

Source = the client's workbooks as inventoried in the reconciliation report. Target = the approved Accommodation template (**Room Types:** Room Type Name, Nightly Rate, Category, Max Adults, Max Children, Description · **Rooms:** Room Label, Room Type Name, Floor, Wing).

| Source (workbook / sheet / column) | Platform target | Importable now? | Notes and blocking question |
|---|---|---|---|
| `CHECK IN LIST ONE.xlsx` / register / first column "ROOM NO" (template lists 30 identifiers: 1–28, 29 A, 29 B) | **Rooms › Room Label** | **Yes, by typing the confirmed list into the template** (do not upload the register) | Whether all 30 are current active units is PQ-05/PQ-06. 29 A / 29 B must be entered as the client writes them. |
| Same sheet / name, phone, ID number, vehicle, nationality, check-in/out | none | **No** | Guest identities and stays. Privacy policy PQ-11 (D-A03) unresolved; reservations are Import-VII. |
| `RENT PAYMENTS…` / rent roll / "Appt" | Room Label (cross-check only) | Cross-check only | Row `25/26` is one combined row: PQ-03. Rows `RESTA` and `BAR` are **not** rooms: PQ-04. |
| Same / "RENT" | none (not a Room Type price) | **No** | Contractual rent vs amount due including arrears is PQ-13. Monthly rent is a tenancy term (A5), not a nightly list price. |
| Same / "AMOUNT PAID", "DATE PAID", "BALANCE", "FOR LAST MONTH" | none | **No** | Receivables and opening balances: A6, PQ-14/15/23. |
| Same / "MODE OF PAYMENT" | none | **No** | Payment history: not imported. |
| `RENT PAYMENTS…` / daily report / stay grid | none | **No** | Reservations and stays: Import-VII. The grid's unit labels ("RM 12", "UNFURNISHED RENTAL") are not an authoritative inventory. |
| Same / long-stay notes ("35000 per month") | none | **No** | Rental terms, A5. |
| `SALES AND EXPENDITURE REPORT YEAR 2026.xlsx` | none | **No** | Template with no figures; reporting/expense data belongs to accounting (A6). |
| (no source column) unit type, bedrooms, bathrooms, furnishing, building, floor | Room Type, unit editor, Buildings | Needs client answer | PQ-01. Furnished/unfurnished classification affects model choice: PQ-19. |
| (no source column) nightly / weekly rates | Room Type › Nightly Rate | Needs client answer | PQ-09. Enter confirmed list prices only. |

**Recommended order for the pilot client (inventory only):**

1. Obtain answers to PQ-01, PQ-02, PQ-03, PQ-05, PQ-06, PQ-09, PQ-19 in writing.
2. Create the Owner account and one property (or more if PQ-02 says so).
3. In Razzo, download the Accommodation template. The client (or the operator with the client) types the confirmed room types and rooms into it. **Do not paste in or upload the client's original workbooks.**
4. Upload, read the preview, fix anything marked "Needs fixing", then confirm. Download the result CSV and keep it with the pilot records.
5. Open Accommodation Units and compare the count and labels with the client's master list.
6. Add buildings, furnishing, bedrooms, eligibility and the 25/26 composite by hand once PQ-01/02/03 are answered.
7. Stop. Do not proceed to tenants, balances, deposits or reservations until A5/A6 are delivered and the policies in PQ-13/14/15/26 are approved.

---

## 5. Security and privacy requirements (what the pilot must keep true)

| Requirement | Status |
|---|---|
| Import never trusts tenant, property or permission values from a file | Implemented and tested: scope comes from the session; protected-column headers are rejected. |
| Confirm re-checks permission for **both** sheets (`properties` for room types, `accommodation.inventory.manage` for rooms), business unit and property at the moment of confirming | Implemented and tested. The Excel workbook previously declared only `properties` for Rooms; that drift from the live route was corrected. |
| Foreign-organization and foreign-property data is not even observable | RLS-forced `import_row_results`; verified by test and in the browser (404s). |
| Files: `.xlsx` only, formulas rejected, hard size/entry caps, never written to disk | Implemented in Import-I; unchanged. |
| Result and issue CSVs neutralize spreadsheet-formula injection | Implemented and tested for the new result CSV. |
| Customer-facing errors never leak internals | Tested (failure message contains no stack, no database wording). |
| No real guest identity, payment, arrears or deposit in dev/test | Kept. |
| Integrations (M-Pesa, Razzo Pay, e-mail, Cloudinary) on the isolated stack | Placeholders / closed ports; workers off. **The shared `web/backend/.env` holds live-looking credentials and an ngrok callback; a pilot environment must not copy it** (§8.2). |
| Data-protection basis for client personal data (Kenya Data Protection Act), retention of ID numbers | **Not decided** (PQ-11, D-A03). Required before any guest register is ever imported. |

---

## 6. Browser verification summary (isolated stack)

| Journey | Result |
|---|---|
| A: new Owner → guide → add 12 + 8 units → Units list → guide progress | **Passed** (desktop). |
| B: template download (200) → upload → preview (DB unchanged) → confirm → result → Units shows records | **Passed**; database cross-checked. |
| C: repeat import → no duplicates, no Import button | **Passed**. |
| C′: file with a bad row → acknowledgement → partial import with reason | **Passed**. |
| D: second organization cannot see or act on the first's data | **Passed** (direct API probes from that session: 404). |
| 375 px: Units page, quick-add dialog, Data Import page | **Passed** after one fix (the long master-template button was clipped; it now wraps). No horizontal scroll. |
| Console / network | Fresh page loads: 0 console errors, all requests 200. The only logged errors were the intentional 404/403 probes. |
| **Not browser-tested** | The guide at 375 px; the Continue/Retry buttons; Import with ≥ 100 rows; the Audit Log screen; any role other than Owner; multi-property Owner. |

---

## 7. Known defects and caveats of this package

1. **The 4001 backend (development database) is running this branch's code but its database has not been migrated**, by design (migrating the shared development database needs approval). On that stack **Import confirm will fail** (missing `import_row_results`); quick setup and manual screens work. Use 4002 / `hospitality_core_test` for everything in this document.
2. **Rate plans, commercial policies and A3b tables** are also unapplied on the development database (existing finding, unchanged).
3. **Test-suite load sensitivity.** In the one full-suite run (36 files in parallel) a different suite (`importMilestoneA.integration.test.ts`) failed to start because its fixture seeding exceeded Prisma's 5 s transaction limit; it passes 19/19 when run alone. 638 tests passed, none failed. Separately, **one historical flaky test** (`p2ModelsAndInventory` scenario 1, `DELETE /rooms/:id` → 500 once under full-suite load) passes in isolation; it is a contention symptom in a suite that already documents such flakes, not a result of this work. It is not claimed fixed.
4. Orphaned fictional fixture data from this session remains in the disposable database (organizations "Lakeview Demo Lodge", "Second Demo Guesthouse"). The disposable database can be rebuilt by the guarded script.
5. `Room Types` are not deletable (C7); quick add will **reuse** an exact-name type rather than creating a second one, so repeated entry does not multiply types.

---

## 8. Private online pilot: shortest safe route (assessment only)

Nothing below was executed.

### 8.1 What exists today
- Production runs on **one small server (1 GB), PM2 + Nginx + Cloudflare Tunnel** (`README.md`, `docs/Server_Documentation.md`, `scripts/deploy.sh`).
- `scripts/deploy.sh` pulls branch **`epic-1-business-platform`**, builds backend and frontend, restarts PM2, and deliberately **does not run migrations**.
- CI (`.github/workflows/ci.yml`) typechecks and builds only; **it runs no tests**.
- The work in this package lives on `codex/accommodation-completion`, which is ahead of `epic-1-business-platform` by dozens of local, unpushed commits. **There is currently no branch the deploy script would pick this up from.**

### 8.2 Required steps (in order)
1. **Decide the integration path** (merge into the deploy branch, or point a staging deploy at this branch). Needs approval. Run the full backend and frontend suites on the exact commit being deployed.
2. **Create a separate staging environment**: its own server or process set, its own PostgreSQL database and Redis, its own domain/tunnel. **Do not point a pilot at the production `hospitality_core` database.**
3. **Secrets**: generate new values; keep them in a server-side env file readable only by the service user, never in the repository. The repository's `web/backend/.env` is a developer file containing live-looking third-party credentials; treat those as exposed-to-this-machine and rotate before any shared use. Needed: database URLs (runtime role `app_user` NOBYPASSRLS and migrator role), `JWT_SECRET`, `REDIS_URL`, `FRONTEND_URL`, `SITE_DOMAIN`, `ADDITIONAL_ALLOWED_ORIGINS`, and **sandbox-only or absent** payment/e-mail/media credentials for the first pilot.
4. **Database**: take a backup, then `prisma migrate deploy` from `backend/` by hand (the project's rule). This package adds exactly one migration, `20261025120000_import_ii_execution` (additive: enum values, three nullable columns, one RLS-protected table). Confirm the staging database's current migration level first; it is unknown from here and was not queried.
5. **Redis and workers**: Redis is required (holds, caching, sessions). Background workers (event dispatcher, hold sweeper, OTA poller) are controlled by `BACKGROUND_WORKERS_ENABLED`; for a first pilot keep them **off** unless a specific feature needs them, and say so to the client.
6. **Storage**: Excel uploads are held in memory only (nothing to back up or clean). Other media uses an external provider (Cloudinary); leave it unconfigured for the inventory-only pilot.
7. **Authentication and HTTPS**: terminate TLS at the existing tunnel/Nginx; keep the pilot **private** (allow-list or an access policy in front of the tunnel) so it is not reachable by the public.
8. **Build memory**: the frontend build needs about 900 MB; the 1 GB server is at its limit. Build elsewhere or on a larger staging box.

### 8.3 Production versus staging configuration
Different database, Redis index, `JWT_SECRET`, domain, tunnel, and integrations (sandbox on staging). Staging must never share a signing secret or a Redis index with production.

### 8.4 Logging and monitoring
PM2 logs exist. Add before the pilot: an uptime check on the health endpoint, error-log review daily, and a written named operator. There is no central log or alerting today.

### 8.5 Backups and restore
Use the documented `pg_dump -F c` command before every migration and before the first import of real data. **A restore has not been rehearsed for the staging environment; rehearse one before the pilot.**

### 8.6 Rollback
Application: redeploy the previous commit and restart PM2. Database: Import-II's migration is additive and old code ignores it, so the application can roll back without a database rollback; a data rollback means restoring the pre-migration backup.

### 8.7 Remaining approvals
(a) integration/branch path; (b) provisioning a staging server and database; (c) rotation/handling of the credentials noted above; (d) who may apply migrations and when; (e) the data-protection basis for any personal data the client will enter; (f) answers to PQ-01/02/03/05/06/09/19 before real inventory is entered.

---

## 9. Remaining issues before the client can run daily operations on Razzo

| Area | Gap | Rating |
|---|---|---|
| Deployment | Nothing deployed; branch path undecided; staging absent | BLOCKED (approval) |
| Pricing | Only base nightly price per room type; the client's current rates are unconfirmed; rate plans/policies are not part of onboarding import | BLOCKED (PQ-09) |
| Inventory truth | 30 identifiers vs "21 rooms"; 25/26; conference room/executive suite | BLOCKED (PQ-03/05/06) |
| Models | Only Hotel / Lodge can take bookings today; the client's monthly lets are tenancies (A5) | BLOCKED (A4/A5) |
| Money | Rent collection, arrears, deposits, receipts, VAT/eTIMS | BLOCKED (A6) |
| Guests | Guest register import, ID capture policy | BLOCKED (PQ-11) |
| People | Roles per person not confirmed (PQ-27) | BLOCKED (client) |
| Quality | Large-file behaviour, Continue/Retry in a browser, roles other than Owner, backups restore rehearsal | NOT VERIFIED |

---

## 10. Recommended immediate next package

**P-Pilot-1: staging deployment candidate and an operator-led inventory load.**
1. Decide the branch path; run both full suites on the candidate commit.
2. Stand up a private staging environment (§8) and rehearse a restore.
3. Send the client the seven questions in §4 step 1; load the confirmed inventory through the Accommodation template under supervision.
4. In parallel, small code items that remove manual steps without touching money: optional Building column and eligibility in the template (`ACCOMMODATION-2`), a Room Type delete/archive action, and a 500-row benchmark to replace the provisional limits.

Do **not** start tenants, balances or deposits before A5/A6.
