# Hospitality Core — WP-8A1 Emergency Backend Authorization Hardening Report

**Scope:** implementation of the six WP-8A1 security fixes (A–F) from the brief, with no migration, no schema change, no `UserRoleAssignment`, no WP-8A2/WP-8B work, no Accommodation feature work and no Excel Import-B work. Paths are relative to the git root `web/`.

**Result:** all six fixes are implemented and verified by real-database adversarial tests through the production middleware chain. Two consecutive full backend runs are green (403 passed, 10 skipped, 0 failed). One local commit; nothing pushed or deployed. The open items in §13 are documented limits of the current data model; none of them leaves a §15 criterion unmet.

---

## 1. Git baseline and working-tree status

| Fact | Verified value |
|---|---|
| Branch | `epic-1-business-platform` |
| HEAD before WP-8A1 | `e9bba3c` ("docs: Excel import Milestone A report"), preceded by `3856637`, `28f9432`, `47ccf69`, `b0e7930`, `2188117`, `3830b89` |
| Migrations | 118 directories. Test DB: 118 committed, 118 applied, 0 pending (`npm run db:migrate:status -- --target test`) |
| Pre-existing untracked files (left untouched) | `HOSPITALITY_CORE_DEV_DATABASE_RECOVERY_INVESTIGATION.md`, `HOSPITALITY_CORE_EXCEL_IMPORT_ARCHITECTURE_AND_IMPLEMENTATION_PLAN.md`, `HOSPITALITY_CORE_EXCEL_IMPORT_IMPLEMENTATION_APPROVAL_SPEC.md`, `backend/.payment-health-check.ts`, `backend/.payment-webhook-check.ts` |
| Audit documents (input, untracked, not committed) | the four `HOSPITALITY_CORE_*` audit/register/roadmap documents |
| Modified tracked files at start | none |
| DB safety | `npm run db:identify`: dev `hospitality_core_dev` :5437 (development); test `hospitality_core_test` :5439 (disposable-test, separate cluster); shadow :5438. All tests ran against the test DB (global-setup banner: "development cluster … untouched"). No raw Prisma, psql, reset or diff command was run. |
| Baseline test run (before any edit) | 306 passed, 10 skipped (14 files passed, 1 skipped) — identical to the Milestone A report |

**Authorization infrastructure identified:**
- `requireAuth` (`auth/authMiddleware.ts`, WP-1 sessions).
- `attachPropertyContext` / `getUserBranchScope` / `assertPropertyContextMatch` (`shared/http/propertyContext.ts`).
- `requirePermission` / `requireAnyPermission` (`permissions/permissionMiddleware.ts`) over `hasPermission` (`permissions/permissionService.ts`, 30 s cache).
- `requireBusinessUnit` / `gateRouter` (`businessUnits/businessUnitMiddleware.ts`).
- `assertRefundAuthorized` (WP-2, `payments/paymentService.ts`).

---

## 2. Vulnerabilities confirmed (current code at `e9bba3c`)

| Audit ID | Confirmed? | Evidence in current code |
|---|---|---|
| PF-04 (R8 provisioning half) | **Yes** | `grantSystemAccess` rejected only bypass roles. `POST /staff/:id/grant-access` required only `staff`, so any `staff` holder could mint a GM or any custom-role login with a chosen email and password. |
| PF-09a | **Yes** | `GET /reservations`, `/reservations/search` and `/reservations/:id` had no `requirePermission`. Kitchen, Laundry, Security and Housekeeping could read guest phone, email, ID type and number, and payments. |
| PF-09b | **Yes** | All `/guests*` routes had no permission check, including `PATCH`. `POST /guests` also had no property context. |
| PF-10a (R4) | **Yes** | `/reservations/:id/pay/{cash,mpesa,card}` had no property context and no Accommodation gate (platform router, outside `gateRouter`), and no status or amount check. Payments were accepted on CANCELLED stays and in any amount. |
| PF-10b | **Yes** | `/reports/dashboard` and `/reports/ota-channels` read raw `req.query.propertyId`. Omitting it returned tenant-wide totals. |
| PF-10c | **Yes** | `POST /reservations/:id/deactivate-portal` (and `deactivateGuestPortal`) never compared the reservation's property to the caller's context. |
| PF-10d (R7) | **Yes** | `GET /guests/:id` returned every stay at every branch. |
| PF-11 | **Yes** | `assertRefundAuthorized` returned early on `payments`, which FRONT_DESK holds by default. That made `payments` a universal, every-BU refund authority. |
| PF-13 | **Yes** | `listNotifications` filtered only `channel: IN_APP`: tenant-wide, guest rows included. `markNotificationRead` updated any id. |

