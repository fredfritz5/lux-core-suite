# Razzo Hospitality Core — End-to-End Accommodation UX Audit

**Date:** 2026-10-23 · **Branch audited:** `codex/accommodation-completion` (isolated worktree) · **Mode:** read-only audit; no application code, configuration, database record, reservation, payment or import was changed.

---

## 0. How to read this audit

Every finding is tagged with its evidence type. Do not read a code-derived finding as live-verified.

| Tag | Meaning |
|---|---|
| **[LIVE]** | Observed in the running application through Playwright MCP |
| **[CODE]** | Derived from reading source or API definitions; not observed in a browser |
| **[DOC]** | Taken from the worktree's own implementation reports; not independently verified |

### 0.1 Environment verification

- **Frontend audited:** `http://127.0.0.1:8082` — a Vite dev server launched from `accommodation-completion-worktree\web` (confirmed from the process command line).
- **Backend:** `http://127.0.0.1:4001/health` returned `{"ok":true,"postgres":"connected","redis":"ready"}`; launched from the same worktree's `backend` folder.
- **Port 8080 is not an older Razzo build.** It is an unrelated project (`truverse-explorer`) and was not used.
- **Database target — CORRECTED 2026-10-23 (supersedes the original wording of this bullet).** The sanctioned `npm run db:identify` guard reported every target in the *worktree's `.env`* as `hospitality_core_test` (disposable-test). **That described the configuration file, not the running server.** The backend process on port 4001 holds its database connections on **port 5437, which is `hospitality_core_dev` — the development database**, started with environment overrides that differ from the worktree `.env`. Evidence: the tenant behind the signed-in "SERENA HOTEL" account does not exist in the `.env` target (test) database, and the running server returns 500 for the A3b rate-plan, commercial-policy and accommodation-sales endpoints because the A3b migrations were applied only to the test database. Everything this audit observed through `127.0.0.1:8082` / `:4001` therefore came from the **development** database. The audit performed read-only browsing, one sign-in (which may create session/audit rows) and opened the model dialog without saving; no other write was made. Payments are configured for the **sandbox** environment.
- **Data reality:** one tenant, one branch ("SERENA HOTEL"), **0 units, 0 unit types, 0 buildings, 0 reservations, 0 payments**. Many screens were therefore observed in their *empty* state only.
- **Consequence for the roadmap:** no write-based browser pass may use the 4001/8082 pair. A separate stack bound to the disposable test database is required (see the implementation report).

### 0.2 Coverage statement (what was and was not done)

| Area | Coverage |
|---|---|
| Public home, registration wizard (`/portal`), staff sign-in | **[LIVE]** screens 1 and step 1 of the wizard; **[CODE]** steps 2–5 (clicking through would have been safe but source gave exact fields and validation, and only the final step writes data) |
| Owner Portfolio, Accommodation Portfolio, branch-model dialog, Enter-a-Branch, Owner staff and inventory | **[LIVE]** (dialog opened and closed without saving) |
| Branch Management Overview, Accommodation Overview, Property overview, Master POS, Housekeeping, Data Import | **[LIVE]** |
| Units (via the `/dashboard/rooms` compatibility route) | **[LIVE]** empty state and filters |
| Buildings, Unit Types, Eligibility, Pricing & Rate Plans, model workspaces | **Not renderable live — see CRITICAL finding C1.** Assessed **[CODE]** |
| Reservations, Front Desk, Invoices, Channels | **Not reachable live** (server model gate; see H5). Assessed **[CODE]/[DOC]** |
| Public guest booking, checkout, confirmation, payment | **[CODE]** only; the guest booking route was not exercised (it would create records) |
| General Manager experience | **Not verified live.** The supplied GM credentials did not sign in (the page stayed on the sign-in screen). I did not retry, to avoid triggering an account lockout. **[CODE]** role definitions only |
| Other roles (Front Desk, Housekeeping, Maintenance, Accounting, Leasing…) | **[CODE]** only; no test accounts exist |
| Responsive checks | **[LIVE]** at 1440, 768 and 375 px for five owner/branch pages. The public registration wizard and guest booking flow were **not** tested at 375 px |
| Keyboard / focus | **[LIVE]** tab sequence on the Owner Accommodation page only. Screen reader and full-keyboard task completion were **not** tested |

