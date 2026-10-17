# Hospitality Core — WP-8B Operational Accountability, Audit Logging and Payment Attribution

**Scope:** a tenant-isolated, property-aware, append-only `AuditLog`; reliable staff receiver attribution (`Payment.receivedByStaffId`); audit events for staff access and authorization administration, payments and refunds, and guest records; a narrowly authorized read API; and a minimal permission-gated viewer. Paths are relative to the git root `web/`.

**Excluded, as required (§13):** `UserRoleAssignment`, multi-role, WP-8C, WP-8D, new Accommodation workflows, Excel Import-B, the PAY-02 redesign, new refund-approval workflows, unrelated database refactoring. Nothing was pushed or deployed. The roadmap's AC-06 "refund split" also sits under WP-8B, but the brief does not request it and it depends on business decision D-A04/D-P04. It is deferred (§15).

---

## 1. Git and database baseline

| Fact | Verified value |
|---|---|
| Branch | `epic-1-business-platform` |
| HEAD at start | `d132658` ("portfolio-mode branding on Permissions, Settings and Subscription pages"). Below it: `9b14f67`, `c5bbdb8` (WP-8A2), `c57fc95` (Codex merge), `6d402a7`, `58161dc` (PAY-01/PAY-03 hotfix), `902fcab` (WP-8A1) |
| Tracked changes at start | `web/src/routeTree.gen.ts` (line endings only, no content diff) |
| Untracked at start (left untouched) | the `HOSPITALITY_CORE_*` audit/roadmap/hotfix/acceptance `.md` files, `backend/.payment-health-check.ts`, `backend/.payment-webhook-check.ts`, `backend/src/__tests__/acceptance/` |
| Databases (`npm run db:identify`) | dev `hospitality_core_dev` on :5437, cluster `7695948394521186341`, class `development`. Shadow `hospitality_core_shadow` on :5438, cluster `7697153251764776999`, class `disposable-shadow`. Test `hospitality_core_test` on :5439, cluster `7697153251843080231`, class `disposable-test`. All three are independent. Each app URL resolves to the same database as its migrator URL. Result: "All targets classified as expected". |
| Migration history | dev 118/118 and test 118/118: 0 pending, 0 applied-but-uncommitted, 0 uncommitted (`db:migrate:status`) |
| Guard tooling | The Claude DB guard hook is active (project `.claude/settings.json`). `db:hook:selftest` passed. The cluster init script makes `app_user` NOSUPERUSER NOBYPASSRLS, and the migrator is not a superuser. The dev cluster carries the `sql_drop` event-trigger guard. |

**Interruption, recorded honestly.** The first attempt at this task stopped at the §3 gate for two reasons:
- the machine rebooted at 09:31, which stopped Docker; the shadow and test clusters run on tmpfs, so they came back empty;
- Codex restarted and was editing three tracked frontend files in this working tree.

The orchestrating session then:
- restarted Docker;
- ran `db:test:prepare` on the disposable test DB;
- reviewed and committed Codex's edits as `d132658`.

I re-verified every fact above myself before starting again from §3.

## 2. Repository integration verification

| Check (at `d132658`, before any WP-8B edit) | Result |
|---|---|
| Codex activity | Codex processes remain on the machine. After its committed edits (last file mtime 09:39) it only started dev servers (09:53–09:54) and made no file modifications. I re-checked before committing (§12). |
| WP-8A2 and Codex changes present | yes (`c5bbdb8`, `c57fc95`, `9b14f67`, `d132658`) |
| Conflicts | none; nothing was resolved automatically |
| Backend `tsc --noEmit` | clean |
| Frontend `tsc --noEmit -p .` | clean |
| Frontend `bun test tests` | 80 pass, 0 fail |
| Backend + frontend builds | clean. Taken at `9b14f67` in the first attempt; `d132658` changed three labels only. The final builds are clean (§12). |
| Full backend suite, serial (`vitest run --no-file-parallelism`) | **17 files passed, 2 skipped; 442 passed, 21 skipped, 0 failed** (341 s). This equals the WP-8A2 figure. |

## 3. Migration details

**Migration:** `backend/prisma/migrations/20261016120000_wp8b_audit_log_and_payment_receiver/migration.sql`. It is purely additive:
- 2 enum types;
- 1 table;
- 1 nullable column;
- 6 indexes;
- 1 foreign key;
- 1 CHECK constraint;
- 2 RLS policies;
- privilege statements;
- 2 trigger functions and 3 triggers.

