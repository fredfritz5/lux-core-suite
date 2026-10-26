# Accommodation Simplification: Implementation Plan

Architecture and classification: `RAZZO_ACCOMMODATION_SIMPLIFICATION_ARCHITECTURE.md`. Local commits only; nothing is pushed, merged or deployed.

## Checkpoints

| Commit | Package | Change | Proof |
|---|---|---|---|
| 1 | AC-S1 | Audit, architecture, plan (this folder) | review |
| 2 | AC-S2 backend | **One seam:** `resolveEffectiveModels` returns the single implicit stay type (always active); `eligibleModelsOn` makes every room sellable; the reservation strict-quote gate is removed; model write endpoints refuse with a clear message; reads stay for old clients | backend tests updated to the new behaviour (a room tagged for an obsolete model is still bookable; activating "another model" no longer blocks booking); occupancy and overlap tests unchanged and green |
| 3 | AC-S2/S3 frontend | Navigation: remove model selector, model pages, eligibility, Buildings; Rooms and Room Types without eligibility/building fields; Accommodation Overview without models/readiness; wizard replaced by **Help & Getting Started** (static lessons, no completion states, no gating) | frontend tests updated; typecheck; build |
| 4 | AC-S3 pricing | Reuse A3b quotes. Add **flat agreed total** for a date range and **negotiated rate/discount with an audit reason** (permission-checked) as quote rate lines; weekly/monthly/nightly stay as they are (calendar-month proration, refused weekly remainder) | service tests: nightly, weekly, monthly, flat, negotiated; snapshot immutability; audit entry |
| 5 | AC-S4 | End-to-end verification with fictional data on the isolated stack; full backend and frontend suites, typechecks, builds; desktop and mobile Playwright; Restaurant/Bar room-charge regression; migration compatibility check against the isolated database; report | evidence in `RAZZO_ACCOMMODATION_SIMPLIFICATION_REPORT.md` |

## Defined behaviour for stay pricing (no silent arithmetic)

- **Nightly:** nights times the nightly price in effect for each night.
- **Weekly:** each full 7 nights at the weekly price; leftover nights use the plan's configured remainder nightly price, and a plan without one **refuses** the quote.
- **Monthly:** calendar months; a partial calendar month is prorated over that month's **actual number of days** (never 30).
- **Flat agreed total:** one amount for the exact check-in/check-out range, stored as a single quote line; it is never prorated, and extending or shortening the stay requires a new agreed amount.
- **Negotiated rate / discount:** requires the permission and a written reason; both are stored in the quote snapshot and audited.
- Price snapshots are immutable once a quote is accepted; taxes and fees come from the versioned commercial policy.

## Out of scope (not touched)

Restaurant and Bar redesign, a new payment provider, the A5 residential tenancy system, any database migration or drop, production deployment, GitHub push.

## Database

No migration in this package. Dormant structures are listed in the compatibility report for a later, rehearsed cleanup.
