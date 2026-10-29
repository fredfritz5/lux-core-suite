# P2-06 Shared Charge-to-Room — Implementation Report

Status levels: **Backend complete — Yes. Integrated with existing modules — Yes for Restaurant (kitchen POS), Bar and Coffee Shop; the other six selling units still use their old creation paths (below). UI complete — a shared "Charge to room" action on those three order screens. End-to-end tested — backend on real PostgreSQL (incl. the checkout race) and browser (Restaurant order → Room 12). Production released — No.**

## What already existed (reused)
The folio is **computed**: any kitchen/bar/coffee order carrying a `reservationId` is a folio line (voided/cancelled excluded); guests settle the balance at checkout; a room-linked order cannot be paid directly. P2-06 keeps that and adds the missing contract around it: the creation paths trusted whatever `reservationId` the client sent (**any property, any stay status**) and the documented checkout race (charge vs. balance check) was open.

## The contract
`resolveChargeableStay` — the one place deciding "may a sale be charged to this stay right now": Accommodation installed + active + entitled at *that property*; the stay exists **at the same property**; status `CHECKED_IN`; room matches if both given. It takes a **share lock** on the reservation; checkout now takes the **exclusive lock first** (`transitionReservation`), so a charge and a checkout serialize: either the charge commits first and is counted in the balance (checkout blocked), or checkout wins and the charge sees `CHECKED_OUT` and is refused. Tested 6× with real concurrency: never a checked-out stay with an unsettled charge.

`room_charge_postings` — the **link** (not a ledger of money): source sale (`kitchen_order|bar_order|coffee_shop_order`), stay, room, source **Business Unit**, reconciled amount, status `POSTED|REVERSED`, idempotency key, who/when, reversal who/when/why. Unique: one live posting per sale; unique idempotency key. Trigger: identity immutable, reversal final, no direct delete.

## Operations
* `POST /room-charges {sourceType, sourceId, reservationId|roomId, idempotencyKey}` — charges an existing sale. Locks the sale (`FOR UPDATE`), checks the actor against the **sale's** property/unit (unit settle key, or explicit `roomCharge.post`; no Accommodation permission needed), refuses settled/voided/cancelled/empty sales, never silently moves a sale to another stay, links the order, writes the posting + audit, and reports `folioLineMatches`. `201` first time, `200` for any repeat/duplicate click/retry, `409 IDEMPOTENCY_KEY_REUSED` for a key reused on another sale.
* `POST /room-charges/:id/reverse {reason}` — a correction: needs the unit's void authority, `payments.refund`, or `roomCharge.reverse`; unlinks the sale; refused once the stay is closed (`STAY_CLOSED` — needs a folio correction, not supported here).
* `GET /room-charges` (what the caller may see) · `GET /room-charges/lookup?roomId&sourceType` (is a guest checked in, and who — so a human catches a wrong room).
* Order **creation** with a stay now uses the same validation and records the link (`origin: CREATED_WITH_ORDER`) for the restaurant, bar and coffee-shop services.

## Financial integrity
* A room charge is **a receivable on the guest folio, never a collection**: no Payment row, no cash movement, no cashier-session attribution, `paymentCollected: false`, and a sale that already has a payment cannot also be charged.
* The sale stays attributed to its **own Business Unit** (Restaurant revenue stays Restaurant; reports can group postings by unit).
* No double counting: folio total moves by exactly the charged amount once; concurrent clicks produce one posting.
* Folio fix found on the way: voided kitchen **lines** were still billed to the folio; now excluded, consistent with bar/coffee and with the posting total.
* Voiding a charged sale removes it from the folio automatically; the posting reads `VOIDED_WITH_SOURCE`; no refund or payment is implied.
* **Finance integration point:** `room_charge_postings` (by property, unit, stay, date) is the feed for the future accounting export / receivable report. No parallel ledger or journal was created.

## Independence
A Restaurant-only organization is unaffected (orders, direct cash collection verified); asking it for a room charge answers `409 ROOM_CHARGE_NOT_AVAILABLE`; the UI action is hidden when the property has no rooms.

## Boundaries tested
Wrong property (stay or sale) → 404; stay not checked in / checked out → `STAY_NOT_ACTIVE`; room without a guest → `NO_ACTIVE_STAY`; wrong room for the stay → `ROOM_STAY_MISMATCH`; other outlet's key (taker, bar cashier, receptionist) → 404 + audit; another organization → 404; sale already charged elsewhere → `ALREADY_CHARGED_TO_OTHER_STAY`.

## Migration
`20261031120000_p2_06_room_charge_postings` (additive; no backfill). Existing room-linked orders have no posting row; they still appear on the folio exactly as before.

## Tests — `p206RoomCharges.test.ts` (11, real PostgreSQL)
Restaurant + Bar charges and folio reconciliation; Restaurant-only independence; eligibility/boundaries; non-chargeable sales; authorization & audit; idempotency/concurrency; reversal and correction; void interplay; checkout race; creation path; DB guards.

## Known limitations / not done
* **Spa, Gym PT, Pool, Laundry, Conference/Events and Transportation** still create stay-linked records through their own unvalidated lookups (the nine-copy problem is reduced to six). They should move to `resolveChargeableStay`; recorded for the Phase-3/8 unit work.
* **Charge privilege / credit limits (DEC-05)** are undecided and not enforced; eligibility is "checked-in stay" only. No limits were invented.
* Tax is whatever the folio already derives; no tax-split of room charges.
* No reversal UI; no post-checkout exception workflow (by design).
* Charging an order that has *partial* payments is refused rather than split.