There is no backfill, and no existing row, policy or grant changes.

**§4 safety gate, in order**

1. **Targets identified.** `db:identify` confirmed dev, shadow and test as in §1. The shadow is not the dev database: it is a different cluster and the `disposable-shadow` class.
2. **History confirmed.** `db:migrate:status` showed 118/118 on both dev and test.
3. **Tooling confirmed.** `db:hook:selftest` passed and the hook is active.
4. **Prisma's own SQL generated through the wrapper.** I edited `schema.prisma`, then ran `npm run db:migrate:diff -- --output <scratchpad>`. The wrapper verified the shadow's identity before resetting it. The output was 413 lines:
   - the WP-8B statements;
   - the known, unrelated drift, which every migration since Phase 1.1 trims out: 54 DropForeignKey / 55 AddForeignKey / 6 RenameForeignKey / 5 RenameIndex.
5. **Migration hand-written.** The WP-8B DDL is copied verbatim from that output, followed by a hand-written security section (§5 and §8). I inspected the full SQL before applying it.
6. **Drift-equivalence check.** I re-ran `db:migrate:diff` on the working tree; the shadow replays all 119 migrations, which also proves the new SQL executes. The remaining diff is **byte-identical** to `db:migrate:diff -- --committed`, the drift that already existed before WP-8B (verified with `cmp`). The migration therefore accounts for exactly the schema change, and nothing else.
7. **Test DB.** Applied to the disposable test DB only, with `npm run db:migrate:deploy -- --target test --include-uncommitted`, the wrapper's explicit opt-in. It reported "All migrations have been successfully applied", and app_user access to `_prisma_migrations` was re-revoked.
8. **Dev DB.** Applied after the commit with `npm run db:migrate:deploy -- --target dev`. That command takes committed migrations only and makes an automatic pre-deploy snapshot. See §14 for the result.

No raw `prisma migrate`, `db push`, `psql`, DROP or TRUNCATE command was run against any database. Every database operation went through a `db:*` wrapper or through the test suite, which the vitest global setup pins to the disposable test DB. The suite's owner-role connection additionally refuses to run unless `current_database()` is `hospitality_core_test` and the environment class is `disposable-test`.

**Client generation note.** `npx prisma generate` wrote the new client (`index.js` and `index.d.ts`, both containing the new model). It then hit `EPERM` renaming the query-engine DLL, because Codex's running backend dev server holds that file open. The engine binary is the same Prisma version either way, and Prisma 5 reads the schema embedded in `index.js`, so the client is complete. The test runs confirm it. The leftover `query_engine-windows.dll.node.tmp*` files predate this task.

## 4. AuditLog schema

`model AuditLog` (`audit_logs`):

| Column | Meaning |
|---|---|
| `id` | cuid |
| `tenantId` | owning tenant (RLS key) |
| `propertyId?` | branch of the affected record. Null for tenant-level events: role and permission administration, and Owner-wide guest edits. |
| `businessUnitId?` | e.g. `accommodation`, `restaurant` |
| `actorType` | enum `STAFF_USER`, `GUEST`, `PUBLIC`, `SYSTEM`, `PAYMENT_PROVIDER` |
| `actorUserId?`, `actorStaffId?` | staff identity; STAFF_USER only |
| `actorGuestId?` | GUEST only |
| `actorRole?` | the actor's role key at the time of the action |
| `actorLabel?` | non-identity description of a non-human actor (`razzo_pay`, `gateway_initiation`, `public_booking_site`, `internal`) |
| `action` | from the code-defined catalogue (§6); never free text from a request |
| `resourceType`, `resourceId?` | `staff`, `role`, `payment`, `guest` plus the record id |
| `outcome` | enum `SUCCESS`, `DENIED`, `FAILED` |
| `changes?` (JSONB) | redacted field summary: `[{ field, from?, to?, redacted? }]` |
| `metadata?` (JSONB) | controlled context (amount, method, reservation/reference ids, added/removed keys, denial reason) |
| `reason?` | the staff-entered reason, where the workflow has one (refunds) |
| `requestId?` | correlation id: a conservative `X-Request-Id` (`^[A-Za-z0-9._:-]{8,128}$`) or a server-generated UUID |
| `sessionId?` | the verified Session row (JWT `sid`) |
| `createdAt` | database clock at insert, stamped by trigger |

