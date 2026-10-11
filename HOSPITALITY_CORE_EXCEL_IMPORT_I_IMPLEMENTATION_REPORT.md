# Hospitality Core — Excel Import: Import-I Implementation Report

**Scope delivered:** shared import registry, XLSX template generation, secure upload, four-stage validation, durable preview persistence (ImportJob/ImportIssue), API endpoints, and a frontend Data Import workspace. **Validation and preview only. No confirm/execute path exists, and no operational hospitality record is ever created, changed, or deleted by the import feature.** Import-II has not been started.

Authoritative inputs: `HOSPITALITY_CORE_EXCEL_IMPORT_ARCHITECTURE_AND_IMPLEMENTATION_PLAN.md` (incl. Import-0 addendum) and `HOSPITALITY_CORE_EXCEL_IMPORT_IMPLEMENTATION_APPROVAL_SPEC.md`, plus the Import-I brief. Departures from those documents are listed explicitly in §31 ("Remaining limitations and documented discrepancies").

---

## 1. Baseline branch and HEAD

- Repo root: `web/` (`github.com/fredfritz5/lux-core-suite`)
- Branch: `epic-1-business-platform`
- HEAD at start: `2188117` — `fix: snapshot reservation room rate at booking (WP-7)` (no later commits)

## 2. Starting Git status

- No tracked or staged modifications.
- Untracked: `HOSPITALITY_CORE_EXCEL_IMPORT_ARCHITECTURE_AND_IMPLEMENTATION_PLAN.md`, `HOSPITALITY_CORE_EXCEL_IMPORT_IMPLEMENTATION_APPROVAL_SPEC.md`, `backend/.payment-health-check.ts`, `backend/.payment-webhook-check.ts`.
- Prisma: 116 migrations, `migrate status` "Database schema is up to date", `prisma validate` valid.
- Backend `tsc --noEmit`: clean.
- Backend tests (fresh baseline, two consecutive full runs before any change): **169/169 passed both times** (10 files).
- Frontend: no `typecheck` script; `bun run build` (Vite/Nitro) and `npx tsc --noEmit -p .` used as gates.
- Environment: local Docker Postgres 16 on `localhost:5435/hospitality_core` (app connection = `app_user`, RLS-enforced; migrations via `DIRECT_DATABASE_URL` = `postgres`). No Hospitality Core backend dev server was running at any point; ports 4000/4001 are held by unrelated repositories (`truverse-explorer`, `Real-Estate-Management-System`).

## 3. WP-1 test investigation (`wp1SessionRevocation.test.ts`, Case 17 adversarial cross-tenant)

**Finding: an environmental, contention-sensitive timeout, not a security regression. No change was made to the WP-1 test, its timeout, or session-revocation code.**

