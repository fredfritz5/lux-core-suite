# Hospitality Core Accommodation Completion Report

**Status: PARTIAL — W2 and W3 are implemented locally and ready for manual acceptance; W4 provides model-gated routes with Hotel operations preserved and non-Hotel workspaces explicitly pending. The wider Accommodation roadmap is not complete.**

**Branch:** `codex/accommodation-completion`
**Starting revision:** `024fcb733d25d4b17acab94349048cbaf35155c9`
**Starting worktree:** `epic-1-business-platform` had pre-existing dirty UI-2/UI-3 changes and user reports. Those changes were preserved and copied into this isolated worktree for the implementation baseline. The separate `codex/owner-branch-permissions-billing` worktree was not altered.
**Schema changes/migrations:** none in this delivery.
**Production/pilot data:** no production access, imports, pushes, or deployments performed.

## Delivery status

| Package | Implemented functionality | Remaining functionality | Verification | Blocking issue | Commit | Acceptance |
|---|---|---|---|---|---|---|
| W1 — Owner-exclusive setup | Added database-verified Owner middleware; owner portfolio API; organization defaults, property override writes, audited override clearing; moved setup navigation out of Branch and added an owner portfolio page; separated unit eligibility permission from model activation. | Server-derived operational readiness and transaction-time model gates; live-browser acceptance. | Backend Owner API integration tests passed against the isolated disposable PostgreSQL cluster; frontend TypeScript and tests passed. | Manual browser acceptance remains pending. | `0233301` | Partial, not accepted. |
| W2 — Shared Overview and navigation | Owner portfolio provides cross-branch unit/building/staff/setup counts, model source and active models, branch entry, inherited-vs-override visibility, and setup checklist details; explicit non-certified readiness warning. | Dedicated branch Accommodation Overview; model-aware branch navigation/workspaces; authoritative occupancy metrics; full mobile/browser/role acceptance. | Full frontend/backend automated suites and build passed; no browser acceptance. | No model attribution/readiness gates; overview cannot truthfully certify live readiness. | `0233301` | Partial. |
| W3 — Inventory UX reconciliation | Carried forward local UI-3 unified inventory at canonical `/dashboard/accommodation/units`; `/dashboard/rooms` remains a direct compatibility route over the same Room records; unit editor, eligibility, buildings, composites; strategic model action changed to a distinct inventory capability. | Manual mobile and accessibility acceptance; bulk-edit APIs remain deferred. | Full frontend/backend automated suites, typecheck and production build passed. | Authenticated browser review pending. | `0233301` | Implemented locally, browser acceptance pending. |
| A3b — Pricing and model attribution | None. | Rate plans, precedence, snapshots, taxes/fees, deposits/cancellation terms, model attribution and concurrent booking validation. | Not run for this package. | Product and safe migration/test-cluster gates. | — | Not started. |
| A4 — Hospitality stay operations | Existing hotel booking/front-desk/housekeeping/folio/payment behavior retained and covered by current regression suites. | Amendments, moves, extensions, model-specific short-stay/apartment/extended-stay flows, OTA conflict handling and verified consistency alerting. | Full backend suite passed; hotel/Rooms compatibility, check-in/out, occupancy and payment regressions passed. | New model-specific stay workflows remain unimplemented. | — | Not complete. |
| A5 — Residential rental | None. | Applicants/leases, rent schedules and invoices, allocations, deposits/liabilities, arrears, renewals, move-out, inspections, privacy and legal review. | Not run. | Unresolved source data and jurisdiction-specific decisions; migration and financial controls. | — | Not started. |
| A6 — Finance and accounting | Existing payment and folio implementation left intact. | Separate revenue, receivables, rent receipts, deposits and accounting entries with reconciliation and focused integrity tests. | No financial regression suite run in this delivery. | Correct model attribution and ledger design are prerequisites. | — | Not complete. |
| A7 — Cross-business-unit operations | No changes. | Authorized service delivery/charges, fulfillment and double-billing controls. | Not run. | A4/A5/A6 service and posting contracts. | — | Not started. |
| A8 — Roles, reports and alerts | Owner-vs-branch navigation and the unit-eligibility permission split were updated. | Leasing roles, model-specific verified reports, actionable notifications and defined financial metric semantics. | Frontend authorization tests and full backend permission/security suite passed. | Operational data contracts remain incomplete. | — | Partial. |

## W1 implementation details

`requireVerifiedBusinessOwner` checks the signed-in session, the current tenant-scoped User row, and the tenant's reserved system Owner role. A GM/custom role cannot gain model authority by receiving `accommodation.models.configure`, the legacy `properties` implication, or by forging the UI. The strategic `PUT /accommodation/models` and branch override clear route use this middleware. The older UI route redirects Owners to `/dashboard/owner/accommodation` and no longer appears in Branch navigation.