**Discrepancies between the audits and the code:**
- `notifyStaff` never set `propertyId`, although the `Notification.propertyId` column exists. The column was usable without a migration, so this is a narrower fix than the audit's "migration needed" note.
- No other user-creation or role-assignment path exists in a tenant. `POST /tenants` creates only a new tenant's Owner. `POST /roles` and `PUT /role-permissions` are Owner-only. No route updates `User.role`.
- No frontend page calls `PATCH /payments/:id/refund`. It is API-only today.
- Other REFUNDED writers exist: the BU void flows in `kitchenService`, `barOrderService`, `coffeeShopOrderService` and `spaAppointmentService`. They are gated by their own BU void/manage keys, confined to their own BU's orders, and were left unchanged.

---

## 3. Files, routes and services modified

**Backend — production code (16 files)**

| File | Change |
|---|---|
| `backend/src/modules/permissions/permissionCatalog.ts` | 5 new keys; `LEGACY_IMPLIED_RESOURCES` and `expandEffectiveResources`; new-tenant defaults |
| `backend/src/modules/permissions/permissionService.ts` | Effective (implied) grants in the cache; `lockTenantAuthorization` (tenant advisory lock); `getEffectiveResourcesUncached`; `setRoleResources` takes the lock |
| `backend/src/modules/staff/staffService.ts` | Grant ceiling in `grantSystemAccess` (required `GrantActor`); 4 new error classes |
| `backend/src/modules/staff/staffRoutes.ts` | Server-side actor resolution; 403/409 mapping |
| `backend/src/modules/reservations/reservationRoutes.ts` | View key on list, search and detail; new `GET /reservations/operational-summary`; property scope on `deactivate-portal` |
| `backend/src/modules/guestAuth/guestPortalActivationService.ts` | `deactivateGuestPortal` property match |
| `backend/src/modules/guests/guestRoutes.ts` | `guests.view` / `guests.manage`; stay history filtered to branch; `POST /guests` property context |
| `backend/src/modules/reporting/reportingRoutes.ts` | Dashboard and OTA reports use `attachPropertyContext` |
| `backend/src/modules/payments/paymentService.ts` | Refund authorization split; `accommodation` in the BU refund map; `assertReservationPayable` (per-reservation lock, property, state, amount, overpayment); compare-and-swap refund write; `classifyReservationPaymentError` |
| `backend/src/modules/payments/paymentRoutes.ts` | Pay routes: property context, Accommodation gate, error mapping; refund requires an attributable staff actor |
| `backend/src/modules/guestPortal/guestPortalRoutes.ts` | Maps the new payment domain errors (no other change) |
| `backend/src/modules/public/publicRoutes.ts` | Maps the new payment domain errors (no other change) |
| `backend/src/modules/notifications/notificationService.ts` | Scoped staff feed and mark-read; `resolveEventPropertyId`; `notifyStaff` property tag |
| `backend/src/modules/notifications/notificationRoutes.ts` | Server-side notification scope |
| `backend/src/modules/notifications/notificationEventSubscriber.ts` | Tags staff notifications with the event's property |
| `backend/src/modules/automation/automationEventSubscriber.ts` | Same tagging for automation notifications |

**Backend — tests (4 files)**
- New: `backend/src/__tests__/security/wp8a1AuthorizationHardening.test.ts` (88 tests).
- Changed: `wp2RefundBuScope.test.ts`, `wp4AtomicSystemAccess.test.ts`, `wp6DepartmentPosition.test.ts` (see §11).

**Frontend — minimal compatibility (3 files)**

| File | Change | Why |
|---|---|---|
| `web/src/routes/dashboard.housekeeping.tsx` | Room urgency now reads `GET /reservations/operational-summary` instead of `GET /reservations` | HOUSEKEEPING correctly loses the full reservation list (PII); without this change its board's urgency ranking would break. |
| `web/src/lib/api/reservations.ts` | Adds `listReservationOperationalSummary` | — |
| `web/src/lib/api/permissions.ts` | Adds the 5 new keys and labels to the hand-copied catalog | So the Owner's permission grid can grant them. |