### 0.3 Mutations

No write flow was run. The following were **not** done and would each need explicit approval (all on the disposable test DB): enabling the Hotel & Lodge model on the test branch to observe Reservations/Front Desk; creating a unit type, units and a rate plan; creating a test reservation; a sandbox M-Pesa/card payment; creating a new tenant through the registration wizard.

### 0.4 Handling of credentials

Test credentials were used only to sign in. No credential is recorded in this document. Two Playwright snapshot files I generated contained the typed owner password; I deleted them. **Note:** the Playwright tool echoes submitted code and text back into the conversation transcript, so the test password does appear there — rotate it if this environment's transcript is shared.

### 0.5 Screenshots

Stored in `ux-audit-screenshots/` (46 files). Numbering: `01–03` owner/branch overview, `04–16` branch accommodation routes (**all render the Overview — see C1**), `17–25` operational pages, `30–33` public/registration/dialog, `34–37` owner pages, `41/42/43` tablet/mobile. Screenshots `24-property-overview` and `37-owner-staff` show test-account email addresses and a branch phone number; crop or blur before sharing outside the team.

---

## 1. Findings register

Severity: **CRITICAL** prevents a core task · **HIGH** major confusion or serious operational/compliance risk · **MEDIUM** friction or repeated work · **LOW** polish.

### CRITICAL

| ID | Finding | Evidence |
|---|---|---|
| **C1** | **Thirteen `/dashboard/accommodation/*` child routes never render their own screen.** Units (canonical URL), Buildings & Locations, Unit Types, Model Eligibility, Pricing & Rate Plans, Hotel/Short-Stay/Serviced/Extended/Residential workspaces, Staff, Finance and Reports all display the *Accommodation Overview* body under the correct page title. `dashboard.accommodation.tsx` is the layout parent of those files but renders `<AccommodationWorkspace />` with no `<Outlet />`, so children cannot mount. The identical pitfall is documented in `dashboard.owner.tsx` ("nothing but an Outlet … none of them could ever render") and was already fixed there. Only the legacy `/dashboard/rooms` URL shows the units screen. Consequence: an Owner following the Owner-Portfolio → Enter Branch → sidebar path **cannot reach Buildings or Pricing at all**. The completion report states browser acceptance was never performed, which is consistent with this being undiscovered. | **[LIVE]** 13 routes, identical Overview text, stable for 20 s; **[CODE]** `web/src/routes/dashboard.accommodation.tsx:6` |

### HIGH

