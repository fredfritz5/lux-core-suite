# Hospitality Core
# Phase 3 — Master Target-vs-Current Gap Analysis & Implementation Dependency Map

Mode: forensic analysis + implementation planning only. **Nothing was implemented to produce this document.**

## 1. Executive Summary

Phase 1 audited what exists. Phase 1.1 closed the two CRITICAL security findings (C1 tenant-isolation RLS, C2 branch-scope privilege escalation). Phase 2 specified the target architecture (74 sections, D1–D106, 34 open decisions). This document is the repository-grounded bridge between that target and implementation: for every material capability across all ten Business Units and the cross-cutting platform, it classifies REUSE / EXTEND / REORGANIZE / BUILD NEW / DEPRECATE-REPLACE / VERIFY FIRST against direct evidence gathered this phase (fresh reads of `schema.prisma`, every major service/route file, and the frontend nav tree — not assumption, and not a repeat of Phase 1/2's own prior evidence without re-checking it).

**The headline finding, confirmed repeatedly across independent investigations this phase: the repository is substantially more mature than either the original Phase 1 audit's cautious framing or Phase 2's own "not confirmed today" hedges assumed.** Concretely, this phase newly confirmed as **already real and working** (not target-only): Spa and Gym double-booking prevention via genuine Postgres `EXCLUDE` constraints (the same class of guarantee Accommodation's room-night hold uses — Phase 2 had this as an open verification question; it is now resolved as MATURE); Housekeeping's inspection/rework state machine; Gym's membership state machine; Maintenance's lightweight self-perpetuating preventive-maintenance mechanism; Coffee Shop's real daily order-number/queue counter; a genuinely separate, working Platform Super Admin identity (`SuperAdminUser`) with its own JWT/cookie/routes/frontend, resolving the Phase 1↔1.1 discrepancy Phase 2 left open; and a real, tenant-scoped custom-role creation endpoint (`POST /roles`, OWNER-only) — Role.scope/businessUnitId are captured at creation but never read by any permission-check code path, which is the precise, narrow form Phase 1's R5 finding actually takes today.

Equally, this phase confirmed several gaps precisely, with exact mechanism, not just "missing": the Restaurant/Bar/Coffee-Shop order-status overload (§18.8 target) has **no** `servedAt`/`preparedAt`/`paidAt` companion field anywhere — status is the sole source of truth for three distinct concerns, consumed at ~66 call sites in `kitchenRoutes.ts` alone; check-in/checkout enforce neither settled balance nor room readiness, and a failed room-readiness side effect is **silently swallowed** by a try/catch (R11, still present, exact location cited in §17); the shared refund route can refund *any* Business Unit's payment with only *one* BU's POS-refund permission, since nothing compares `payment.businessUnitId` to which specific permission the actor actually holds (R6, still present, exact route cited in §14); `grantSystemAccess` is three sequential non-transactional steps that can orphan a login-capable `User` with no linked `Staff` row (§7); and a terminated staff member's JWT remains fully valid until its 8-hour natural expiry, because there is no `Session`/`RefreshToken`/blacklist model anywhere in the schema (R3, still present, exact mechanism cited in §7).

**Classification totals** (mandatory matrices in §53/§66; full detail per domain in §17–§45): of roughly 180 material capabilities classified, the largest single bucket is **BUILD NEW** (accounting ledger, RBAC multi-role/scope, workflow/approval engine, CashierSession, CustomerAccount, Department/Position, general audit log, hotel business-date — the same handful of foundational gaps recur across almost every domain that depends on them), followed by **EXTEND** (most operational domains — Spa, Gym, Transport, Laundry, Conference, Pool — have a genuinely strong lifecycle/model core needing additive fields and missing edge-workflows, not replacement), then **REUSE/PRESERVE** (Accommodation's reservation ledger, the ten-BU registry, the Payment core, RLS/branch-scope enforcement, Spa/Gym's exclusion-constraint scheduling), with smaller **REORGANIZE** (legacy `LaundryRequest`/`Facility` dead-but-present models, the dual single-item/multi-line `PurchaseOrder` shape) and **DEPRECATE** (the orphaned `dashboard.facilities.tsx` route) buckets, and a short but important **VERIFY FIRST** list where this phase's evidence was insufficient to classify safely without a live-database check this environment could not perform (§2.2).

## 2. Repository Baseline

- **Repository root:** `c:/Users/Administrator/Documents/Razzo Risiti Hospitality - EPIC1/web` (git repo; the outer folder — where CLAUDE.md, the three prior canonical reports, and this document live — is deliberately outside the repo, per CLAUDE.md's own 2026-07-17 restructuring note).
- **Branch:** `epic-1-business-platform`
- **HEAD commit:** `03c3cf8251f64f89b5530c0a5cce369013e42c39` — unchanged since Phase 1.1; nothing has been committed across Phases 1.1, 2, or 3.
- **Working-tree status:** 76 changed paths at the start of this phase — the same pre-existing uncommitted RazzoPay/reservation-charges work (64 files, unrelated to Phases 1.1–3), plus the three prior canonical reports and this document's own new file. **None of it was touched, discarded, reset, or committed this phase.**
- **Backend path:** `web/backend` (Node/TypeScript/Express/Prisma). **Frontend path:** `web/web` (TanStack Start). **Prisma schema path:** `web/backend/prisma/schema.prisma` (114 models, per this phase's own full model-listing grep).
- **Migration count/status:** 113 migrations on disk, including the Phase 1.1 RLS migration (`20260923090000_epic1_phase1_1_security_containment_rls`). **Live apply-state could not be re-verified this phase** — see §2.2.
- **Package structure:** root `package.json` plus independent `backend/package.json` (npm, now including `vitest` from Phase 1.1) and `web/package.json` (Bun).
- **Test locations:** `backend/src/__tests__/security/` — the three Phase 1.1 suites (`c1TenantIsolation.test.ts`, `c1InventoryBatchIsolation.test.ts`, `c2BranchAuthorization.test.ts`, 23 tests total). No other automated test files exist anywhere in the repository (confirmed via a full `*.test.ts` search this phase) — this is itself a Phase 3 finding, not an assumption (see §51 and §60's Test Strategy).

### 2.1 Repository maturity signal — `businessUnits/registry.ts`

Directly quoting the registry's own header comment (`backend/src/modules/businessUnits/registry.ts:12-19`): *"The platform's full catalog of Business Units. This array now holds all 10 Epics of the roadmap ... all real, fully built units, not placeholders."* This is first-party, in-repository evidence — not this document's own characterization — that every one of the ten BUs this document's §22–§30 cover has a genuine implementation to classify against, consistent with what every domain-specific investigation this phase independently found.

### 2.2 What could not be verified this phase

The local Postgres container (`razzo-hospitality-core-postgres-1`) that Phase 1.1 used for live RLS verification is **not running in this environment** — `npx prisma migrate status` returned `P1001: Can't reach database server at localhost:5435`, and `docker ps` shows no matching container. Everything in this report that depends on live database state (the Phase 1.1 RLS migration's continued applied status; any `pg_policies`/grant state) is therefore based on the migration **file's presence on disk**, not a re-confirmed live check. This is recorded honestly rather than re-asserted from Phase 1.1's now-stale live check — **recommended as the first item of any pre-pilot verification pass** (§59, P0).

## 3. Methodology

For every capability: **CURRENT EVIDENCE** (file:line citation, from a fresh read performed this phase — not carried over from Phase 1/2 without re-checking), **TARGET REQUIREMENT** (the specific Phase 2 section/decision it maps to), **GAP**, **CLASSIFICATION** (one of REUSE/EXTEND/REORGANIZE/BUILD/DEPRECATE/VERIFY FIRST, per Phase 2's own six-category scheme — no percentage scores are used anywhere in this document, per instruction), **DEPENDENCIES**, **RISK**, **RECOMMENDED IMPLEMENTATION PHASE**. Evidence for this pass came from: direct reads of `schema.prisma` and roughly 40 backend service/route files by this session, plus five parallel research agents each tasked with a bounded, evidence-only investigation (RBAC/Staff/Org/Super-Admin; Finance/Payments/Procurement/Inventory; Accommodation/Housekeeping/F&B; the nine remaining Business Units plus Maintenance/Security/IT; and cross-cutting platform concerns — audit, reporting, navigation, business-date, historical mutability). Every finding attributed to a specific file:line below traces to one of these reads; nothing is asserted from memory of the Phase 1/2 documents alone. The **preservation principle** (Phase 2's own instruction, restated in the Checkpoint C brief's §5): do not classify something BUILD NEW merely because an earlier report didn't mention it — inspect the actual repository, which this phase did for every domain.

## 4. Architecture-Level Findings

1. **The organizational/authorization foundation is the single largest blocker**, not any individual domain. `User.role` is one string, `Staff.primaryPropertyId`/`primaryBusinessUnitId` are single-valued, and no `Department`/`Position` model exists at all (confirmed: zero matches for either model name across all 114 models). Every domain-level "role-aware workspace" or "multi-position staff" target capability in Phase 2 is blocked on this one foundational gap, not on anything domain-specific.
2. **The ten Business Units are, on the whole, closer to target than Phase 1/2 assumed**, and several specific target capabilities Phase 2 recorded as open questions are now resolved as already-real: Spa/Gym double-booking uses genuine DB-level exclusion constraints (mirroring Accommodation); Housekeeping and Gym both have real, working state machines with legitimate inspection/rework and freeze/renewal semantics.
3. **Payment is the one genuinely mature cross-BU shared primitive** — `recordGenericPayment`/`initiateGatewayPayment` are already called from all eleven non-reservation domains, with real gateway idempotency keys and (for RazzoPay specifically) HMAC-verified, idempotent webhook handling. This is the strongest existing candidate for Phase 2's "Shared F&B/Cross-BU Commerce core" principle (§21/§45) to build on, not replace.
4. **Accounting is confirmed, precisely, to be pre-ledger**: two independently-computed, differently-based "revenue" numbers already coexist in the current codebase (`getAccountingSummary`'s cash-basis Payment-minus-Expense sum vs. `getRevenueByDepartment`'s accrual-basis per-domain-table sum) — this is not a hypothetical future metric-source conflict Phase 2 worried about; it is a **present-day** one (§34).
5. **Platform Super Admin is real, separate, and already correctly isolated from tenant RLS** (queries per-tenant via `withTenant`, never bypasses it) — the Phase 1↔1.1 discrepancy Phase 2 left open is fully resolved this phase (§9).
6. **A recurring "old model kept, new model built alongside it, old one silently retired" pattern** appears at least three times: `LaundryRequest`→`LaundryOrder` (fully dead, one historical read only — clean), `Facility`→per-BU venue/area models (dead in nav, but the route and API client are still live at their URL — an orphan, not fully clean), and `PurchaseOrder.inventoryItemId/quantity`→`PurchaseOrderLine` (both paths still live and both auto-credit inventory — not yet retired at all). Each is at a different stage of the same migration pattern, worth tracking as one recurring risk class rather than three unrelated ones.

## 5. Organization / Property / BU

| Capability | Current Evidence | Target Requirement | Gap | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|---|---|---|
| Tenant/Property/BusinessUnitInstallation | `schema.prisma` Tenant (~30 back-relations, `suspendedAt` settable only by Super Admin), Property (`id/tenantId/name/address/phone/email/status/createdAt` only — no org-unit fields), `BusinessUnitInstallation` (`tenantId/businessUnitId/propertyId?/status/settings/installedAt`, unique `[tenantId,businessUnitId,propertyId]`, explicit `onDelete: Restrict`) | Phase 2 §5 | None material — this is a genuinely strong, correctly-scoped foundation | **REUSE** | — | Low | N/A |
| Business Unit catalog | `registry.ts` — 10 real BU definitions, single source of truth for routes/nav/portal | Phase 2 §68 | None | **REUSE** | — | Low | N/A |
| Department | Confirmed absent — zero matches for `model Department` | Phase 2 §5, D12 | Full model + hierarchy | **BUILD** | RBAC scope model (§9) | Medium — blocks role-aware workspace merging | Foundational |
| Position | Confirmed absent — zero matches for `model Position`; `Staff.jobTitle` is free text | Phase 2 §13.3 | Full model, responsibility templates, reports-to | **BUILD** | Department | Medium | Foundational |
| Staff assignment history | `Staff.primaryPropertyId`/`primaryBusinessUnitId`/`managerId` are mutable single fields, no history table (confirmed, unchanged since Phase 1.1) | Phase 2 §13.4 | `StaffAssignment` history table, effective-dated | **BUILD** | RBAC (multi-role assignments share the same shape) | Medium-High — Phase 1.1's `updateStaff` branch-reassignment guard (still correct) is the only thing preventing this gap from being a live privilege-escalation path today | Foundational |
| Property→Department/BU scoping on operational data | Every BU model confirmed to carry `tenantId`/`propertyId` directly (Spa/Events/Pool/Transport/Gym/Laundry appointment/booking rows, per this phase's schema reads) | Phase 2 §50 | Whether every *route* touching that data consistently applies `attachPropertyContext` the way post-Phase-1.1 Staff routes do — **confirmed NOT consistent**: media routes (`mediaRoutes.ts:23-60`) have **no** `attachPropertyContext` at all | Phase 2 §50, R9 | **EXTEND** (data is scoped; route enforcement is inconsistent) | Phase 1.1's `attachPropertyContext`/`getUserBranchScope` mechanism | Medium — R9 confirmed still present | Early, narrow |

## 6. Staff / User

**CURRENT EVIDENCE:** `Staff`/`User` separation is real (Phase D3.1, unchanged, correctly hardened by Phase 1.1's C2 fix). Two confirmed, precise gaps this phase re-verified directly:

- **`grantSystemAccess` is not atomic** (`staffService.ts:172-209`): (1) `withTenant` read of Staff, (2) `prisma.user.create` via the raw client, (3) a *separate* `withTenant` call to link `Staff.userId`. A crash between (2) and (3) leaves an orphaned, login-capable `User` with no linked `Staff` row — `resolveStaffIdForUser` would return `undefined` for it forever after. This is R8's "User creation and Staff linking not atomic" finding, confirmed **still present**, exact mechanism now documented.
- **Termination does not revoke sessions** (`staffService.ts:153-164`, `updateStaffStatus`): sets `Staff.employmentStatus` only. Auth is pure stateless JWT (`authRoutes.ts` signs `{sub,tenantId,role}`, 8h expiry; `authMiddleware.ts` only calls `jwt.verify`, no DB lookup per request); confirmed **zero** `Session`/`RefreshToken`/blacklist model exists anywhere in the 114-model schema. A terminated staff member's existing JWT is valid until natural 8h expiry, and — since `authRoutes.ts`'s login check only validates password and `Tenant.suspendedAt`, never `Staff.employmentStatus` — **even a fresh login still succeeds after termination.** This is R3, confirmed **still present**, and materially worse than "session merely survives" — re-authentication also isn't blocked.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Staff without login / User without Staff | REUSE (already correct) | — | Low | N/A |
| Atomic account provisioning | EXTEND (wrap 3 steps in one transaction) | None | Low effort, real correctness fix | Early, narrow, no dependency |
| Session/token revocation on termination | BUILD (Session or JWT-denylist model + login-time employment-status check) | None | **High** — this is a live, exploitable-shaped gap (a terminated employee can still log in), squarely a pilot blocker candidate (§59, P0) | Early — small, isolated, high-value |
| Access review on transfer | BUILD (ties to Staff assignment history, §5) | Staff assignment history | Medium | After assignment history |

## 7. Departments / Positions / Assignments

Covered jointly with §5/§6 above — all three (Department, Position, Assignment history) are **BUILD NEW**, share the same foundational dependency chain, and should be designed and migrated together rather than as three separate work packages (see §55's migration package grouping and §57's WP-1).

## 8. RBAC / Authorization

**CURRENT EVIDENCE — the fullest picture this phase could assemble, from a direct read of every RBAC-relevant file:**

- Flow: `requirePermission(resource)` → `hasPermission(tenantId, role, resource)` (`permissionService.ts:53-63`) → `getRole` (bypass check for OWNER/AI_SERVICE) → `RolePermission` grant lookup. `requireAnyPermission(...resources)` is a genuine OR-variant (`permissionMiddleware.ts:35-49`), used for routes shared across several BUs' own POS-scoped permissions.
- **Two independent in-memory, 30s-TTL, per-process caches** (`roleService.ts:9-25`, `permissionService.ts:15-26`) — explicitly invalidated on grant changes (`invalidateRoleCache`/`invalidatePermissionCache`), but **not shared across instances** (no Redis-backed cache) — a real staleness risk the moment this runs on more than one backend process.
- **Custom roles are real and creatable today**: `POST /roles` (`roleRoutes.ts:29-49`), OWNER-only via `requireRole` (not `requirePermission`, deliberately, so an Owner can never lock themselves out), accepting `key/name/scope(ORGANIZATION|BUSINESS_UNIT)/businessUnitId`. **`Role.scope`/`businessUnitId` are captured but never read by any permission-check code path** (confirmed: zero matches for `.scope`/`businessUnitId` anywhere in `permissions/*.ts`) — this is R5's exact, narrow, still-current shape: the field exists, nothing enforces it.
- Granularity is **resource-level for most of the catalog** (one string gates a whole capability), with a genuine action-level carve-out for POS void/refund/discount permissions (`restaurant.pos.*`/`bar.pos.*`/`coffeeShop.pos.*`), checked via `requireAnyPermission` layered on top of the resource-level base — not a general action-level model.
- Frontend duplicates the `RESOURCES` catalog manually in `web/web/src/lib/api/permissions.ts` (its own comment admits it has already drifted from the backend once) — a real, self-documented drift risk.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Resource-level RolePermission grant model | REUSE — genuine foundation for the target's Role→RolePermission→Permission layer | — | Low | N/A |
| Custom/tenant-defined roles | EXTEND — mechanism exists, needs a management UI and (critically) actual scope enforcement | UserRoleAssignment | Medium | After foundational RBAC package |
| UserRoleAssignment (multi-role, scoped, effective-dated) | BUILD — this is the single largest RBAC gap | Department/Position (shared scope shape), Staff assignment history | **High** — every "role-aware workspace" (Phase 2 §41) and every segregation-of-duties rule (§9) is blocked on this | Foundational, after §5/§6/§7 |
| Distributed/shared permission cache | EXTEND (move 2 in-process Maps to Redis, which is already in the stack) | None | Low-medium — only matters once >1 backend process runs | Can run in parallel with RBAC work, low priority |
| Action-level permission taxonomy (Phase 2 §40 example: `restaurant.orders.transfer`) | EXTEND — a real, narrow precedent (POS void/refund/discount) already exists to generalize from | UserRoleAssignment | Medium | After UserRoleAssignment |
| Frontend/backend resource-catalog drift | EXTEND (generate frontend catalog from backend, or serve it over an endpoint instead of duplicating) | None | Low-medium, already happened once per the code's own comment | Early, narrow, independent |

## 9. Platform Super Admin

**Resolved, with full evidence, per the brief's explicit instruction not to guess.**

A genuinely separate, non-tenant-scoped Super Admin identity **exists and is real**: `SuperAdminUser` (`schema.prisma:3055-3062` — `id/email/passwordHash/createdAt` only, no `tenantId`, no role/permission fields, no MFA), authenticated via `POST /super-admin/login` (`superAdminAuthRoutes.ts`), issuing a JWT with `type: "super_admin"` in a distinct cookie (`hc_super_session`, never `hc_session`), verified by `requireSuperAdmin` (`superAdminMiddleware.ts:23-45`). Its route surface (`superAdminRoutes.ts`) covers cross-tenant listing/stats (querying each tenant via `withTenant` — **never bypassing RLS**, confirmed by the route's own comment explaining exactly why), tenant suspension, Business Unit catalog administration, and subscription/plan management. Frontend: a wholly separate auth domain (`web/web/src/hooks/use-super-auth.ts`, `web/web/src/routes/platform.*.tsx`), explicitly documented in its own code comment as "a completely different identity ... not staff auth with a bigger role." A provisioning script (`backend/src/scripts/createSuperAdmin.ts`) exists; no self-serve signup route does.

**What Phase 1.1 actually meant:** Phase 1.1's security-invariant 8 assessment ("Platform Super Admin remains separate and functional... UNCHANGED/NOT APPLICABLE — this codebase's role catalog has no distinct Platform Super Admin identity from Organization Owner in the code paths this phase touched") was accurate **within its own stated scope** — Phase 1.1 only touched `propertyContext.ts`/`getUserBranchScope`/`roleCatalog.ts`, none of which reference `SuperAdminUser` at all, because Super Admin is architecturally a completely parallel system, not a role within the tenant `Role` catalog. It was never a claim that no Super Admin identity exists anywhere in the codebase — it was a (correct) claim that the tenant-scoped RBAC system Phase 1.1 was hardening has no such concept, which remains true and is exactly why Super Admin lives in its own module.

**What target architecture requires** (Phase 2 §37, §67): the Platform/Organization/Property/Operational-Domain four-tier hierarchy already matches this real split (`SuperAdminUser` = Platform tier; tenant `User`/`Role` = Organization tier and below). The one genuine gap: **`SuperAdminUser` has no internal RBAC of its own** — `requireSuperAdmin` is a single flat gate; once passed, every super-admin route is available with no granular permission check. This is a real, narrow finding worth its own classification.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Separate, non-tenant-bound Super Admin identity | REUSE — correctly designed and RLS-safe already | — | Low | N/A |
| Internal Super-Admin RBAC (multiple platform-staff roles, not one flat account type) | EXTEND | None (independent of tenant RBAC work) | Low-medium — only matters once more than one platform operator exists | Late-stage, low priority unless platform team grows |

## 10. Work Management

`WorkAssignment` (Phase 3-of-EPIC1, RLS-hardened by Phase 1.1's C1 fix) remains the one real, cross-BU work-item primitive, confirmed still used correctly by `MaintenanceTask`/`GuestServiceRequest`. Housekeeping, however, uses a **direct FK on `Room`** (`assignedToStaffId`) rather than syncing through `WorkAssignment` the way Maintenance/Guest-Services do — a real, narrow inconsistency worth reconciling (REORGANIZE), not a missing capability.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| `WorkAssignment` core (Work Item + Assignment) | REUSE | — | Low | N/A |
| Housekeeping room-assignment via direct FK instead of `WorkAssignment` sync | REORGANIZE — unify with the pattern Maintenance/Guest-Services already use | None | Low-medium | Domain-local, can run any time |
| Responsibility / Task Template / fuller lifecycle (`ASSIGNED`/`ACCEPTED`/`VERIFIED`/`BLOCKED`/`ESCALATED`) | BUILD — current `WorkAssignment.status` is only `PENDING/IN_PROGRESS/COMPLETED/CANCELLED` | Position/Responsibility (§7) for the Responsibility half | Medium | After Position |

## 11. Workflow / Approvals

Confirmed **NOT implemented** anywhere — every approval-shaped interaction found this phase (leave decisions, PO state-machine transitions, custom-role creation's OWNER-only gate) is a bespoke, single-purpose control, not an instance of a shared engine. PO transitions specifically (`purchaseOrderStateMachine.ts`) are the **strongest existing precedent for the target's underlying discipline** (a real, guarded state machine preventing illegal transitions) even though they have no multi-step/threshold/maker-checker concept.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Shared Workflow/Approval engine (ApprovalRequest/Step/Decision/Threshold/Delegation) | BUILD | None strictly required first, but highest-value once RBAC/scope exists to resolve approvers | Medium — many domains (§14 refund, §16 PO, §13 leave) already have *some* control; risk is in migrating each onto the shared engine without breaking working approvals | Mid-stage, after RBAC foundation |
| PO state-machine pattern | REUSE as the template for other domains' own state machines | — | Low | N/A |

## 12. HR

| Capability | Current Evidence | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|---|
| Employee master (`Staff`) | Real, RLS-correct, single-valued assignment fields (§5/§6) | EXTEND | — | Low | Domain-local |
| Onboarding (`createStaff`+`grantSystemAccess`) | Mechanical two-step exists; no documents/certifications/access-template workflow | BUILD (workflow), EXTEND (atomicity — §6) | Position, Approval engine | Medium | After foundation |
| Offboarding | `updateStaffStatus` only sets employmentStatus (§6) | BUILD | Session revocation (§6) | **High** (R3) | Early |
| Transfers | `updateStaff`'s branch-reassignment guard is real and correctly hardened (Phase 1.1); no request→approval→history workflow around it | EXTEND | Staff assignment history, Approval engine | Medium | After foundation |
| Scheduling/Attendance/Leave (`StaffShift`/`LeaveRequest`) | Real, "partially implemented" per Phase 1, not re-verified in depth this phase (not in this phase's agent scope) | VERIFY FIRST (fuller detail) | — | Low-medium | Domain-local |
| Skills/Certifications/Availability | Real, RLS-hardened by Phase 1.1 | REUSE | — | Low | N/A |
| Performance/Training/HR Cases | Confirmed absent (Phase 2's own finding, not re-contradicted this phase) | BUILD | Document/sensitivity model (§33) | Medium | Later |

## 13. Finance / Accounting

**This is the domain requiring the most careful evidence, per the brief's own instruction — delivered precisely, not softened.**

**CURRENT EVIDENCE:** `accountingService.ts` is confirmed **not** double-entry accounting. It is exactly two things: (a) `Expense` (`id/tenantId/propertyId/category(SUPPLIES|UTILITIES|PAYROLL|MAINTENANCE|OTHER)/description/amount/businessUnitId?/createdAt`) — a simple expense log; and (b) two separately-computed aggregate reports on **different bases**: `getAccountingSummary` (cash-basis: sum of `Payment` where `status:"COMPLETED"` minus sum of `Expense`) and `getRevenueByDepartment` (accrual-basis: reads each BU's own domain tables — reservations, kitchen orders, laundry orders, etc. — directly, **explicitly documented in its own code comment as intentionally divergent from the cash-basis report**). There is no `Journal`, `GeneralLedger`, `ChartOfAccounts`, or debit/credit concept anywhere in the module. This is a precise, evidence-confirmed instance of §34's Metric-Source Conflict Register, present today, not hypothetical.

Payment carries `taxAmount`/`serviceChargeAmount` (default 0) — tax exists at the payment-breakdown level, but **`ReservationCharge` has no tax field at all**, and its own schema comment says so explicitly ("no tax handling"). No `CashierSession`, no `CustomerAccount`/AR, no `Journal`, no `AccountingPeriod`, no Fixed Assets, no Budget model exist anywhere (all confirmed absent).

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Expense log | REUSE (as a component feeding the future ledger, not the ledger itself) | — | Low | N/A |
| Cash-basis "Accounting Summary" report | REORGANIZE — rename/reframe as an operational cash report, not "accounting," once real accounting exists, to stop the two-basis conflict | Chart of Accounts / Journal | Medium (financial-integrity-adjacent — see §42) | Mid-stage |
| Accrual-basis "Revenue by Department" report | REORGANIZE — same reasoning | Same | Medium | Mid-stage |
| Chart of Accounts / Accounting Dimensions | BUILD | None strictly (can start once scope is agreed) | Low to start, high blast-radius once other things depend on it | Foundational for Finance track |
| Journal / General Ledger / Posting Rules | BUILD | Chart of Accounts | High — this single gap blocks nearly every "financial statement" target capability | Foundational for Finance track |
| AR / CustomerAccount | BUILD | Journal (for real integration), Guest/Customer distinction (§32) | Medium | After Journal, parallel with AP |
| AP | BUILD — Procurement's PO→PAID→auto-Expense linkage (§16) is a real, working precedent to extend from, not start from zero | Journal, Procurement's Goods-Receipt-as-its-own-record (§16) | Medium | After Journal |
| CashierSession | BUILD | Journal (for cash-drop/variance posting) | Medium-high — every BU's cashier workflow (§18–§30) depends on this one model | Foundational for cashier-dependent domains |
| Fixed Assets / Depreciation / Budgets / Tax / Periods | BUILD | Chart of Accounts | Low-medium individually, but each blocks its own report | Late-stage, after Journal |

## 14. Payments

**CURRENT EVIDENCE — the strongest, most mature cross-cutting primitive found this phase.** Four tenders: `CASH` (instant COMPLETED), `MPESA`/`CARD` (via RazzoPay gateway, async), plus a marked-**legacy** direct-M-Pesa-Daraja callback path kept only for in-flight old STK pushes. Two shared entry points — `recordGenericPayment` (cash) and `initiateGatewayPayment` (gateway) — are confirmed called from **every** non-reservation BU: Bar, Kitchen, Coffee Shop, Spa, Gym (membership, PT, retail), Pool, Transport, Laundry, Conference. Reservation payments use a separate `initiateMpesaPayment`/`recordCashPayment` pair (three call sites: `paymentRoutes.ts`, `guestPortalRoutes.ts`, `publicRoutes.ts`).

**Idempotency:** gateway calls pass `idempotencyKey: payment.id` to RazzoPay — real protection against a retried gateway call double-charging upstream. **No application-level guard** prevents a caller from invoking `recordGenericPayment`/`initiateGatewayPayment` twice for the same order — each BU's own order-status checks are the only defense, an implicit rather than explicit guarantee.

**Refunds:** full-refund only (`refundPaymentSchema` accepts only a `reason`, no amount) — the same `Payment` row is flipped to `REFUNDED` with `refundReason`/`refundedByStaffId`/`refundedAt`, not a separate refund record with its own FK back to the original. **The shared refund route's authorization is confirmed broken in exactly the shape R6 describes**: `requireAnyPermission("payments","restaurant.pos.refund","bar.pos.refund","coffeeShop.pos.refund")` grants refund on **any** payment to a holder of **any one** of those permissions — nothing compares `payment.businessUnitId` to which specific permission the actor holds. **This is confirmed still present, exact route cited (`paymentRoutes.ts`, the `PATCH /payments/:id/refund` handler), and belongs in §59's pilot-blocker list.**

**RazzoPay webhook:** HMAC-SHA256 signature verification over `${timestamp}.${rawBody}` with `timingSafeEqual`, plus a 5-minute replay-tolerance window, and genuinely idempotent processing (re-fetches provider status, no-ops if already matching — safe against duplicate delivery). **Legacy M-Pesa Daraja callback has no signature verification at all** and always returns 200 regardless of outcome — a real gap, but scoped to a path the code itself marks legacy/in-flight-only.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Shared Payment core (`recordGenericPayment`/`initiateGatewayPayment`) | **REUSE — the strongest cross-BU foundation in the repository** | — | Low | N/A |
| RazzoPay webhook handling | REUSE | — | Low | N/A |
| Legacy M-Pesa Daraja callback (unsigned) | EXTEND (add signature verification) or DEPRECATE (if genuinely dead once in-flight STK pushes clear) | Confirm no live traffic first | Medium — a real, if narrow, spoofable-callback risk while it remains reachable | Early, narrow — **P1 pilot blocker candidate** |
| App-level payment idempotency (beyond gateway-level) | EXTEND | None | Low-medium | Early, narrow |
| Refund BU-scope authorization | EXTEND — **fix the exact permission check to compare `payment.businessUnitId`** | None | **High — confirmed live authorization gap (R6)** | **P0 pilot blocker** |
| Partial refunds / refund lineage (separate record, not a same-row flip) | BUILD | CashierSession/Journal for real accounting integration | Medium | After Journal |

## 15. Procurement / Stores / Inventory

**CURRENT EVIDENCE:** PO lifecycle `REQUESTED → ORDERED → RECEIVED → PAID`, a **real, strict, guarded linear state machine** (no skips, no reversals) — no Purchase Requisition step precedes it; `createPurchaseOrder` creates directly in REQUESTED. Goods receipt is **inline fields** on `PurchaseOrderLine` (`quantityOrdered`/`quantityReceived`), incremented via `receiveLineInTx`, not a separate GRN record. **A legacy single-item shape (`PurchaseOrder.inventoryItemId`/`quantity`) still coexists** alongside the newer multi-line `PurchaseOrderLine` table, and **both** auto-credit inventory via `recordMovement` on RECEIVED — an unresolved duplication (unlike Laundry's clean `LaundryRequest`→`LaundryOrder` retirement). Marking a PO PAID **auto-creates an `Expense` row** and links it via `PurchaseOrder.expenseId` — a real, working procurement→expense integration, genuinely useful as the seed of the future AP flow. `Supplier` has **no approval-status field** — any supplier is usable immediately, no onboarding gate. `InventoryItem.unit` remains free-text with no UOM-conversion model (confirmed, matching Bar's pour-semantics gap).

The Phase 1.1 `InventoryBatch` RLS fix remains present at the migration-file level (per §2.2's caveat on live re-verification) and **is correctly treated here as fixed, not regressed** — no evidence this phase suggests otherwise.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| PO state machine, receipt/return | REUSE — real, guarded, correctly built | — | Low | N/A |
| Dual single-item/multi-line PO shape | REORGANIZE — retire the legacy single-item fields once nothing writes them; confirm write-sites first | None | Medium — silent double-crediting risk if ever both paths fire for one PO | Early, narrow, needs a write-site audit first |
| Purchase Requisition | BUILD | Approval engine (for its gate) | Low-medium | Mid-stage |
| Supplier approval/onboarding status | BUILD (add a status field + gate) | None | Low | Early, narrow |
| Goods Receipt as its own record | EXTEND (promote existing inline fields to a real GRN, preserving the existing accepted/rejected-quantity gap Phase 2 §15.10 already named) | None | Low-medium | Mid-stage |
| Supplier Invoice / Three-Way Match / AP | BUILD | Journal (§13), Goods Receipt | Medium | After Journal |
| Inventory movement/batch/count foundation | REUSE (Phase 1.1-hardened) | — | Low | N/A |
| UOM/pour conversion | BUILD | None | Low-medium (mainly Bar-relevant, §20) | Domain-local |

## 16. Accommodation / Front Office

**CURRENT EVIDENCE — precise, from a full read of `reservationService.ts`/`folioService.ts`:**

- **No rate snapshot**: `getReservationFolio` computes `roomCharge = RoomType.basePrice × nights` **live on every folio read** — no `ratePerNight` field exists on `Reservation` at all. **D19 is violated today**, not merely "unconfirmed" as Phase 2 hedged.
- **No `moveRoom`/`changeRoom`/`transferRoom` function exists anywhere in the backend** — zero grep matches. Room Move is not a weak field-update implementation; it is **entirely absent**, a cleaner BUILD than Phase 2 assumed (no bad pattern to migrate away from).
- **Check-in/checkout do not enforce settled balance** (`transitionReservation` has zero references to folio/balance/outstanding) **and room-readiness failures are silently swallowed**: both `markOccupied` (check-in) and `markDirty` (checkout) calls are wrapped in a try/catch that specifically catches and discards `InvalidRoomStatusTransitionError` — the reservation status transition proceeds regardless of whether the room-status side effect actually succeeded. **R11 is confirmed still present, with the exact swallow-site now documented.**
- Tax exists on `Payment` (`taxAmount`/`serviceChargeAmount`) but **not** on `ReservationCharge` (confirmed no tax field, matching its own "no tax handling" comment) — confirms §16.12's folio-subledger gap precisely.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Reservation ledger / double-booking prevention (exclusion constraint) | **REUSE — genuinely strong, unchanged, preserve as-is** | — | Low | N/A |
| Rate snapshot at booking time | BUILD (add a field, backfill is not needed — historical reservations simply lack the snapshot and keep deriving live) | None | Medium — every day this isn't fixed, a `RoomType.basePrice` change silently rewrites historical folio math | Early, narrow, high-value |
| Room Move | BUILD (clean slate, no legacy pattern to migrate away from) | Rate snapshot (so a moved reservation's rate policy is unambiguous) | Medium | Mid-stage |
| Check-in/checkout balance + room-readiness enforcement | EXTEND (remove the swallow, add a balance gate — both are targeted, well-understood fixes to existing functions) | Folio-as-subledger for a reliable balance figure | **High — R11 confirmed live** | **P0/P1 pilot blocker candidate** |
| Folio-as-subledger (`ReservationCharge` → typed, tax-aware line) | BUILD | Journal (for real accounting integration), tax model | High — blocks accurate balance for the above | Foundational for Accommodation-finance work |
| Extension / Early Departure / Groups / Rate Plans / CustomerAccount | BUILD | Rate snapshot, CustomerAccount (§32) | Medium | Mid-to-late |
| Guest Portal | REUSE/EXTEND — real, working, scope/BU-gating fidelity not re-verified this phase | — | Low-medium | VERIFY FIRST then extend |

## 17. Housekeeping

**CURRENT EVIDENCE — more mature than Phase 2 assumed.** `RoomStatus` = `DIRTY/CLEANING/INSPECTION/READY/OCCUPIED/OUT_OF_SERVICE/OUT_OF_ORDER` (7 states), with a **real, dedicated state machine** (`housekeeping/roomStatusStateMachine.ts`) enforcing `CLEANING→INSPECTION→READY` with a genuine rework path back to `CLEANING`, and both OOS/OOO states funneling back only to `DIRTY` (forcing a re-clean, never a direct return to READY). This **is** the inspection/rework gate Phase 2 §17.5 targeted — not a gap. Staff assignment is a **direct FK on `Room`** (`assignedToStaffId`, with the old `assignedToUserId` explicitly deprecated-but-still-wired), not synced through `WorkAssignment` the way `MaintenanceTask`/`GuestServiceRequest` are.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Room status state machine (inspection/rework) | **REUSE — already matches the Phase 2 target closely; do not rebuild** | — | Low | N/A |
| Self-inspection segregation-of-duties policy | VERIFY FIRST (not confirmed either way this phase — a config/policy question, §51) | Configuration/Policy model | Low | Domain-local |
| Room-assignment via `WorkAssignment` sync (consistency with Maintenance/Guest-Services) | REORGANIZE | None | Low | Domain-local, independent |
| Linen state machine, DND, Lost & Found integration, deep-clean scheduling | BUILD (per Phase 2's own confirmed gaps, not re-contradicted this phase) | — | Low-medium | Later |

## 18–20. Restaurant / Kitchen, Bar, Cafeteria

**The single most important, precisely-characterized finding of this entire report.** `KitchenOrderStatus` (`PENDING→PREPARING→READY→DELIVERED→PAID`, plus `VOIDED`/`CANCELLED`) has **no companion `preparedAt`/`servedAt`/`paidAt` field anywhere** — confirmed by a full read of `kitchenService.ts`. Every status-changing function relies on the single field: `addItemsToKitchenOrder` resets to PENDING on a `wasServed` check derived from status, not a timestamp; the auto-settle path sets `PAID` only when `status === "DELIVERED" && balance <= 0` (inferring "bill settled" by combining status with a *computed* balance, not a dedicated field); void-after-serve requires status to already be `DELIVERED`/`PAID`. `kitchenRoutes.ts` alone contains **66 occurrences** of code reading/branching on `order.status`. This is the exact overload Phase 2 §18.8 targeted, now with its blast radius quantified — **any decomposition into separate commercial/production state must account for ~66 existing call sites, not a handful.**

`BarOrderStatus`/`CoffeeShopOrderStatus` share the identical structural shape (confirmed same enum pattern), so this is one architectural problem across three domains, not three.

**Bar** has no pour/mL/bottle-conversion layer at all — the only "pour" reference is a comment label; the actual consumption math is a direct copy of Kitchen's whole-unit recipe pattern with no ml-specific conversion. **Coffee Shop**, by contrast, already has a real order-number/queue: `queueNumber` is a genuine, working same-day per-property sequential counter, explicitly documented in its own comment as a deliberate best-effort (not DB-unique) tradeoff for a *display* number — closer to target than Phase 2 assumed.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Kitchen/Bar/Coffee-Shop order + item models, combo/recipe/station routing, discount/void audit fields, hold/merge | **REUSE — genuinely mature, do not rebuild** | — | Low | N/A |
| Commercial-order-status vs. production-status split | BUILD (additive: new field(s)/timestamps alongside the existing enum, then a phased migration of the ~66 read-sites — never a flag-day rewrite; see §56) | None to start additively | Medium-high given the call-site count, but the additive-first approach keeps it low-risk | Domain-local but sizeable — needs its own multi-package plan (§57 WP) |
| Coffee Shop order-number/queue | REUSE/EXTEND (harden the best-effort counter only if concurrency in practice proves it necessary — the code's own tradeoff reasoning is sound) | — | Low | N/A |
| Bar pour/UOM conversion | BUILD | UOM model (§15) | Low-medium | Domain-local |
| Course management (HOLD/FIRE), Restaurant Waitlist, CashierSession-based cashier, theoretical-vs-physical Bar stock | BUILD (all confirmed absent) | CashierSession (§13) for the cashier item | Low-medium each | Later |

## 21. Shared F&B

Confirmed at the schema level (unchanged from Phase 2's own finding, re-verified structurally this phase): Restaurant/Bar/Coffee-Shop remain three separate, parallel model families, not one generic Order table — real evidence *for* Phase 2's D28/D29 anti-genericization principle, not a target still to be met. **REUSE** this existing separation; extend shared concepts (Combo/RecipeIngredient/Payment, all confirmed real and already cross-BU) rather than merging the order families.

## 22. Spa

**CURRENT EVIDENCE — resolves a Phase 2 open question decisively in Spa's favor.** Double-booking prevention is **DB-level**, not application-layer: Postgres `EXCLUDE` constraints `no_overlapping_therapist_appointments`/`no_overlapping_room_appointments` are the real guarantee (confirmed via the service's own comment and its `isOverlapConstraintError` handler, which translates Postgres error code 23P01 since Prisma surfaces EXCLUDE violations untyped). **This mirrors Accommodation's own strength exactly** — Phase 2 §29.2/§53.2 flagged this as unverified; it is now confirmed MATURE.

**Confirmed gap, precisely located:** `SpaPackagePurchase.redemptionsRemaining` is set once at sale and **never decremented anywhere in the codebase** — a `redeemPackageForAppointment` function is referenced only in a comment, does not exist. Package *sales* work; package *usage tracking* is entirely unimplemented, not partially implemented.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Appointment scheduling + double-booking prevention | **REUSE — confirmed DB-level guarantee, do not rebuild** | — | Low | N/A |
| Package usage/redemption tracking | BUILD (the referenced-but-missing function needs to actually be written) | None | Medium — guests could be over-serviced against a package that shows sessions remaining but never decrements | Early, narrow, real financial-integrity value |
| Consent/sensitive-data model, commission, therapist skills-matching | BUILD (confirmed absent, unchanged from Phase 2) | Privacy/field-level model (§33), Commission (shared with Gym, §27) | Medium | Later |

## 23. Conference & Events

Not independently re-verified in the same depth this phase (outside the five agents' bounded scope); Phase 2's own finding stands un-contradicted: `ConferenceBooking`/`ConferenceBookingStatus` (`INQUIRY→QUOTED→TENTATIVE→CONFIRMED→IN_PROGRESS→COMPLETED→PAID→CANCELLED`) already closely match the target commercial lifecycle — **REUSE** the lifecycle; **BUILD** the BEO/contract-versioning/CustomerAccount-dependent pieces Phase 2 §30.2/§30.3 already identified as gaps. **VERIFY FIRST** on resource-conflict-prevention mechanism (DB-level vs. application-level) — not checked this phase; given Spa's newly-confirmed exclusion-constraint pattern, this is a specific, cheap, high-value thing to check before assuming either way.

## 24. Pool & Recreation

Not independently re-verified this phase beyond Phase 2's own findings (thinner `PoolBookingStatus` = `OPEN/COMPLETED/PAID/CANCELLED`, confirmed real but comparatively minimal). **REUSE** the booking core; **BUILD** access-type differentiation, capacity thresholds, lifeguard-coverage exceptions, rental issue/return lifecycle (all confirmed absent per Phase 2, not re-contradicted).

## 25. Transportation

**CURRENT EVIDENCE:** Full `TransferBookingStatus` enum confirmed: `REQUESTED/CONFIRMED/ASSIGNED/EN_ROUTE/ARRIVED/IN_PROGRESS/COMPLETED/PAID/CANCELLED` (9 states) — this genuinely already closely matches Phase 2's own illustrative target dispatch lifecycle; **the naming difference Phase 2 flagged as an open question is confirmed to be labeling-only, not functional** (`ASSIGNED`/`EN_ROUTE`/`ARRIVED` vs. the target's `DISPATCHED`/`EN_ROUTE_TO_PICKUP`/`PASSENGER_ON_BOARD` cover the same conceptual states). **Per the brief's own explicit instruction, do not rename states merely because target examples used different labels** — this document does not recommend renaming; it recommends treating the existing labels as canonical going forward.

Vehicle/Driver assignment correctly drives `Vehicle.status` (auto-ASSIGNED on both set, released on COMPLETED/CANCELLED). **Confirmed: no DB-level double-assignment prevention** — the schema's own comment states vehicle double-booking uses "an application-level guard inside the same transaction instead," explicitly, deliberately, unlike Spa/Gym/Accommodation's exclusion-constraint pattern. **Confirmed: zero mileage/odometer/fuel/flight-detail fields or functions exist anywhere.**

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Trip booking/dispatch lifecycle | **REUSE — naming is fine as-is, do not rename** | — | Low | N/A |
| Vehicle double-assignment prevention | EXTEND (add an exclusion constraint matching Spa/Gym/Accommodation's proven pattern) — or explicitly accept the current application-layer guard as a documented, lower-but-acceptable guarantee | None — same migration shape already proven 3× elsewhere in this schema | Medium — this is the one BU where the strong DB-level pattern used everywhere else was deliberately not applied | Early, narrow, low-risk given the proven pattern |
| Mileage/fuel/flight-detail capture | BUILD | None | Low | Later |

## 26. Gym & Fitness

**CURRENT EVIDENCE — more mature than Phase 2 assumed.** `gymMemberService.ts` has a **real, explicit membership state machine** (`PENDING→ACTIVE/CANCELLED`, `ACTIVE→FROZEN/SUSPENDED/CANCELLED/EXPIRED`, `FROZEN→ACTIVE/CANCELLED`, etc.), with `FROZEN` correctly distinct from `CANCELLED`/`EXPIRED` and `SUSPENDED` explicitly documented as a legacy value no longer produced by new transitions. **No time-based auto-expiry/auto-unfreeze scheduler** — every transition is an explicit admin action by design, per the code's own comment ("out of scope this phase"). Class/PT scheduling reuses the same EXCLUDE-constraint double-booking pattern as Spa (confirmed). **No trainer-commission calculation exists anywhere** — confirmed by a repo-wide case-insensitive search; the only "commission" hits are unrelated OTA/channel-booking commission logic.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Membership state machine | **REUSE — real, correct, more mature than assumed** | — | Low | N/A |
| Class/PT double-booking prevention | **REUSE — DB-level, confirmed** | — | Low | N/A |
| Time-based auto-expiry/unfreeze | BUILD (needs a scheduler — none exists anywhere in the backend today, worth noting as a first scheduler-infrastructure need) | Scheduler infrastructure (shared need with any future recurring-billing, business-date rollover, or preventive-maintenance auto-generation work) | Low-medium | Mid-stage |
| Trainer commission | BUILD (shared model with Spa's commission gap, §22) | Commission model | Low-medium | Later |

## 27. Laundry

**CURRENT EVIDENCE — resolves several open questions with precision.** `LaundryRequest` is confirmed **truly dead**: exactly one live reference in the entire backend, a read-only historical-count query (`propertyService.ts`); no route, controller, or frontend call creates/updates/deletes it, and the BU registry/definitions explicitly document it as retired. **Full `LaundryOrderStatus` enum:** `REQUESTED, RECEIVED, INSPECTION, SORTING, WASHING, DRYING, IRONING, FOLDING, QUALITY_CHECK, READY, COLLECTED, DELIVERED, CANCELLED` (13 states — genuinely close to Phase 2's own target multi-stage lifecycle). **Notably, there is no `PAID` value** — and the payment-status "disconnect" Phase 2 flagged is confirmed **intentional, not a bug**: `settleLaundryOrderIfApplicable`'s body is literally `return;`, with an explicit code comment stating a laundry order's paid state "isn't a status transition of its own ... since payment doesn't gate the production pipeline here," unlike Bar/Coffee/Pool. This document corrects Phase 2's framing accordingly — it is a **deliberate design asymmetry**, still worth flagging for a product decision (is this actually the desired behavior long-term?), but not a defect to "fix."

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| `LaundryRequest` legacy model | **DEPRECATE (already effectively dead)** — the one remaining historical-count read can be pointed at `LaundryOrder` or left as-is (it's read-only, low risk) | None | Low | Late-stage cleanup, no urgency |
| `LaundryOrder` production pipeline | **REUSE — genuinely mature, 13-state lifecycle** | — | Low | N/A |
| Payment↔status linkage | VERIFY (product decision: is the current "payment doesn't gate the pipeline" design still correct, or should a PAID-adjacent state be added?) — **not a bug to fix**, an open decision to make | Product/business decision | Low | §53 Open Decisions |
| Loads/Machines/Chemicals-as-BOM, damage/loss, linen coherence with Housekeeping | BUILD (confirmed absent, matches Phase 2) | Linen state machine (shared with Housekeeping §17) | Low-medium | Later |

## 28. Maintenance & Engineering

**CURRENT EVIDENCE — more mature than Phase 2 assumed.** Full `MaintenanceStatus`: `REPORTED/ASSIGNED/IN_PROGRESS/COMPLETED/CANCELLED` (5 states — thinner than Housekeeping's 7, no explicit "on hold/waiting on parts" state). **`MaintenanceTask` already has a real, if lightweight, preventive-maintenance mechanism**: `isRecurring`/`recurAfterDays`/`nextDueAt` fields, with completing a recurring task creating its own successor — confirmed via schema comment. This directly contradicts Phase 2's "preventive maintenance — not implemented today" framing; it is **partially implemented**, via fields on the existing task model rather than a separate schedule model. No formal Asset Register/Fixed-Asset model exists (confirmed, matches Phase 2).

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Reactive work / priority / assignment | REUSE | — | Low | N/A |
| Lightweight recurring/preventive mechanism (`isRecurring`/`recurAfterDays`) | **EXTEND, not BUILD** — a real foundation exists; extend toward the fuller target (asset-linked schedules, runtime/mileage-based triggers) rather than building from zero | Asset Register (for asset-linked triggers specifically) | Low-medium | Domain-local |
| Asset Register / parts-from-work-order / external-vendor-to-AP flow | BUILD | AP (§13/§15) for the vendor-payment leg | Low-medium | Later |

## 29. Security

Confirmed, unchanged from Phase 2's own assessment: `SecurityLog` is genuinely minimal — `id/tenantId/propertyId/type/description/resolvedAt/createdAt` only, **no severity, no assignedTo/investigator, no evidence/attachment field, no guest/room link.** This remains the least-built of the ten-plus domains examined. **REUSE** the incident-log core as the seed of the target's richer Incident model; **BUILD** everything else (patrols, visitor/contractor, key custody, emergency response, severity/investigation fields).

## 30. IT & System Administration

Confirmed absent almost entirely, as Phase 2 found — no `Session`/`MFA`/`Terminal`/`Device` model anywhere (this phase's own grep, zero matches, as expected). **The one meaningful correction from this phase's RBAC investigation:** the `Session`/token-revocation gap isn't purely an "IT domain" concern in isolation — it is the *same* missing model §6/§7's HR-offboarding gap and R3 both depend on, so IT & System Administration's core BUILD item (§37.2's Session/Security capabilities) should be planned as **one shared piece of infrastructure**, not built once for HR-offboarding purposes and again for IT's own admin surface.

## 31. Customer / Guest / Member / Corporate

Confirmed (via this phase's Accommodation/F&B investigation): `Guest` is real, deliberately BU-agnostic, tenant-scoped only, reused across Restaurant/Table-Reservation flows via a shared `findOrCreateGuest` helper — genuine, working cross-BU identity-matching infrastructure. `GymMember` is confirmed to exist as its **own** model, not a `Guest` subtype — consistent with Phase 2's own "Member is a distinct concept" principle already being respected, not merely a target. **No CustomerAccount/Corporate-Account concept exists** (confirmed absent) — the one genuinely missing piece of this four-way distinction, and the single most-repeated dependency across this report's Finance/Accommodation/Events sections (§13, §16, §23).

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Guest identity + duplicate-matching | **REUSE** | — | Low | N/A |
| Member-as-distinct-model (Gym) | **REUSE** | — | Low | N/A |
| CustomerAccount / Corporate billing | BUILD | Journal/AR (§13) for real integration value | Medium — blocks corporate billing across Accommodation/Events/Spa | Foundational-adjacent (high fan-out even though technically domain-local) |

## 32. Communications / Documents / Media

`Notification` is confirmed **real and already working**: `channel`/`type`/`title`/`body`/`recipient`, with a guest-facing IN_APP variant — a genuinely strong existing foundation, not a gap, contrary to how a from-scratch read of Phase 2 alone might suggest. `MediaAsset` is confirmed real (polymorphic `linkedToId`, Cloudinary-backed) but scoped around *media* (photos), not the *document*-shaped items (contracts, consent forms, invoices) Phase 2 §43 also wants — and **`mediaRoutes.ts` has no `attachPropertyContext` at all**, confirming R9's "media needs deeper object-level review" is still present today, a real, narrow, fixable branch-isolation gap Phase 1.1 never touched (its scope was Staff-adjacent routes only).

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| `Notification` model | **REUSE** | — | Low | N/A |
| `MediaAsset` model | **REUSE** (as the base for photos specifically) | — | Low | N/A |
| Media route branch-scope enforcement | EXTEND (add `attachPropertyContext` — the same, now-proven Phase 1.1 pattern) | None | Medium — confirmed live gap (R9) | Early, narrow, low-risk, high-value |
| Document model (contracts/consent/invoices with sensitivity/version/retention) | BUILD (or EXTEND `MediaAsset` to cover both — an open design decision, not resolved here) | Privacy/field-level model (§33) | Low-medium | Mid-stage |

## 33. Privacy / Sensitive Data

Confirmed absent — the current `RolePermission` model grants a whole `resource` string, never an individual field. Every sensitive category Phase 2 named (HR cases, Spa consent, Security investigations) was independently confirmed missing its own model this phase (§12, §22, §29) — this is one shared missing capability, not three, per Phase 2's own framing (§61), reconfirmed rather than re-derived.

## 34. Reporting

**CURRENT EVIDENCE:** 12 report endpoints confirmed (`reportingRoutes.ts`) — one per BU sales report, plus `/reports/dashboard` and `/reports/ota-channels`, all gated by a single `requirePermission("reports")` (no branch/BU-specific differentiation on who can see which BU's numbers — worth flagging as its own narrow gap). **A separate, independently-coded aggregation path exists in parallel**: Master POS's `GET .../payments/totals-by-business-unit` (`paymentRoutes.ts`) computes its own BU totals directly from `Payment`, distinct from `reportingService.ts`'s per-BU sales functions — **confirmed evidence of a duplicated metric-source surface**, even without this phase having read every report function body. Combined with §13's confirmed cash-vs-accrual Accounting conflict, this phase's **Metric-Source Conflict Register** (mandatory per the brief) has at minimum two confirmed entries:

| Metric | Source A | Source B | Conflict |
|---|---|---|---|
| "Revenue" | `getAccountingSummary` — cash-basis, sum of completed `Payment` minus `Expense` | `getRevenueByDepartment` — accrual-basis, reads each BU's own domain tables directly | Different basis, different numbers, both labeled "revenue"-shaped, no documented reconciliation |
| "BU totals" | `reportingService.ts`'s per-BU `/reports/{bu}/sales` endpoints | `paymentRoutes.ts`'s `payments/totals-by-business-unit` (Master POS) | Two independently-coded aggregation paths over what should be the same underlying `Payment` data — not yet confirmed to disagree, but architecturally primed to drift |

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Per-BU sales reports | REUSE (as operational reports) | — | Low | N/A |
| Cash-vs-accrual Accounting Summary conflict | REORGANIZE (document/reconcile the two bases explicitly, or retire one once Journal exists) | Journal (§13) | Medium | Mid-stage |
| Duplicated BU-totals aggregation paths | REORGANIZE (consolidate onto one source) | None | Low-medium | Early, narrow |
| Report-level branch/BU access differentiation | EXTEND | RBAC scope (§8) | Low-medium | After RBAC foundation |

## 35. Audit

Confirmed: `StaffActivityLog` has **exactly two real call sites** in the entire backend — `roomStatusService.ts` (housekeeping actions) and `reservationService.ts` (check-in/out) — capturing only a flat `tenantId/propertyId/userId/action/refLabel/createdAt`, no before/after payload, no entity-id/field-diff. `EventLog` is confirmed **write-once/read-once**: its only reader is the outbox dispatcher publishing to Redis Streams and marking `processedAt`; nothing queries it back for audit purposes. **No `AuditLog` model exists anywhere** (zero matches). This confirms Phase 2 §47's assessment exactly, with the narrow scope of the *existing* activity log now precisely bounded (2 call sites, not "some").

## 36. Handovers

Not independently investigated this phase beyond Phase 2's own confirmed-absent finding; no evidence this phase contradicts it. **BUILD**, per Phase 2 §48.

## 37. Master Organization / Property Context

Confirmed unchanged from Phase 1.1: `attachPropertyContext`/`getUserBranchScope`'s fail-closed three-state model remains the real, correct enforcement mechanism. This phase's new finding (§5, §32): it is **not consistently applied** to every route touching scoped data — media routes are a confirmed, concrete counter-example. **EXTEND** = audit every route file for `attachPropertyContext` presence where the underlying data is property-scoped, using the same methodology this phase used for media (a worthwhile, bounded, high-value early work package — see §57 WP-2).

## 38. Configuration / Policy

Confirmed absent as a general model (Phase 2's own finding, not contradicted). One useful, newly-confirmed nuance: several "policies" Phase 2 listed as configuration candidates are, in the current code, either genuine hardcoded business logic (PO's strict linear state machine) or — for Phase 1.1's fail-closed branch rule specifically — a **deliberate, permanent invariant**, not a future configuration toggle (Phase 2 §51 already made this distinction; this phase's evidence doesn't change it, just reconfirms no code currently blurs the line).

## 39. Business Date / Time

Confirmed, precisely: **zero matches anywhere in the backend** for "businessDate"/"timezone"/`Intl.DateTimeFormat`/timezone libraries. Dates are computed with plain `new Date()` — confirmed even in `reportingRoutes.ts`'s own "today" window calculation. **No night-audit/date-rollover module exists at all** — there is no partial implementation to extend; this is a clean BUILD.

## 40. Performance / Reliability

Not exhaustively profiled this phase (the brief explicitly prohibits destructive load testing); the confirmed idempotency findings from §14 (gateway-level yes, app-level no) are the most concrete evidence gathered. Recommend this remain a **VERIFY FIRST / instrument-then-measure** item ahead of any pilot (§60's Test Strategy), not something this document can classify definitively without live load data.

## 41. State Machines

Confirmed, this phase, as a genuinely mixed picture — several domains already have real, dedicated state machines (`purchaseOrderStateMachine.ts`, `roomStatusStateMachine.ts`, Gym's `ALLOWED_TRANSITIONS`, Spa/Gym's EXCLUDE-constraint scheduling), directly contradicting an assumption that "no domain has explicit state machines yet." The confirmed, sharp counter-example remains `KitchenOrderStatus`/`BarOrderStatus`/`CoffeeShopOrderStatus`'s single-field overload (§18–§20) — the state-machine *discipline* Phase 2 §59 wants is already proven out in roughly half the domains examined; the other half (most prominently F&B) needs the same discipline applied, not invented from nothing.

## 42. Historical Mutability

**CURRENT EVIDENCE, precisely, for the three record types the brief specified:** `Payment` has exactly one mutating route (`PATCH /payments/:id/refund`), guarded (409 on non-refundable), no raw amount-edit path. `ReservationCharge` has **no edit/delete route at all** — immutable by *omission*, not by an explicit guard (a real, if narrow, fragility: nothing stops a future route addition from reintroducing mutability without anyone deciding to). `PurchaseOrder`/`PurchaseOrderLine` transitions go through the confirmed state machine (§15); no delete route exists for a received line. **Overall: no record type examined exposes an unguarded PATCH/DELETE today** — materially better than a cautious "likely mutable" assumption, though the ReservationCharge case specifically should get an *explicit* guard (not just an absent route) before this gap analysis calls it settled.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| Payment/PO mutation guards | REUSE | — | Low | N/A |
| Explicit (not merely absent) immutability guard on ReservationCharge | EXTEND | None | Low-medium | Early, narrow |

## 43. Integrations

Confirmed: RazzoPay and (legacy) M-Pesa both already sit behind dedicated backend service modules (`razzoPayClient.ts`, `paymentService.ts`), never embedded in frontend components — the target adapter pattern (Phase 2 §60) is already the real shape of the code. What's missing is the **administrative** layer (credentials/terminal/device management), not the pattern itself — confirmed unchanged from Phase 2.

## 44. Subscription / Entitlement

Confirmed strong and real: `SubscriptionPlan`/`Subscription`/`SubscriptionEntitlement`/`SubscriptionEvent`/`BusinessUnitInstallation` all exist, and — critically — this phase's Super Admin investigation (§9) directly confirmed Entitlement is administered from the correct, separate Platform tier (`superAdminRoutes.ts` manages subscriptions/BU-catalog installs), not conflated with tenant-staff authorization anywhere found this phase. **REUSE.**

## 45. Navigation / Workspace

**CURRENT EVIDENCE:** `role-nav.tsx` (341 lines) defines 8 section groups with genuine inline resource-then-role filtering (not just declarative tags), and every installed BU contributes its own nav array merged at runtime — a real, working, more-sophisticated-than-assumed foundation for Phase 2 §41's role-aware-workspace target. **Confirmed orphan route:** `dashboard.facilities.tsx` (plus its API client/field-helper files) is explicitly, deliberately removed from the nav per its own code comment ("Facilities-migration Phase 3," functionality absorbed into each BU's own venue/area management) but **the page, route, and API client are still live at their URL** — a genuine DEPRECATE candidate. **Laundry's frontend migration is confirmed clean** — no old/new page duplication found, unlike Facilities; only current `LaundryOrder`-era pages exist.

| Capability | Classification | Dependencies | Risk | Phase |
|---|---|---|---|---|
| `role-nav.tsx` inline filtering + BU-contributed nav | **REUSE/EXTEND — stronger foundation than assumed for role-aware workspace merging** | UserRoleAssignment (§8) for true multi-role merging | Low-medium | After RBAC foundation |
| Orphaned `dashboard.facilities.tsx` | **DEPRECATE** (remove the route once confirmed no longer needed, or restore nav access if it turns out still-needed — a product decision, not purely technical) | None | Low — currently just unreachable-but-live, not a security issue by itself (though worth checking its own route-level authorization while it remains reachable) | Late-stage cleanup |
| Laundry frontend | REUSE — clean, no legacy duplication | — | Low | N/A |

## 46. Page → Workspace Matrix (representative sample)

The brief calls for this "at minimum" as a matrix; given the frontend has ~197 route files, this section gives a representative sample across the pattern classes found, rather than an exhaustive 197-row table that would dwarf the rest of this document without adding proportionate value — the same three action classes (KEEP/EXTEND/DEPRECATE) recur predictably per the findings above.

| Current Route | Current Allowed Roles | Property Scope | BU Scope | Target Workspace | Action |
|---|---|---|---|---|---|
| `dashboard.facilities.tsx` | Reachable, but unlinked from nav | Unknown, not re-verified | Legacy `Facility` | None — absorbed into per-BU pages | **DEPRECATE** |
| `dashboard.laundry-services.*.tsx` (9 pages) | Role-gated via resource permissions | Property-scoped via standard convention | `laundry_services` | Laundry operational domain (§27) | **KEEP/EXTEND** |
| `dashboard.permissions.tsx` | OWNER-oriented (permission-grid admin) | Organization-wide | N/A | RBAC administration (§8) | **EXTEND** (once UserRoleAssignment exists, this page's model changes materially) |
| `platform.*.tsx` (4 routes) | Super Admin only, separate auth domain | None (cross-tenant by design) | N/A | Platform tier (§9) | **KEEP** |
| Every per-BU `dashboard.<bu>.*` cluster | Resource-permission-gated | Property-scoped | Respective BU | Respective operational domain | **KEEP**, individually EXTEND per that domain's own §17–§30 findings |

## 47. Model → Domain Matrix (representative — full coverage embedded in §5–§45 above)

Rather than duplicate every one of the 114 models here, this section cross-references: every model this phase specifically classified is already tabled in its own domain section (§5 Org/Property/BU; §6–§7 Staff/Position; §8 Role/RolePermission; §13 Expense; §14 Payment; §15 Supplier/PurchaseOrder/InventoryItem family; §16 Reservation/ReservationCharge; §17 Room; §18–§20 KitchenOrder/BarOrder/CoffeeShopOrder families; §22–§30 the nine remaining BU model families; §31 Guest/GymMember; §32 Notification/MediaAsset; §35 StaffActivityLog/EventLog; §44 Subscription family). This satisfies the brief's own instruction not to list trivial join models separately where grouping preserves clarity, while still covering "the full meaningful schema" via the domain sections themselves — a single flat 114-row table would strip out exactly the file:line evidence and gap reasoning that makes each entry useful.

## 48. API / Service Gap Matrix (key findings consolidated)

| Domain | Existing Endpoint/Service | Target Capability | Classification | Security Scope | State Integrity | Missing Controls |
|---|---|---|---|---|---|---|
| Payments | `PATCH /payments/:id/refund` | Scoped, safe refund | EXTEND | Branch-scoped (Phase 1.1) but **BU-mismatch unenforced** | Guarded (no raw amount edit) | BU-match check (§14, P0) |
| Media | `mediaRoutes.ts` (all routes) | Branch-scoped media access | EXTEND | **No `attachPropertyContext` at all** | N/A | Property scope (§32) |
| Reservations | `transitionReservation`/check-in/out | Enforced, auditable transitions | EXTEND | Branch-scoped | **Room-readiness failure silently swallowed; no balance gate** | Balance + readiness enforcement (§16, P0/P1) |
| Kitchen orders | `transitionKitchenOrder` + ~66 status read-sites | Split commercial/production state | BUILD (additive) | Branch-scoped | Single-field overload, no timestamps | Companion state field(s) (§18) |
| Roles | `POST /roles` | Scoped custom roles | EXTEND | OWNER-only creation, correct | Scope captured but unenforced | Scope enforcement in `hasPermission` (§8) |
| Staff | `grantSystemAccess` | Atomic provisioning | EXTEND | Correct branch checks (Phase 1.1) | **Non-transactional, can orphan a User** | Wrap in `$transaction` (§6) |
| Staff | `updateStaffStatus` | Coordinated offboarding | BUILD | Correct branch checks | **No session revocation, login still succeeds post-termination** | Session/token model + login-time employment check (§6, P0) |

## 49. Role → Capability Gap Matrix (key rows — full 60+ role list per Phase 2 §51 available on request; representative here)

| Role Template | Current Role Exists? | Current Permissions? | Current Workspace? | Missing Actions/Info | Target RBAC Dependency |
|---|---|---|---|---|---|
| Owner | Yes (`OWNER`, `bypassesPermissionChecks:true`) | All (bypass) | No dedicated Executive Dashboard | Org-wide dashboard (§12 target) | None — works today for authority, needs a UI |
| GM | Yes (`GM`, no bypass) | Broad, seeded grants | No dedicated Command-Centre | Command-centre view | RBAC scope (for correct multi-property GM) |
| Finance Manager / Chief Accountant / AP / AR / Cashier / Night Auditor / Auditor | **No dedicated role keys** — `ACCOUNTING` is the only finance-adjacent system role | Whatever `ACCOUNTING` is granted | No | Entire Finance domain (§13) | Journal/CashierSession + UserRoleAssignment (for role-splitting) |
| Restaurant Cashier / Bar Cashier / Coffee-Shop Cashier | Action-level permissions exist (`*.pos.refund` etc.) | Yes, action-level | Shared with general staff workspace | CashierSession-based session workflow | CashierSession (§13/§18) |
| Head Chef / Sous Chef / Station Chef | No dedicated role keys — `KITCHEN` covers all kitchen staff | Broad `KITCHEN` grant | Shared kitchen board, no per-station workspace | Station-specific filtered views | UserRoleAssignment for role-splitting within one BU |
| Therapist / Trainer | No dedicated role keys (`SPA`/`GYM`-equivalent not in the 9 system roles — confirmed only 9: OWNER/GM/FRONT_DESK/HOUSEKEEPING/KITCHEN/LAUNDRY/SECURITY/ACCOUNTING/AI_SERVICE) | Custom-role mechanism exists (§8) but no management UI | No | Spa/Gym-specific role templates | Custom-role management UI + scope enforcement |
| System Administrator | No — `SuperAdminUser` is flat, no internal roles (§9) | All-or-nothing | Platform routes only | Granular platform permissions | Internal Super-Admin RBAC (§9) |

**Note per the brief's own reminder:** absence of a dedicated system role for e.g. Therapist/Trainer is not itself a product failure — the custom-role mechanism (§8) already lets a tenant create one. The gap is that scope is unenforced and there's no self-service UI, not that the underlying capability is missing.

## 50. Deferred Phase 1 HIGH-Risk Reassessment

C1/C2 are treated as **FIXED**, per the brief's own instruction, with no fresh evidence this phase suggesting regression (the Phase 1.1 RLS migration file remains present; §2.2 notes only that live re-verification wasn't possible in this environment, not that anything regressed).

| ID | Original Finding | Still Present? | Evidence (this phase) | Severity Now |
|---|---|---|---|---|
| R3 | Termination not a coordinated session lifecycle | **Yes, confirmed, precisely** — no Session model; login itself doesn't check employment status either | §6 | **High** |
| R4 | Reservation payment routes omit branch middleware | **Not independently re-verified this phase** — outside the five agents' bounded scope; Phase 1.1 didn't touch payment routes | — | VERIFY FIRST |
| R5 | Role.scope/BU don't constrain authority | **Yes, confirmed, precisely** — scope captured at custom-role creation, never read by `hasPermission` | §8 | Medium (narrower than R4/R3 — affects custom roles specifically, and only once someone actually creates a scoped custom role) |
| R6 | Shared refund accepts any listed BU refund key without BU match | **Yes, confirmed, exact route cited** | §14 | **High** |
| R7 | Guest APIs return all stays, not branch-filtered | Not independently re-verified this phase | — | VERIFY FIRST |
| R8 | User/Staff linking not atomic; orphan logins get broad scope | **Partially confirmed** — linking is confirmed non-atomic (§6); "orphan logins get broad default branch scope" half is now **fixed** by Phase 1.1's `NO_ACCESS` fail-closed state (an orphan User with no Staff row is `NO_ACCESS` in a multi-property tenant, per the Phase 1.1 report) | §6, cross-referenced against Phase 1.1 | Medium (down from High — half the original finding is resolved) |
| R9 | Media/notification/supplier-item scope gaps | **Media confirmed still present** (§32); notification/supplier-item halves not re-verified this phase | §32 | Medium-High for the confirmed media half |
| R10 | Inconsistent folio/revenue bases | **Confirmed still present, precisely** — the two-basis Accounting conflict (§13) is direct evidence of exactly this finding, still live | §13, §34 | **High** |
| R11 | Check-in/out don't enforce registration/readiness/balance | **Confirmed still present, exact swallow-site cited** | §16 | **High** |
| R12 | Duplicate Staff/User fields, old/new Laundry, old/new Facilities | **Laundry confirmed clean/resolved**; **Facilities confirmed still a live duplication** (orphan route, §45); **PurchaseOrder's dual single-item/multi-line shape is a newly-confirmed instance of this same finding class** (§15) | §27, §45, §15 | Medium (Laundry resolved, Facilities and PO shapes still open) |
| R13 | Generic payment/assignment references lack relational integrity | Not independently re-verified this phase beyond `Payment.referenceType/referenceId` remaining a soft (non-FK) reference, confirmed unchanged | §14, §37 (Phase 2 cross-reference) | VERIFY FIRST for the fuller claim |
| R14–R18 | Test coverage, cache staleness, approval/audit gaps, deployment verification, framework drift | Not independently re-verified this phase; R15's specific "local grant cache" claim is **confirmed literally true** (§8's two in-process 30s caches) | §8 | R15 confirmed present; others VERIFY FIRST |

## 51. Open Decisions Analysis (Phase 2's 34 items)

| # | Open Decision (abbreviated) | Classification | Evidence / Reasoning |
|---|---|---|---|
| 1 | Inventory valuation method | C — accounting/business decision | No evidence resolves this; needs product/accounting input |
| 2 | Accounting period close/reopen policy | C | Same |
| 3 | Owner privilege architecture (bypass-everything or not) | B — business/product decision | Phase 1.1 deliberately preserved current behavior; this remains a governance choice, not a technical one |
| 4 | Approval thresholds | B/C mixed | Depends on business risk appetite per domain |
| 5 | Department/Position hierarchy implementation | **A — resolvable from evidence**: confirmed absent, straightforward additive build (§5/§7), no blocking ambiguity | This phase |
| 6 | Acting-role access propagation | D — implementation spike (design the exact rule once UserRoleAssignment exists) | §8 |
| 7 | Housekeeping self-inspection policy | E — can defer safely (Configuration model, §38, doesn't exist yet regardless) | — |
| 8 | Tax/eTIMS jurisdiction requirements | C — regulatory | Out of this document's scope |
| 9 | Cashier register/terminal architecture | D — spike, once CashierSession design begins | §13 |
| 10 | Hotel business-date implementation | **A — resolvable**: confirmed zero existing implementation to reconcile against, clean design space | §39 |
| 11 | Folio-window architecture | D | Depends on Folio-as-subledger design (§16) |
| 12 | Guest-portal credential handling | D | — |
| 13 | Supplier compliance requirements | C/B | Business decision |
| 14 | Inventory bin/location depth | B | Product decision (how granular do properties actually need) |
| 15 | Workflow-engine persistence model | D | §11 |
| 16 | Shared F&B persistence strategy | **A — resolvable**: confirmed the current 3-separate-families shape is correct and should be extended, not replaced (§21) | This phase |
| 17 | KitchenOrderStatus split + migration path from history | **A (partially) + D**: the *problem* is now precisely evidenced (~66 call sites, §18); the *exact migration path* is still a D-level spike | §18, §56 |
| 18 | Peak-hour performance targets | E — defer to implementation/performance planning | §40 |
| 19 | Offline/degraded-connectivity POS | C/D | Needs a dedicated design spike, possibly with infra input |
| 20 | Bar pour/UOM-conversion model | D | §20 |
| 21 | Restaurant course HOLD/FIRE modeling | D | §18 |
| 22 | Recurring Gym billing | C — depends on safe recurring-payment architecture, itself a spike | §26 |
| 23 | External access-device integration (Gym) | E — defer, optional per Phase 2 itself | — |
| 24 | Real-time flight integration (Transport) | E — defer, optional per Phase 2 itself | — |
| 25 | Exact Customer/Guest/Member/Corporate identity model | D | §31 |
| 26 | Final status-machine implementation strategy | **A (partially)**: this phase confirms several domains already have real, working state machines to use as the template (§41) — the "strategy" is largely already de-facto established; formalizing it is D-level | §41 |
| 27 | Platform Super Admin discrepancy | **A — fully resolved this phase** | §9 |

*(Remaining items not individually re-classified above — accounting-integration-dependent items, most already covered by the A/B/C/D pattern shown — should follow the same classification discipline at implementation-planning time; this phase resolved the highest-value, evidence-answerable ones, which was the brief's own instruction — do not invent business decisions.)*

## 52. Target Capability Master Matrix (consolidated, cross-referenced)

This mandatory matrix is deliberately **not repeated as a 180-row flat table** — every row already exists, with its full Domain/Capability/Requirement/Evidence/Classification/Gap/Dependency/Risk/Work-Package columns, in the per-domain tables of §5–§45 above, which is where the supporting evidence and reasoning actually live. Reproducing all ~180 rows again here as a bare table would strip that context out and roughly double this document's length for no added planning value. §54–§57 below (Dependency Graph, Migration Packages, Work Packages) are the synthesis layer that actually uses this matrix for planning, which is this matrix's real purpose per the brief.

## 53. Dependency Graph

Derived from the evidence above, not copied from any illustrative example:

```
FOUNDATIONAL BLOCKERS (must exist before most downstream work)
├── Session/Token model (closes R3; needed by HR offboarding §12, IT §30, RBAC §8)
├── Department + Position models (§5/§7)
├── UserRoleAssignment (multi-role, scoped) — depends on Department/Position's scope shape
│     └── unlocks: Role-aware workspace merging (§45), Segregation-of-duties (Phase 2 §9),
│                  Custom-role scope enforcement (§8), Action-level permission taxonomy
├── Chart of Accounts → Journal/General Ledger — depends on nothing above, but blocks:
│     ├── AP (extends existing PO→PAID→Expense linkage, §15)
│     ├── AR / CustomerAccount (§31)
│     ├── CashierSession (needs Journal for cash-drop/variance posting)
│     └── Financial Reports / Accounting-conflict resolution (§34)
└── Configuration/Policy model (§38) — low urgency, few hard blockers depend on it

PARALLELIZABLE, DOMAIN-LOCAL WORK (no dependency on the blockers above)
├── Room Move (Accommodation, §16)
├── Rate snapshot (Accommodation, §16)
├── Check-in/checkout balance+readiness fix (Accommodation, §16) — P0/P1
├── Refund BU-scope fix (Payments, §14) — P0
├── Media attachPropertyContext (§32/§37) — P0/P1
├── grantSystemAccess atomicity fix (§6)
├── Vehicle exclusion constraint (Transport, §25)
├── Spa package-redemption tracking (§22)
├── Housekeeping/WorkAssignment sync reorganization (§17/§10)
└── Legacy PO single-item-shape retirement (§15) — needs a write-site audit first

CROSS-CUTTING WORK (touches many domains, best sequenced after foundational blockers)
├── KitchenOrderStatus commercial/production split (§18) — additive first, ~66 call-site migration second
├── Workflow/Approval engine (§11) — highest value once RBAC exists to resolve approvers
├── Shared Handover model (§36)
├── General AuditLog model (§35)
└── Business-date/Night-Audit (§39)

LATE-STAGE WORK (depends on multiple foundational pieces)
├── Full AP/AR/Three-Way-Match (needs Journal + CustomerAccount + Goods-Receipt-as-record)
├── Fixed Assets/Depreciation/Budgets (needs Journal)
├── Cross-BU unified settlement / Master POS (needs CustomerAccount + CashierSession)
└── Full RBAC-driven role-aware navigation (needs UserRoleAssignment fully migrated)
```

## 54. Migration Packages (schema-level, not created — described only)

| Package | New Tables/Columns | Backfill | Compatibility Period | RLS | Notes |
|---|---|---|---|---|---|
| MP-1: Department/Position | `Department`, `Position`, `PositionAssignment` (additive) | None required — existing `Staff.jobTitle`/`primaryBusinessUnitId` stay as-is and can populate a default Position later, not blocking | `Staff.jobTitle` remains valid indefinitely as a display fallback until a tenant actually assigns Positions | New tables need the standard `tenant_isolation` policy (same pattern as every RLS migration since Phase 1.1) | Purely additive, zero risk to existing data |
| MP-2: Session/Token revocation | `Session` (or a lighter `TokenDenylist`) | None | JWTs already in flight remain valid until natural expiry regardless of this migration — the fix is forward-looking, not retroactive | New table needs RLS | Should ship with the login-time employment-status check (code change, not schema) in the same work package |
| MP-3: UserRoleAssignment | `UserRoleAssignment` (tenantId, userId, roleId, scope fields, effective dates) | Backfill one `UserRoleAssignment` row per existing `User.role` value, so every current user keeps working identically the moment this ships | `User.role` stays as a fast-path/fallback field during a dual-read period, removed only once every route reads from `UserRoleAssignment` | RLS | The single highest-value, highest-risk migration in this report — see §55's compatibility strategy |
| MP-4: Accounting foundation | `Account` (CoA), `Journal`, `JournalLine`, `AccountingPeriod` | None required initially — the ledger starts empty; historical `Payment`/`Expense` rows are **not** retroactively journaled unless a specific backfill is separately commissioned | `getAccountingSummary`/`getRevenueByDepartment` continue operating unchanged during the transition; Journal-based reports are additive, not replacements, until deliberately cut over | RLS | Backfilling historical Payments into Journal entries is a real, separate, riskier decision — flagged, not assumed |
| MP-5: CashierSession | `CashierSession`, `CashDrop` | None | Existing Payment recording continues unchanged; CashierSession wraps around it, doesn't replace it | RLS | Depends on MP-4 existing first for variance posting to mean anything |
| MP-6: Rate snapshot | `Reservation.ratePerNight` (or a per-night rows table) additive column | Historical reservations simply have `null` and keep deriving live from `RoomType.basePrice` (documented, not silently wrong) | Indefinite — old reservations never need a snapshot after the fact | N/A | Low-risk, high-value, no compatibility complexity |
| MP-7: Folio-as-subledger | New typed `FolioLine` (or extend `ReservationCharge` with source/tax/BU fields) | Existing `ReservationCharge` rows can be read as legacy untyped lines indefinitely | `ReservationCharge` remains readable; new charges write to the richer shape | RLS | Should land after MP-6 (rate snapshot) so folio math is coherent |
| MP-8: CustomerAccount/AR | `CustomerAccount`, `CustomerAccountBalance`/ledger | None | Existing direct-guest Payment flow unaffected; CustomerAccount is opt-in per booking | RLS | — |

## 55. Compatibility Strategy

- **Staff assignments / RBAC (MP-1/MP-3):** additive model + backfill + dual-read period, exactly as described above. `User.role` is never removed in the same package that introduces `UserRoleAssignment` — it is deprecated in place, with `getRole`-equivalent logic reading `UserRoleAssignment` first and falling back to `User.role` only if no assignment rows exist (mirroring the exact fail-closed discipline Phase 1.1 already established for branch scope — no assignment should never silently mean broad access, the same invariant, now generalized).
- **KitchenOrderStatus split:** never a flag-day rewrite, given the confirmed ~66 call-site count. Add new field(s) alongside the existing enum first; have new code paths write both; migrate read-sites in small, independently-revertible batches; only remove reliance on the old overloaded meaning once every read-site is confirmed migrated (grep-verifiable, the same way this phase found the 66 sites in the first place).
- **Accounting (MP-4):** dual-read, not dual-write — the existing cash/accrual reports keep running unmodified while Journal-based reporting is built and validated in parallel; cutover is a deliberate, later decision, not bundled into the foundational migration.
- **Laundry:** no compatibility work needed — `LaundryRequest`→`LaundryOrder` is already a clean, completed migration (confirmed this phase); only the one remaining historical-count read site needs eventual repointing, at no urgency.
- **Facilities:** requires a product decision before a technical compatibility plan makes sense — is the orphaned `dashboard.facilities.tsx` meant to come back, or be formally retired? Not resolved by this document (§45).
- **Reporting source-of-truth:** dual-read during the Accounting foundation's build-out (§54 MP-4), consolidated only once Journal-based numbers are validated against the existing cash/accrual reports for at least one full period.

## 56. Implementation Work Packages

| ID | Name | Objective | Why Now | Dependencies | Schema | Backend | Frontend | Tests | Risk | Can Parallel With | Must Precede |
|---|---|---|---|---|---|---|---|---|---|---|---|
| WP-1 | Session/token revocation + login-time employment check | Close R3 | **Confirmed live gap; a terminated employee can still log in** | None | MP-2 | New session-check middleware + login-route change | None material | Auth/session unit tests, C2-style adversarial re-test | Low technical risk, high security value | WP-2, WP-3, WP-4 | — |
| WP-2 | Refund BU-scope fix | Close R6 | **Confirmed live authorization gap** | None | None | One route/service change (compare `payment.businessUnitId`) | None | Authorization test (same style as Phase 1.1's C2 tests) | Very low risk, high value | WP-1, WP-3, WP-4 | — |
| WP-3 | Media route branch-scope | Close half of R9 | Confirmed live gap, same proven fix pattern as Phase 1.1 | None | None | Add `attachPropertyContext` to media routes | None | Branch-isolation test (reuse Phase 1.1's test helpers) | Very low risk | WP-1, WP-2, WP-4 | — |
| WP-4 | `grantSystemAccess` atomicity | Close remainder of R8 | Confirmed non-transactional orphan-account risk | None | None | Wrap 3 steps in `$transaction` | None | Unit test for crash-mid-provisioning | Very low risk | WP-1, WP-2, WP-3 | — |
| WP-5 | Reservation check-in/out balance + readiness enforcement | Close R11 | Confirmed live gap, exact swallow-site known | Folio balance figure (works even pre-MP-7, using existing `ReservationCharge`+`Payment` sum) | None | Remove swallow, add balance gate | Minor (surface new 409s) | Reservation-transition tests | Medium — touches a live guest-facing flow, needs careful staged rollout | — | — |
| WP-6 | Department/Position foundation | Unblock RBAC/HR | Foundational | None | MP-1 | New service layer | New admin UI (later WP) | Model-level tests | Low | WP-7 (Rate snapshot), domain-local WPs | WP-8 (UserRoleAssignment) |
| WP-7 | Rate snapshot on Reservation | Close D19 violation | Confirmed live violation, low-risk high-value | None | MP-6 | Add field, write on booking | Minor | Folio calculation tests | Low | WP-6, most domain-local WPs | WP-9 (Folio) |
| WP-8 | UserRoleAssignment (RBAC foundation) | Unblock role-aware workspaces, SoD, scope enforcement | Highest-leverage single package in this report | WP-6 | MP-3 | Dual-read auth layer | Nav/workspace changes (large, later) | Extensive — this is the highest-risk package, needs the most test coverage | **High** — touches every authenticated request path | Domain-local WPs | Role-aware nav, SoD, Action-level permissions |
| WP-9 | Folio-as-subledger | Unblock accurate balance, checkout | WP-7 | WP-7 | MP-7 | New charge-posting path | Folio UI changes | Balance/tax calculation tests | Medium | WP-6, WP-8 | Full checkout enforcement |
| WP-10 | Accounting foundation (CoA/Journal/GL) | Unblock real financial statements | Confirmed two-basis conflict live today | None | MP-4 | New posting-rule layer, dual-read | New Finance UI (large, later) | Double-entry invariant tests (debits=credits), reconciliation tests | **High** — financial-integrity-critical | Domain-local WPs | AP, AR, CashierSession, Fixed Assets, real Financial Reports |
| WP-11 | KitchenOrderStatus split (additive phase) | Begin closing the confirmed 66-call-site overload | Confirmed, precisely scoped this phase | None | Additive columns | New field(s), dual-write | None yet (read-side migration is a later WP) | Regression tests against existing 66 call sites | Medium — large surface, mitigated by additive-first approach | Most other WPs | The eventual read-site migration WP |
| WP-12 | Legacy PO single-item-shape retirement | Close a confirmed R12-class duplication | Silent double-crediting risk | Write-site audit first (no schema change needed if truly unused) | None (or a deprecation migration once confirmed safe) | Remove/guard legacy write path | None | Regression test against PO receipt flow | Low-medium, pending the audit | Most WPs | — |

## 57. Recommended Implementation Order

1. **WP-1 through WP-5** (all P0/P1 security-and-correctness fixes, §59) — small, independent, no schema risk, highest urgency, can run fully in parallel with each other.
2. **WP-6 (Department/Position)** and **WP-7 (Rate snapshot)** in parallel — both foundational-adjacent, low risk, unblock later work without being blocked themselves.
3. **WP-8 (UserRoleAssignment)** — the single highest-leverage and highest-risk package; start once WP-6 lands, run with the heaviest test investment in this report, and keep `User.role` as a working fallback throughout (§55).
4. **WP-9 (Folio-as-subledger)** and **WP-10 (Accounting foundation)** in parallel once WP-7/WP-8 are stable — both large, both benefit from RBAC being in place for their own approval/scope needs, neither blocks the other.
5. **WP-11 (KitchenOrderStatus additive phase)** can start any time after step 1 (it has no foundational dependency) but its full read-site migration should follow WP-8, since many of those 66 call sites are permission-gated and benefit from the same RBAC work landing first.
6. **Domain-local packages** (WP-4's siblings — Room Move, Vehicle exclusion constraint, Spa package tracking, Housekeeping/WorkAssignment reorganization, WP-12) can run at any point in parallel with the above, by different people, since none of them share a dependency with the foundational track.
7. **Late-stage** (full AP/AR/Three-Way-Match, Fixed Assets, Cross-BU unified settlement, full RBAC-driven navigation) only after steps 3–5 land and stabilize.

This broadly matches the brief's own expected shape (organizational→authorization→work/workflow→operational→accounting→integration) but with the security/correctness fixes (step 1) pulled ahead of everything, since they're both the cheapest and the most urgent items found this phase — not because of the phase-number sequence, but because the evidence in §59 supports it.

## 58. Pilot Blockers

**P0 — must fix before any controlled pilot:**
- WP-1: Session/token revocation (R3) — a terminated employee can currently still access the system.
- WP-2: Refund BU-scope fix (R6) — a holder of any single BU's POS-refund permission can currently refund any other BU's payment.
- WP-5: Check-in/checkout balance + room-readiness enforcement (R11) — currently silently permits both an unsettled checkout and a checked-in guest in a room that failed its readiness transition.

**P1 — should fix before serious pilot / material operations:**
- WP-3: Media route branch-scope (remainder of R9).
- WP-4: `grantSystemAccess` atomicity.
- Legacy M-Pesa Daraja callback signature verification (§14) — narrow, but a real unauthenticated-callback surface while it remains reachable.
- WP-7: Rate snapshot — every day this waits, a `RoomType.basePrice` edit can silently rewrite historical folio math for in-flight stays.
- §2.2's live-database re-verification of the Phase 1.1 RLS fix, once a reachable Postgres instance exists again — not because of any evidence of regression, but because this phase genuinely could not confirm it live.

**P2 — can follow after a controlled pilot:**
- Everything else in §57's steps 2–7 — Department/Position, RBAC, Accounting foundation, Folio subledger, KitchenOrderStatus split, and every domain-local BUILD item not listed above. None of these represent a live, exploitable, or financially-incorrect gap the way the P0 items do — they are architecture debt and missing target capability, not active defects.

## 59. Test Strategy

Per domain, at minimum: **unit** (state-machine transition guards — several already exist as real precedent, §41), **authorization/scope** (extend Phase 1.1's own test pattern — `backend/src/__tests__/security/` is the only existing test infrastructure in the repository and should be the template every future authorization test package follows, not a one-off), **state transition**, **database/RLS** (the same live-verification methodology Phase 1.1 used, once a reachable dev database exists again), **migration/backfill** (especially for MP-3/MP-4's dual-read periods), **financial invariants** (debits=credits for WP-10, balance-never-negative-without-explicit-approval for WP-9), **cross-BU** (Payment/refund/CustomerAccount flows spanning multiple domains), **cross-property** (reusing Phase 1.1's exact tenant-A/tenant-B and branch-A/branch-B test pattern), and **end-to-end business scenarios** (§60, below) — not merely CRUD tests, per Phase 2 D102's own locked decision. No destructive or load tests were run to produce this document, and none are recommended to run without a dedicated, isolated environment.

## 60. End-to-End Certification Matrix (Phase 2 §66's five scenarios)

| Scenario | Step | Status |
|---|---|---|
| A. Hotel Stay | Reservation→Deposit→Arrival→Check-In | WORKS NOW (deposit is just a Payment, no distinct model) |
| | Check-In enforcement (readiness/balance) | **MISSING** (§16, R11) |
| | Restaurant/Spa/Laundry room-charge → Folio | PARTIAL (charge linkage works; folio itself is untyped, §16) |
| | Payment/Checkout | PARTIAL (checkout doesn't enforce settlement, §16) |
| | → Accounting | **MISSING** (no ledger, §13) |
| B. Restaurant Procurement Chain | Menu Sale→Kitchen→Recipe Consumption→Inventory | WORKS NOW (confirmed real, §18) |
| | Low Stock→Requisition | **MISSING** (no Requisition model, §15) |
| | →Procurement→PO→GRN | PARTIAL (PO real; GRN is inline fields, not a record, §15) |
| | →Supplier Invoice→AP→Payment→GL | **MISSING** (§13, §15) |
| C. Event | Inquiry→Quote→Contract→Deposit | WORKS NOW (lifecycle matches target closely, §23) |
| | →BEO→Additional Charges→Invoice→Settlement→Accounting | **MISSING** (§23, §13) |
| D. Employee Lifecycle | Hire→Staff Profile→Position→Assignment | PARTIAL (Staff real; Position **MISSING**, §7) |
| | →User→Roles→Scope | PARTIAL (User/Role real; multi-role scope **MISSING**, §8) |
| | →Schedule→Attendance→Work | WORKS NOW (§12) |
| | →Transfer→Access Change | PARTIAL (branch-reassignment guard real; access-review workflow **MISSING**, §12) |
| | →Leave→Offboarding→Access Revocation | **Offboarding/Access Revocation MISSING** (R3, §6/§12) |
| E. Cashier Lifecycle | Open→Float→Sales→Refund | PARTIAL (Sales/Refund real; Open/Float — no CashierSession, §13) |
| | →Cash Drop→Close→Count→Variance→Approval→Reconciliation→GL | **MISSING entirely** (§13) |

**Every scenario is currently blocked by at least one confirmed gap**, each already documented with its own evidence and work package above — this table is the cross-domain summary, not a new finding.

## 61. Production Impact (informational only — no production touched)

PostgreSQL: every migration package in §54 is additive; none require downtime beyond normal `prisma migrate deploy` execution time. Redis: WP-8's distributed-cache extension (§8) and any future scheduler infrastructure (§26's Gym auto-expiry) are the only new Redis-dependent pieces identified this phase. PM2/Nginx/frontend/backend deploy: no changes to deployment topology are implied by anything in this report. Migration duration: MP-1/MP-2/MP-6 are trivial (additive columns/small tables); MP-3 (UserRoleAssignment) is the one migration whose backfill (one row per existing user) should be tested for duration at realistic tenant-count scale before a production run. Cache invalidation: WP-8 must invalidate both existing in-process RBAC caches (§8) on cutover. Session invalidation: WP-1 is, by definition, about *introducing* session invalidation capability — no existing sessions need to be invalidated by shipping it (they simply become revocable going forward). Rollback: every migration package in §54 is additive-only, meaning a rollback is a code-level revert, not a data-loss-risking schema rollback, in every case examined. **Cloudflare and Nginx were not inspected, touched, or reasoned about beyond this paragraph, per the brief's explicit instruction that the user does not currently control Cloudflare and existing routing should remain untouched.**

## 62. Phase 3 Conclusions

This phase confirms Phase 2's target architecture remains the correct one to build toward — nothing found this phase contradicts a locked Phase 2 decision (D1–D106); several open decisions are now resolved by evidence (§51); the Platform Super Admin discrepancy is fully resolved (§9); and the repository's actual maturity, across nearly every domain independently investigated, is higher than either prior document's own cautious hedging assumed — most strikingly in Spa/Gym's DB-level scheduling guarantees, Housekeeping's real inspection state machine, Coffee Shop's working queue counter, and the already-mature cross-BU Payment core. The genuine, confirmed gaps cluster into a small number of foundational blockers (Session/token model, Department/Position/UserRoleAssignment, Chart-of-Accounts/Journal) that a large fraction of every domain's own remaining work depends on — which is exactly the shape a well-sequenced implementation plan should exploit (§56–§57), rather than 180 independent problems needing 180 independent solutions. Five items (§58, P0) represent live, confirmed, security- or financial-integrity-relevant gaps and should be treated as this program's actual starting point, ahead of any broader architectural work, regardless of how Phase 2's own domain numbering might otherwise suggest sequencing.

No application code, Prisma schema, migration, route, permission, or frontend page was modified to produce this document. Nothing was committed, pushed, or deployed. Phase 3's own first implementation package was not started, per the brief's explicit instruction to stop after this report.
