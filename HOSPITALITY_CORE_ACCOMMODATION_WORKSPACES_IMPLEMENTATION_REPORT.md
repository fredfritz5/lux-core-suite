# Hospitality Core Accommodation Workspaces — W2, W3 and W4

**Status: PARTIAL — W2 and W3 implemented locally; W4 is a guarded workspace foundation with model-specific operations still pending. Ready for manual browser acceptance of delivered screens.**

**Branch:** `codex/accommodation-completion`
**Base at start of this implementation:** `5b4c97f`
**Database changes:** none. No migrations were run.
**External actions:** no merge, push, deployment, or pilot import.

## Local implementation commits

| Commit | Scope |
|---|---|
| `3161f00` | W2/W3/W4 application routes, model-aware navigation, unified inventory sections, and server-side Hotel/Lodge gates. |
| `ca3a5a7` | Model-gate regression coverage, frontend route-access tests, and Vitest worker environment routing that preserves the existing database safety guard. |

## Delivered screens and behavior

| Package | Implemented locally | Still pending | Status |
|---|---|---|---|
| W2 — Accommodation Overview and model-aware navigation | `/dashboard/accommodation` loads the selected branch's persisted effective models, physical units, and buildings. It shows distinct-unit and building counts, directs the user to authorized Hotel operations, and offers only active model workspaces. Occupancy and arrivals are labeled unavailable because no authoritative cross-model summary exists. Route decisions recheck both capability and model activation; switching to a branch with a disabled model redirects to Overview. | Server-certified readiness, model-attributed summary metrics, and authenticated owner/GM/mobile browser acceptance. | Implemented locally; manual acceptance pending. |
| W3 — Unified inventory navigation | `/dashboard/accommodation/units` and the existing `/dashboard/rooms` compatibility URL share the same persisted Room records and editor. Buildings, Unit Types, and Model Eligibility have dedicated sections. Existing create/edit, bulk create, building assignment, composite relationships, filters, and pagination remain connected to existing APIs. | Bulk edit operations (explicitly deferred), keyboard/screen-reader and 375px acceptance. | Implemented locally; manual acceptance pending. |
| W4 — Model-focused workspaces | Hotel has a dedicated workspace route and its existing reservation operations remain available only with the Hotel/Lodge model active. Short-Stay, Serviced Apartment, Extended Stay, and Residential routes render distinct, explicit “not operational yet” states and show persisted eligible-unit counts only. Reservation and channel APIs enforce Hotel/Lodge at the server boundary; public ICS export also hides rooms when Hotel/Lodge is inactive. | Short-Stay pricing/booking/turnover, serviced-apartment services, extended-stay terms/billing, Residential tenancies/rent/deposits, and complete operational readiness rules. These depend on A3b/A4/A5/A6 and are not represented as implemented. | Partial foundation only. |

## Persistence and isolation

Overview models are read from the existing Accommodation model API. Counts come from Room and Building APIs scoped to the selected property; unique physical units are counted by distinct Room ID, so eligibility for several models does not inflate the physical-unit count. Unit Types, eligibility, building assignments, composites, and existing Rooms edits use the persisted backend APIs. No screen treats browser-only state as saved state, and no new inventory table or migration was introduced.

Route authorization remains capability-based and fail-closed. The selected property remains part of scoped requests and query keys. The backend model middleware resolves effective models inside the tenant context; a missing property on a mixed portfolio requires branch selection. Existing Rooms URLs, records, room-status state machine, reservation ledger, and Hotel behavior remain in place. Strategic model changes remain Owner-only under the previously delivered W1 authorization.

## Verification

- Frontend tests: **159 passed, 0 failed; 1,411 assertions across 14 files**.
- Frontend TypeScript check (`node node_modules/typescript/bin/tsc --noEmit`): passed.
- Frontend production build (`bun run build`): passed for client, SSR, and Nitro node-server output. Existing large-chunk and path-plugin advisories remain non-fatal.
- Backend build (`npm.cmd run build`): passed after the model middleware changes.
- Backend full suite, serial, with isolated `hospitality_core_test` and local Redis: **27 files passed, 1 skipped; 592 tests passed, 10 skipped; 0 failed**. P1-C passed 5/5, model/inventory API suite passed 24/24, and P2 acceptance passed 16/16. The db-safety guard reported test cluster `7699030078470373415` and development cluster `7695948394521186341`; development remained untouched. The 10 skips are the explicitly skipped import benchmarks.
- A first full backend attempt without Redis failed/time-outed because the configured local Redis endpoint was absent (66 failures across four files). After starting a temporary loopback-only Redis container without a persistent volume, the full run passed. The temporary Redis container was removed after the run; no database reset or migration was involved.
- `git diff --check`: passed after removing one extra blank line at the end of `web/src/routes/dashboard.rooms.tsx`.

## Manual browser acceptance remains open

Open the authenticated selected-branch routes at `/dashboard/accommodation`, `/dashboard/accommodation/hotel`, `/dashboard/accommodation/units`, `/dashboard/accommodation/unit-types`, `/dashboard/accommodation/eligibility`, and `/dashboard/accommodation/buildings`. Confirm branch switching and role behavior; create/edit a unit; assign and remove a building; change model eligibility; create/edit a composite relationship; verify tenant/property isolation; check mobile layout at 375px; and confirm `/dashboard/rooms` still renders the legacy-compatible inventory. Inspect each non-Hotel model route to confirm it clearly states that operations are not available yet. Manual browser acceptance has **not** been claimed or recorded.

## Risks and next work

Model activation is configuration, not proof of operational readiness. The Owner page continues to mark readiness uncertified. Transactions for unsupported models must remain blocked until the relevant A3b/A4/A5/A6 data model, lifecycle, audit, permission, ledger, and concurrency gates are complete. Occupancy/arrival summaries must not be inferred from Room status. Do not begin A3b or import pilot data as part of this delivery.

**Classification: W2 implemented locally, W3 implemented locally, W4 partial; automated gates pass and delivered screens are ready for manual acceptance.** The separate documentation commit is identified in the final delivery note.