**Indexes:** `(tenantId, createdAt)`, `(tenantId, propertyId, createdAt)`, `(tenantId, resourceType, resourceId)`, `(tenantId, action, createdAt)`, `(tenantId, actorUserId, createdAt)`.

**No foreign keys, deliberately.** An audit record must outlive the rows it describes. A foreign key would either block deleting them or require rewriting history, and the append-only trigger forbids rewriting. This is the same soft-reference trade-off `Payment.referenceType/referenceId` already makes.

**Payment change:**
- New column `payments.receivedByStaffId TEXT NULL`.
- Index `(tenantId, receivedByStaffId)`.
- Foreign key to `staff(id)` with ON DELETE RESTRICT, so a staff record that received money cannot be deleted out from under its attribution.
- Prisma relation `Payment.receivedByStaff` / `Staff.paymentsReceived` (`"PaymentReceivedBy"`).

## 5. RLS and authorization model

**Database (`audit_logs`)**

- `ENABLE` and `FORCE ROW LEVEL SECURITY`.
- `audit_logs_tenant_read`: `FOR SELECT USING ("tenantId" = current_setting('app.current_tenant_id', true))`.
- `audit_logs_tenant_append`: `FOR INSERT WITH CHECK` with the same expression.
- **No UPDATE or DELETE policy exists.** Even a mistaken future grant would expose zero rows to app_user.
- `REVOKE ALL` from PUBLIC and from `app_user`, then `GRANT SELECT, INSERT` to `app_user`.
  - This is necessary because the cluster's `ALTER DEFAULT PRIVILEGES` would otherwise give app_user UPDATE and DELETE.
- Every read and write goes through `withTenant`, unchanged. The writer requires a transaction client that `withTenant` has already scoped.

**API (`backend/src/modules/audit/auditRoutes.ts`, mounted in `server.ts`)**

- `GET /audit-logs` and `GET /audit-logs/catalog` only. There are no POST, PUT, PATCH or DELETE routes; tests confirm each returns 404.
- The middleware chain is: `requireAuth` (live session) → `attachPropertyContext` (fail closed) → `requirePermission("audit.view")`.
- Scope comes from the session, never from client data:
  - A **bypass role (Owner)** gets `TENANT` scope: every row of the tenant, or one branch if the Owner selects it through the validated property context.
  - Anyone else holding `audit.view` gets `PROPERTY` scope: the query is pinned to `propertyId = own branch`.
    - Tenant-level rows (`propertyId IS NULL`) are never visible to them.
    - Asking for another branch through `?propertyId` or `x-property-id` returns 403 before any query runs.
    - With no branch assigned in a multi-branch tenant, the request is 403.
- Query validation is strict (zod `.strict()`):
  - Unknown parameters such as `tenantId` → 400.
  - `action` must be in the catalogue; `category`, `resourceType`, `actorType` and `outcome` are enums.
  - `limit` is 1–100 (default 50).
  - Pagination is an opaque keyset cursor `(createdAt, id)`; a bad cursor → 400.

**Permission:**
- One new key, `audit.view`, added to `RESOURCES`.
- Default holders: Owner (bypass), and GM explicitly **for new tenants only**.
- **No legacy implication**: no existing tenant's role gains it silently. An existing tenant's Owner grants it through the permission grid, which serves it automatically.
- Front Desk, Kitchen, Laundry, Housekeeping, Security, Accounting and guests do not receive it.

**Unchanged:**
- The WP-8A1 grant ceiling and tenant authorization lock. Audit events are written inside the locked transaction; the lock itself is untouched.
- `withTenant`, every existing RLS policy, `LEGACY_IMPLIED_RESOURCES` and every existing `requirePermission`/`requireRole` call.

## 6. Event catalogue