Evidence:
1. Re-run in isolation 5 times (`-t "Case 17"`): 5/5 passed, 337–570 ms.
2. Two fresh full-suite baseline runs: 169/169 both times; Case 17 at 500 ms under full parallel load.
3. Code path: `validateSession` is a single RLS-scoped `findUnique` inside `withTenant` followed by pure comparisons — no loop, retry, lock, or wait that could stall. The cross-tenant `false` is produced by RLS returning no row, and the test then asserts the same session is valid for the genuine tenant, so the check cannot pass vacuously.
4. The test body itself performs a full `createTestTenant(0)` (permission + role seeding in one transaction) and a full `destroyTestTenant` (~25 sequential deletes in one transaction) **inside** the default 5 s vitest budget. WP-3's equivalent cross-tenant test carries an explicit `15_000` budget with the comment "two full tenant creates/destroys … the default 5s budget is tight under load", so this is a known pattern in this suite, and Case 17 is the case that lacks that budget.
5. Root cause of contention, observed directly this session: the machine had **0.5–0.6 GB free of 7.8 GB RAM** and ~40% CPU from unrelated workloads (another repo's Vite dev server with ~66,000 CPU-seconds, Docker, Chrome, a screen recorder). A **control run of only the original 10 security suites (no Import-I code involved) produced 22 contention failures** (Prisma "Unable to start a transaction in the given time", interactive-transaction 5 s expiry inside `seedDefaultPermissionsForTenant`, 5 s test timeouts), and the very next identical run passed 169/169.

Recommendation (not actioned, needs separate approval): give WP-1 Case 17 the same explicit fixture budget WP-3 uses, and/or move fixture tenant creation out of test bodies into `beforeAll`. Separately, the suite's reliability on this shared developer machine is bounded by memory pressure; a dedicated CI runner or a separate test database would remove the flakiness at its source.

## 4. Files added

Backend (`web/backend/`):
- `src/modules/imports/importRegistry.ts`: workbook/worksheet/column registry (13 workbooks), limits, protected-header patterns
- `src/modules/imports/xlsxPreflight.ts`: ZIP/XLSX security preflight with hard decompression caps
- `src/modules/imports/importParser.ts`: stage 1 (structural) and stage 2 (field) validation, formula rejection
- `src/modules/imports/accommodationValidator.ts`: stage 3 (relationship) and stage 4 (business) for Accommodation
- `src/modules/imports/importTemplate.ts`: registry-driven XLSX template generator
- `src/modules/imports/importAuthorization.ts`: permission + BU entitlement + property-scope decision
- `src/modules/imports/importJobService.ts`: pipeline orchestration, persistence, retrieval, lazy expiry, CSV output sanitization
- `src/modules/imports/importRoutes.ts`: HTTP endpoints
- `prisma/migrations/20261009120000_import_i_preview_jobs/migration.sql`
- `src/__tests__/imports/importTestHelpers.ts`
- `src/__tests__/imports/importTemplateAndParser.test.ts`: 40 tests, no DB
- `src/__tests__/imports/importAccommodation.integration.test.ts`: 26 tests, real Postgres + real HTTP middleware chain

Frontend (`web/web/`):
- `src/lib/api/imports.ts`
- `src/routes/dashboard.data-import.tsx`

Repo root: this report.

## 5. Files modified

- `backend/prisma/schema.prisma`: +2 enums, +2 models, back-relation fields `importJobs`/`importIssues` on `Tenant` and `importJobs` on `Property` (relation fields only, no column change to either table). Additive only.
- `backend/src/server.ts`: import and mount `importRoutes` (7 lines).
- `backend/src/__tests__/security/testTenant.ts`: `destroyTestTenant` also deletes `importIssue`/`importJob` rows (5 lines; same pattern each WP used).
- `web/src/lib/role-nav.tsx`: "Data Import" sidebar entry (Management section, resource `properties`).
- `web/src/routeTree.gen.ts`: regenerated by the TanStack router plugin during `vite build` (+21 lines, new route only).

## 6. Prisma migration details

`20261009120000_import_i_preview_jobs`: additive, hand-curated from `prisma migrate diff`. The raw diff also contains about 50 tables of pre-existing, unrelated FK/index-name drift, which was deliberately excluded (same discipline as WP-6).
- Enums `ImportJobStatus { VALIDATED, FAILED, EXPIRED }`, `ImportIssueSeverity { ERROR, WARNING }`.
- Tables `import_jobs`, `import_issues`, each with `tenantId`; indexes `(tenantId, createdAt)`, `(tenantId, propertyId, createdAt)`, `(tenantId)`, `(importJobId, sheetName, rowNumber)`.
- FKs: `tenantId → tenants` RESTRICT; `import_jobs.propertyId → properties` **ON DELETE CASCADE** (preview metadata must not block `deleteProperty`, and must not outlive its property); `import_issues.importJobId → import_jobs` CASCADE. `initiatedByUserId` deliberately has no FK (an audit fact that must not interfere with user lifecycle).
- **RLS:** `ENABLE` + `FORCE ROW LEVEL SECURITY` and `tenant_isolation` policy `("tenantId" = current_setting('app.current_tenant_id', true))` on both tables, plus `GRANT SELECT, INSERT, UPDATE, DELETE … TO app_user`. Verified in `pg_class`/`pg_policies` after deploy.
- Applied **locally only** with `prisma migrate deploy` → 117 migrations, schema up to date. Not `ImportRowResult` (not needed: nothing executes). No existing model's columns touched.

## 7. Registry design

`importRegistry.ts` is the single source of truth for both template generation and parsing. Each workbook declares: id, display name, scope (`PROPERTY`/`TENANT`), required `businessUnitId`, destination permission(s) (existing keys only), availability, planned worksheets (dependency order), template version, and sheets. Each sheet declares: id, tab name, target Prisma entity, `dependsOn`, duplicate strategy (`UNIQUE_CONSTRAINT` vs `SCOPED_NAME_MATCH`), and columns. Each column declares: key (the real Prisma field), header, type (`text`/`integer`/`decimal`/`enum`), required flag, description, example, bounds (mirroring the real route Zod validators and DB column types, cited per column), enum options, and reference target.

Columns are an explicit, reviewed mapping, not mechanically derived from route Zod schemas, because those include `propertyId` and array/URL fields that must never be spreadsheet-editable. There are no `tenantId`, `propertyId`, internal ids, auth/permission, pricing-snapshot, or audit columns. A header matching a protected pattern (e.g. `propertyId`, `Tenant ID`, `*Id`, `createdAt`, `bookedRoomRate`, `role`, `password…`) is rejected as `PROTECTED_COLUMN`.

Column types implemented: text, integer, decimal, enum. **Date and boolean are intentionally not implemented**: no approved Import-I column uses them, and untested unused code was avoided. They arrive with the first workbook that needs them.

## 8. Workbook coverage

| Workbook | Defined in registry | Template generation | Validation | Preview | Available in UI | Status |
|---|---|---|---|---|---|---|
| Accommodation | Yes | **Complete** | **Complete** | **Complete** | **Yes** | Available |
| Suppliers | Yes | — | — | — | Listed as "Coming later" | Deferred (Import-III-a) |
| Workforce & Organization | Yes | — | — | — | Coming later | Deferred (Import-III; code-uniqueness decision open) |
| Restaurant | Yes | — | — | — | Coming later | Deferred (Import-IV) |
| Bar & Lounge | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Coffee Shop | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Spa & Wellness | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Gym & Fitness | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Conference & Events | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Pool & Recreation | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Transportation | Yes | — | — | — | Coming later | Deferred (Import-V; 5-sheet chain needs its own tests) |
| Laundry Services | Yes | — | — | — | Coming later | Deferred (Import-V) |
| Inventory | Yes | — | — | — | Coming later | Deferred (Import-VI; needs Suppliers first) |

Reason for deferral, recorded in the registry and shown in the UI: column mappings and reference rules for these modules have not been verified column-by-column against their live validators, so no template is offered rather than a misleading one. Deferred entries carry no columns and no template version, and the server refuses to download or validate them (404).

## 9. Worksheet coverage

- **Available:** 2 data worksheets (Room Types, Rooms), plus `START HERE`, `Examples`, and a very-hidden `_template_meta` marker sheet in the generated workbook.
- **Defined in registry:** 28 data worksheets across 13 workbooks. **Discrepancy:** the brief and the approval spec both state "25 data worksheets", but their own itemized per-workbook lists sum to **28** (1+3+2+2+2+2+2+2+1+2+5+2+2). The registry follows the itemized list exactly; no worksheet was dropped to match the headline. (The original audit's "20" was likewise an undercount of its own table, which sums to 23.) A test pins the per-workbook counts.

## 10. Accommodation template implementation

Columns are exactly the approval spec §5 sets:
- **Room Types** → `RoomType`: Room Type Name * (text ≤120), Nightly Rate (KSh) * (decimal >0, ≤2 dp, ≤99,999,999.99 = `Decimal(10,2)`), Category (enum dropdown over all 9 `RoomCategory` values, blank → DB default STANDARD), Max Adults (int >0), Max Children (int ≥0), Description (text ≤1000).
- **Rooms** → `Room`: Room Label * (text ≤50, unique per property), Room Type Name * (reference), Floor, Wing.

Workbook features: `START HERE` (purpose, organization and property context, BU applicability, an explicit statement that validation does not import, completion order, required vs optional, reference rules, duplicate policy, formula ban, limits, how validation works, full column reference table); data sheets with brand-coloured headers (required = `#14503F`, optional = lighter green, gold underline), ` *` required markers, header notes, frozen header row, column widths, text format `@` on text columns (keeps `101` and stops date auto-conversion), `#,##0.00` on decimals, and data validation on rows 2–501 (list dropdown, decimal/whole minimums, text length). Example rows live **only** on a separate `Examples` sheet that the parser never reads as data, so no "looks like an example" skip rule exists that could drop a genuine row (tested). Template formatting follows `reportExportService.ts`'s ExcelJS idioms. ~31 KB per file.

## 11. Template versioning

`templateVersion = "ACCOMMODATION-1"`, written with `workbookType` into the very-hidden `_template_meta` sheet. The parser requires both to match the requested workbook and the current version, otherwise it returns `WRONG_WORKBOOK_TYPE` / `TEMPLATE_VERSION_MISMATCH` / `NOT_A_TEMPLATE` ("download the current template"). The marker is a structure check only and is **never** used to decide tenant or property scope. Jobs persist the version they were validated against.

## 12. XLSX security controls

Order: **auth → property context → workbook authorization → (only then) multer → preflight → ExcelJS**.
- `multer.memoryStorage()` (never on disk), `fileSize` 5 MB (→ 413), `files: 1`, tight field/part limits; per-IP rate limit 60 uploads / 15 min.
- **Preflight (`xlsxPreflight.ts`, no new dependency):** `.xlsx` extension required; OLE magic rejected (legacy `.xls` / password-protected); ZIP magic required (spoofed CSV/text rejected); EOCD/central-directory parse; ZIP64, multi-disk, encrypted entries, unknown compression methods, path traversal / duplicate entry names rejected; ≤200 entries; per-entry ≤15 MB and total ≤20 MB **declared**, then every entry is actually inflated with `zlib.inflateRawSync({ maxOutputLength })`, a **hard cap** so an entry that lies about its size cannot expand beyond budget, and actual size must equal declared; compression ratio >120:1 on entries ≥256 KB rejected; `[Content_Types].xml` must declare a regular workbook (macro-enabled `.xlsm`/templates rejected); external links (`xl/externalLinks/`, externalLink relationships), data connections, query tables, VBA, ActiveX, embedded objects, and chart/dialog/macro sheets rejected; ≤12 worksheets, ≤60,000 `<c>` cells, ≤5,000 `<row>` elements per sheet, ≤60,000 shared strings, all counted **before** ExcelJS materializes anything. Raw `<f>` detection serves as a fail-closed formula backstop.
- **Formula policy:** any formula cell in any sheet (including Examples/START HERE) → file rejected (`FORMULA_NOT_ALLOWED`) naming sheet and cell; cached results are never read; nothing is evaluated.
- Structural limits: ≤500 data rows per job (across sheets), per-cell text ≤2,000 chars (tighter per column), control characters rejected, merged cells in data sheets rejected, values outside template columns flagged rather than dropped, Excel error values rejected.
- **Output side:** the downloadable issues CSV neutralizes values starting with `= + - @ \t \r |` by prefixing `'` (tested). File names are sanitized (path stripped, control chars removed, ≤200 chars). Echoed cell text in messages is truncated to 80 chars.

## 13. Validation pipeline

Upload → preflight → **Stage 1 structural** (template identity/version, expected/unsupported worksheets, required/duplicate/unexpected/protected headers, merged cells, row limit) → **Stage 2 field** (required, text length, integer, decimal format and precision, ranges, enum match by label or value, error values, unexpected dates, control chars) → **Stage 3 relationship** (Room Type references: same-workbook, existing DB, missing, ambiguous, scoped to bound property) → **Stage 4 business** (warning for a room type that would be created with no rooms) → persist → return. Structural failures are "fatal": the job is persisted as `FAILED` with issues and no row preview. Row-level problems are never fatal; every row appears in the preview with an outcome.

## 14. Reference-resolution behavior

All lookups run inside `withTenant(tenantId)` **and** filter by the job's bound `propertyId`: other tenants' rows are invisible to RLS, and other properties' rows are never selected (tested: "P2 Only" and another tenant's "Tenant B Suite" both resolve as `MISSING_DEPENDENCY`). Rules: Room Types by exact name; same-workbook parent resolves via its typed name (never an id) only if that parent row would be created; one existing DB match resolves (including when the workbook repeats it as a duplicate-skip); 2+ workbook rows or 2+ existing rows with the name → `AMBIGUOUS_REFERENCE` naming the candidates (existing ones described by category/rate/created date, never ids); no match → `MISSING_DEPENDENCY` with a case-insensitive "did you mean" hint (exact match still required); an invalid same-workbook parent → `MISSING_DEPENDENCY` ("fix that row first"). No customer ever enters an internal id.

## 15. Duplicate detection

- Room Types: same name twice in workbook → both rows `INVALID` (`DUPLICATE_IN_WORKBOOK`); one existing match → `DUPLICATE_SKIP` (warning, never overwritten); 2+ existing → `DUPLICATE_SKIP` + `ALREADY_EXISTS_AMBIGUOUS`; case-variant of an existing name → warning `SIMILAR_EXISTING_NAME`.
- Rooms: label twice in workbook → `INVALID`; existing label at property (real `@@unique([propertyId, label])`) → `DUPLICATE_SKIP`, with a note if the existing room's type differs (it would not be changed).
- Re-uploading identical bytes → a new independent job plus an advisory `SAME_FILE_UPLOADED_BEFORE` warning (the hash is never an idempotency key).
- Outcome precedence per row: INVALID > AMBIGUOUS_REFERENCE > MISSING_DEPENDENCY > DUPLICATE_SKIP > WOULD_CREATE.

## 16. Preview persistence

`ImportJob` stores: initiating user, tenant, property, BU, workbook type, template version, status, sanitized file name, size, SHA-256, row counts (total / create / duplicate / error rows), error and warning counts, `expiresAt`, timestamps, and `previewPayload` (JSONB). `ImportIssue` stores one row per issue (sheet, row, column, cell, severity, code, message), capped at 2,000 per job (plus a `TOO_MANY_ISSUES` note; counts on the job stay exact).

**Retention strategy (satisfies "hash + issues alone are insufficient"):** `previewPayload` holds the **normalized, validated input values** for every row (decimals as fixed-point strings, enums as DB values, no internal ids) plus each row's outcome and resolution. That is exactly what a future Import-II needs to *re-validate against current data* and then execute. The raw uploaded file is **never** retained. After `previewRetentionDays` (7, provisional) a `VALIDATED` job is lazily moved to `EXPIRED` and its payload is set to NULL on the next read (no sweeper; tested). Property deletion cascades its jobs (tested under RLS).

## 17. API endpoints

All require `requireAuth` + `attachPropertyContext`, and re-authorize on every request:
- `GET /imports/templates`: catalog with per-caller `canUse` / denial reason and limits
- `GET /imports/templates/:workbookType`: download `.xlsx` (`no-store`)
- `POST /imports/:workbookType/validate?propertyId=`: multipart `file` → 201 job detail (authorization runs before multer reads the body)
- `GET /imports/jobs`: history (≤100)
- `GET /imports/jobs/:id`: preview detail + issues
- `GET /imports/jobs/:id/issues[?severity=]`: issues JSON
- `GET /imports/jobs/:id/issues.csv`: sanitized CSV

**No confirm / execute / import endpoint exists.**

## 18. Permission enforcement

No new permission keys (no `*.import`). Each workbook requires its destination entity's existing permission(s) via the same `hasPermission` that `requirePermission` uses. Accommodation requires `properties`, the permission `POST /room-types` and `POST /rooms` already require. Enforced on catalog availability, template download, upload (before the file is accepted, which was tested: no job row is created), preview, issues, CSV, and history (each history row is filtered by the caller's current permission for its workbook).

