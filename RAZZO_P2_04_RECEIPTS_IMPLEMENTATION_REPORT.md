# P2-04 Unified Receipts — Implementation Report

Status levels: **Backend complete — Yes. Integrated with existing modules — Yes (refund service, 4 void flows, business date). UI complete — No (API + printable HTML only). End-to-end tested — backend on real PostgreSQL; receipts have no screen to browser-test. Production released — No.**

## Inspection result
No receipt system existed (searched code and schema; `mpesaReceiptNumber` is only a provider reference). No PDF library is installed and none was added. Payment currency is not stored anywhere (the gateway boundary defaults to KES); receipts say so (`currencyBasis: PLATFORM_OPERATING_CURRENCY`) instead of guessing per-payment.

## Design (one service for every payment-capable unit)
* `receipts` — immutable snapshot certifying **one COMPLETED payment**; unique `(paymentId, kind)` → idempotent; gap-free per-property sequence (`receipt_sequences`, one atomic upsert in the issuing transaction); numbers `RC-000001` (receipt) / `RN-…` (refund note) from the same sequence.
* `receipt_events` — `ISSUED / PRINTED / REPRINTED / DOWNLOADED` with actor and channel.
* No UPDATE ever; no direct DELETE (trigger + revoked privilege; rows go only with their tenant/property/payment by cascade).
* Snapshot content: issuer (organization, property, address/phone/email as recorded), outlet, payment id/method/provider reference (only if recorded), paid-at, **business date derived from the ledger** (null before tracking), received-by name, description and item lines (restaurant/bar/coffee orders, spa treatment, accommodation room and stay), amounts **exactly as recorded** (subtotal, discount, tax, service charge, total). No tax rate, tax number or customer contact is invented or copied; the document declares `NOT_A_FISCAL_DOCUMENT` ("not a KRA eTIMS tax invoice").

## Issuance rules
| Case | Behaviour |
|---|---|
| PENDING / FAILED payment | `409 RECEIPT_NOT_ELIGIBLE`, nothing created |
| Repeat / concurrent request | one receipt (201 first, 200 afterwards); losers get the winner's; sequence stays gap-free |
| Split bill / several payments | each payment has its own receipt that "certifies the single payment" and states no bill balance |
| Refund after issuance | a linked `REFUND_NOTE` (references the original number) is added **in the refund's own transaction** (shared refund and the cash void flows); the original is untouched |
| Refund of a payment never receipted | no note |
| Void of a provider-paid sale | refused earlier (P2-03) |
| Provider callbacks | only the COMPLETED state ever yields a receipt |

## Authorization (per payment's own property + Business Unit, scope-aware resolver)
Default path = the unit's own collection key (accommodation `payments`, restaurant/bar/coffee settle keys, spa/gym/events/laundry/pool/transport manage keys). `payments.refund` (GM/Accounting) sees every unit **at its branch**. Explicit grants: `receipts.view`, `receipts.issue`, `receipts.reprint` (implied by nothing). A Restaurant cashier cannot see Bar receipts; a receptionist's `payments` does not open restaurant receipts; another branch/organization gets 404 (existence not disclosed); refusals are audited (`receipt.denied`).

## API
`POST /receipts {paymentId}` · `GET /receipts` (filtered to what the caller may see) · `GET /receipts/:id` (with history, refund-note link, live payment status) · `GET /receipts/by-payment/:paymentId` · `GET /receipts/:id/print` (80 mm-friendly HTML; preview does not count as a print) · `POST /receipts/:id/reprint {channel}` (first = PRINTED, later = REPRINTED with a "REPRINT n" mark, audited).

## Migration
`20261031100000_p2_04_receipts` — additive: 3 tables, RLS forced, triggers; no backfill, no existing table altered.

## Tests — `p204Receipts.test.ts` (8, real PostgreSQL)
Restaurant-only with item lines and recorded tax; Accommodation-only (room/stay, no guest contact copied); pending/failed ineligible then eligible after completion; idempotency under 5 concurrent issuers, split bill, gap-free numbering, per-property sequences; per-outlet authorization matrix incl. oversight, explicit grant, cross-branch/tenant and filtered lists; refund note + original unchanged + cash-void note + idempotent numbering; print/reprint history, audit and DB immutability; business date in the snapshot (null before tracking).

## Known limitations
No PDF (print HTML is the printable form); **no email/WhatsApp delivery** (none presumed; reuse of existing integrations deferred); no screen (receipts are issued/retrieved by API — the cashier/POS interfaces in the next phases call them); not auto-issued on payment; no guest-portal retrieval; no folio statement/invoice (that is a different document); no eTIMS (needs DEC-07); currency basis stated, not per-payment; spa/gym/events/laundry/pool/transport receipts rely on the generic description unless their source exposes lines.