| Action | Category | Outcome(s) | Resource | Actor |
|---|---|---|---|---|
| `staff.created` | staff_access | SUCCESS | staff | staff user |
| `staff.updated` | staff_access | SUCCESS (only when a field actually changed) | staff | staff user |
| `staff.employment_status.changed` | staff_access | SUCCESS (`metadata.sessionsRevoked`) | staff | staff user |
| `staff.access.granted` | staff_access | SUCCESS | staff | staff user (grantor) |
| `staff.access.grant_denied` | staff_access | DENIED (`exceeds_grantor_authority`, `self_grant`, `grantor_authority_changed`, `role_not_assignable`) | staff | staff user |
| `role.created` | staff_access | SUCCESS | role (key) | staff user (Owner) |
| `role.permissions.updated` | staff_access | SUCCESS (only when grants changed; `metadata.added/removed`) | role (key) | staff user (Owner) |
| `payment.cash_recorded` | payments | SUCCESS | payment | staff user (receiver), or SYSTEM for an internal call with no session |
| `payment.gateway_initiated` | payments | SUCCESS | payment | staff user / GUEST / PUBLIC |
| `payment.status_changed` | payments | SUCCESS | payment | PAYMENT_PROVIDER (`razzo_pay`) or SYSTEM (`gateway_initiation`) |
| `payment.refunded` | payments | SUCCESS | payment | staff user |
| `payment.refund_denied` | payments | DENIED | payment | staff user |
| `guest.created` | guests | SUCCESS | guest | staff user |
| `guest.updated` | guests | SUCCESS (only when changed) | guest | staff user |
| `guest.portal.activated` | guests | SUCCESS (`metadata.reactivation`) | guest | staff user |
| `guest.portal.deactivated` | guests | SUCCESS | guest | staff user |

`GET /audit-logs/catalog` serves this catalogue, with labels, to the viewer.

## 7. Actor attribution model

- **Request context** (`backend/src/shared/audit/requestContext.ts`, an AsyncLocalStorage store):
  - `requireAuth` establishes it after the JWT **and** the live Session row are verified (staff: userId, tenantId, role, sessionId).
  - `requireGuestAuth` establishes it after the guest JWT and live credential are verified (guestId, tenantId).
  - Nothing in a request body or header can set an actor. `AuthContext` gained an optional `sessionId`; this is additive.
- **Resolution** (`recordAuditEvent`):
  - An explicit actor wins.
  - Otherwise the verified staff context is used, and the staff id is resolved under RLS in the same transaction.
  - Otherwise the verified guest context.
  - Otherwise `SYSTEM` with `actorLabel = "internal"`. No human is ever invented.
- **Explicit non-human actors:**
  - Razzo Pay webhook → `PAYMENT_PROVIDER` / `razzo_pay`.
  - Gateway initiation outcome → `SYSTEM` / `gateway_initiation`.
  - Public booking site → `PUBLIC` / `public_booking_site`.
- **Enforced twice:**
  - in code (`assertActorShape` → `InvalidAuditActorError`);
  - in the database (CHECK `audit_logs_actor_shape_check`):
    - only STAFF_USER rows carry a user/staff identity, and STAFF_USER requires `actorUserId`;
    - only GUEST rows carry `actorGuestId`;
    - SYSTEM, PUBLIC and PAYMENT_PROVIDER rows carry no person identity.
  - An automated action therefore **cannot** be stored as a fabricated staff member. Tests cover five invalid shapes, all rejected by the constraint.

## 8. Payment receiver attribution

**Payment creation paths inspected:**
1. `recordCashPayment`: staff reservation cash.
2. `recordGenericPayment`: nine Business Units' cash.
3. `initiateMpesaPayment`: staff, guest-portal and public reservation card/M-Pesa.
4. `initiateGatewayPayment`: Business Unit card/M-Pesa.
5. Webhook `handleRazzoPayPaymentUpdate`.
6. Initiation stamp `stampGatewayResultOrFail`.
7. Refund `refundPayment`.
8. Business Unit void flows (status flip only; not creation).

| Path | `receivedByStaffId` | Audit |
|---|---|---|
| `POST /reservations/:id/pay/cash` | **The signed-in staff member.** The route passes `req.auth.userId` from the verified session, and the staff row is resolved inside the payment's tenant transaction. The user **must** have a linked, non-terminated Staff record, otherwise **403** with nothing written (same rule as WP-8A1 refunds). Property authority is the caller's: `attachPropertyContext` pins restricted users to their branch, and `assertReservationPayable` matches the reservation's property (404 otherwise). | `payment.cash_recorded`, atomic with the payment |
| Business Unit cash (`recordGenericPayment`) | The verified request context's staff user, resolved in the transaction. If that user has no staff record, the receiver is null and the audit says `receiverUnattributed: true`. This is not refused, because a new denial across nine Business Units is outside scope. | `payment.cash_recorded` |
| Staff card/M-Pesa | **null.** Whoever started the checkout did not receive money. | `payment.gateway_initiated` (staff actor) |
| Guest portal card/M-Pesa | null | `payment.gateway_initiated` (GUEST) |
| Public card/M-Pesa | null | `payment.gateway_initiated` (PUBLIC) |
| Webhook / provider re-fetch | **Never touched** | `payment.status_changed` (PAYMENT_PROVIDER), only when the compare-and-swap applied |
| Initiation result (FAILED / immediate status) | never touched | `payment.status_changed` (SYSTEM), only when applied |
| Refund | unchanged (preserved) | `payment.refunded` (atomic with the compare-and-swap) or `payment.refund_denied` |