## 19. Tenant isolation

Every read and write goes through `withTenant`; new tables have FORCE RLS. Tested with the real `app_user` connection: tenant B cannot see tenant A's job or issues through the API (404) or a direct query; a query with no tenant context sees nothing; inserting a row labelled with tenant A while operating as tenant B is refused by the policy. Tenant is never read from the file.

## 20. Property isolation

`attachPropertyContext` (existing) enforces branch isolation: a restricted user's property is forced to their own branch, and a forged `?propertyId=` for another branch gives 403 (tested), while a foreign-tenant property gives 404 (tested). Property-scoped workbooks then use `resolveCreatePropertyId` (existing): an unrestricted Owner with 2+ properties and none selected gets 400 "select a property", **never** "all properties" (tested). Jobs are bound to that property at creation. Object reads use `assertPropertyContextMatch` and return 404 on mismatch (tested: another branch's GM can neither open nor list the job, while the owning branch and an unrestricted Owner can).

## 21. Business-unit gating

Server-side, per request, reusing the exact pair `requireBusinessUnit` uses: `isBusinessUnitActiveForRequest(tenant, bu, property)` and `isBusinessUnitEntitled`. Tested: a tenant without Accommodation installed gets 403 on download and upload and `canUse: false` (`BUSINESS_UNIT_NOT_ACTIVE`) in the catalog; suspending Accommodation at the job's property immediately hides an existing preview (404) and blocks download (403), and reactivating restores access.

