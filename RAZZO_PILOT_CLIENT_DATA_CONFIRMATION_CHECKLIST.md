# Razzo — Pilot Client Data Confirmation Checklist

**Purpose:** establish, with the client, exactly what their rooms and apartments are *before* anything is loaded into Razzo, and define how a confirmed answer becomes an import file.
**Scope:** physical inventory only (units, unit types, buildings, capacities, furnishing, how units are let, current list prices). **No** guest identities, rent balances, arrears, deposits, historical transactions or reservations are collected, imported or copied anywhere.
**Companion files:** `RAZZO_PILOT_CLIENT_DATA_CONFIRMATION_WORKBOOK.xlsx` — the client-facing workbook (6 sheets: READ ME FIRST, 1 Units, 2 Unit types, 3 Buildings, 4 Questions, 5 What we will load; plain language, dropdowns, no formulas; only the 30 unit numbers are pre-filled) and `RAZZO_PILOT_CLIENT_EXPLAINER.md` — a one-page plain-language note on what Razzo can show today and what is still being built. **Neither has been sent.**

Evidence labels used below: **[C]** confirmed in the client's own files · **[I]** inferred, *not* to be treated as fact · **[Q]** open question for the client.

---

## 1. What we know and what we do not

| Topic | Status | Detail |
|---|---|---|
| Unit identifiers | **[C]** | The client's current check-in template (its empty, dated sheet, first column headed **"ROOM NO"**) lists exactly **30 identifiers: 1–28, `29 A`, `29 B`** — the two suite numbers are written *with a space*. Read directly for this package from that column only. |
| Spelling of 29 A / 29 B | **[Q]** | Should Razzo store them as `29 A`/`29 B` (the client's writing) or `29A`/`29B`? Not decided by us. |
| Are all 30 current, active, rentable units? | **[Q]** | A later daily report in the same files says "Total No of Rooms: 21" **[C]**; the reason for 21 vs 30 is unexplained **[I]** (an older count is one possibility). |
| Units 25 and 26 | **[Q]** | The client's rent list shows a single combined row `25/26` while their check-in list shows two units **[C]**. Combined, two-but-sometimes-together, or separate is **not known** **[I]**. |
| `RESTA` and `BAR` | **[Q]** | Appear as lines in the rent list **[C]**. We have **not** assumed they are rooms, nor that they are let to a third party. |
| A conference room and an executive suite | **[Q]** | Named in a daily report **[C]**; whether they still exist, and under which number, is unknown. |
| Unit types / categories | **[Q]** | Not stated anywhere in the files. We must not invent "Standard/Deluxe" for them. |
| Buildings, blocks, floors, addresses | **[Q]** | Not stated. Expense lines suggest at least one gated multi-level building **[I]**; that does **not** establish one building for all 30 units. |
| Capacities (adults/children), bedrooms, bathrooms | **[Q]** | Not stated. |
| Furnishing | **[Q]** | Some daily-report rows are labelled "UNFURNISHED RENTAL" **[C]**, but there is no per-unit furnishing list. |
| How each unit is let (nightly / monthly / both) | **[Q]** | Not stated per unit. Some rows suggest monthly "long stay" lets **[C]**; which units, and whether those are tenancies or hotel stays, is unknown. |
| Current rates | **[Q]** | No nightly/weekly list price is stated. A few long-stay notes give *monthly* figures for named rooms **[C]**; a monthly rent is **not** a nightly list price and must not be used as one. |

---

## 2. What the confirmation workbook asks, and where each answer goes

| Workbook sheet / column | Goes to in Razzo | Can the importer load it? |
|---|---|---|
| **1 Units** · A *Unit number* | Room **Label** (unique per property, up to 50 characters) | **Yes** (Rooms sheet) |
| 1 Units · B *Still in use?* | Decides whether the unit is created at all | — (decision, not a field) |
| 1 Units · D *Name of its type* | Room **Type Name** (must match a type exactly) | **Yes** |
| 1 Units · F *Floor* | Room **Floor** | **Yes** |
| 1 Units · J, K *Most adults / children* | Room Type **Max Adults / Max Children** (per type, from sheet 2) | **Yes** (Room Types sheet) |
| 1 Units · O, P *Price / per* | Room Type **Nightly Rate** — **only** if the price is per night | **Yes**, per-night only. Weekly/monthly prices are rate plans (A3b) or rents (A5) and are **not** imported. |
| 1 Units · C *Kind of unit* | Unit kind (Room/Suite/Apartment/…) | **No** — set per unit afterwards |
| 1 Units · E *Building*, G *Address if different* | Buildings & Locations | **No** — created by hand, then units assigned |
| 1 Units · H, I *Bedrooms, bathrooms*; L *Furnishing* | Unit details | **No** — per unit afterwards |
| 1 Units · M *How is it rented today?* (Short stays / Extended stays / Residential rental / More than one / Not rented now / Not sure — each explained in plain words on the first sheet) | Which operating model(s) the unit is eligible for | **No** — recorded per unit afterwards. Only hotel-style booking is operational today; extended-stay, short-stay-rental and residential workflows are still in development |
| 1 Units · Q *Is this price correct and approved by you today?* | Gate for the price | A price is loaded **only** where this is **Yes** |
| 1 Units · N *Joined to another unit?* | Composite unit (parent/components) | **No** — by hand, only after question 4 is answered |
| **2 Unit types** · all columns | Room Types sheet (name, **Category**, nightly price, adults, children, description) | **Yes** |
| **3 Buildings** | Buildings & Locations | **No** (no building column in the approved template) |
| **4 Questions** | Resolves the open items above (12 questions, none answered by us) | — |
| **5 What we will load** | The client approves, item by item (Yes / No / Ask me), exactly what may be loaded; the recommended first four are units, types, capacities and approved prices; everything personal or financial is listed as "We will NOT load" | — (it is the approval record) |

---

## 3. Rules the import file must satisfy (learned in testing)

1. **Category must be one of:** Standard, Superior, Deluxe, Executive, Suite, Family, Accessible, Specialty, Long Stay. Words like "Studio" or "Apartment" are *unit kinds*, not categories, and are rejected (this tripped our own first test file). The client picks a category per type; "Standard" is the default when left blank.
2. **Room label:** up to 50 characters, unique within the property, typed exactly as agreed (`29 A` ≠ `29A`). An existing label is skipped, never changed.
3. **Room type name** in the Rooms sheet must match a type exactly; two types with the same name make the reference ambiguous and the rows are held back.
4. **Price:** greater than zero, at most two decimals, per **night**.
5. **File:** `.xlsx` only, no formulas, at most 500 data rows (types + rooms together) and 5 MB. Pilot size (~30 units) takes about 3 seconds to import.
6. **Unsupported columns** (Building, Furnishing, Bedrooms, any "Property ID") make the whole file be rejected with one message per column; they must be removed. Do not add columns to the template.
7. **Create-only:** an import never edits or deletes existing rooms or types. A mistake is corrected in the Units screen afterwards; a Room Type cannot yet be deleted (only renamed/hidden), so get the type list right before importing.

---

## 4. Process: from the client's answers to the live inventory

| Step | Who | What | Gate |
|---|---|---|---|
| 1 | Razzo operator | Send the confirmation workbook (nothing else from the client's files is needed or wanted) | — |
| 2 | Client | Fill it in; leave unknowns empty or "Not sure" | — |
| 3 | Razzo operator + client | Walk through every empty cell and every "Not sure" **by phone or meeting**; record decisions on sheet 4 | **No guessing:** an unanswered item stays out of the import |
| 4 | Razzo operator | Download the **approved Accommodation template from Razzo** and *type* the agreed types and rooms into it (do not paste from, or upload, the client's original workbooks) | — |
| 5 | A second person | Check the typed file against the signed-off sheet: count of units, every label, every type name, every price | Counts and labels match exactly |
| 6 | Razzo operator | Upload; read the preview with the client | Preview shows only "Would create"; nothing "Needs fixing" |
| 7 | **Client sign-off** | Client approves the preview (units, types, prices) | **Written approval** |
| 8 | Razzo operator | Confirm the import; download the result file and keep it | Result shows every row "Created" |
| 9 | Both | Open Accommodation Units; compare count and labels with the signed-off list | Match |
| 10 | Razzo operator | Add buildings, furnishing, bedrooms, eligibility and any composite **by hand**, one decision at a time | Each backed by an answered question |

Where this happens: **private staging** (after the approvals in the release plan), never on the developer machine's shared database and never on production.

---

## 5. Explicitly out of scope — do not ask for, accept, or import

Guest names, phone numbers, ID/passport numbers, vehicle registrations, nationality; tenant names and tenancy agreements; rent due, arrears or "for last month" amounts; deposits held; any payment, receipt or mode of payment; daily/monthly sales or expenditure reports; current or past reservations and stays; staff data. Rent arrears are **never** converted into guest-bill charges, and refundable deposits are **never** counted as revenue. These stay gated behind A5/A6 and a written data-protection decision (see the go/no-go).

---

## 6. The finalised client questions (workbook sheet "4 Questions") and what each unblocks

None has been answered, and none has been answered by inference.

| # | Question (plain-language wording is in the workbook) | Unblocks | Blocks the import? |
|---|---|---|---|
| 1 | Which rooms and apartments exist today; is the list of 30 exactly right | The unit list (PQ-01, PQ-06) | **Yes** for any unit not confirmed |
| 2 | Spell the two suites `29 A`/`29 B` or `29A`/`29B` | Their room labels | Yes for those two |
| 3 | Units 25 and 26: combined, sometimes together, or separate | One composite or two units (PQ-03) | **Yes** for 25 and 26 |
| 4 | For each unit: short stay, extended stay or residential rental (and any change this year) | Eligibility / model choice (PQ-19, PQ-07, PQ-20, PQ-21) | No for the import; yes for configuring models |
| 5 | Where the units are: one compound or several; buildings, blocks, floors | Buildings & locations (PQ-02) | No for the import; yes for buildings |
| 6 | Current prices, per night/week/month, what they include — only prices confirmed correct today | Room type prices (PQ-09) | **Yes** for prices; do not load an unconfirmed price |
| 7 | What `RESTA` and `BAR` are; who runs the restaurant and bar | Whether they are inventory (PQ-04) | Excluded until answered |
| 8 | Whether the conference room and the executive suite still exist and are used; their numbers | Inventory completeness (PQ-05) | Excluded until answered |
| 9 | Why "21 rooms" in one report vs 30 numbers | Which units are current (PQ-06) | **Yes** (could change the count) |
| 10 | Which items on sheet 5 the client is happy for us to load first | Scope of the load; the client's recorded approval | **Yes** — nothing is loaded without it |
| 11 | Who at the business can confirm the list and prices, and approve what is loaded | The approver (name and role) | **Yes** — we need a named approver |
| 12 | Anything else about the units we should know (unsellable, being renovated) | Completeness | No |

Questions not in the workbook because they belong to later work (abbreviations PQ-10, privacy PQ-11, tenancy and money PQ-12 to PQ-18, PQ-20 to PQ-28) remain in the reconciliation report §9; they are **not** needed for the inventory load and must not be asked of the client as a condition of it.

**Current state: no unit has been entered for the real client, and nothing has been sent to them.**

---

## 7. Sign-off block (to be completed with the client; blank on purpose)

| | |
|---|---|
| Date the client returned the workbook | |
| Number of units the client confirms are current | |
| Unit types agreed (names, categories, nightly price, capacities) | |
| Questions 1–11 answered or explicitly deferred (list) | |
| Preview approved by (name, role, date) | |
| Import confirmed by (Razzo operator) and result file stored at | |
| Post-import comparison done by (second person) | |