**Database guarantees (`payments_receiver_guard` trigger, BEFORE INSERT or UPDATE OF `receivedByStaffId`):**
1. The staff row must belong to the payment's own tenant. A cross-tenant id is rejected even for the BYPASSRLS owner role. Prisma reports this as `P2003`; the test includes a positive control showing the same staff id is accepted on its own tenant's payment.
2. The column is **write-once**: once set, it can never be changed or cleared.

So no provider callback, status change or later update can replace the original receiver. The trigger fires only when the column is written, so ordinary status updates do not pay for it.

**Historical payments:** every payment created before WP-8B keeps `receivedByStaffId = NULL`, meaning the receiver is unknown. Nothing was backfilled or guessed. Reports must treat null as "not recorded (pre-WP-8B, gateway, guest, public, or unattributed BU cash)".

## 9. Audited workflows — action → code path → audit event matrix

| # | Business action | Route | Code path | Audit event | Transaction |
|---|---|---|---|---|---|
| 1 | Create staff record | `POST /staff` | `staffService.createStaff` | `staff.created` | same `withTenant` tx |
| 2 | Edit staff (branch, unit, manager, job title, responsibilities, contact) | `PATCH /staff/:id` | `staffService.updateStaff` | `staff.updated` | same tx |
| 3 | Employment status change / termination (session revocation) | `PATCH /staff/:id/status` | `staffService.updateStaffStatus` | `staff.employment_status.changed` | same tx as status write and revocation |
| 4 | Grant system access | `POST /staff/:id/grant-access` | `staffService.grantSystemAccess` | `staff.access.granted` | same WP-4 tx, under the tenant authz lock |
| 5 | Refused grant (ceiling, self-grant, stale authority, bypass role) | same | `staffRoutes` catch → `recordDeniedAuditEvent` | `staff.access.grant_denied` (DENIED) | separate write after rollback |
| 6 | Create custom role | `POST /roles` | `roleService.createCustomRole` | `role.created` | same tx |
| 7 | Change role permissions (grid) | `PUT /role-permissions` | `permissionService.setRoleResources` | `role.permissions.updated` | same tx, under the tenant authz lock |
| 8 | Staff cash (reservation) | `POST /reservations/:id/pay/cash` | `paymentService.recordCashPayment` | `payment.cash_recorded` | same tx as the payment |
| 9 | Business Unit cash (Kitchen, Bar, Coffee Shop, Spa, Gym, Pool, Laundry, Transport, Conference) | each BU's pay route | `paymentService.recordGenericPayment` | `payment.cash_recorded` | same tx as the payment |
| 10 | Staff card/M-Pesa (reservation) | `POST /reservations/:id/pay/{card,mpesa}` | `initiateMpesaPayment` | `payment.gateway_initiated` | same tx as the PENDING row |
| 11 | Guest portal card/M-Pesa | `/guest/reservations/:id/pay/*` | `initiateMpesaPayment` | `payment.gateway_initiated` (GUEST) | same tx |
| 12 | Public card/M-Pesa | `/public/reservations/:id/pay/*` | `initiateMpesaPayment` (`initiatedBy: PUBLIC`) | `payment.gateway_initiated` (PUBLIC) | same tx |
| 13 | BU card/M-Pesa | each BU's pay route | `initiateGatewayPayment` | `payment.gateway_initiated` | same tx |
| 14 | Initiation outcome (FAILED / immediate status) | — | `stampGatewayResultOrFail` | `payment.status_changed` (SYSTEM) | same tx as the compare-and-swap; only if applied |
| 15 | Provider settlement / failure / refund | `POST /payments/razzo-pay/webhook` | `handleRazzoPayPaymentUpdate` | `payment.status_changed` (PAYMENT_PROVIDER) | same tx as the compare-and-swap; only if applied |
| 16 | Refund | `PATCH /payments/:id/refund` | `paymentService.refundPayment` | `payment.refunded` | same tx as the COMPLETED→REFUNDED compare-and-swap |
| 17 | Refused refund | same | `refundPayment` (`RefundNotAuthorizedError`) | `payment.refund_denied` (DENIED) | separate write, before the 403 |
| 18 | Create guest | `POST /guests` | `guestRoutes` | `guest.created` | same tx |
| 19 | Edit guest | `PATCH /guests/:id` | `guestRoutes` | `guest.updated` | same tx |
| 20 | Activate / reactivate guest portal | `POST /reservations/:id/activate-portal` | `guestPortalActivationService.activateGuestPortal` | `guest.portal.activated` | same tx as the credential write |
| 21 | Deactivate guest portal | `POST /reservations/:id/deactivate-portal` | `deactivateGuestPortal` | `guest.portal.deactivated` | same tx |