## 22. Frontend routes/pages

- New route `/dashboard/data-import` (`dashboard.data-import.tsx`) inside the existing `OpsShell` with the property switcher, `PageHeader`, `Panel`, shadcn `Badge`/`Button`/`Table`/`Tabs`/`Alert`, and existing `EmptyState`/`ErrorState`/`LoadingState`. No new UI library.
- Sidebar: "Data Import" under Management (OWNER/GM fallback; visibility by `properties` permission). The page asks the server which workbooks the user can actually use.
- Sections: validation-only banner; 1 · template list (Available / Not available here + reason / Coming later); 2 · property context display ("the property comes from your sign-in, never the file"), template download, file picker with client-side size check, Validate button; 3 · validation preview (status badge "Validated · not imported", counts, file/header issues, per-sheet tabs with a row table showing outcome badge, values, resolution, per-row issues, issues CSV download); validation history (reopen any preview); "What happens next".
- **There is no Import Now button, active or disabled.** The page states repeatedly that validated ≠ imported, and that a future import will re-validate and ask for confirmation.

## 23. UI states

Auth loading spinner; catalog/history/preview loading spinners; error states with retry; empty states (no templates for you, select a property first, no file validated yet, no history, empty sheet); upload in-progress ("Checking your file…"); success and rejection toasts; FAILED-file alert listing every issue; EXPIRED-preview alert; mobile layout (single column, horizontally scrollable tables, lower-priority history columns hidden at small widths); visible focus rings on the workbook selector and file drop area.