No other frontend route was converted; that is WP-8A2.

---

## 4. Before / after authorization behaviour

**Route-by-route table of checks now enforced.** "Ctx" is `attachPropertyContext` (fail-closed; a restricted user is forced to their own branch, and another branch requested via query, body or `x-property-id` gets 403). "Obj" is an object-level property match (404 hides existence).

| Route | Before | Now enforced (in order) |
|---|---|---|
| `POST /staff/:id/grant-access` | auth, Ctx, `staff`, Obj; any non-bypass role | auth → Ctx → `staff` → **tenant authz lock** → target role read from DB (bypass role never grantable) → **actor `User.role` re-read must equal session role** → **target effective grants ⊆ actor effective grants (uncached), unless the actor is a bypass role** → Obj → **restricted actor: target's effective branch = own branch** → **no self-grant** → not already linked → **not TERMINATED** → atomic create + link (WP-4) |
| `GET /reservations` | auth, Ctx, BU gate | auth → Ctx → BU gate → **`accommodation.reservations.view`** → branch-filtered |
| `GET /reservations/search` | auth, Ctx, BU gate | + **`accommodation.reservations.view`** |
| `GET /reservations/:id` | auth, Ctx, BU gate, Obj | + **`accommodation.reservations.view`** |
| `GET /reservations/operational-summary` (new) | — | auth → Ctx → BU gate → any of `accommodation.reservations.view`, `housekeeping`, `housekeeping_assign`, `maintenance_manage` → branch-filtered; returns only `id`, `propertyId`, `roomId`, `status`, `checkIn`, `checkOut` (no guest data) |
| `POST /reservations/:id/deactivate-portal` | auth, `reservations` (Ctx only via the gate wrapper) | auth → **Ctx (explicit)** → BU gate → `reservations` → **Obj in service (404)** |
| `GET /guests`, `GET /guests/search` | auth, Ctx | + **`guests.view`** |
| `GET /guests/:id` | auth, Ctx (guest must have a stay at the branch) | + **`guests.view`**; **stay history filtered to the context property** |
| `PATCH /guests/:id` | auth, Ctx | + **`guests.manage`** |
| `POST /guests` | auth only | auth → **Ctx** → **`guests.manage`** |
| `GET /reports/dashboard`, `GET /reports/ota-channels` | auth, `reports`, raw `?propertyId` | auth → **Ctx** → `reports` → `req.propertyContext.propertyId` only |
| `POST /reservations/:id/pay/cash`, `/pay/card`, `/pay/mpesa` | auth, `payments` | auth → **Ctx** → **Accommodation installed + entitled** → `payments` → in one transaction: **per-reservation advisory lock**, tenant-RLS load (404), **Obj (404)**, **state (CANCELLED/NO_SHOW → 409)**, **amount (400)**, **balance (nothing owed / overpayment → 409)** → then the gateway (card/M-Pesa only) |
| `/guest/reservations/:id/pay/*`, `/public/reservations/:id/pay/*` | ownership (guest) / public | Unchanged authentication and ownership checks, **plus the same state, amount and overpayment guards** (shared service) |
| `PATCH /payments/:id/refund` | auth, Ctx, Obj, WP-2 (`payments` = all BUs) | auth → Ctx → **attributable staff actor required (403)** → Obj (404) → COMPLETED → **`payments.refund` OR the payment's own BU refund key (now including `accommodation.payments.refund`) OR a bypass role**; `payments` alone is no longer enough → gateway → **compare-and-swap status write (409 on double refund)** |
| `GET /notifications` | auth; tenant-wide, guest rows included | auth → **Ctx** → `guestId IS NULL` → **property scope** → **type gating** |
| `PATCH /notifications/:id/read` | auth; any id | auth → **Ctx** → **the same filter as the read** (404 otherwise) |

---

## 5. New or changed permission keys

| Key | Meaning | Enforced at | Legacy implication (existing tenants) |
|---|---|---|---|
| `accommodation.reservations.view` | Read full reservation records (guest contact, ID, payments) | `GET /reservations`, `/search`, `/:id`; also unlocks the operational summary | implied by `reservations` **or** `payments` |
| `guests.view` | Read guest profiles and branch-scoped stay history | `GET /guests`, `/guests/search`, `/guests/:id` | implied by `reservations` **or** `payments` |
| `guests.manage` | Create and edit guest profiles | `POST /guests`, `PATCH /guests/:id` | implied by `reservations` only |
| `accommodation.payments.refund` | Execute refunds of Accommodation payments only | `assertRefundAuthorized` (BU map) | **none** — explicit grant only |
| `payments.refund` | Execute refunds for any BU (explicit cross-BU authority) | `assertRefundAuthorized` | implied only by `payments` **AND** `accounting` together |