**Failure policy**

- **Success events:** `recordAuditEvent` runs inside the business transaction. A rolled-back mutation leaves no audit row. A failed audit insert rolls the mutation back (fail closed). Audit-write failures are never swallowed on this path. Both directions are tested.
- **Denied events:** the business transaction never commits, so `recordDeniedAuditEvent` writes in its own short transaction. If that write fails, the denial still stands (the safe outcome) and the failure is logged to stderr as `[audit] CRITICAL …`. It is not silently dropped, and a denial never turns into a success or a 500.
- **Duplicates:** a losing concurrent refund (compare-and-swap count 0) and a redelivered webhook write no audit row, and both are tested.

## 10. Audit API and frontend access

**Backend:** see §5.
- Responses include the actor's staff display name (resolved under RLS), the property name, the action label, outcome, resource, redacted `changes`, `metadata`, `reason` and `requestId`.
- `actorGuestId` and `sessionId` are **not** exposed.

**Frontend (WP-8A2 capability model):**
- `web/src/routes/dashboard.audit.tsx` is a minimal viewer:
  - filters for date range, area, action, record type, performer category and outcome;
  - "Load older records" keyset pagination;
  - clear local timestamps;
  - readable change summaries, with "value not recorded" for redacted fields;
  - a scope notice ("your branch's records only" or "organization-wide").
- `web/src/lib/api/audit.ts` is a read-only client with no write calls; a test enforces this.
- Route registry: `/dashboard/audit` → `any("audit.view")`.
- Nav entry "Audit Log" (Management section), with `resource: "audit.view"`.
- `audit.view` and its label were added to the frontend catalogue copy, so the Owner's permission grid can grant it.
- `routeTree.gen.ts` was regenerated with the new route only.
- The WP-8A2 test fixture `legacyTenantRole` now also excludes `audit.view`, so it models existing tenants accurately (no implication).

## 11. Sensitive-data protections

- **Contact details:** emails are masked as `j***@e***.com` and phones as `***678`, in both `from` and `to`. Names (guest and staff) are recorded only as `{ field: "name", redacted: true }`.
- **Guest ID numbers** are not editable through the audited routes and never enter the log.
- **Credentials:**
  - Grant-access records the new login's **masked** email, the role and the user id. The password is never recorded.
  - Portal activation never records the temporary password or its hash.
- **Field allow-lists:** only fields on an explicit per-entity list (`STAFF_AUDIT_FIELDS`, `GUEST_AUDIT_FIELDS`) are summarised, and only when their value actually changed.
- **Denial metadata** is limited to the reason code, the requested role key and the missing permission keys. The target login email is not recorded.
- **Read-API exposure:** guest identities and session ids are not exposed, and actor names are resolved only within the reader's tenant (RLS).
- **Tests assert by serialising the whole stored row** and checking that the raw name, phone, email and password strings are absent.

## 12. Test results

All runs targeted `hospitality_core_test` (disposable-test, cluster `7697153251843080231`); the dev cluster was untouched.

| Command | Result |
|---|---|
| Baseline full backend, serial (at `d132658`) | 442 passed, 21 skipped, 0 failed |
| Affected existing suites after instrumentation (`wp2RefundBuScope`, `wp4AtomicSystemAccess`, `wp8a1AuthorizationHardening`, `payHotfixLegacyCallbackAndStatusRace`, `wp6DepartmentPosition`, `wp1SessionRevocation`, `wp8a2PermissionCatalog`, `c2BranchAuthorization`) | **8 files, 240 / 240 passed.** No assertion changed. |
| New `backend/src/__tests__/security/wp8bAuditLogAndPaymentAttribution.test.ts` | **43 / 43 passed** (see below) |
| Backend `tsc --noEmit` / `npm run build` | clean / clean |
| Frontend `tsc --noEmit -p .` / `vite build` | clean / clean |
| Frontend `bun test tests` | **85 pass, 0 fail** (80 existing + 5 new in `tests/capabilities/audit.test.ts`) |
| Full backend, serial, run 1 | **18 files passed, 2 skipped; 485 passed, 21 skipped, 0 failed** (314 s). 485 = 442 baseline + 43 new. |
| Full backend, serial, run 2 (consecutive) | **18 files passed, 2 skipped; 485 passed, 21 skipped, 0 failed** (187 s) |