## 24. Test cases added (66)

`importTemplateAndParser.test.ts` (40, no DB): registry (13 workbooks, itemized worksheet counts, only Accommodation available, no protected columns); template (sheet names and order, very-hidden meta, workbook type + version, headers and required markers, frozen row, notes, Category dropdown and numeric validations to row 501, untouched template has no formulas or data rows, formula-looking org/property names stay text); preflight (non-xlsx extensions, spoofed CSV, OLE/legacy/password, truncated ZIP, non-workbook ZIP, external links, macros, encrypted entry, declared-size bomb, lying-size bomb, abnormal ratio, too many worksheets, excessive cells, real template accepted); stage 1 (formula rejected with sheet and cell, formula on non-data sheet, not-a-template, wrong type, old version, missing / extra worksheet, missing required / duplicate / protected headers, missing optional = warning, >500 rows, values outside columns); stage 2 (normalization, required fields, invalid decimals incl. currency / too many dp / zero / negative, invalid integers and enums, over-long text, Excel error values, example-like genuine rows not skipped); output sanitization (formula neutralization in CSV, file-name sanitization).

`importAccommodation.integration.test.ts` (26, real Postgres + real middleware over HTTP, real sessions): same-workbook and existing parent resolution with **operational row counts unchanged**; duplicate Room Type names; ambiguous existing Room Type; missing reference with hint; invalid parent; duplicate Room labels (workbook + existing); existing Room Type duplicate-skip; cross-property and cross-tenant references unresolvable; formula → FAILED job; spoofed → FAILED, oversized → 413; download OK; no-permission user denied download/upload (no job created)/history/preview; BU not installed denied + catalog reason; COMING_LATER/unknown → 404; forged branch context → 403; foreign-tenant property → 404; multi-property Owner must select; cross-property preview/history denied; cross-tenant preview/CSV/history denied; RLS read/write proofs; BU suspension re-check; CSV download; lazy expiry purge; duplicate-upload advisory; property-delete cascade under RLS; **regression: production-gated `POST /room-types` and `POST /rooms` still create (201) and duplicate label still 409**.