**Changed meaning:** `payments` now means "receive or record payments and post incidental charges". It no longer authorizes refunds.

**Where the implication lives:** in one place, `LEGACY_IMPLIED_RESOURCES` / `expandEffectiveResources` in `permissionCatalog.ts`, applied inside `hasPermission`, so `/my-permissions`, every `requirePermission` and the grant ceiling all agree. It never chains, and an explicit grant always wins.

---

## 6. Default-role and existing-tenant compatibility effects

**Effective authority by default role.** The values are the same for new tenants (explicit keys) and existing tenants (via implication).

| Role | Reservation reads | Guest view | Guest edit | Collect payment | Refund |
|---|---|---|---|---|---|
| OWNER | ✔ (bypass) | ✔ | ✔ | ✔ | ✔ any BU |
| GM | ✔ | ✔ | ✔ | ✔ | ✔ any BU (`payments.refund`) |
| FRONT_DESK | ✔ | ✔ | ✔ | ✔ | **✘ (narrowed)** |
| ACCOUNTING | ✔ | ✔ | ✘ | ✔ | ✔ any BU (`payments.refund`) |
| HOUSEKEEPING | **✘ (narrowed)**; operational summary ✔ | **✘** | **✘** | ✘ | ✘ |
| KITCHEN | **✘** | **✘** | **✘** | ✘ | ✘ |
| LAUNDRY | **✘** | **✘** | **✘** | ✘ | ✘ |
| SECURITY | **✘** | **✘** | **✘** | ✘ | ✘ |

**Release-note list of narrowed access:**
- HOUSEKEEPING, KITCHEN, LAUNDRY and SECURITY lose reservation and guest reads, and guest edit and create (before, they had them by omission). The HOUSEKEEPING board was moved to the summary endpoint, so its workflow is preserved.
- FRONT_DESK loses refund execution.
- Branch-restricted GM and ACCOUNTING lose cross-branch dashboard and OTA figures, and tenant-wide-by-omission totals.
- Branch-restricted staff in a multi-branch tenant no longer see tenant-wide (unscoped) staff notifications, which includes every notification written before this change.
- No role gained authority it did not already have.

**Custom roles:**
- They are judged by exactly the same keys and implications.
- A custom role holding `payments` gains reservation and guest reads. This is not new exposure: `GET /payments` (Master POS), which `payments` already unlocks, returns the linked reservation's guest name and room.
- A custom role holding only `reports` does **not** gain reservation reads.
- BU staff whose custom role refunded non-Restaurant/Bar/Coffee-Shop BUs (Spa, Gym, Pool, Transport, Laundry, Conference, Facilities) using broad `payments` alone now need `payments.refund`, or `payments` + `accounting`.

**Owner permission grid:** it shows explicit rows only. An existing tenant's Front Desk effectively holds `guests.view` through `reservations`, but the box appears unticked. Documented for WP-8A2 (§16).

**Single- vs multi-property tenants:**
- Single-property tenants see no behavioural change beyond the role narrowing above. Unscoped notifications remain visible because "tenant-wide" and "this branch" coincide.
- Multi-property tenants: see the notification and per-branch-install notes (§10, §13).

---

## 7. Property and business-unit enforcement changes

- **Reports:** both routes use the fail-closed resolver. Omitting, emptying or malforming `propertyId` can no longer widen scope. "All properties" is only reachable by a bypass role.
- **Payments:** the property is resolved server-side and compared to the reservation's own `propertyId` inside the payment transaction. The Accommodation installation and entitlement gate (`requireBusinessUnit("accommodation")`) now runs on the staff pay routes, which previously skipped it.
- **Grant ceiling:**
  - A restricted grantor may only provision staff whose effective branch is their own. A null-branch staff row counts only in a single-property tenant.
  - The ceiling compares the whole effective grant set. That includes BU-namespaced keys, so a grantor cannot confer another BU's authority they lack.
  - `Role.scope` and `Role.businessUnitId` are still not enforced anywhere (PF-03; WP-8C).