**First-run failure in the new suite (corrected, not weakened).** 42/43 passed on the first run. The owner-role cross-tenant receiver insert *was* rejected, but Prisma reports the trigger's SQLSTATE 23503 as a generic `P2003` and drops the message, so my `/same tenant/` matcher missed it. The test now asserts `P2003` and adds a positive control: the same staff id is accepted on its own tenant's payment, which proves that the tenant guard, not the plain foreign key, caused the rejection.

**§12 coverage in the new suite**
- **Audit creation and actor attribution:** actor user, staff, role, session, request id, tenant, property and business unit.
- **Atomicity:**
  - a rolled-back business transaction leaves no audit row;
  - a failing audit write rolls the mutation back;
  - a rejected overpayment or cross-branch attempt writes nothing;
  - a double refund produces exactly one success row;
  - a redelivered webhook produces no second row.
- **Read permissions:**
  - Owner sees tenant-wide history and can narrow it to a branch;
  - a branch GM sees only their branch;
  - Front Desk, Housekeeping, Kitchen, Laundry and a legacy GM get 403;
  - unauthenticated requests and guest tokens get 401.
- **Cross-tenant denial:** at the API (including lookup by exact resource id) and at the database (RLS read and forged insert).
- **Cross-property denial:** a GM asking for another branch via query or header gets 403, and tenant-level rows are never shown to branch readers.
- **Unauthorised modification:**
  - app_user UPDATE, DELETE and TRUNCATE are permission-denied;
  - the table owner's UPDATE, DELETE and TRUNCATE are stopped by the trigger;
  - a backdated `createdAt` is overwritten by the database;
  - no write routes exist.
- **Redaction:** helpers and whole-row serialisation checks.
- **Payment attribution:**
  - staff cash attribution;
  - 403 when there is no staff record;
  - guest and public payments carry no staff attribution;
  - staff card initiation has no receiver;
  - provider callback;
  - write-once receiver;
  - cross-tenant receiver rejected;
  - Business Unit cash attributed;
  - legacy payments keep a null receiver.
- **Refund attribution and denial.**
- **Role-grant audit:** includes the **WP-8A1 grant ceiling still enforced** (403, no login created, DENIED row).
- **Permission-grid audit:** exact added/removed keys, and a no-op save writes nothing.
- **Custom-role audit.**
- **Staff branch move and termination.**
- **Guest create and edit, with redaction.**
- **Unauthorised guest edit** writes nothing.
- **Portal deactivation.**
- **Actor-shape constraint:** five invalid shapes rejected.
- **Validated filters and keyset pagination.**
- **WP-8A2 capability behaviour:** the existing 80 frontend tests plus 5 new audit capability tests. The backend `wp8a2PermissionCatalog` suite passes with the new key.

## 13. Remaining limitations

1. **Not cryptographically tamper-evident.** The guarantee is access control: privileges, RLS without update/delete policies, and the trigger. The table owner (the migration role) or a superuser can still disable the trigger and edit rows. There is no hash chaining or external anchoring.
2. **Business Unit cash with no staff record** is recorded with a null receiver and `receiverUnattributed: true`, rather than refused (the reservation cash route does refuse). Making it mandatory is a cross-BU behaviour change for a later slice.
3. **Not instrumented in WP-8B:**
   - BU void flows that flip COMPLETED→REFUNDED (kitchen, bar, coffee shop, spa);
   - automatic guest-portal expiry at checkout (an event subscriber; reconstructable from the `reservation.checked_out` outbox event);
   - guest creation as a side effect of booking (`findOrCreateGuest` in reservations, facility and public bookings);
   - reservation lifecycle (create, cancel, restore, no-show, check-out), room-status transitions and rate changes. The roadmap's FI-05 lists these, but the brief's §8 does not.
