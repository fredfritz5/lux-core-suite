# Razzo — Pilot Client Data Confirmation Checklist

**Purpose:** establish, with the client, exactly what their rooms and apartments are *before* anything is loaded into Razzo, and define how a confirmed answer becomes an import file.
**Scope:** physical inventory only (units, unit types, buildings, capacities, furnishing, how units are let, current list prices). **No** guest identities, rent balances, arrears, deposits, historical transactions or reservations are collected, imported or copied anywhere.
**Companion file:** `RAZZO_PILOT_CLIENT_DATA_CONFIRMATION_WORKBOOK.xlsx` — the client-facing workbook to send (plain language, dropdowns, no formulas). Only the 30 unit numbers are pre-filled.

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
| 1 Units · M *How is it rented today?* | Which operating model(s) the unit is eligible for | **No** — per unit afterwards, and only Hotel / Lodge can take bookings today |
| 1 Units · N *Joined to another unit?* | Composite unit (parent/components) | **No** — by hand, only after question 4 is answered |
| **2 Unit types** · all columns | Room Types sheet (name, **Category**, nightly price, adults, children, description) | **Yes** |
| **3 Buildings** | Buildings & Locations | **No** (no building column in the approved template) |
| **4 Questions** | Resolves the open items above | — |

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

## 6. Outstanding client questions (from the full list in the reconciliation report)

| ID | Question (plain language is in workbook sheet 4) | Needed for | Blocks the import? |
|---|---|---|---|
| PQ-01 | Authoritative unit list: still used? type, building, floor, bedrooms, bathrooms, furnishing | Every unit row | **Yes** for any unit not answered |
| (new) | Spell the two suites `29 A`/`29 B` or `29A`/`29B`? | Room labels | Yes for those two |
| PQ-02 | One compound or several; which units where | Buildings / property structure | No for the import; **yes** for buildings |
| PQ-03 | Units 25/26: combined, sometimes-combined or separate | Whether to create two units or a composite | **Yes** for 25 and 26 |
| PQ-04 | What are `RESTA` and `BAR` | Whether they are inventory | Excluded until answered |
| PQ-05 | Do the conference room and executive suite exist; numbers | Inventory completeness | Excluded until answered |
| PQ-06 | Why "21 rooms" vs 30 numbers | Which units are current | **Yes** (could change the count) |
| PQ-09 | Current nightly (and weekly/monthly) prices; what they include | Room type prices | **Yes** for prices; types can be created without a verified price only if the client agrees a placeholder is acceptable (we recommend not) |
| PQ-19 / PQ-07 | Which units are nightly, which monthly, which both | Eligibility / operating models | No for the import; yes for configuring models |
| PQ-10, 11, 12–18, 20–28 | Abbreviations, privacy policy, tenancy and money questions, roles | A4/A5/A6 and later | Not for this load; see the reconciliation report §9 |

**Current state: none of these has been answered.** No unit has been entered for the real client.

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