- **Guest stay history:** filtered to the context property.
- **Portal deactivation:** object-level property match.
- **Notifications:**
  - Property-tagged at write time from data the event already carries (`propertyId`, `reservationId`, `paymentId`, `roomId`, `kitchenOrderId`), resolved under tenant RLS.
  - Read and update are filtered by the caller's context.
- **RLS:** unchanged. Every new query runs through `withTenant`. No `withTenant`, policy or role change.

---

## 8. Payment and refund behaviour

**Payment rules (reservation)**
- Status:
  - CONFIRMED, CHECKING_IN and CHECKED_IN may pay up to the outstanding folio balance; deposits are allowed.
  - CANCELLED and NO_SHOW → 409.
  - CHECKED_OUT is allowed only to settle a genuinely reopened balance, e.g. a BU charge delivered after checkout (XD-03). Anything beyond the balance → 409.
- Balance:
  - The canonical WP-5/WP-7 folio (`getReservationFolio`) is evaluated in the same transaction. Nothing owed → 409; amount > outstanding + 0.01 → 409 (controlled, no silent credit).
  - A per-reservation `pg_advisory_xact_lock` serializes concurrent payments. The test proves three parallel 1500 payments on a 2000 balance yield exactly one success.
- Amount: positive and at most two decimal places, otherwise 400. Validation happens before any lock or read.
- Gateway: M-Pesa and card rows are created only after the guards pass, in the same transaction. The gateway is called only after commit, so a rejected request never reaches Razzo Pay and writes nothing. Idempotency keys (`payment.id`), the webhook re-fetch, the HMAC webhook and the legacy callback check are unchanged.
- No real M-Pesa or card transaction was created in testing. Every gateway-rail test is a pre-gateway denial; success paths use CASH.

**Refund rules**
- Separation:
  - `payments` = receive.
  - Refund = `payments.refund` (cross-BU), the BU's own refund key (`restaurant.pos.refund`, `bar.pos.refund`, `coffeeShop.pos.refund`, `accommodation.payments.refund`), or a bypass role.
  - An unrecognized BU fails closed except for `payments.refund` and bypass roles.
- Property: unchanged WP-2 object-level check (404).
- Attribution: the refund route now requires the actor to resolve to a Staff record (403 otherwise), so `refundedByStaffId` is always set.
- Status and idempotency: COMPLETED only. The final write is now a compare-and-swap on `status = COMPLETED`, so a concurrent or second refund gets 409 instead of overwriting the first refund's actor.
- Amount: full refund only (unchanged; partial refunds are a WP-9/P1 item).

**Temporary operational policy (no approval engine is pretended):**
- Front Desk receives payments but cannot execute refunds.
- A refund is executed by the GM, Accountant, Owner or an explicitly granted manager role (`accommodation.payments.refund` for an Accommodation-only manager).
- Workaround until maker-checker exists (AC-04 / WF-09): Front Desk records the refund request outside the system (handover note or message) and an authorized manager executes it. The `refundedByStaffId` and `refundReason` fields record who executed it and why.

---

## 9. Guest PII protections

- Full reservation records (guest phone, email, `idType`/`idNumber`, payments) require `accommodation.reservations.view`.
- Housekeeping and Maintenance managers use the operational summary. It contains no name, contact, ID number or payment data, only room, dates and status, at their branch.
- Guest profiles require `guests.view`; edits and creation require `guests.manage`.
- Guest stay history is limited to the caller's authorized property. A shared tenant-wide guest identity no longer implies access to every stay.
- Guest credentials were already stripped by `toSafeGuest`, which stays on every response.
- Guest self-service (`/guest/*`) is unchanged: separate auth domain, ownership checks preserved. A guest token is rejected by staff endpoints (401, tested).
- **Not changed (needs decision D-A03):** ID-number masking for roles that do hold reservation view (e.g. Accountant), and a guest-export key.

---

## 10. Notification isolation changes

- The staff feed and mark-read always require `guestId IS NULL`, so staff never see or change a guest's private notification.
- Property scope:
  - A caller sees their context property's rows.
  - Unscoped rows are shown only to an unrestricted caller, or in a single-property tenant.
  - Rows written before WP-8A1 have `propertyId = null`, so branch-restricted staff in multi-branch tenants stop seeing them. This is deliberately fail-closed.