4. **`payment.status_changed` "from" value** is the status observed in the same transaction before the compare-and-swap. If another writer changes the row between that read and the swap, which can only happen between two allowed predecessor states, the recorded "from" could be one of the allowed predecessors rather than the exact one. "to" and the applied transition are exact.
5. **Denied-event writes are best effort.** A failing denied-event write is logged loudly but not retried. The denial itself always stands.
6. **Owner bypass actions are audited** (D-P01(b)) through the same events. There is no separate "bypass used" flag.
7. **Branch readers do not see tenant-level history**, even in single-property tenants. This is deliberate and fail-closed: role and permission administration is Owner-only.
8. **Existing tenants' GMs need an explicit Owner grant** of `audit.view`.
9. **No retention, archival or export policy** is defined. Audit rows accumulate indefinitely; that needs a business and legal decision (Kenya DPA). Test fixtures leave audit rows in the disposable test DB, by design.
10. **Request-context attribution covers in-request work only.** Work deferred outside the request (for example event subscribers) runs without the store and is recorded as SYSTEM, which is the correct category, never a person.
11. **Browser verification is not performed** in this session.

## 14. Migration and deployment considerations

- **Order:** apply the migration before, or together with, the code. The new code writes `audit_logs` and `receivedByStaffId` inside payment, staff, role and guest transactions, so old schema plus new code fails those mutations. That is fail closed: it does not corrupt data. Old code plus new schema is fine, because the migration is purely additive.
- **Dev database:** applied after the commit with `npm run db:migrate:deploy -- --target dev`, which takes committed migrations only.
  - The wrapper took an automatic pre-deploy snapshot, `.db-snapshots/…/2026-10-16T07-48-11-360Z_pre-deploy.dump` (689,539 bytes, sha256 `4a20dd19084c1798…`), then applied the one pending migration.
  - `db:migrate:status` afterwards: **dev 119/119** and **test 119/119**, with 0 pending, 0 applied-but-uncommitted and 0 uncommitted.
  - Nothing was reset, and no data was changed beyond the new empty table and the null column.
- **Production:** not touched and not authorised. When approved, use the documented production migration practice (take a `pg_dump` snapshot first). The migration grants to `app_user` by name, matching every previous migration.
- **The running dev server:** Codex's `tsx watch` dev server hot-reloads the new code. Until the dev migration is applied, audited mutations on dev fail, which is why the dev deploy follows the commit immediately.
- **Rollback:**
  - `git revert` of the WP-8B commit restores the previous code. The added table, column and triggers are inert under the old code, because nothing writes `receivedByStaffId` and nothing reads `audit_logs`.
  - A schema rollback is not recommended: it would destroy audit history. If ever required, it must be a separately reviewed migration through the wrapper. Note that the dev `sql_drop` guard allows dropping one table but blocks bulk drops.
- **Release notes:**
  - Reservation cash now requires a linked staff record (403 otherwise).
  - The new permission `audit.view` exists; existing tenants' Owners must grant it to managers explicitly.
  - Historical payments show "receiver not recorded".

## 15. Dependencies for subsequent milestones

- **ACC-P0 (folio correction and room move; `ApprovalRequest`):** reuse `recordAuditEvent` inside each maker/checker transaction. Approval decisions should add `approval.*` actions to the catalogue. `payment.refund_denied` and `payment.refunded` are the precedent for denied and success pairs.
- **AC-06 refund split (D-A04 / D-P04):** deferred. The audit trail now records who executed every refund, which the split depends on.
- **WP-8C (`UserRoleAssignment`, `authzVersion`, role-change / revoke-login / password-reset endpoints):**
  - each new endpoint must write a `staff.access.*` or `role.*` event in its own transaction, under the existing tenant authz lock, and record denials with `recordDeniedAuditEvent`;
  - `actorRole` should become the effective scoped assignment;
  - audit read scope should move from "own branch" to the assignment's scope set;
  - `platform.ownerAdministration` gates stay as they are.
- **WP-8D:** add the remaining action-level keys with matching audit actions; consider an `audit.view.tenant` key for non-Owner tenant administrators (D-P09).
- **PAY-02:** the settlement redesign should emit `payment.status_changed` (SYSTEM / PAYMENT_PROVIDER) for hold expiry and over-settlement markers using the same pattern, and must not touch `receivedByStaffId`, which the database forbids anyway.
- **Reporting / cashier sessions (ACC-P1, MP-5):** `receivedByStaffId` with its index `(tenantId, receivedByStaffId)` is the join key for per-cashier takings. Null means "not recorded".
- **Retention / DPA:** a decision on audit retention, archival and export is required before production volume builds up.

---

**WP-8B IMPLEMENTED LOCALLY — READY FOR REVIEW**