New platform-level endpoints are mounted outside the Accommodation Business Unit router gate because Owner setup must work without a currently selected branch. `GET /owner/accommodation/portfolio` lists only same-tenant properties with an active Accommodation installation and combines each branch's persisted setup snapshot with its effective model configuration. `PUT /owner/accommodation/models` changes the organization default or a validated same-tenant active Accommodation branch override. `DELETE /owner/accommodation/models/property-override` removes all override rows so that branch inherits the organization default. The service checks future commitments before a reset and writes an audit event. No new table or migration was introduced.

Unit eligibility is a branch inventory operation, not strategic activation. `PUT /rooms/:id/eligibility` now requires `accommodation.inventory.manage`; the frontend's unit editor uses that capability. The Owner model selector remains separate. Branch overrides keep replacement semantics, with an explicit reset action and confirmation.

The Owner page shows configuration and enabled models separately from operational readiness. It deliberately says **Not certified** because the server does not yet derive complete readiness or enforce a readiness gate at transaction time. In particular, reservations do not yet carry authoritative operating-model attribution. This is a material acceptance gap; the page does not use the previous optimistic checklist to imply transaction readiness.

## Verification results

- `bun test tests`: **158 passed, 0 failed, 1,392 assertions**.
- `node node_modules/typescript/bin/tsc --noEmit`: passed (exit 0).
- `npm.cmd run build` in `backend`: passed.
- `bun run build` in `web`: passed (client, SSR and Nitro node-server output). Existing shared chunk exceeds 500 kB; Vite emits its existing advisory.
- Local review servers: frontend `http://127.0.0.1:8082/` and Owner Accommodation `http://127.0.0.1:8082/dashboard/owner/accommodation`; backend health `http://127.0.0.1:4001/health` returned 200. The frontend selected 8082 because 8081 was already occupied. These processes use the isolated worktree; its backend `.env` targets the prepared test database, so production accounts/data are not available here.
- The guard compares PostgreSQL `system_identifier` values for development, test, and shadow targets. The disposable-test cluster was separate (test `7699030078470373415`; development `7695948394521186341`; shadow `7699030079024037927`). The refusal came from the isolated worktree's private `.env`: its `DIRECT_DATABASE_URL` pointed at the test DB, so the guard correctly identified the configured development target as the same cluster. The primary project `.env` had the correct separation.
- Used the repository's `backend/docker-compose.yml` provisioning and approved `npm run db:test:prepare` workflow. For test commands only, supplied the development URLs from the primary environment and test/shadow URLs from the isolated worktree as process-local variables. No `.env`, database credentials, guard code, or safety logic was changed. `npm run db:identify` confirmed separately classified clusters before preparation. The wrapper reset only `hospitality_core_test`, applied all 122 committed migrations, and restored `app_user` schema privileges. Development and production were not reset or migrated.
- Backend full regression: **27 test files passed, 1 intentionally skipped; 591 tests passed, 10 intentionally skipped, 0 failures**. This includes the repaired P1-C suite (5 tests), Owner portfolio (4), Accommodation models/inventory (23), Package 1/Rooms compatibility (16), unified occupancy (29), imports and the existing authorization, payment and operational regressions. The earlier model-test shared-state cleanup was corrected and passed in this full rerun.
- P1-C root cause: its fixture and historical P1-C report treated `Role.scope` and `businessUnitId` as unenforced, but current `permissionService` filters effective permissions by Business Unit and `/role-permissions` rejects cross-unit grants. The fixture attempted to assign `spa.appointments.view` to a Restaurant-scoped role. This was an outdated test/spec expectation; production authorization was correct and was not weakened or changed. The fixture now starts with a valid Restaurant-only grant and verifies that the Owner API rejects a Spa grant while preserving the allowed grant. The test's `afterAll` also previously awaited a Promise whose resolver was never called when setup failed before `server.listen`; it now skips server closure when none was started and closes active HTTP connections before cleanup.
- During the first preparation attempt, the local backend process still used the disposable test DB and logged missing-table errors while that DB was rebuilding. The process was stopped before the successful broad rerun. This involved only the disposable test DB; no development or production data was affected.
- Manual browser acceptance: **not performed**. Do not claim visual or role acceptance.
- Financial verification: **not performed**; no new financial code was changed.
- Database migration checks: no migration was authored or deployed.

## Existing behavior preserved

The physical accommodation inventory remains canonical Room/RoomType data. `/dashboard/accommodation/units` is the canonical URL and `/dashboard/rooms` remains a direct compatibility URL to the same component; `/dashboard/accommodation/inventory` retains its separate meaning. The existing Hotel/Lodge booking, front-desk, housekeeping, occupancy, payment, and folio routes were not replaced. No historical bookings, payment or financial records were altered.

## Outstanding acceptance gates