- Type gating:
  - `payment.completed` requires `payments`.
  - `reservation.created`, `reservation.cancelled` and `reservation.no_show` require `accommodation.reservations.view`.
  - `guest.enquiry` requires `guest_requests_queue`.
  - `room.ready`, `kitchen_order.ready`, `lostfound.item_found` and `automation.*` remain visible within scope.
- New staff and automation notifications carry the event's property (`resolveEventPropertyId`).
- The guest's own feed (`listMyNotifications`, by `guestId`) is unchanged and tested.
- **Migration-dependent follow-up (MIG-11):**
  - Read state is still one shared `readAt` per row, with no per-user read model.
  - There is no recipient targeting by user, role or position.
  - Public contact-form enquiries (`guest.enquiry`) have no property, so in multi-branch tenants only the Owner sees them in the bell. They still reach the tenant email and the guest-requests queue.

---

## 11. Security regression test matrix

**New suite:** `wp8a1AuthorizationHardening.test.ts`, 88 tests.
- Runs against real Postgres (the disposable-test DB), real RLS through `app_user`, and real Session rows.
- Requests go over HTTP through the production routers: the Accommodation router behind its real `gateRouter`, mounted in `server.ts` order.

**Actors and fixtures:**
- **Tenant A**, two branches with per-branch Accommodation:
  - System roles: Owner, GM (Branch A), Front Desk (Branch A and Branch B), Housekeeping, Kitchen, Laundry, Accountant.
  - Custom roles: restricted (`maintenance_report`), staff manager, Accommodation manager, Restaurant refunder.
  - Edge-case actors: a GM with no branch; stale-cache, drifting-session and race actors.
- **Tenant B**: Owner, Front Desk, and an Owner without a Staff record.
- **Tenant D**: Accommodation not installed.
- **Other**: an unauthenticated caller and a guest-portal token.

| Attack class / requirement | Covered by |
|---|---|
| Privilege escalation | FD → GM; staff manager → GM / FRONT_DESK / superset custom role; OWNER and AI_SERVICE never grantable (Owner included); casing/alias keys; self-grant; sock-puppet staff record; subset custom role allowed; GM equal-or-lower allowed; Owner legitimate path |
| Concurrency / cache | Advisory-lock race (an in-flight grid edit widens the target role → the grant is judged on committed data → denied); stale 30 s cache cannot satisfy the ceiling; session/role drift → 403; concurrent cash payments cannot jointly overpay; double refund → 409; WP-4 concurrent grants unchanged |
| Cross-tenant | Reservation and guest reads, payment, refund, notification mark-read, event property resolution |
| Cross-property | Reservations list/detail/search, summary, guest detail and history, guest edit, portal deactivation, reports (query, header, malformed, omitted, empty), payments (all three rails), refunds, notifications, grant-access |
| Cross-BU | Accommodation-only ↛ Restaurant/Spa; Restaurant-only ↛ Accommodation; FD `payments` ↛ any BU; BU not installed → 403 |
| Unauthorized guest PII | HK/Kitchen/Laundry/restricted custom role denied reservation and guest list/search/detail/edit/create; summary has exactly 6 non-PII fields; staff never see guest notifications |
| Unauthorized financial ops | Kitchen/HK/Laundry/custom payment denial; refund denials; reports without `reports` |
| Revoked session / tokens | Revoked session → 401; guest token as Bearer or as cookie → 401; unauthenticated → 401 on every route class |
| Invalid / stale references | Unknown reservation → 404; unknown property id → 404 (Owner) / 403 (restricted); unknown BU refund fails closed |
| Domain rules | CANCELLED/NO_SHOW → 409 (all rails); CHECKED_OUT settled → 409, reopened → 201 up to balance; overpayment → 409; invalid amounts → 400 |
| Normal flows | FD list → search → detail → guest lookup → payment; Accountant payment and refund; GM refund; Owner provisioning; HK summary; legacy-tenant role implication (both directions) |

**Changed existing tests (explained):**
- **`wp2RefundBuScope.test.ts`** — five rows asserted that broad `payments` refunds Restaurant, Spa, Accommodation, Gym and unknown BUs (ALLOW). That is exactly PF-11, which the brief orders closed ("Front Desk cannot refund merely because it has `payments`"), so they now assert DENY. Added rows cover `payments.refund`, legacy `payments`+`accounting`, Accommodation-only scope, and a seeded FRONT_DESK denial. Case 15 (GM keeps cross-BU refunds) is unchanged and passes. No assertion was weakened.
- **`wp4AtomicSystemAccess.test.ts`** and **`wp6DepartmentPosition.test.ts`** — the call sites pass the now-required server-resolved actor:
  - The Owner, with a linked Staff row, so the Case 17 orphan scan stays valid.
  - Cases 13/13b use a real branch-restricted GM, matching their stated intent.
  - Every WP-4 assertion is unchanged. The race test comment notes the grants now serialize on the lock; the conditional link update remains as defence in depth.