| ID | Finding | Evidence |
|---|---|---|
| **H1** | **"Enter a branch" does not enter the branch.** Clicking *Enter SERENA HOTEL* navigated to `/dashboard/manage` with the heading "SERENA HOTEL · today…", but the header switcher still read *Portfolio overview* and the sidebar remained the organization menu ("Portfolio / Enter a Branch / Revenue…"). The branch menu appeared only after I also chose the branch in the switcher. Five different controls claim to enter a branch (Owner home ×2, Enter a Branch page, Accommodation Portfolio, header switcher). *Observed once; re-verify after fixes.* | **[LIVE]** |
| **H2** | **Visiting any owner page silently resets the selected branch** to "Portfolio overview" (and clears the branch menu). Deep links to branch pages then show "Choose a branch". The selection lives in `localStorage` (`hc_selected_property_id`) and the post-login router also overwrites it. | **[LIVE]** + **[CODE]** `lib/post-auth-routing.ts` |
| **H3** | **At 375 px there is no branch switcher.** The header shows only menu, search, bell and avatar; the switcher has zero width in both header and drawer. The Units page says "Choose one branch in the header", which is impossible on a phone. | **[LIVE]** |
| **H4** | **Guest checkout promises M-Pesa; the confirmation page uses card/mobile-money checkout.** Checkout requires a phone "for M-Pesa" and says "You'll pay via M-Pesa on the next screen"; source comments on the confirmation page state the M-Pesa STK push no longer settles and the guest is redirected to a Razzo Pay card/mobile-money page. The pay button always pays the *entire* outstanding balance (no partial amount). | **[CODE]** `$tenantSlug.guest.checkout.tsx`, `…confirmation.tsx` |
| **H5** | **Blocked pages bounce silently.** `/dashboard/reservations`, `/frontdesk`, `/invoices` and `/channels` returned 403 and redirected to the Accommodation Overview with no explanation. On this branch only *Extended Hospitality Stay* is enabled, so the Hotel gate refuses every reservation endpoint. | **[LIVE]** |
| **H6** | **An Owner can enable models that have no working workflow, and the screen contradicts itself.** The branch is set to *Extended Hospitality Stay* only (no booking, stay, billing or check-in flow exists for it), while the same page's organization default shows *Hotel & Lodge* ticked. Result: a branch that is "set up" but cannot take a single booking. The page does warn "Extended Hospitality Stay is active but no unit is eligible", and the setup is honestly labelled "Not certified", but nothing says *you cannot sell this yet*. | **[LIVE]** + **[DOC]** |
| **H7** | **Branch Management Overview is built for a ten-unit operator.** For an Accommodation-first owner it shows ten Business-Unit chips and cards (Spa, Gym, Bar, Pool, Transport…), all "KSh 0 / –", and fires about 20 failing requests per load (`/gym/dashboard`, `/restaurant/dashboard`, `/bar/dashboard`, `/coffee-shop/dashboard`, `/reservations/operational-summary` → 403). | **[LIVE]** |
| **H8** | **Registration asks the wrong things in the wrong order.** Plan and limits ("Up to 3 branches · KES …/mo") come before the account exists; a *required* branch email duplicates the owner email asked two steps later; organization name sits in the "Your account" step *after* the branch name; there is no Accommodation-model question (A1's signup block was never built); the review step shows developer text ("A real payment provider isn't connected yet in this environment"); draft state is in `sessionStorage`, so closing the tab loses it. | **[CODE]** `portal.tsx` |
| **H9** | **Setting a basic price takes three stages and exposes engine concepts.** Create plan (name, a free-text *code*, model, currency, basis, target, validity, min/max nights, weekly-remainder amount) → *Save draft* → open the plan → *Add price rule* (start date, end, amount, weekday mask, *priority*) → *Activate*. Price rule and remainder labels say "(KES)" even when the plan currency is USD/EUR/etc. The quote form repeats an "Operating model" selector the plan already determines. Commercial policy (tax, fee, discount, cancellation, deposit) lives on the same page as five collapsed forms. | **[CODE]** `dashboard.accommodation.rates.tsx` |
| **H10** | **The importer cannot move a client onto the platform.** Every template reads "Data entry: ready · Validation: ready · **Import: not yet**" and the page states no records are created. The Accommodation template covers only *Room Types → Rooms* — no buildings, eligibility, guests, bookings, tenancies, or opening balances. | **[LIVE]** `/dashboard/data-import`; **[CODE]** `importRegistry.ts` |
| **H11** | **Payment records are incomplete for Kenyan operation.** No receipt generation, **no KRA eTIMS** (zero source matches), no partial refunds (refund flips a whole payment to REFUNDED), no settlement/reconciliation record, no deposit collection (deposit policies save but *block* confirmation). Cash, M-Pesa (via Razzo Pay) and card are recordable per reservation; a refund-authority model and audit logging exist. | **[CODE]** `paymentRoutes.ts`, `paymentService.ts`; **[DOC]** A6 "not complete" |
| **H12** | **Role coverage for accommodation is thin.** Accommodation navigation is defined for OWNER, GM, HOUSEKEEPING, FRONT_DESK, ACCOUNTING only. There is no Leasing/Tenancy Manager, Reservations Agent, or Maintenance Technician workspace, and Residential Rental (A5) is not started. | **[CODE]** `businessUnits/definitions/accommodation.ts`; **[DOC]** |

### MEDIUM

| ID | Finding | Evidence |
|---|---|---|
| **M1** | **The same model has several names.** *Short-Stay / Holiday Rental*, *Short-Stay*, *Short-Stay Rental*; *Extended Hospitality Stay* vs *Extended Stay*; *Hotel & Lodge* vs the approved "Hotel / Lodge". Three product names appear in the sidebar header: *PORTFOLIO.CORE.CORE*, *RAZZO STAY*, *Accommodation.Core*. | **[LIVE]** |
| **M2** | **Jargon in front of non-technical users:** Business Unit, branch override, organization default, Model Eligibility, offerings, folio, tenancy, readiness, "Setup notes", "Portfolio Inventory". | **[LIVE]** |
| **M3** | **The five models are unexplained on the page where they are chosen.** Plain descriptions exist but only inside the "Branch model settings" dialog; the organization-default panel lists names only. | **[LIVE]** |
| **M4** | **Navigation duplicates itself.** The branch menu has ~35 links in 5 groups. *Buildings & Locations* and *Pricing & Rate Plans* sit under "Branch", away from the "Accommodation" group; *Accommodation Units* and *Inventory* both exist; *Branches* and *Enter a Branch* both exist. | **[LIVE]** |
| **M5** | **Single-property owners get a multi-property product.** The Owner home heading is the branch name under "Organization command center"; it shows "Plan allows 3" and "10 in plan (max 10)" before any setup is done. | **[LIVE]** |
| **M6** | **Audit entries are not human-meaningful.** One save that changed models produced four identical "Accommodation model disabled" rows (no model named) and two "activated" rows. | **[LIVE]** |
| **M7** | **Keyboard path is long:** no skip-to-content link; eight sidebar stops precede page content; focus is the browser default 1 px ring. | **[LIVE]** + **[CODE]** (0 skip links) |
| **M8** | **Mobile owner page spends a screen on stat tiles** before any action; touch targets 36 px (menu button) and 16 px (model checkboxes, though their rows are larger). No horizontal page overflow at 375 or 768 px; one Data Import button exceeds the viewport at 375 px. | **[LIVE]** |
| **M9** | **Dashboards show unavailable data as dashes**, not guidance: Occupancy "0 / 0 rooms (0%)", arrivals/departures "–" on the Management Overview, versus "Not available yet" on the Accommodation Overview. The latter is the honest pattern. | **[LIVE]** |

### LOW

| ID | Finding |
|---|---|
| **L1** | Operator-facing text carries engineering vocabulary ("Operations workspace", "Setup items 2/8"). |
| **L2** | Page `<title>` suffixes differ ("Razzo Stay", "Accommodation", "Admin"). |
| **L3** | `/dashboard/accommodation/setup` silently redirects to the Owner Portfolio. |

### What is already good (retain)

Honest status language ("Not certified", "Not available yet", "Coming in a later update"); one shared Room-based inventory with a clear empty state and strong filters; Owner-only model authority enforced server-side; commercial policy "unset by default" with no invented tax, deposit or penalty; server-calculated Decimal quotes with immutable snapshots; reduced-motion support (11 occurrences) and no page-level horizontal overflow at 375/768 px; clear "Collected = cash basis, not revenue" explanation; a one-line plain description for each model; and a good "Choose a branch" empty state.

---

## 2. Journey-by-journey audit

Counts marked *(L)* were observed; *(C)* are counted from source.

### Journey 1 — A new Owner joins Razzo
**Path:** Home → *GET STARTED* → `/portal` (5 steps: *units → plan → branches → account → review*) → automatic sign-in → Owner Portfolio.
**Screens:** 7 *(C)* · **Clicks (one branch, one unit):** ≈ 9 *(C)* · **Required fields:** 6 (branch name, branch email, org name, owner email, password, confirm) + 2 optional.
**Answers to the brief's questions:**
1. *Discovery:* the home page is clear and sells "one platform for every part of your hospitality business"; it leads with ten Business Units, not Accommodation. *(L)*
2–3. Account is created last, in step 4; the Owner email is typed once but the branch email is required separately. *(C)*
4. The organization is named in the same "Your account" step. *(C)*
5–6. Step 1 lists ten Business Units; Accommodation is described as "Rooms, reservations, front desk, and OTA channel sync" — **the five models are never mentioned**. *(L)*
7. Step 3 explains a branch as "a physical location". Organization/property/building/unit are never distinguished. *(C)*
8. Early requests: plan choice with limits and prices; branch phone/address (optional). *(C)*
9. **Yes** — plan, price and limits are shown before the person has an account. *(C)*
10–11. Lands on *Owner Portfolio* (observed for the existing owner). The next action is "Enter a branch", not "finish setting up". *(L)*
12. A resumable per-branch checklist exists (setup 2/8) but it is not the landing and is not linked from registration. *(L)*

### Journey 2 — Choosing accommodation models
**Path:** Owner sidebar → *Accommodation Portfolio* → *Branch model settings* (dialog) → tick → *Save*. **Screens:** 2 · **Clicks:** 4–8 *(L)*.
- Descriptions are good one-liners but are **only in the dialog**; the page itself shows names only (M3).
- Two concepts compete: *Organization default* (right panel) and *Branch override* (dialog). With one branch they are redundant and contradicted each other on screen (H6).
- Multiple selection works (checkboxes). The dialog text says "Nothing is sold differently until you set offerings" — "offerings" is unexplained.
- Readiness: *Setup items 2/8* and "Not certified" are honest but not actionable; nothing states which models are actually usable today (**only Hotel & Lodge**).
- Owner-only activation and the server-side commitment check are working design and must be kept.

### Journey 3 — Creating and opening a branch
- **Create first/additional branch:** in registration step 3, then "Manage branches" *(C/L)*. Not exercised (would write).
- **Enter a branch:** see H1/H2 — five controls, inconsistent results, branch context silently lost.
- **Concepts:** Organization → Branch is explained on the Owner home ("Each branch is a physical location") but the page heading is the branch name, so for one property they are indistinguishable (M5). *Building* and *Unit* are explained only inside the units screen.
- **Single-property case:** should be zero-step (auto-select the only branch); today it needs 4–5 clicks to reach the branch Accommodation Overview *(L)*.

### Journey 4 — Configuring physical accommodation
**Live only through `/dashboard/rooms`; Buildings and Unit Types are blocked by C1.**
- Units screen: heading "One branch-scoped inventory for rooms, suites, apartments, homes, and composite units"; buttons *Add unit* and *Bulk create*; six filters (type, building, eligible model, operational status, furnishing, search). Empty state: "No accommodation units yet". Good defaults and honest copy. *(L)*
- Filters expose eleven unit kinds and five model names to a user who may have a single 20-room hotel (**progressive disclosure needed**). *(L)*
- Unit editor, building form, eligibility matrix, composite units: **[CODE]** components exist (`AccommodationUnitSheet`, `BuildingFormSheet`, `SetupPanels`); a 20-room hotel needs *unit type → building (optional) → bulk create → eligibility*, i.e. four concepts before the first room. **Cannot certify the 20-room / 10-apartment usability test without browser access** (blocked by C1 for types and buildings).
- Default inference exists in code (`accommodation-taxonomy.ts`: hotel kinds → Hotel; unfurnished → Residential; else Short-Stay/Serviced/Extended) — a good basis for safe prefilling.

### Journey 5 — Pricing and business rules (code-derived)
See H9. Additionally: currency list includes seven non-settleable currencies ("pricing only, settlement unavailable"); weekly pricing requires remainder logic; the quote preview is a staff tool and correctly says "does not reserve a unit". Incomplete A3b items (per its own report): public/channel model-aware selling, OTA review UI, deposits, non-KES settlement, browser acceptance. Residential pricing is correctly rejected.

### Journey 6 — From an available unit to a reservation (code-derived)
- **Staff reservation:** `POST /reservations` is Hotel-gated; legacy price = Room Type base rate; model/plan attribution stays null by design. Non-hotel models require a persisted server quote (`/accommodation/quotes` → accept).
- **Public guest:** `/public/availability`, `/public/room-types`, `/public/reservations`, plus model-aware `rate-plans`, `quotes`, `quotes/:id/confirm`. The public writer and OTA import **refuse** with `MODEL_QUOTE_REQUIRED` unless Hotel is the *only* active model.
- **Overlap protection:** DB exclusion constraints plus a unified occupancy ledger with holds and blocks (per completion report) — preserved.
- **Guest screens:** Home → book → checkout (step 3 of 5) → confirmation. Checkout collects name, phone ("for M-Pesa"), email, optional plan and fees. See H4.
- **Not claimed:** the full public journey was *not* run; a pricing quote does not prove booking works.

### Journey 7 — Arrival, stay and services
| Model | Status today |
|---|---|
| Hotel & Lodge | Existing front desk, housekeeping board (live, empty), folio, check-in/out, READY gate and zero-balance gate retained **[DOC]**. Amend/move/extend not built (A4) |
| Short-Stay | Eligibility counts only; workspace "pending"; turnover, access handover, guest messaging **missing** (A4) |
| Serviced Apartment | Pending; scheduled housekeeping, extension **missing** (A4) |
| Extended Stay | Pending; interim billing, scheduled services **missing** (A4) |
| Residential Rental | **Nothing exists** (A5 not started): agreements, rent schedule, deposits, arrears, renewals, move-out |

### Journey 8 — Guest payment and financial records (code-derived)
Implemented: reservation folio; payment initiation for cash, M-Pesa and card; webhook with compare-and-swap status writes (PENDING→COMPLETED/FAILED, so a late webhook cannot be overwritten); overpayment refused ("more than the outstanding balance"); one advisory lock per reservation to stop two payments passing the balance check; refund-authority and audit log; Master POS (all units, filterable).
Partial: guest sees folio total/paid/outstanding on the confirmation page; "Collected" is clearly cash-basis.
Missing: receipts, eTIMS, partial refunds, settlement/reconciliation records, deposits, rent receivables vs. paid rent vs. arrears vs. refundable deposits (A5/A6), cashier session. Collections are kept separate from revenue in labeling, but **a separate revenue/receivable/deposit ledger does not yet exist**, so for Residential the "never mix collections with revenue" rule cannot yet be honoured by the product.

### Journey 9 — Daily operations by role (code-derived; GM not verified live)
Owner lands on the portfolio; branch-restricted staff are sent to their single branch's landing (`resolveLanding`). Nav is capability-derived from the server catalog, not from role names (good). Gaps: no receptionist-specific "Today" screen (arrivals, departures, in-house) — those metrics read "–"; no Leasing role; Housekeeping board is live. The GM should see operational performance rather than setup; this could not be confirmed live.

### Journey 10 — Importing an existing client's data
Template download and validation exist (master workbook plus per-domain). **No commit step for any domain.** Accommodation scope is room types and rooms. Master-data import and transaction/opening-balance migration are correctly *not* mixed — but opening balances, tenancies, bookings and guests have no path at all.

---

## 3. Complexity census

| Journey | Screens | Clicks | Required fields | Main complexity |
|---|---|---|---|---|
| 1 Register | 7 *(C)* | ≈ 9 *(C)* | 6 | plan before account; duplicate email; five steps |
| 2 Choose models | 2 *(L)* | 4–8 *(L)* | 0 | default vs override; jargon; no "can I sell this?" |
| 3 Enter branch | 3–4 *(L)* | 4–5 *(L)* | 0 | five entry points; context reset; nav swap |
| 4 Units | 3–5 *(C)* | 6+ | ≥ 4 concepts | types vs units vs buildings vs eligibility |
| 5 Price | 2 *(C)* | ≈ 8 *(C)* | 6+ per plan | plan/rule/priority/activate; policy panel |
| 6 Book | 3–5 *(C)* | — | — | model gates; quote vs legacy path |
| 8 Pay | 2 *(C)* | 2–3 | phone | rail mismatch; full-balance only |

Figures are counts of observed or source-visible elements, not usability-test timings.

---

## 4. Items needing a decision or approval

1. **Approve a live write pass on the disposable test DB** (enable Hotel & Lodge, create a type and units, a rate plan, a test booking, a sandbox payment) — this is the only way to certify Journeys 4–8 live.
2. **Re-supply GM credentials** (or confirm the account's password) so the GM experience can be observed.
3. Confirm whether the Playwright transcript echo of the test password requires rotating it.

*(Status: audit complete to the limits stated above. Stop for approval before changing application code.)*