1. Manually test the Owner route at desktop and 375 px: organization defaults, model impact preview, property overrides, inheritance reset, commitment-conflict refusal, and Enter Branch flow. Test that a GM/custom manager cannot change strategic model configuration but can use authorized branch inventory operations.
2. Manually verify Shared Accommodation Units: create/edit units, building assignment/removal, model eligibility, composite relationships, tenant/property isolation, role-dependent controls, mobile behavior, and existing `/dashboard/rooms` compatibility.
3. Implement server-derived model readiness and booking/tenancy transaction gates together with A3b model attribution; do not treat an Owner toggle as permission to transact. A3b is not started here.
4. Complete the dedicated branch Accommodation overview and model-specific workspace acceptance, then proceed through A3b, A4, A5, A6, A7 and A8 in dependency order.
5. Continue financial, accessibility and live-browser review separately; no pilot onboarding or production deployment is included in this foundation.

**Final classification for this report: PARTIAL — READY FOR MANUAL ACCEPTANCE.** The Owner governance, shared inventory, Buildings and Setup foundation is locally verified by the full backend suite, frontend tests, TypeScript check and production build. Browser/role/mobile acceptance has not been performed; the wider Accommodation Business Unit is not complete or production-ready.

## Local commits

| Commit | Scope | Verification |
|---|---|---|
| `0233301` | Owner portfolio authorization/configuration, inheritance reset, Accommodation Setup route security, shared Accommodation Units and Buildings UI/API integration. | Full backend suite, frontend suite, frontend typecheck and production build passed. |
| `8d5c2a8` | Owner/Accommodation regression coverage, existing Rooms compatibility assertions, cleanup of shared test state, and P1-C Business Unit-scope fixture/teardown correction. | Full backend suite: 27 files passed, 1 skipped; 591 passed, 10 skipped, 0 failed. Frontend suite: 158 passed, 0 failed. |
| `ec96a82` | Completion report and P1-C implementation report addendum. | `git diff --cached --check` passed; no production, database or generated build output is included. |

The P1-C implementation report's earlier “unenforced Business-Unit scope” statement describes historical behavior and is superseded by its dated addendum. Current permission resolution filters a role's effective grants by unit and the Owner grant API rejects out-of-unit resources. The Accommodation work did not change this validator. This final report revision, which records documentation commit `ec96a82`, is committed at the final report hash supplied with the delivery.

## W2/W3/W4 implementation update (2026-10-22)

This update supersedes the older W2/W3 descriptions above for the current working tree. The dedicated `HOSPITALITY_CORE_ACCOMMODATION_WORKSPACES_IMPLEMENTATION_REPORT.md` gives the screen-level inventory and limits.

| Package | Current local implementation | Acceptance |
|---|---|---|
| W2 — branch Accommodation Overview and model-aware navigation | `/dashboard/accommodation` reads persisted active models, Rooms and Buildings for the selected branch; distinct-unit counts and branch navigation are implemented. Capability and model gates apply in frontend routes. Unsupported occupancy/arrival metrics remain labeled unavailable. | Automated checks pass; manual Owner/GM, property-switch and mobile review pending. |
| W3 — unified inventory IA | Dedicated Units, Unit Types, Model Eligibility and Buildings sections; `/dashboard/rooms` remains compatible over the same Room records and APIs. | Automated checks pass; manual create/edit, eligibility, building/composite, 375px and accessibility review pending. Bulk-edit operations remain deferred. |
| W4 — model-focused operational surfaces | Hotel route retains existing operations and backend reservation/channel routes now require Hotel/Lodge at the selected branch. Short-Stay, Serviced Apartment, Extended Stay and Residential have distinct pending states and persisted eligibility counts only. | Partial foundation. Model-specific transactions are not implemented; A3b/A4/A5/A6 remain prerequisites. |

**Updated verification:** frontend tests **159 passed, 0 failed (1,411 assertions; 14 files)**; frontend TypeScript check passed; frontend production build passed; backend build passed; full serial backend suite **27 files passed, 1 skipped; 592 passed, 10 skipped, 0 failed**. The test guard reported isolated test cluster `7699030078470373415` and development cluster `7695948394521186341`. A local Redis dependency was required for the full run; its temporary loopback-only container was removed afterward. No migration, merge, push, deploy or pilot import was run.

| New local commit | Scope | Verification |
|---|---|---|
| `3161f00` | W2/W3/W4 Accommodation overview, model workspaces, inventory navigation, and server-side model gates. | Backend full suite, frontend suite, TypeScript check and production build pass. |
| `ca3a5a7` | Model-gate regression tests and test-worker environment configuration without weakening the database guard. | Backend full suite: 27 files passed, 1 skipped; 592 passed, 10 skipped, 0 failed. Frontend suite: 159 passed. |

The documentation/roadmap commit for this update is listed in the final delivery note. It contains no generated assets, credentials, temporary database files, or pilot data.

**Manual acceptance remains outstanding.** Automated tests do not verify visual quality, real browser navigation, role interaction or 375px behavior. Do not describe W4's pending model transactions as delivered.