---

## 12. Test commands and actual results

Commands were run from `web/backend` unless noted. Every vitest run went to `hospitality_core_test` (disposable-test, cluster `7695948394502320168`), with the dev cluster `7695948394521186341` untouched.

| Command | Result |
|---|---|
| `npm run db:identify` | Every target classified; test and shadow disposable and isolated |
| `npm run db:migrate:status -- --target test` | 118 / 118, 0 pending, 0 uncommitted |
| `npx vitest run` (baseline, before edits) | 306 passed, 10 skipped |
| `npx tsc --noEmit` (backend) | clean |
| `npm run build` (backend) | clean |
| `npx tsc --noEmit -p .` (in `web/web`) | clean |
| `npx vite build` (in `web/web`) | clean (built in 14.3 s) |
| `npx vitest run src/__tests__/security` (existing suites, after changes) | 10 files, 178 passed |
| `npx vitest run src/__tests__/security/wp8a1AuthorizationHardening.test.ts` | 88 passed |
| `npx vitest run` (full, run 1) | 15 files passed, 1 skipped; **403 passed, 10 skipped, 0 failed** (65.4 s) |
| `npx vitest run` (full, run 2, consecutive) | **403 passed, 10 skipped, 0 failed** (59.8 s) |

**Assertion failure during development (corrected):** the first run of the new suite had one failure. "Owner sees every branch" got 403 on `GET /reservations` with no property selected. This is pre-existing `requireBusinessUnit` behaviour when Accommodation is installed per branch only; it is not a WP-8A1 regression. The test now selects each branch and asserts the existing 403 explicitly.

**Separate harness stall (not an assertion failure, not reproduced):**
- An earlier invocation, with output piped through `grep` together with `tsc`, ran past the 10-minute tool limit and was stopped.
- Because its output was buffered, its cause is unknown.
- Every later run completed in under 70 s.
- No timeout was raised anywhere.

---

## 13. Remaining security gaps (honest list)

None of these leaves a §15 acceptance criterion unmet. Each is a documented limit of the current model or an item outside WP-8A1 scope.

1. **Shared notification read state and no recipient targeting.** Needs MIG-11. The exposure itself is closed by filtering.
2. **Concurrent gateway payments.**
   - Two PENDING card or M-Pesa checkouts for the same balance can both complete later at the gateway. Only COMPLETED payments reduce the folio, so the server cannot see pending attempts at initiation time.
   - Cash is fully serialized.
   - Needs a policy on counting PENDING attempts, or a credit/refund prompt (D-A12 follow-up).
3. **Refund approvals.** No maker-checker exists; a refund executes immediately by an authorized manager. Needs AC-04 / ApprovalRequest (additive migration).
4. **Partial refunds.** Not supported (unchanged).
5. **`Role.scope` / `Role.businessUnitId`.** Still unenforced (PF-03). The ceiling compares full grant sets, but a "BUSINESS_UNIT" custom role is still organization-wide in effect. Belongs to WP-8C.
6. **No role-change, revoke-login or password-reset endpoints.** None exist, so JWT role staleness can't occur through the app today. The ceiling also re-verifies the role against the DB. `Session.authzVersion` is needed before any such endpoint (WP-8C).
7. **PF-04b.** Managers can still edit their own non-branch Staff fields (job title, responsibilities, manager, positions). Low impact while positions carry no authority (D-P05).
8. **PF-09c.** `GET /rooms`, `/room-types`, `/properties` and `/roles` remain readable by any staff member (low sensitivity; needs a decision).
9. **ID-number masking and guest export key.** Need D-A03 (legal input).
10. **Owner with "All properties" and per-branch Accommodation installs** is 403'd by the BU gate on reservation and (now also) staff pay routes until a branch is selected. This is pre-existing gate behaviour, now consistent across these routes.
11. **Legacy daraja callback is unsigned (SR-15).** Pre-existing; not touched.
12. **PF-15 (ICS export behind login).** Not in WP-8A1 scope (depends on D-A14).
13. **In-process caches.** 30 s caches are not shared across processes (PF-12). The ceiling deliberately bypasses them.