## 25. Test results

Import-I tests: **66/66 passed** (repeatedly; never failed in any run, including the contention-heavy ones).

## 26. Full regression results

- Final two consecutive full runs (`npx vitest run`, 12 files): **235/235 passed, then 235/235 passed** (169 pre-existing + 66 new). That includes WP-1 (incl. Case 17), WP-7 booked-rate snapshot (14/14), WP-2..WP-6, C1/C2 RLS and branch suites.
- Not concealed: earlier full runs during development on this memory-starved machine had **2–4 contention failures each in pre-existing WP-4/WP-5/WP-6/C1/C2 tests** (5 s timeouts, Prisma "Unable to start a transaction in the given time", a 5 s interactive-transaction expiry during fixture permission seeding). A control run of **only the original 10 suites** produced 22 such failures, then passed 169/169 on rerun, so the instability is environmental and pre-existing (see §3). To minimize my own contribution, the Import-I tests generate the template once per worker. No other suite, timeout, or assertion was changed.
- Fixture hygiene: the first Import-I run's teardown aborted (fixture had no BU-installation cleanup); the suite now removes its own installations, and the 3 orphaned tenants were deleted. 4 further orphaned fixture tenants left by *other* suites' contention-aborted teardowns during my runs were also removed (slug-guarded, using the repo's own `destroyTestTenant`). One orphaned fixture tenant from **2026-10-08** predates this work and was left untouched.

## 27. Backend typecheck

`npx tsc --noEmit`: clean (exit 0).

## 28. Frontend build/typecheck

`bun run build`: success (Data Import chunk 21.4 kB / 7.3 kB gz). `npx tsc --noEmit -p .`: clean (exit 0). ESLint: new files clean; `role-nav.tsx` unchanged at its pre-existing 30 prettier findings (my entry adds none). **Not done:** a manual in-browser walkthrough (it requires running the full app with a real login); the page is covered by build/typecheck and the backend contract it calls by HTTP tests.

## 29. Prisma validation

`npx prisma validate`: schema valid.

## 30. Migration status

`npx prisma migrate status`: 117 migrations, database schema up to date (local dev DB only).

## 31. Remaining limitations and documented discrepancies

1. Only Accommodation is available; 12 workbooks are registered as COMING_LATER (§8).
2. Worksheet count: the spec's headline says 25, but its itemized list is 28 (§9). Needs acknowledgement in the spec.
3. 500 rows / 5 MB and every preflight ceiling are **provisional**, not benchmarked (approval spec §22 benchmark still outstanding). Measured locally: template generation ~0.75 s cold, parse ~0.3 s, preflight ~16 ms for a template-sized file.
4. Validation is synchronous in the request (no worker), as approved. A 500-row file is fine at measured costs, but this is unbenchmarked on production hardware.
5. Preview retention is 7 days (provisional), with lazy expiry only. A never-reopened tenant's expired payloads persist until that tenant next reads its import history (no sweeper, per spec §8).
6. Date/boolean column types are not implemented (no Import-I column needs them).
7. Name matching is exact (case and spacing); case variants get a hint or warning only, by design.
8. Upload rate limit is per IP (house pattern); staff behind one hotel NAT share it (60 / 15 min).
9. `GET` reads may perform the lazy-expiry write (spec-sanctioned).
10. Frontend not manually exercised in a browser (§28).
11. WP-1 flake recommendation and the test-environment memory pressure need a decision (§3).

## 32. Import-II dependencies

- Add `ImportRowResult` and statuses `READY_FOR_CONFIRMATION`/`IMPORTING`/`COMPLETED`/`COMPLETED_WITH_ERRORS`/`CANCELLED` via an additive migration (`ALTER TYPE … ADD VALUE`).
- Confirmation must re-run §15's checks (auth, permission, BU, property scope, then full stage 1–4 re-validation of `previewPayload` against *current* DB state), and reject `EXPIRED`/`FAILED` jobs.
- Accommodation room type and room creation is currently inline in `accommodationPropertyRoutes.ts` (no service function, no `existingTx` parameter). Import-II needs these extracted into shared domain functions that accept `existingTx`, so manual and import paths share one validated write path (approval spec §9 / addendum A6).
- Benchmark (spec §22) before finalizing limits; enumerate `existingTx` coverage for later workbooks.
- Output-side error report for execution results (the sanitizer from §12 is reusable).

## 33. Files intentionally untouched

`backend/.payment-health-check.ts` and `backend/.payment-webhook-check.ts` were not executed, opened, modified, staged, or committed. Payment processing, reservation pricing (WP-7 snapshot), session revocation (WP-1), and all Room/RoomType/Staff/Payment/Reservation/Inventory models and routes are unchanged. `HOSPITALITY_CORE_EXCEL_IMPORT_ARCHITECTURE_AND_IMPLEMENTATION_PLAN.md` and `…_IMPLEMENTATION_APPROVAL_SPEC.md` were left untracked as found (not committed; the user's call). The project-root `CLAUDE.md` / `progress_razzo.html` (outside the repo) were not modified by this pass.

## 34. Git commit details

One local commit on `epic-1-business-platform`, parent `2188117`, message `feat: Excel import validation and preview foundation (Import-I)`, containing exactly the files in §4–§5 plus this report. (The hash is reported in the final response.)

## 35. Production untouched confirmation

No production system, database, credential, or deployment target was accessed. All database work (migration deploy, tests, fixture cleanup) was against the local Docker dev database `localhost:5435/hospitality_core`.

## 36. No push/deployment confirmation

Nothing was pushed. Nothing was deployed. Import-II was not started.