---

## 14. Manual browser verification requirements

Use a multi-branch test tenant (dev only, never production). Check each role at 375 px and on desktop.

1. **Front Desk (Branch A)**
   - Front Desk page loads arrivals; check-in works; the guest search works.
   - Take a cash payment; an overpayment shows a clear error message.
   - Guests page list and detail show Branch A stays only.
   - Deactivate a portal.
   - Notification bell shows Branch A events only.
2. **Housekeeping (Branch A)**
   - The Housekeeping board loads and the room urgency ordering still works (operational summary).
   - Reservations and Guests pages are not reachable or are 403 (expected).
3. **GM (Branch A)**
   - Dashboard KPIs show Branch A only.
   - Switching the property to Branch B is refused.
   - Grant access: Front Desk works for Branch A staff; GM works for an equal role. A custom role with more authority than the GM's own is refused with a clear message.
4. **Accountant**
   - Invoices, Payments, Reports and the main Dashboard pages still load reservations and guests.
   - Refund via API: allowed for Branch A; refused for Branch B.
5. **Owner**
   - Select each branch: reservations, payments and reports work; "All properties" reports show tenant-wide totals.
   - Permission grid shows and can grant the 5 new keys with readable labels.
6. **Kitchen / Laundry / Security**
   - The header search no longer returns reservations; it should show "No matches" without crashing.
   - Their own BU pages are unaffected.
7. **Guest portal**
   - Guest login, folio, card/M-Pesa pay within the balance, and self-checkout all work.
   - Paying more than the balance shows the 409 message.
   - The guest's own notifications are visible.

---

## 15. Deployment and rollback considerations

- **No migration and no data change.** Deploy is code-only, and the backend and frontend can ship together. If the frontend ships after the backend, the HOUSEKEEPING board's urgency ranking loses its data until it does.
- **Effect is immediate on deploy** for every existing tenant, through the in-code legacy implication. No Owner action is required to close the vulnerabilities.
- **Release notes** must list the narrowed access in §6 and the notification visibility change in §10.
- **Rollback:**
  - `git revert` of the WP-8A1 commit restores the previous behaviour exactly.
  - No schema or data needs reversing.
  - The `propertyId` values written to new notifications are valid data under the old code.
  - The new keys only exist where an Owner granted them. They are inert under the old code, but `PUT /role-permissions` validation would then reject them, so an Owner should untick them before a rollback, or the rows can stay harmlessly.
- **Multi-instance deploys:** permission changes still take up to 30 s per process (PF-12). The ceiling is unaffected.
- Not pushed and not deployed.

---

## 16. Follow-up items

**WP-8A2 (frontend authorization alignment)**
- Convert role-key guards to resource checks, starting with the pages affected here. Guests and Reservations should check `guests.view` / `accommodation.reservations.view`; Housekeeping should check `housekeeping`; the header search should be hidden without the view key.
- Permission grid:
  - show implied keys as effectively granted;
  - list custom roles;
  - serve the catalog from the backend to end drift.
- Surface the 409/400 payment messages and the grant-ceiling 403 message clearly.

**WP-8B (accountability)**
- `AuditLog`.
- `Payment.receivedByStaffId` (the cash receiver is still unattributed).
- Audit rows for grant-access, permission-grid edits, refunds and guest edits.
- Activate the DB guard hook before any migration.

**WP-8C**
- `UserRoleAssignment` (scoped, multi), with `Session.authzVersion`.
- Role-change, revoke-login and password-reset endpoints. They must reuse the grant ceiling and the tenant authorization lock.
- `Role.scope` enforcement.

**WP-8D**
- The remaining action-level Accommodation keys.
- The FOM/Cashier templates.
- An opt-in path that retires `LEGACY_IMPLIED_RESOURCES` per tenant (D-P04).

**Accommodation roadmap (ACC-P0 / ACC-P1)**
- Refund-request maker-checker (`ApprovalRequest`) to replace the manual workaround in §8.
- Pending-gateway overpayment policy (D-A12).
- Cancellation fees before allowing payments on CANCELLED stays (D-A13).
- ID-number masking (D-A03).
- Notification recipient targeting (MIG-11 / AC-15).
- Public enquiry property routing.
