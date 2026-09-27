# Hospitality Core
# Phase 2 — Role & Hotel Operations Blueprint

## 1. Document Status

**STATUS: PHASE 2 COMPLETE — ARCHITECTURE BASELINE**

This document is documentation/architecture synthesis only. No application behavior, Prisma schema, migration, route, permission, or frontend page was changed to produce it. Nothing in this document has been implemented.

**Completed blueprint domains (final):**
1. Foundational People / Role / Responsibility Architecture
2. Executive & Governance
3. HR & People
4. Finance & Accounting
5. Procurement, Stores & Inventory
6. Accommodation & Front Office
7. Housekeeping
8. Restaurant / Service / Kitchen
9. Bar & Lounge
10. Coffee Shop / Cafeteria
11. Shared F&B / High-Throughput Architecture
12. Spa & Wellness
13. Conference & Events
14. Pool & Recreation
15. Transportation / Airport Transfers
16. Gym & Fitness
17. Laundry
18. Maintenance & Engineering
19. Security
20. IT & System Administration
21. Shared Work Management, Workflow/Approval Engine, Final Enterprise RBAC Target, Role-Aware Workspaces & Navigation, Communications, Documents/Evidence, Customer/Guest Architecture, Cross-BU Commerce, Reporting & Analytics, Audit Architecture, Shift Handover, Master Organization Dashboard, Branch/Property Isolation, Configuration & Policy, Business Date/Time/Timezone, Performance/Reliability, Search, Bulk Operations, Editability vs Immutability, Alerts/Exception Management, Notification-vs-Work-vs-Approval, Domain State Machines, Integration Architecture, Privacy/Sensitive Data, Subscription/Entitlement, Master Data Governance, Deletion/Historical Integrity, Master Data vs Transactions vs Work vs Configuration, End-to-End Certification Scenarios, Final Workspace Hierarchy, Final Business-Unit Principle, Final UX Principle

**Nothing remains pending.** This is the final Phase 2 architecture baseline — every domain and cross-cutting concern named in Checkpoint C's brief is now documented (see section 73 for the completion gate self-check). **Checkpoint A's seven domains (1–7) and Checkpoint B's four F&B/tempo blueprints (8–11) are unchanged and fully preserved below**, exactly as delivered in their own checkpoints — this update only adds sections 29 onward (the nine remaining operational domains, then the full cross-domain platform architecture, then the final closing sections) and extends the existing Locked Decisions (section 27, now D1–D74) and Open Decisions (section 28) registers in place, without renumbering or rewriting anything that came before. Phase 2 being COMPLETE means the *target architecture* is now fully specified — it does **not** mean any of it is implemented; every CURRENT STATE note throughout this document (including the nine sections added here) remains a claim about the *existing repository*, verified against Phase 1/1.1 evidence or a direct schema read, never an implementation claim invented for this baseline.

## 2. Purpose

This document answers: *"What should Hospitality Core actually be capable of if it is to operate a real hospitality organization correctly?"* — not "what does the current code already support?" It is the **target operating architecture**, written so Phase 3 can later compare it against the real repository and classify each capability as REUSE EXISTING / EXTEND EXISTING / REORGANIZE EXISTING / BUILD NEW / DEPRECATE-REPLACE. That classification is explicitly **not** performed in this checkpoint, except where a CURRENT STATE note below already makes the answer unambiguous from verified Phase 1/1.1 evidence.

The target model is not constrained by what the current application happens to support. It is also not permitted to invent implementation claims about what already exists — every CURRENT STATE statement in this document is grounded in `HOSPITALITY_CORE_ROLE_DRIVEN_CURRENT_STATE_AUDIT.md`, `HOSPITALITY_CORE_PHASE_1_1_SECURITY_CONTAINMENT_REPORT.md`, or a direct read of `backend/prisma/schema.prisma` during this checkpoint's own preparation.

## 3. Relationship to Phase 1 / Phase 1.1

- **Phase 1** (`HOSPITALITY_CORE_ROLE_DRIVEN_CURRENT_STATE_AUDIT.md`) is the forensic current-state audit: 142 models, 195 routes, 50 modules, 2 CRITICAL and 18 HIGH/MEDIUM findings, and an explicit per-domain maturity table (section 50 of that report) ranging from OPERATIONAL WITH LIMITATIONS (Accommodation, Housekeeping, most BUs) through PARTIALLY IMPLEMENTED (Finance/Accounting, Position/Department, Roles/Permissions) to NOT IMPLEMENTED (a reusable workflow/approval engine) and PLACEHOLDER (Forecast).
- **Phase 1.1** (`HOSPITALITY_CORE_PHASE_1_1_SECURITY_CONTAINMENT_REPORT.md`) closed the two CRITICAL findings only: C1 (missing RLS on `work_assignments`/`staff_skills`/`staff_certifications`/`staff_availability`/`inventory_batches`) and C2 (branch privilege escalation via `Staff.primaryPropertyId` null-as-wildcard and one-sided `updateStaff` validation). It deliberately did not begin any role/operations redesign, and its own report explicitly deferred R3–R18 (the HIGH findings) and recorded that later RBAC design must examine whether `OWNER = bypass everything` should remain the final architecture.
- **This document (Phase 2)** is the target operating model those two reports set up for: Phase 1 established what exists and what's broken; Phase 1.1 made the existing foundation safe to build on; Phase 2 defines what "correct" looks like so Phase 3 can plan the gap.

This document does not contradict either report's verified evidence. Where the target model requires something Phase 1 found NOT IMPLEMENTED or PARTIALLY IMPLEMENTED, that is stated explicitly as a gap, not glossed over.

## 4. Core Architectural Principles

The target architecture distinguishes at least these concepts, which are related but **not interchangeable**:

- **PERSON / STAFF MEMBER** — the actual worker.
- **POSITION** — organizational responsibility (e.g. "Front Desk Agent").
- **SYSTEM USER** — the optional authentication identity.
- **ACCESS ROLE** — system authority.
- **SCOPE** — where that authority applies (property / business unit / department).
- **RESPONSIBILITY** — expected work, derived from Position.
- **WORK / TASK** — a concrete unit of work an event or responsibility generates.
- **WORKSPACE** — the tools, information, queues and actions presented to perform that work.

Canonical relationships:

```
POSITION        determines organizational responsibility.
ROLE            determines system authority.
SCOPE           determines where that authority applies.
RESPONSIBILITY  determines expected work.
WORKSPACE       presents the tools/information/queues/actions for that work.
SYSTEM USER     is the optional authentication identity.
STAFF MEMBER    is the actual worker.
```

Therefore, as non-negotiable target invariants:

- `StaffMember != User`
- `Position != Role`
- `Responsibility != Permission`
- `Task != Responsibility`
- `Workspace != Role`

**CURRENT STATE:** `StaffMember != User` already exists structurally (Phase D3.1 — `Staff` is the workforce entity, `Staff.userId` is nullable/optional, login is granted *from* an existing Staff record via `grantSystemAccess`, not the other way around; verified in `backend/src/modules/staff/staffService.ts`). Every other distinction in this list is **not yet first-class**: `Staff.jobTitle` is free text, not a Position entity; `User.role` is a single string field (one role per user, not an assignment collection); there is no Responsibility, Task, or Workspace model — "workspace" today means a role-gated frontend route tree (`web/src/lib/role-nav.tsx` per the Phase 1 evidence index), not a composed, role-aware surface per section 15.

## 5. Organization / Property / BU / Department Model

**CURRENT STATE (verified, preserve):** `Tenant` (organization) → `Property` (branch/physical location, tenant-scoped, RLS-enforced) → Business Unit installations (`BusinessUnitInstallation`, tenant- or property-scoped, against the code-defined `registry.ts` of 10 BUs) is real and operational. This is a genuinely strong foundation Phase 2 preserves rather than replaces.

**TARGET — Department vs Business Unit are not synonymous.** A Business Unit is a customer-facing operating line (Accommodation, Restaurant, Bar & Lounge, Coffee Shop/Cafeteria, Spa & Wellness, Conference & Events, Pool & Recreation, Transportation/Airport Transfers, Gym & Fitness, Laundry). A Department/function is an internal organizational grouping that may live *inside* a BU (Kitchen and Restaurant Service inside Restaurant) or exist as a *shared, cross-BU, property-level* function (Front Office, Housekeeping, Finance, HR, Procurement, Stores, Security, Maintenance/Engineering, IT, Management/Administration). The target model must be able to express both shapes without forcing every department under a single BU, and without forcing every BU to own its own copy of a shared department.

**CURRENT STATE / GAP:** Department is not a first-class model today — `Staff.primaryBusinessUnitId` is a free-string field against the BU registry (not a Department concept at all), and nothing in the schema represents "Front Office" or "Finance" as an organizational department independent of a BU. This is a genuine gap this blueprint records, not something already solved by `primaryBusinessUnitId`.

## 6. Staff / Position / User / Role / Scope Model

Target shape:

```
STAFF MEMBER
    |
    +-- Position Assignment(s)
    |      |
    |      +-- Primary Position
    |      +-- Additional Position
    |      +-- Acting / Temporary Position
    |
    +-- optional USER ACCOUNT
              |
              +-- Role Assignment A
              +-- Role Assignment B
              +-- Role Assignment C
              ...
```

Each Role Assignment carries its own role, property scope, business-unit scope, department scope where applicable, effective-from/effective-to dates, and temporary/acting status where applicable.

**CURRENT STATE / GAP, precisely stated:** Today, `Staff` has exactly one `primaryPropertyId` and one `primaryBusinessUnitId` (both nullable, single-valued, informational per the schema's own comment — "does not gate access by itself"), and `User` has exactly one `role: String` field matching a `Role.key`, resolved once per JWT session. There is no `PositionAssignment`, `RoleAssignment`, or any multi-valued scope/role structure anywhere in the schema. Phase 1.1's C2 fix operates entirely within this single-role, single-branch reality (see `getUserBranchScope` in `propertyContext.ts`) — it made the *existing* single-scope model fail-closed, it did not add multi-role/multi-position capability. Building the target model in section 7 below is squarely Phase 3+ work, not something Phase 1.1 already delivered.

## 7. Multi-Role & Multi-Position Architecture (Non-Negotiable)

Hospitality organizations vary dramatically in size. A large hotel may have separate employees for Front Office Manager, Reservations Agent, Front Desk Agent, Cashier, and Night Auditor; a small property may have one employee performing several of these functions. Hospitality Core must **not** assume one employee = one position, or one user = one role.

Example — Mary, in a small property:
- Position: Front Desk Agent, with an additional responsibility of Reservations.
- User roles: Front Desk Agent, Reservations Agent, Cashier.
- Scope: Chuka Property / Accommodation.
- No additional user account required — one Staff record, one User account, three Role Assignments.

Example — Jane, in a small property, as Accountant with Accountant + Accounts Receivable + Accounts Payable roles, where a larger organization would assign those to three different people.

The software must support **both** organizational models without changing the fundamental domain model between them. This is the single most load-bearing requirement in this entire blueprint: every later domain section (Executive, HR, Finance, Procurement, Accommodation, Housekeeping) defines *standard positions* as **composable templates**, never as mandatory individual employee records — see section 9.5/organizational flexibility notes repeated throughout.

**CURRENT STATE:** Not supported (see section 6's gap). This is recorded as a target requirement for Phase 3+, not implemented here.

## 8. Temporary / Acting Assignments

The target architecture must support temporary responsibility — e.g. "Mary is Acting Front Office Manager from 23 September to 30 September while Peter is on leave." Such an assignment must be capable of:
- having an effective start and effective end;
- granting appropriate temporary responsibilities;
- granting corresponding temporary access where approved;
- automatically expiring;
- preserving assignment history;
- preserving audit history.

**Not implemented in this checkpoint or any prior phase.** Documented here purely as a target requirement. Phase 1.1's `updateStaff` branch-authorization fix (section 14 of the Phase 1.1 report) has no concept of a time-bounded assignment at all — every `primaryPropertyId` write it validates is permanent until the next explicit write.

## 9. Segregation of Duties

Multiple roles are allowed, but must not destroy internal controls. The architecture needs configurable **Segregation of Duties / Conflict-of-Duties policies** — e.g. a journal creator normally may not approve their own journal; a supplier-payment creator normally may not approve their own payment; a storekeeper normally may not approve their own inventory adjustment; whether a Procurement Officer may both create a supplier and independently approve a high-value purchase is policy-controlled; whether a Room Attendant may inspect their own cleaned room may be allowed or denied depending on hotel size (see section 14.5).

The architecture must therefore distinguish **"the user has both permissions"** from **"the user may execute both sides of the same controlled transaction."** Small organizations need role consolidation; financial/security controls still need maker-checker protections where appropriate. This is recorded as a target requirement (see D11, section 27) — no segregation-of-duties enforcement exists anywhere in the current codebase today; the current model does not even have multiple roles per user to conflict in the first place (section 6).

## 10. Work Management Principle

Operational work must not be reduced to a generic "My Jobs" page. Work belongs in domain context: Front Desk gets an arrival queue, Housekeeping gets rooms-to-clean, Kitchen gets orders-to-prepare, Procurement gets requisitions/RFQs, Finance gets journals/reconciliation exceptions, and managers get approvals/escalations/coverage. A cross-system "My Work" aggregation may exist later, but does not replace domain workspaces. Work can originate from manual assignment, a recurring template, an operational event, an approval, an exception, or an escalation.

**CURRENT STATE (partial foundation worth preserving):** `WorkAssignment` (Phase 3, shared workforce foundation) already exists as exactly this kind of cross-BU "who's responsible for this, what's its status, when's it due" index — see the Phase 1.1 report's C1 section for its schema. It is domain-agnostic infrastructure a domain's own workspace can read from, not itself a generic task-list UI, which is the right shape per this principle. It is UI-thin today (see the Phase 1 audit's own note on "domain work assignments — real synchronization, status can diverge") and Phase 2's later domain checkpoints should specify what each domain's own workspace surfaces from it.

## 11. Approval / Workflow Principle

Multiple domains independently need a shared workflow/approval foundation: leave, transfer, role/access requests, purchase requisitions, POs, supplier approval, inventory adjustment, wastage, journals, supplier payments, refunds, discounts, cash variances, room overrides, expenses, period reopening. This is **not implemented in this checkpoint** — it is recorded as a cross-cutting target requirement for later Phase 2 synthesis ("final workflow/approval synthesis," per section 1's pending list). Likely target concepts: `ApprovalWorkflow`, `ApprovalStep`, `ApprovalRequest`, `ApprovalDecision`, `Threshold`, `Scope`, `MakerCheckerRule`, `Escalation`, `Delegation`, `Audit`.

**CURRENT STATE:** No workflow/approval engine exists (Phase 1 audit, section 50: "Reusable workflow/approval engine — NOT IMPLEMENTED — Isolated decisions only"). Every approval-shaped interaction in the current app (e.g. leave request decision, PO status) is a bespoke status field on its own model, not an instance of a shared engine.

---

## 12. Executive & Governance

Standard positions (composable templates, not mandatory employees — see section 7): **Organization Owner/Director**, **General Manager**, **Operations Manager**.

### 12.1 Owner / Director

Purpose: governance, ownership authority, strategic oversight, organizational accountability. The Owner's attention centers on organization/property/BU performance, financial position, cash, AR/AP, budgets, major approvals, operational risks, unusual refunds/discounts, stock losses, cash variances, privileged access, branch compliance, management performance, and investment decisions.

Target workspace: **Executive / Organization Dashboard**, surfacing consolidated organization performance, property comparison, BU performance, financial position, cash position, receivables/payables, budgets, approvals, major operational exceptions, risks, privileged-access information, and a management action queue. The Owner should not need to open Kitchen Orders to understand Restaurant performance.

**CURRENT STATE — do not change in Phase 2 documentation or beyond without explicit review:** The existing `OWNER` bypass behavior (`Role.bypassesPermissionChecks: true`, the same flag Phase 1.1 relied on as the one legitimate source of organization-wide authority) was **deliberately preserved** during Phase 1.1 containment and must not be altered by this document or silently by any later phase. This blueprint records, as an **open question for later RBAC design** (not a decision made here), whether `OWNER = bypass everything` should remain the final architecture: ultimate organizational authority does not necessarily mean silent mutation authority over every transaction, and posted journals, completed cashier transactions, and other controlled records should use proper reversal/audit controls even for highly privileged users (see D15, section 27).

### 12.2 General Manager

Purpose: run a property/business successfully. Target workspace: **Property Management / Operational Command Centre**, surfacing occupancy, arrivals, departures, in-house guests, rooms out of service, room readiness, restaurant covers/service, guest issues, critical maintenance, staffing shortages/absence, revenue, cash variance, stock exceptions, events, transport, and critical operational alerts. A GM attention queue should surface items such as an unresolved guest complaint, a cashier variance, emergency maintenance, a high-value purchase request, a staffing shortage, an arrival whose room isn't ready, an unusual refund, or a stock variance. The GM can drill into operations but is not modeled as merely "140 permission keys."

**CURRENT STATE:** GM exists today as a role key (`roleCatalog.ts`) with `bypassesPermissionChecks: false`, seeded with broad operational grants but no dedicated command-centre workspace — the Phase 1.1 report itself notes GM's branch scope previously relied entirely on the C2 null-as-wildcard bug rather than an intentional design (now closed fail-closed). A genuine GM command-centre workspace does not exist and is target-only.

### 12.3 Operations Manager

Purpose: coordinate daily operations across departments and BUs. Target workspace surfaces operational status by BU, staffing/coverage, open escalations, guest-service failures, maintenance, room readiness, F&B service, event readiness, transport schedules, stock/service interruptions, department handovers, operational checklists, and cross-department dependencies. The Operations Manager should not automatically have unrestricted accounting administration.

**CURRENT STATE:** No Operations Manager role or workspace exists today. Target-only.

### 12.4 Executive Platform Capabilities (target concepts, not implemented)

Executive Exception Centre; Management Approval Inbox; Operational Escalation System; Cross-Department Operational Dashboard; Management Handover; Department Readiness; Daily Operations Brief; Manager Action Queue; Budget vs Actual; Operational KPI Framework; Privileged Access Review; Management Notifications.

---

## 13. HR & People

HR must become a real People & Workforce domain, answering: who works here, where, in what position, under which manager, with what responsibilities, in what employment state, and affected by which current workforce processes.

Standard positions: **HR Manager**, **HR Officer**. Managers from other departments also participate in scoped workforce management (approving their own team's leave, transfers, etc.).

**CURRENT STATE (Phase 1 audit, section 50):** "Staff + optional login — OPERATIONAL WITH LIMITATIONS — Separation exists, lifecycle/access gaps." "Position/department — PARTIALLY IMPLEMENTED — Title text, no normalized domain." "HR/workforce — PARTIALLY IMPLEMENTED — Profiles/shifts/leave, incomplete lifecycle." `Staff`, `StaffShift`, `LeaveRequest`, `StaffSkill`, `StaffCertification`, `StaffAvailability` already exist and are real, tenant-isolated (Phase 1.1 closed the RLS gap on the last four) foundations this blueprint builds on rather than replaces.

### 13.1 HR Workspace (target)

Overview, Employees, Organization Structure, Departments, Positions, Assignments, Onboarding, Scheduling, Attendance, Leave, Performance, Training & Certifications, Employee Records, Transfers, HR Cases/Disciplinary, Offboarding, Workforce Reports, HR Settings. Dashboard should include active employees, on duty, absent, on leave, late, open positions, leave requests, expiring certifications, incomplete onboarding, contracts approaching expiry, understaffed departments, missing required documents, workforce distribution, and shift coverage.

**CURRENT STATE:** No such consolidated HR workspace exists; HR-shaped functionality is spread across the Staff module and shift/leave routes with no unifying dashboard.

### 13.2 Employee Master

Target employee data (grouped, not necessarily one flat table): Identity, Employment, Organizational Assignment, Professional Information, System Identity — employee number, identity/contact information, emergency contact, employment type, employment status, hire date, probation, contract information, termination information, property assignment(s) (plural — target), BU assignment(s) (plural — target), department, position(s) (plural — target), reporting manager, skills, certifications, training, optional User account. Sensitive information must not be unnecessarily exposed.

**CURRENT STATE:** `Staff` already has most of the *single-valued* fields here (employeeNumber, jobTitle as free text, phone, email, hireDate, employmentStatus enum, managerId, primaryPropertyId, primaryBusinessUnitId, responsibilities as a free string array, skills/certifications/availability as real related tables). It has no *plural* assignment structure (section 6/7's gap), no contract/probation/termination-detail fields, and no emergency-contact fields.

### 13.3 Position (target — first-class)

Position becomes first-class: e.g. "Front Desk Agent," Department: Front Office, Default BU: Accommodation, Reports To: Front Office Supervisor, Responsibility Template: `FRONT_DESK_AGENT`, Recommended Access Template: `FRONT_DESK_AGENT`. **Position does NOT automatically equal Role** — creating/assigning a Position must not automatically grant arbitrary system authority (this is the same principle Phase 1.1's C2 fix enforces at the branch-scope layer: authority must be explicit, never an accidental side effect of an unrelated assignment).

**CURRENT STATE:** No Position entity exists; `Staff.jobTitle` is free text with no relationship to Department, default BU, reporting line template, or an access-template suggestion.

### 13.4 Assignment History (target)

Employee history must not be overwritten. Target `StaffAssignment` preserves property, BU, department, position, supervisor, effective-from, effective-to, assignment type, as a historical record. Transfers close the old assignment and create a new one.

**CURRENT STATE:** `Staff.primaryPropertyId`/`primaryBusinessUnitId`/`managerId` are mutable single fields with no history table — a transfer today is an in-place field update (exactly the shape Phase 1.1's C2 fix had to harden authorization around, since it's the only mechanism that exists). No assignment history is preserved anywhere in the current schema.

### 13.5 Multiple Assignments (target)

Staff may have a primary assignment, a secondary assignment, an acting assignment, and a shared-service assignment — e.g. a Maintenance Technician who belongs to Engineering but supports several BUs. Not implemented today (section 6/7).

### 13.6 Onboarding (target flow)

New Hire → Employee Created → Employment Details → Position Assigned → Property/BU/Department Assigned → Manager Assigned → Required Documents → Required Certifications → Training/Orientation → does employee need system access? → if yes, provision User → suggest appropriate access template → approval where required → activate → Employee ACTIVE.

**CURRENT STATE:** `createStaff` + `grantSystemAccess` (Phase D3.1, both touched by Phase 1.1's C2 fix) implement the mechanical "create a workforce fact, optionally grant login" two-step, but none of the surrounding workflow (documents, certifications, training, access-template suggestion, approval gating for privileged roles) exists. `grantSystemAccess` already refuses to provision `bypassesPermissionChecks` roles (OWNER/AI_SERVICE) directly — a real, narrow precedent for "some access needs a different path," worth preserving into the target approval-gated flow rather than replacing.

### 13.7 Access Provisioning (target)

HR and access management integrate but are not identical — e.g. Position "Restaurant Cashier" may *suggest* Restaurant Cashier access, while highly privileged access (Owner, Finance Manager, Organization Administrator) should require appropriate approval. Not implemented today; no access-template/suggestion concept exists.

### 13.8 Transfers (target — a workflow, not a field edit)

Current Assignment → Transfer Request → Destination Property/BU/Department → New Position → Effective Date → Approval → Old Assignment Closed → New Assignment Created → Access Re-evaluated. Access to the old property/BU must not silently survive when no longer justified.

**CURRENT STATE / important nuance:** this "access re-evaluated" requirement is *exactly* what Phase 1.1's C2 fix already enforces at the point of the field edit itself (`updateStaff` now validates the *new* `primaryPropertyId` against the actor's own authority, closing the specific privilege-escalation shape a transfer-as-field-edit allowed). Phase 1.1 made today's only transfer mechanism (a direct field write) safe; it did not build the target workflow (request → approval → closed/new assignment pair) described here. The two are compatible — the target workflow's final step can call the same now-hardened `updateStaff` path — but they are not the same piece of work, and Phase 3 should not assume the workflow already exists because the field-write path is now secure.

### 13.9 Offboarding (target flow)

Termination/Resignation → Last Working Date → Outstanding Work → Handover → Company Property Return → Financial Clearance where applicable → Revoke Operational Assignments → Revoke/Suspend System Access → Close Future Shifts → Final HR Review → Employee INACTIVE.

**CURRENT STATE — explicit known gap (Phase 1 audit, finding R3 HIGH, still deferred by Phase 1.1):** "Termination only updates Staff; `requireAuth` trusts JWT role; suspension checked at login. Revocation/demotion/termination are not a coordinated session lifecycle." Today's `updateStaffStatus` sets `employmentStatus: TERMINATED` on the Staff row only — it does not revoke the linked User's active session, close future shifts, or run any of the other steps above. This is a real, currently-live gap the target flow must close; Phase 1.1 explicitly deferred it as R3.

### 13.10 Scheduling / Attendance / Leave

Preserve and evolve the existing shift/attendance/leave foundations. Target scheduling: shift templates, recurring schedules, rosters, availability, coverage, swaps, replacements, overtime warnings, conflict detection. Target attendance statuses: Scheduled, Clocked In, Late, Absent, On Leave, Off Day, Clocked Out, Overtime, Missed Clock-Out, Corrected (corrections require reason/audit and possibly approval). Target leave: leave types, entitlement, balances, accrual where applicable, request, manager review, HR review where required, coverage warning, approval/rejection, cancellation, calendar, return-to-work where applicable.

**CURRENT STATE:** `StaffShift` and `LeaveRequest` exist (Phase 1 audit: "HR/workforce — PARTIALLY IMPLEMENTED — profiles/shifts/leave, incomplete lifecycle"); shift templates, rosters, swap/replacement workflows, attendance-correction audit, leave accrual/balances, and coverage warnings are gaps against this target.

### 13.11 Responsibility vs Task

A Responsibility ("ensure scheduled arrivals are processed correctly") is not the same as a Task/work item ("prepare reservation RZ-4821 for today's 14:00 arrival"). Responsibilities may generate operational work based on events. Do not reduce all responsibilities to generic tasks (ties directly to section 10's Work Management Principle). Neither Responsibility nor Task exist as first-class concepts today — `Staff.responsibilities` is a free-string array with no relationship to generated work.

### 13.12 Performance / Training / Certification

Target performance capabilities: review periods, goals, feedback, employee comments, competencies, training needs, improvement plans, achievements, relevant operational metrics — informing human review, not automatically making employment judgments. Certification examples: driver licence, lifeguard certification, first aid, food handling, therapist qualification, security certification, with expiry warnings and configurable assignment restrictions.

**CURRENT STATE:** `StaffCertification` exists (with `status: ACTIVE/EXPIRED/REVOKED` and `expiryDate`) and is now RLS-protected per Phase 1.1 — a real foundation for expiry warnings. No performance-review, goals, or training-needs model exists at all.

### 13.13 HR Cases / Documents

HR cases may contain incident, employee, category, evidence, employee response, actions, decision, follow-up, status — access must be highly restricted. Documents should support sensitivity classification (e.g. GENERAL, MANAGER_VISIBLE, HR_CONFIDENTIAL, EMPLOYEE_VISIBLE, FINANCE_CONFIDENTIAL). Not implemented today; no HR case or document-sensitivity model exists.

### 13.14 HR Reporting (target)

Headcount; property/BU/department headcount; turnover; attendance; lateness; absenteeism; overtime; leave; staffing; contract expiry; certification expiry; training; workforce distribution; vacancies; onboarding/offboarding; transfers. Not implemented today as a dedicated reporting surface.

---

## 14. Finance & Accounting

Accounting must become a genuine double-entry financial subsystem. Conceptual chain:

```
OPERATIONS → PAYMENT / COMMERCIAL EVENT → ACCOUNTING EVENT → POSTING RULE → JOURNAL → GENERAL LEDGER → SUBLEDGERS / CONTROL → FINANCIAL STATEMENTS
```

Operations are not accounting. Payment is not automatically revenue. A PO is not an expense. An invoice is not a payment. A deposit is not necessarily revenue.

**CURRENT STATE (Phase 1 audit, section 50): "Finance/accounting — PARTIALLY IMPLEMENTED — Payments/expenses/reporting, no ledger."** Confirmed directly against `backend/prisma/schema.prisma` during this checkpoint's preparation: there is **no** `Journal`/`GeneralLedger`/`Account`(chart-of-accounts)/`CustomerAccount`/`CashierSession`/`RatePlan` model anywhere in the schema. What exists is `Payment` (a generic, per-Business-Unit sale/payment record with a soft `referenceType`/`referenceId` pointer to whichever order generated it, `propertyId`/`businessUnitId` required, `reservationId` optional) and `ReservationCharge` (a bare `description` + `amount` line against a reservation — not a typed, sourced folio line as section 14.16 describes). This is the single largest gap between current state and target in this entire blueprint, and every subsection below is therefore, almost entirely, TARGET rather than CURRENT STATE unless explicitly marked otherwise.

### 14.1 Standard Finance Positions

Finance Manager/Financial Controller, Chief Accountant, Accountant, Accounts Payable Officer, Accounts Receivable/Credit Control Officer, Cashier, Night Auditor, Internal Auditor/Auditor — composable templates (section 7); smaller hotels combine them, segregation-of-duties rules still apply (section 9).

### 14.2 Finance Manager

Owns financial governance, accounting policy, financial reporting, cash management, budgets, AR/AP oversight, reconciliation, period close, sensitive financial approvals, tax oversight, financial controls. Target dashboard: revenue, cash collected, M-Pesa, card, receivables, payables, reconciliation exceptions, cashier variance, supplier invoices due, journal approvals, bank differences, overdue customer accounts, inventory financial exceptions, period status, P&L, budget vs actual, cash position.

### 14.3 Chief Accountant

Owns accounting integrity: Chart of Accounts, journal review, reconciliations, accounting periods, revenue recognition, inventory accounting, GL/subledger reconciliation, Trial Balance, financial statements, close process, accounting exceptions.

### 14.4 Accountant

Target workspace: Accounting Overview, Journal Entries, General Ledger, Accounts, Cash & Bank, Reconciliations, Revenue, Expenses, Inventory Accounting, Fixed Assets, Tax, Trial Balance, Period Close, Financial Reports, Accounting Exceptions.

### 14.5 Chart of Accounts

Must be configurable and hierarchical. Conceptual categories: Assets, Liabilities, Equity, Revenue, Cost of Sales, Operating Expenses, Other Income/Expense. Illustrative hospitality-specific defaults (not universal truth, not to be hardcoded): Cash, M-Pesa Clearing, Card Clearing, Bank, AR, Inventory, Prepayments, Fixed Assets, Accumulated Depreciation, AP, Tax Payable, Guest Deposits/Unearned Revenue, Accruals, Accommodation Revenue, Restaurant Revenue, Bar Revenue, Spa Revenue, etc.

### 14.6 Accounting Dimensions

Support Tenant, Property, Business Unit, Department, Cost Centre, Account, Customer/Supplier where relevant, Source Transaction, Accounting Period — enabling e.g. "Restaurant P&L at Property A" without a separate ledger per BU.

### 14.7 Double Entry

Every posted journal must satisfy total debits = total credits. Operational systems generate accounting events. Example — a Restaurant sale: `DR payment/clearing account`, `CR Restaurant Revenue`, `CR Tax Payable`; associated inventory consumption: `DR Cost of Food Sold`, `CR Restaurant Inventory`. Exact posting rules are configurable accounting architecture, not fixed by this document.

**CURRENT STATE:** Inventory movements already carry a real cost snapshot (`InventoryMovement.unitCostAtMovement`, and `recordMovement`'s FEFO batch draw-down, both verified during Phase 1.1's C1 work) — a genuinely useful input for the target's COGS posting rule, even though no journal/GL consumes it yet.

### 14.8 Journal Lifecycle

Target: `DRAFT → SUBMITTED → APPROVED → POSTED`; correction is `POSTED → REVERSAL ENTRY` — posted journals are never silently edited. Most journals are generated automatically from operational events; manual journals exist for legitimate accounting adjustments. Not implemented today (no Journal model exists).

### 14.9 Accounts Payable

Target: Operational Need → Purchase Requisition → Approval → Purchase Order → Goods/Service Received → Supplier Invoice → Three-Way Match → AP → Payment Due → Payment Approval → Payment → Reconciliation. Procurement decides what/from whom; Stores confirms what was received; AP confirms what is owed; Finance controls payment.

**CURRENT STATE:** `Supplier`, `SupplierItem`, `PurchaseOrder`, `PurchaseOrderLine` exist (confirmed in schema). There is no Purchase Requisition, no Goods Receipt as a distinct record from the PO/inventory receive flow, no Supplier Invoice, no Three-Way Match, and no AP model — see section 15 for the full procurement-side gap detail.

### 14.10 Accounts Receivable

Target: Customer Account → Service/Invoice → Receivable → Payment(s) → Allocation → Balance, supporting corporate customers, travel agencies, NGOs, government, conference/event customers, approved long-stay accounts, other credit customers. **Guest != CustomerAccount** — the guest may consume the service while a company is financially responsible. Not implemented today; no CustomerAccount/AR model exists — every current `Payment` is tied to a reservation/BU order directly, with no concept of a third-party billing party.

### 14.11 Deposits

Deposits must be financially distinguishable from earned revenue: `DR cash/bank/clearing`, `CR guest deposit liability` at receipt, recognized later per accounting policy. Not implemented today — no deposit-liability concept exists distinct from a regular Payment.

### 14.12 Cashier Control

Target: Open Shift → Opening Float → Transactions → Refund/Void according to authority → Cash Drops where applicable → Close Shift → Expected Cash → Physical Count → Variance → Explanation → Approval. `CashierSession` becomes first-class; payment method (cash/M-Pesa/card) is not the same thing as the physical cash drawer, and each tender reconciles separately.

**CURRENT STATE:** No `CashierSession` model exists. Refund/discount attribution already exists at the Payment level (`Payment.discountedBy`/`refundedBy` Staff relations, per the schema read during Phase 1.1) — a useful attribution primitive the target cashier-session model can build on, but it is not itself a session/float/variance system.

### 14.13 Payment / Provider Reconciliation

Target lineage: Hospitality Core Payment ↔ Razzo Pay transaction ↔ provider transaction ↔ settlement ↔ bank/clearing account ↔ GL, detecting missing transactions, amount mismatches, duplicates, failed payments, reversals, refunds, unsettled payments, settlement fees, delayed settlement. **Payment status != accounting settlement status.**

**CURRENT STATE — important pre-existing-work note:** a RazzoPay payment-provider integration is already in progress in the repository as pre-existing **uncommitted** work (see Phase 1.1 report, section 2 — `razzoPayClient.ts`, `razzoPayWebhookRoutes.ts`, related migrations), which this document does not evaluate or depend on, and which Phase 1.1 explicitly left untouched. Phase 3 should treat that in-progress work as a real input when it reaches this subsection's gap analysis, rather than assuming a clean slate.

### 14.14 Night Audit

Night Audit is hotel business-day closure: unresolved arrivals, no-shows, departures, room status, folios, unposted charges, room charges, rate discrepancies, cashier sessions, payment reconciliation, outstanding balances, discounts/complimentary stays, business-date roll, daily reports. The target architecture may require a **hotel business date** separate from the server clock/calendar date. Not implemented today; no Night Audit process or hotel-business-date concept exists.

### 14.15 Auditor

Requires broad read visibility but weak mutation authority — GL, journals, source transactions, payments, refunds, discounts, voids, POs, supplier invoices, inventory movements, stock adjustments, cashier sessions, approvals, access changes, audit events, financial statements, reconciliations, generally without mutation rights over those source records. No Auditor role or read-only-broad-scope mechanism exists today.

### 14.16 Transaction Lineage

A financial transaction must be traceable to source, e.g. `Journal → Accounting Event → Payment → Restaurant Order → Order Lines → Employee → Table → Cashier → Provider Transaction`, or `AP → Supplier Invoice → Goods Receipt → PO → Requisition → Department Request`. Not implemented today as a queryable lineage — `Payment.referenceType`/`referenceId` is a real, deliberate soft-reference precedent worth preserving into the target's own lineage design, but it stops at one hop, not the full chain.

### 14.17 Periods / Close

Target: `OPEN → SOFT CLOSE → CLOSED`; closed periods do not accept ordinary backward posting; reopening requires elevated authority and audit. Month-end checklist may include cashier sessions, bank reconciliation, M-Pesa/card settlement, AR, AP, inventory, COGS, depreciation, accruals, tax, suspense, Trial Balance, financial statements. Not implemented today; no AccountingPeriod concept exists.

### 14.18 Inventory Accounting / Fixed Assets / Budget

Target inventory accounting: valuation, COGS, wastage, stock adjustment, purchase cost (exact valuation method is an **open decision**, section 28). Target fixed assets: asset register, acquisition cost/date, property, department/BU, custodian, useful life, depreciation, NBV, maintenance, disposal. Target budgeting: property/BU/department-cost-centre/account/period dimensions, with Budget vs Actual. None of Fixed Assets, Budget, or formal inventory valuation exist today; inventory *movement* tracking (with unit-cost snapshotting) does, per section 14.7's current-state note.

### 14.19 Tax

Target: configurable tax codes, rates, inclusive/exclusive, exemptions, input/output tax, tax payable, reports. This document deliberately does **not** guess current jurisdiction-specific eTIMS/KRA implementation requirements — that is an open decision (section 28), and CLAUDE.md's own tech-stack section already names KRA eTIMS as a target integration for compliant receipts without specifying its accounting-architecture integration here.

### 14.20 Financial Reports

Target: Trial Balance, Profit & Loss, Balance Sheet, Cash Flow, AR Aging, AP Aging, Property P&L, BU P&L, cost-centre reporting, consolidated organization reporting. None exist today beyond ad-hoc payment/expense reporting (Phase 1 audit: "Finance/accounting — PARTIALLY IMPLEMENTED").

---

## 15. Procurement, Stores & Inventory

Separate concerns: **Department/BU** decides what is needed; **Procurement** decides where/how to buy it; **Stores** tracks what was received/held/issued; **Finance/AP** tracks what is owed/paid.

**CURRENT STATE:** Phase 1 audit, section 50: "Procurement — PARTIALLY IMPLEMENTED — PO receipts/returns, no full requisition/AP cycle." "Inventory — OPERATIONAL WITH LIMITATIONS — Movement/count/transfer foundation." Confirmed in schema: `Supplier`, `SupplierItem`, `PurchaseOrder`, `PurchaseOrderLine` exist; `InventoryItem`, `InventoryMovement`, `InventoryBatch` (RLS-fixed in Phase 1.1), `StockCount`/`StockCountLine`, `InventoryTransfer`, `Equipment` exist (per the Phase 1.1 report's own note on the prior `20260911060000` RLS-gap migration covering several of these). No Purchase Requisition, RFQ/Quotation, Goods Receipt as its own record, Supplier Invoice, or Three-Way Match model exists.

### 15.1 Target Procurement Flow

Operational Need → Purchase Requisition → Approval → Procurement Review → RFQ / permitted direct purchase → Quotations → Comparison → Supplier Selection → Purchase Order → PO Approval → Delivery → Goods Receipt → Inspection → Stock Receipt → Supplier Invoice → Three-Way Match → AP → Payment Approval → Payment → Reconciliation, with controlled variants: normal, emergency, petty cash, contract supplier, recurring, service procurement, CAPEX.

### 15.2 Standard Positions

Procurement Manager, Procurement Officer, Stores/Inventory Manager, Storekeeper. Department/BU managers participate as requesters/approvers.

### 15.3 Purchase Requisition

A requisition means "we need something" — it does **not** mean "we owe a supplier." Target capture: requester, property, BU, department, required date, reason, items/services, quantity, priority, status, budget context where available. Approval rules configurable by amount, category, BU, property, urgency, CAPEX, budget. Not implemented today.

### 15.4 RFQ / Quotation

Support RFQ, supplier quotations, quotation expiry, unit/total price, tax, delivery, lead time, payment terms, quality/compliance, historical pricing, recommendation, selection reason. Lowest price is not automatically the correct supplier. Not implemented today.

### 15.5 Supplier

Target profile: identity, contacts, tax/compliance data, payment terms, currency, credit, lead time, MOQ, delivery schedule, categories, items, BUs/properties served, price lists, approval status, contracts, documents, performance, purchase history, financial/AP relationship, duplicate prevention, and a lifecycle of `PROSPECTIVE → UNDER_REVIEW → APPROVED → ACTIVE → SUSPENDED → INACTIVE`.

**CURRENT STATE:** `Supplier`/`SupplierItem` exist with a real category/item catalog relationship, but no lifecycle status, compliance/contract/document, or performance-history fields — a real, if partial, foundation.

### 15.6 Purchase Order

PO means "we authorized this purchase," not "we paid for this." Potential lifecycle: `DRAFT → SUBMITTED → APPROVED → SENT → PARTIALLY_RECEIVED → RECEIVED → CLOSED → CANCELLED`. Do not conceptually treat PAID as the core PO state — payment belongs to AP/Finance (section 15.7).

**CURRENT STATE:** `PurchaseOrder`/`PurchaseOrderLine` exist with receipt/return functionality per the Phase 1.1 report's baseline notes ("PO receipts/returns" already operational per the Phase 1 audit), a real foundation to extend rather than replace.

### 15.7 Separate Records (preserve this distinction)

PO = authorized purchase; Goods Receipt = what arrived; Supplier Invoice = what the supplier says is owed; Payment = what was paid. Today only PO (with an inline receipt mechanism, not a separate Goods Receipt record) and Payment exist; Supplier Invoice does not.

### 15.8 Stores

Stores owns physical stock custody. Target areas: Stock Overview, Goods Receiving, Internal Requests, Issues, Transfers, Returns, Counts, Adjustments, Wastage, Batches/Expiry, Reorder, Locations, Equipment, Reports.

**CURRENT STATE:** Batches/expiry (`InventoryBatch`, FEFO draw-down, sweep-expired — all directly touched by Phase 1.1's C1 fix), Counts (`StockCount`/`StockCountLine`), Transfers (`InventoryTransfer`), Equipment already exist. Internal Requests as a distinct department-facing workflow, multi-level Locations (below), and a consolidated Stores workspace do not.

### 15.9 Inventory Locations (target)

More precise location structures, e.g. `Property → Main Store → Dry Store/Cold Room/Freezer`, `Restaurant → Kitchen Store`, `Bar → Bar Store`, `Housekeeping → Linen/Amenities`, `Spa → Treatment Store`, kept configurable for smaller properties. Not implemented today — `InventoryItem.propertyId`/`businessUnitId` is the only location granularity that exists.

### 15.10 Goods Receipt (target)

Capture ordered/received/accepted/rejected quantity, reason, condition, batch, expiry, serial where relevant, inspection information — only accepted quantities become usable inventory. Today's PO-receipt flow does not distinguish received-vs-accepted-vs-rejected as separate recorded facts.

### 15.11 Internal Stock Request (target)

`BU/Department Request → Approval where required → Store Issue → Receiving Department acknowledgement`, for traceable stock movement. Not implemented today (movements are recorded, but not as the result of a traceable department-initiated request).

### 15.12 Inventory Movement Reasons

Target reasons: SALE/RECIPE, SERVICE CONSUMPTION, INTERNAL ISSUE, WASTAGE, DAMAGE, EXPIRY, TRANSFER, MAINTENANCE USE, STAFF USE, GUEST AMENITY, ADJUSTMENT — inventory should not simply disappear.

**CURRENT STATE:** `InventoryMovementType` already includes a real, fuller taxonomy (RECEIVED, CONSUMED, WASTAGE with DAMAGE/BREAKAGE/SPOILAGE/COMPLIMENTARY_USE/LOSS/THEFT sub-causes per the Phase 4/D-inventory schema comments read during Phase 1.1's C1 work, plus EXPIRY) — this is already close to the target and should be extended, not replaced.

### 15.13 Recipe / Service Consumption

Restaurant recipes consume ingredients; other services may consume materials — Spa treatment → oils/consumables, Housekeeping → amenities/chemicals, Laundry → detergent/chemicals. The target inventory architecture must support operational consumption beyond POS sales.

**CURRENT STATE:** Restaurant recipe-driven consumption already exists (`recordMovement`'s design explicitly supports being called from `kitchenService.ts`'s recipe-driven auto-consumption, per the code comment read during Phase 1.1). Spa/Housekeeping/Laundry consumption wiring is a later-checkpoint domain concern (sections 8–16 of this document's pending list), not evaluated here.

### 15.14 Wastage / Adjustments / Counts

Wastage captures item, quantity, reason, employee, value, evidence, approval where required. Stock adjustment records system quantity, physical quantity, variance, reason, requester, approver — never silently overwriting current stock. Stock counts support created, snapshot/freeze, count, recount, review, approval, adjustment posting, and potentially blind counts.

**CURRENT STATE:** Wastage-type recording and stock counts already exist as real, recent functionality (per this repository's own pre-existing uncommitted-work inventory noted in the Phase 1.1 report: "Wire wastage type, return-to-supplier, and expired-stock sweep into the UI" appears in recent commit history) — approval gating and blind-count support are gaps against the target.

### 15.15 Reorder (target)

Reorder planning uses on hand, reserved, available, par, reorder point, consumption, open POs, lead time, upcoming demand; low stock may *suggest* a requisition, never automatically purchase unless explicitly configured. `InventoryItem.parLevel`/low-stock event publishing already exists (verified in `inventoryService.ts` during Phase 1.1's C1 work) as a real trigger point the target reorder-suggestion logic can build on.

### 15.16 Equipment / Fixed Asset Distinction

Distinguish Consumable Inventory, Reusable Operational Equipment, and Fixed Assets — different lifecycles. `Equipment` exists as a model today (per section 15 current-state note); Fixed Assets do not (section 14.18).

### 15.17 Returns / Service Procurement / CAPEX (target)

Supplier returns: receipt → return → inventory reduction → credit note → AP adjustment (return-to-supplier already exists per section 15.14's note; credit-note/AP-adjustment linkage does not, since AP itself doesn't exist yet). Service procurement and CAPEX flows as described are not implemented.

### 15.18 Three-Way Match (target)

Match Purchase Order, Goods Receipt, and Supplier Invoice; flag quantity/value exceptions before AP payment. Not implemented today — none of Goods Receipt-as-its-own-record, Supplier Invoice, or AP exist yet (see 15.7/14.9).

---

## 16. Accommodation & Front Office

Accommodation is already relatively mature. The target here is to preserve strong existing foundations and complete the hotel operating lifecycle.

**CURRENT STATE (Phase 1 audit, section 50): "Front Office — PARTIALLY IMPLEMENTED — Real stays/folio; moves/extensions/handover/close missing."** This is the audit's own framing, and this blueprint does not soften it: the reservation ledger, exclusion-constraint-based no-double-booking guarantee, and Redis room-night hold (all named in CLAUDE.md's own architecture decisions and confirmed as real, operational foundations by the Phase 1 audit's "Existing Components Worth Preserving" list) are genuinely strong and preserved as-is by this blueprint. Room moves, extensions, front-office handover, and folio-as-subledger (see 16.12) are real, named gaps.

Standard positions: Accommodation Manager, Front Office Manager, Front Desk Agent, Reservations Agent, Concierge/Guest Services — composable per section 7.

### 16.1 Complete Stay Lifecycle (target)

```
Inquiry → Availability → Quote → Reservation → Guarantee/Deposit → Pre-arrival →
Room Assignment → Arrival → Registration → Check-in → In-house →
(Charges / Requests / Payments / Room Move / Extension) → Pre-departure →
Folio Review → Settlement / approved AR routing → Checkout → Room DIRTY →
Housekeeping → READY → Post-stay
```

### 16.2 Accommodation Manager

Owns reservations, front-office performance, availability, occupancy, room revenue, guest service, room readiness, Accommodation staffing, operational exceptions, guest escalation, forecasting, Accommodation reporting. Target workspace surfaces occupancy, rooms sold/available/out-of-service, arrivals, departures, in-house, no-shows, room readiness, unassigned arrivals, late rooms, VIPs, unpaid departure folios, overbooking risk, guest issues.

### 16.3 Front Office Manager

Owns arrivals/departures, desk supervision, room assignment, check-in/out, front-office exceptions, guest balances, room-readiness coordination, guest escalations, handover, cashier oversight, no-shows/walk-ins, rate exceptions, VIP arrivals.

### 16.4 Front Desk Agent

Primary workspace is an operational queue: arrivals, departures, in-house guests, guest requests, room readiness, balances, desk handover. Operational staff must not be forced through generic executive dashboards (ties to section 10).

### 16.5 Reservations Agent

Owns availability, quotes, reservations, modifications, cancellations, deposits, groups, corporate bookings, special requests, sources, pre-arrival information.

### 16.6 Reservation Commercial Integrity

Support quotes, rate snapshots, nightly booked rates, rate plans, cancellation/deposit policies, booking sources. **Historical booking value must not silently change because current `RoomType.price` changed.**

**CURRENT STATE / gap:** unconfirmed whether the current `Reservation` model snapshots its nightly rate at booking time or derives price live from `RoomType`; this specific fact should be verified against the schema at Phase 3 gap-analysis time rather than assumed either way here, since it materially changes whether 16.6/16.7 is a REUSE or a BUILD NEW classification.

### 16.7 Rate Plans (target)

Configurable rate plans: Standard, Bed & Breakfast, Half Board, Full Board, Corporate, Group, Weekend, Promotional, Long Stay, Complimentary, Staff — do not assume one RoomType has one universal price. No `RatePlan` model exists today (confirmed absent from schema).

### 16.8 Guest / Customer / Group

Returning-guest matching should reduce duplicates. **Guest != financially responsible CustomerAccount** (same distinction as 14.10). Support corporate billing, group reservations, room blocks, rooming lists, master/personal billing structures. No CustomerAccount, group/room-block, or rooming-list concept exists today.

### 16.9 Pre-Arrival / Room Assignment

Arrival readiness checks: reservation, deposit/guarantee, guest information, room assignment, room readiness, special requests, transport, package/inclusions. Room assignment considers room type, availability, readiness, maintenance, occupancy, guest needs/preferences, existing reservations, and must prevent double assignment.

**CURRENT STATE:** Double-*booking* prevention is a genuinely strong existing guarantee (Postgres exclusion constraint on room + date-range, per CLAUDE.md's own architecture decision and the Phase 1 audit's preserve-list) — double-*assignment* of a specific physical room at a point in time is a related but distinct check this blueprint doesn't assume is already covered by the same constraint, and should be verified at Phase 3 gap-analysis time.

### 16.10 Check-In (target controlled flow)

`open arrival → confirm guest → registration → reservation → room → readiness → deposit/guarantee → requirements → room confirmation → key → guest portal where applicable → check in.` Manager override may exist but requires authority/reason/audit. Guest identification requirements should be configurable per organization/policy/legal requirement rather than universally hardcoded.

**CURRENT STATE — explicit known gap (Phase 1 audit, finding R11 HIGH, deferred by Phase 1.1):** "Check-in/out do not universally enforce registration, room readiness or settled balance; invalid room transitions are swallowed. UI prompts do not enforce invariants." This gap is real and unresolved.

### 16.11 In-House / Guest 360 (target)

A single stay workspace: Stay/Reservation/Room/Guests/Dates/Rate; Folio; Requests; Room/maintenance/housekeeping; Operational notes; Guest portal; with actions for room move, extend, add guest, post charge, receive payment, request service, prepare checkout. Not implemented today as a consolidated view — the underlying data (Reservation, ReservationCharge, Payment, GuestServiceRequest) exists but is not composed into one guest-360 workspace.

### 16.12 Folio (target — a genuine guest financial subledger)

Lines may include room charge, restaurant, bar, spa, laundry, other services, payment, deposit application, adjustment/reversal — each line preserving source/reference/BU/time/amount/tax/audit information.

**CURRENT STATE — confirmed directly against the schema:** today's `ReservationCharge` is a bare `description: String` + `amount: Decimal` row with only an optional `addedByStaffId`, no source/reference typing, no BU attribution, no tax field, and no adjustment/reversal record shape. `Payment` is closer to a real transaction record (propertyId/businessUnitId/referenceType/referenceId/discountedBy/refundedBy) but is not itself organized as a per-guest running subledger. This directly corroborates Phase 1 audit finding R10 HIGH ("Folio/invoices/revenue/payment summaries use inconsistent bases, current rates and differing discounts/void rules"), still deferred by Phase 1.1. Folio-as-subledger is one of this blueprint's largest Accommodation gaps.

### 16.13 Cross-BU Charge

Example: a Restaurant order charged to a room becomes a guest-folio line; Restaurant retains ownership of its own revenue while Accommodation displays the guest liability. Target: support folio routing to a company/master folio vs. a guest personal folio with different routing rules.

**CURRENT STATE:** `Payment.referenceType`/`referenceId` (the deliberate cross-BU soft-reference pattern, section 14.16) is the existing primitive this depends on; true company/master-folio routing does not exist (ties to 14.10/16.8's CustomerAccount gap).

### 16.14 Room Move (target)

Do not simply overwrite `roomId`. Target: validate destination, preserve room history, release old room, occupy new room, trigger old-room housekeeping, update guest stay/portal, apply rate policy, notify departments, audit reason/actor. **CURRENT STATE — explicit gap named directly in the Phase 1 audit's own domain-maturity note quoted at the top of this section 16 ("moves...missing")** — room move as a controlled, audited workflow does not exist today.

### 16.15 Extension / Early Departure (target)

Extension: availability, same-room check, room move if needed, new rates, confirmation, stay update, housekeeping forecast, folio. Early departure: policy, posted/future charges, refund/credit, availability release. Both named as explicit gaps in the same Phase 1 audit note ("extensions...missing").

### 16.16 Guest Request / Complaint

Guest request becomes operational work: `OPEN → ASSIGNED → IN_PROGRESS → COMPLETED`. Complaint/service recovery is a stronger workflow, potentially linking to maintenance, housekeeping, management, recovery actions.

**CURRENT STATE:** `GuestServiceRequest` exists (with a Staff-assignee relation, per the schema read during Phase 1.1) — a real foundation for the OPEN→COMPLETED state machine; complaint/service-recovery escalation logic linking to Maintenance/management is a gap.

### 16.17 Maintenance / Housekeeping Integration

A room defect can create Maintenance work; a serious defect can lead to OUT_OF_ORDER according to authority. Checkout: `OCCUPIED → DIRTY → Housekeeping → CLEANING → INSPECTION → READY`.

**CURRENT STATE:** `MaintenanceTask` exists with its own assignee/reporter Staff relations and a `WorkAssignment` sync point (per section 10's current-state note); `Room.status` already exists as a real enum-driven state field the Phase 1 audit lists among strong preserved foundations ("real room states" under Housekeeping's own maturity entry). The specific room-defect→maintenance-task creation trigger from the Housekeeping/Front-Office side, and OUT_OF_ORDER authorization gating, are not confirmed to exist as a wired workflow and should be verified at Phase 3.

### 16.18 Checkout (target)

`open departure → folio review → pending charges → billing routing → deposits → settlement/approved AR → key return → exceptions → receipt/invoice → checkout → DIRTY → Housekeeping.` A positive balance may remain only through legitimate credit/AR routing or an authorized exception. Named as an explicit gap in the Phase 1 audit's own domain note ("close...missing") and directly related to R11 (16.10).

### 16.19 Walk-In / No-Show / Cancellation / Overbooking

Each needs a proper, audited workflow; overbooking must be controlled and authorized, never accidental. Not confirmed as dedicated workflows today — likely represented today only as Reservation status transitions without the surrounding controls this target describes; to be verified at Phase 3.

### 16.20 Handover / Cashier / Night Audit

Front Office shift handover should include guest issues, pending arrivals, balances, room moves, maintenance, VIPs, special instructions, cashier state. Cashier authority remains separate from the Front Desk position (ties to section 14.12's `CashierSession`). Night Audit bridges Accommodation and Finance (section 14.14). None of shift handover, CashierSession, or Night Audit exist today — named as an explicit gap in the Phase 1 audit's domain note ("handover...missing").

### 16.21 Guest Portal

Property/branch-specific, showing Your Stay, Your Room, Dining where installed, Services where installed, Requests, Bill where allowed, Account, Notifications — only installed/active BUs appear, with no cross-property leakage. Portal activation should provide appropriate one-time onboarding/temporary credential handling per final auth design (open decision, section 28).

**CURRENT STATE:** A guest portal already exists (`web/src/routes/$tenantSlug.guest.confirmation.tsx`, `guestPortalRoutes.ts` per the Phase 1.1 report's file inventory, and the Phase 1 audit's evidence index lists `guestRoutes.ts` as a real, live route file) — a genuine foundation to extend, not build from scratch. Its current scope/BU-gating fidelity against this target description was not re-verified in this checkpoint and should be a Phase 3 gap-analysis item.

---

## 17. Housekeeping

Standard positions: Housekeeping Manager, Housekeeping Supervisor, Room Attendant. Potential property-specific templates: Public Area Attendant, Linen Attendant, Houseman, Minibar Attendant — again, not mandatory individual employees (section 7).

**CURRENT STATE (Phase 1 audit, section 50): "Housekeeping — OPERATIONAL WITH LIMITATIONS — Real room states, authority split incomplete."** `Room.status` (real enum-driven state) is named directly in the audit's preserve-list. This is one of the stronger existing domains this blueprint builds on.

### 17.1 Housekeeping Manager

Owns room cleaning, workforce, cleanliness standards, room readiness, inspection, linen, amenities, supplies, public areas, deep cleaning, Lost & Found governance, maintenance reporting, productivity, stock consumption, Front Office coordination.

### 17.2 Housekeeping Supervisor

Operational cycle: rooms requiring service → assign attendants → monitor → inspect → READY or REWORK → escalate defects.

### 17.3 Room Attendant

Needs a simple "My Rooms" workspace. Each room shows cleaning type, priority, arrival context, checklist, issues, maintenance reporting, damage reporting, Lost & Found, supplies, completion action (ties to sections 10/15).

### 17.4 Cleaning Types (target, configurable)

Checkout Clean, Stayover Service, Deep Clean, Turndown, Quick Service, Inspection, Out-of-Order Recovery, VIP Preparation — each potentially with a different checklist/workload.

### 17.5 Checklist / Inspection

Attendant completion does not necessarily mean READY. Target: `DIRTY → CLEANING → AWAITING_INSPECTION → READY`, or `AWAITING_INSPECTION → REWORK → CLEANING → INSPECTION`. Properties may configure whether inspection is mandatory. **If one employee holds both Attendant and Supervisor authority, policy determines whether they may inspect their own work** — a direct instance of section 9's segregation-of-duties principle.

**CURRENT STATE / gap:** Phase 1 audit, section 50: "Housekeeping — ...authority split incomplete" — this is exactly the Attendant-vs-Supervisor split named here; today's `Room.status` is real but the audit finding indicates the inspection/authority-split logic around it is not fully built.

### 17.6 Workload / Priority

Priority considers arrival time, VIP, cleaning type, occupancy, room status, operational urgency; workload considers room/service complexity, not merely room count. Deterministic automatic assignment may suggest work based on shift, availability, floor/wing, workload, room type, skills, priority — manager can adjust. Not implemented today as an assignment-suggestion mechanism (manual assignment via `Room.assignedToStaffId` / `WorkAssignment` sync exists per section 10's current-state note; auto-suggestion logic does not).

### 17.7 DND / Declined Service

Record service attempt, time, DND, next attempt, guest declined service, follow-up/escalation per policy — a room must never be falsely marked serviced. Not confirmed to exist today; to be verified at Phase 3.

### 17.8 Maintenance / Damage

Housekeeping should create maintenance issues directly from the room workflow. Damage reporting stays separate from maintenance. An attendant does not automatically charge a guest for damage (that authority sits elsewhere, per the folio/charge-authorization principles in section 16.12). Ties to section 16.17's current-state note on `MaintenanceTask`.

### 17.9 Lost & Found

Target: `FOUND → LOGGED → STORED → GUEST_CONTACTED → CLAIMED → RETURNED` or an appropriate unclaimed disposition, preserving chain of custody.

**CURRENT STATE:** `LostFoundItem` exists (with both reporter and resolver relations to both `Staff` and `User`, per the schema read during Phase 1.1's C1 investigation) — a real foundation; its exact status lifecycle against this target sequence should be verified at Phase 3.

### 17.10 Linen (target)

Conceptual states: CLEAN, SOILED, IN_LAUNDRY, DAMAGED, LOST, IN_USE; track par levels and movement between linen store, housekeeping, rooms, soiled linen, laundry, clean linen, without requiring unnecessary item-level scanning unless configured. Not implemented today as a distinct linen-state model — generic `InventoryItem`/`InventoryMovement` could represent this, but no linen-specific state machine exists.

### 17.11 Amenities / Minibar (target)

Amenities are consumable inventory; room service can consume configured quantities. Minibar must distinguish consumption (→ potential guest charge) from replenishment (→ inventory movement) — do not conflate them. Not implemented today as a distinct minibar/amenity consumption-vs-charge split.

### 17.12 Public Areas / Recurring Work (target)

Recurring cleaning/checks for lobby, corridors, public washrooms, common spaces, other configured areas, using task/work templates. Not implemented today.

### 17.13 Deep Clean / Handover / Discrepancy (target)

Deep-clean schedules, housekeeping shift handover, and room-status discrepancy detection (e.g. Front Office says VACANT, Housekeeping observes OCCUPIED — requiring investigation). None implemented today.

### 17.14 READY Semantics

Target: READY means, per property policy, cleaning completed + required checklist complete + no blocking maintenance issue + inspection passed where required + required room setup complete — not merely that someone clicked a status. This is the housekeeping-specific instance of section 9's segregation-of-duties principle (17.5) combined with section 16.17's maintenance-integration requirement; neither half is fully built today per the audit's "authority split incomplete" finding.

---

## 18. Restaurant / Service / Kitchen

The Restaurant domain preserves and evolves existing operational functionality rather than unnecessarily replacing working POS behavior.

**CURRENT STATE — this is one of the more mature domains in the repository, confirmed directly against `backend/prisma/schema.prisma` during this checkpoint's preparation.** Real, operational models already exist for: `MenuCategory`, `MenuItem` (with `stationId` — kitchen routing already exists), `MenuItemOptionGroup`/`MenuItemOption`, `KitchenStation`, `KitchenOrder`, `KitchenOrderItem`, `KitchenOrderItemComboSelection`/`KitchenOrderItemOption`, `Combo`/`ComboComponent` (including choice-group alternatives, e.g. "Soda OR Juice"), `RecipeIngredient` (polymorphic `itemType`/`itemId`, already deliberately designed so Bar/Coffee Shop can adopt recipes with zero schema change), `KitchenOrderItemConsumption`, `RestaurantDiningArea`, `RestaurantTable`, and `RestaurantTableReservation`. `KitchenOrder` already carries hold/resume (`isOnHold`/`holdReason`), merge (`mergedIntoOrderId`, folding one ticket's items into another), discount/void with staff attribution and audit fields (`discountedByStaffId`/`voidedByStaffId`/reasons/timestamps), room-charge linkage (`roomId`, `reservationId` resolved automatically from whichever stay currently has that room checked in), an optional `Guest` link, and separate `takenByStaffId` (who placed it) vs `assignedToStaffId` (who's working it in the kitchen) — this is a substantially richer foundation than a from-scratch design would assume, and Checkpoint B's job is to identify what's still missing around this real core, not to redesign it.

Standard responsibility/position templates (composable, not mandatory separate employees — section 7): F&B Manager, Restaurant Manager, Restaurant Supervisor, Host/Hostess, Waiter/Server, Restaurant Cashier, Head Chef/Executive Chef, Sous Chef, Chef de Partie/Station Chef, Cook, Steward.

### 18.1 Optional F&B Manager

Properties operating several F&B outlets may use an F&B Manager overseeing Restaurant, Bar, Cafeteria, Banqueting/Event F&B where applicable, F&B sales, food/beverage cost, staffing, stock, wastage, service standards, menu performance, outlet comparison, and guest-service performance. Optional — smaller organizations place these responsibilities with Restaurant Manager, Operations Manager, or GM (ties to section 7's composable-template principle and section 12.3's Operations Manager).

### 18.2 Restaurant Manager

Owns the outlet operation: service operations, staffing, table operations, reservations, guest experience, service standards, menu availability, outlet sales performance, authorized discounts/voids, inventory exceptions, cash-control oversight, guest complaints, Kitchen coordination, shift handover, reporting. Target management workspace surfaces open tables, waiting orders, food ready, reservations, waitlist, sales, average check, ticket times, staff on duty, delayed tables, unavailable items, complaints, void/discount requests, cashier exceptions.

**CURRENT STATE:** No dedicated Restaurant Manager workspace exists; the underlying data it would compose (`KitchenOrder`/`RestaurantTable`/`RestaurantTableReservation` states, discount/void audit fields) already does, per this section's opening note.

### 18.3 Restaurant Supervisor

Runs service during a shift: floor/table status, server sections, reservations, waitlist, open orders, delayed orders, food-ready state, employee coverage, table transfers, guest complaints, discount/void requests, service escalation.

### 18.4 Host / Hostess

Primary workspace: Reservations, Walk-ins, Waitlist, Floor Plan, Table Availability, Guest Arrival, Seating. Conceptual workflow: Guest Arrival → Reservation Lookup/Walk-in → Party Size → Table Selection → Seating → Server Assignment.

**CURRENT STATE:** No dedicated Host/Hostess workspace exists. `RestaurantTableReservation` (below) and `RestaurantTable` are the real data this workspace would present.

### 18.5 Restaurant Reservations / Waitlist

Restaurant reservations are distinct from hotel room reservations. Support date/time, party size, guest/customer, contact, table preference, occasion, special requests, deposit where configured, status. Conceptual lifecycle: `REQUESTED → CONFIRMED → SEATED → COMPLETED`, with `CANCELLED`/`NO_SHOW`/`WAITLISTED` — **preserve actual existing state design where appropriate during later implementation analysis** (this instruction is honored below rather than glossed over). Waitlist supports guest, party size, arrival time, estimated wait, preferences, contact, status; potential lifecycle `WAITING → NOTIFIED → SEATED` or `LEFT`/`CANCELLED`.

**CURRENT STATE — confirmed directly against the schema:** `RestaurantTableReservation` already exists, with `RestaurantTableReservationStatus` = `CONFIRMED → SEATED → COMPLETED`, plus `CANCELLED`/`NO_SHOW` — the target's `CONFIRMED`/`SEATED`/`COMPLETED`/`CANCELLED`/`NO_SHOW` states already match this existing enum closely (no separate `REQUESTED` pre-confirmation state exists today; whether that's a genuine gap or a deliberate "reservations start confirmed" design choice is a Phase 3 question, not answered here). `KitchenOrder.tableReservationId` already exists and `restaurantReservationService.ts` already transitions a reservation to `SEATED` the moment an order referencing it is created — a real, working reservation→order linkage. **No Waitlist model exists today** — this is a genuine gap.

### 18.6 Tables / Floor / Server Sections

Tables support number/name, area, capacity, section, combinability, active status. Operational table state may include or derive `AVAILABLE`/`RESERVED`/`OCCUPIED`/`ORDERING`/`DINING`/`BILL_REQUESTED`/`NEEDS_CLEANING` — **do not prematurely require all of these as persisted database enums.** Support bulk table creation and shift-specific server sections (e.g. Mary: Tables 1–6, John: Tables 7–12, Alice: Terrace).

**CURRENT STATE:** `RestaurantDiningArea` and `RestaurantTable` exist, with `RestaurantTableStatus` = `AVAILABLE`/`OCCUPIED`/`RESERVED`/`CLEANING`/`OUT_OF_SERVICE` — a real but partial subset of the target's illustrative operational states (no `ORDERING`/`DINING`/`BILL_REQUESTED` distinction today, which is consistent with this section's own instruction not to over-persist these as enums; some of that finer-grained state may be legitimately derivable from the associated `KitchenOrder.status` instead of needing its own field — a Phase 3 design question). No shift-specific server-section assignment model exists today.

### 18.7 Waiter / Server Workspace

Waiters need an operational workspace, not a management dashboard: My Tables, Open Orders, Food Ready, Guest Requests, Start Table, Add Items, Send to Kitchen, Hold, Request Bill. Fast navigation between active tables/orders is essential (ties to section 10's Work Management Principle and the peak-hour UX principles in section 22).

**CURRENT STATE:** No dedicated Waiter workspace exists; `KitchenOrder`'s existing hold/resume and `takenByStaffId` fields are real, reusable primitives for it.

### 18.8 Order vs Production State

Do not overload one status field with all operational meaning — Restaurant commercial order lifecycle and Kitchen item/ticket production lifecycle are conceptually distinct. Example Restaurant Order: `OPEN → SUBMITTED → IN_SERVICE → BILL_REQUESTED → SETTLED → CLOSED`. Kitchen item/ticket: `QUEUED → PREPARING → READY → SERVED`, with controlled exceptions `CANCELLED`/`REMAKE`. Exact implementation will be determined later after repository analysis.

**CURRENT STATE / important gap, confirmed directly against the schema:** today's `KitchenOrder.status` (`KitchenOrderStatus`: `PENDING → PREPARING → READY → DELIVERED → PAID`, plus `VOIDED`/`CANCELLED` per the enum read during this checkpoint's preparation) is exactly the single overloaded field this target principle warns against — it conflates "has the kitchen finished cooking this" (PREPARING/READY) with "has the guest been served" (DELIVERED) with "has the bill been settled" (PAID) with commercial voiding (VOIDED) in one enum on one row. This is a real, named architectural gap this blueprint records rather than assumes is already solved by the existing enum's apparent richness — splitting commercial order state from kitchen production state (and, per section 18.9's routing, from *per-station* production state, since one order can span several stations) is target work, not something Phase 1/1.1 evidence shows already exists.

### 18.9 Menu Architecture

Preserve/evolve existing menu functionality. Target concepts: Menu, Category, Item, Variant, Modifier Group, Modifier, Combo, Recipe/BOM, Availability, Pricing, Promotion. Modifiers may affect price, recipe consumption, production instructions. Do not open unnecessary modifier flows for products with no required configuration.

**CURRENT STATE:** `MenuCategory`, `MenuItem`, `MenuItemOptionGroup`/`MenuItemOption`, `MenuItemPriceOverride`, `Combo`/`ComboComponent`, `RecipeIngredient` already exist (per this section's opening note) — Menu/Item/Modifier-Group/Modifier/Combo/Recipe are all real; a first-class "Promotion" concept is a gap (see section 19.7's bar-pricing target, which applies equally here).

### 18.10 Item Availability / 86

Staff should see unavailable items immediately. Potential reasons: out of stock, temporarily unavailable, equipment issue, manager decision, scheduled availability. Inventory may suggest unavailable status where appropriate, but operational control remains explicit. Not confirmed as a dedicated "86'd" flag today — `MenuItem`'s exact availability-toggle fidelity against this target should be verified at Phase 3.

### 18.11 Order Capture

Restaurant order entry should support search, categories, favorites, variants, modifiers, quantity, seat, course, special instructions, guest/customer, room charge where applicable. Room-charge capture (`roomId`) and guest linkage (`guestId`) already exist on `KitchenOrder` per this section's opening note; seat-level and course-level capture are gaps (section 18.12).

### 18.12 Course Management

Full-service restaurants may support Starter/Main/Dessert/Drinks with operational actions HOLD/FIRE (e.g. Starter: FIRE; Main: HOLD; later: FIRE MAINS). This capability should be configurable for properties that need it. Not implemented today — no course concept exists on `KitchenOrderItem`; `KitchenOrder`'s existing order-level `isOnHold`/`holdReason` is a hold on the *whole order*, not a per-course fire/hold mechanism, and should not be assumed to already cover this without extension.

### 18.13 Kitchen Routing

Menu items should route to appropriate production stations (Grill, Fry, Cold, Pastry, Barista, other configured stations) — one customer order may create work for several production stations.

**CURRENT STATE:** Already real — `KitchenStation` exists, and both `MenuItem.stationId` and `KitchenOrderItem.stationId` exist (confirmed directly in the schema), meaning per-item station routing is already a working concept, not a gap.

### 18.14 Kitchen Display System (KDS)

KDS should support table/order context, ticket time, station, items, modifiers/instructions, course, service type, priority, elapsed time, status, emphasizing operational production over administrative information. Not confirmed to exist as a dedicated KDS surface today — the underlying per-item station routing it would organize around (section 18.13) already does.

### 18.15 Head Chef / Executive Chef

Owns kitchen production, food quality, food safety, kitchen staffing, station readiness, recipes, yield, prep planning, ingredient requirements, wastage, menu availability, kitchen performance. Target workspace surfaces waiting tickets, preparing, ready, delayed, station load, prep status, stock alerts, wastage, staff coverage.

### 18.16 Sous Chef

Coordinates shift execution: station workload, prep status, ticket delays, item availability, staff allocation, remakes, quality issues, wastage, handover.

### 18.17 Station Chef / Cook

Needs a highly focused workspace: My Station, New Tickets, Preparing, Ready, Prep Tasks — must not expose unrelated Finance, HR, or supplier administration (ties to section 18.7's same operational-vs-management-workspace principle).

### 18.18 Production / Prep Planning

Kitchen operation begins before customer orders. Target concepts: expected covers, hotel occupancy, restaurant reservations, events, historical demand, par levels, prep requirements — Head Chef/Sous Chef remains responsible for actual prep decisions. Prep tasks may include item, required quantity, due time, station, assignee, status, integrating with Work Management (section 10). Not implemented today; no prep-planning or expected-covers forecasting model exists (ties to the Phase 1 audit's "Forecast — PLACEHOLDER — Explicit not built" finding, referenced in this document's section 2).

### 18.19 Recipe / BOM

Recipes support ingredient, quantity, UOM, conversion, yield, wastage, variant effects, modifier effects — e.g. Burger → beef, bun, cheese, tomato, sauce.

**CURRENT STATE:** `RecipeIngredient` already exists (polymorphic `itemType`/`itemId`, per this section's opening note) — a real foundation. UOM conversion, yield, and modifier/variant-driven consumption adjustment are not confirmed to exist and should be verified at Phase 3.

### 18.20 Recipe Yield / Costing

Target architecture should support yield — raw quantity != usable quantity. Recipe costing should ultimately derive from inventory/purchase valuation rather than arbitrary menu values; Restaurant/Kitchen may consume management costing, but **Finance owns accounting truth** (ties directly to section 14's Finance & Accounting gap — there is no accounting subsystem yet for recipe costing to feed into).

### 18.21 Recipe Consumption

At the configured operational point: Sale/Production → Recipe consumption → Inventory movements. Modifiers and variants must alter consumption appropriately (e.g. Extra Cheese → additional cheese consumption; No Cheese → no cheese consumption where recipe rules permit).

**CURRENT STATE:** Real and working — `KitchenOrderItemConsumption` exists, and `recordMovement`'s design (verified during Phase 1.1's C1 work) explicitly supports being called from `kitchenService.ts`'s recipe-driven auto-consumption. Modifier/variant-driven consumption adjustment specifically is not confirmed and should be verified at Phase 3.

### 18.22 Wastage

Structured kitchen wastage captures item, quantity, reason, value, employee, evidence where applicable, approval per policy. Potential reasons: spoilage, overproduction, preparation loss, burnt/damaged, returned food, expiry, quality rejection. Integrates with Inventory and later Accounting.

**CURRENT STATE:** `InventoryMovementType`'s wastage sub-causes (DAMAGE/BREAKAGE/SPOILAGE/COMPLIMENTARY_USE/LOSS/THEFT, per section 15.12's current-state note) already cover most of this target reason list at the inventory layer; Kitchen-specific wastage capture (tied to a specific ticket/item rather than a bare inventory movement) is not confirmed and should be verified at Phase 3.

### 18.23 Remakes

Do not delete production history — e.g. original item → quality failure → remake, preserving original item, reason, station, employee, wastage, replacement item, guest billing treatment. Not implemented today; no Remake concept exists distinct from a plain reorder/new `KitchenOrderItem` row.

### 18.24 Stewarding

Support stewarding responsibilities where applicable: dishwashing, kitchen cleanliness, utensils, pots/pans, waste, sanitation, cleaning schedules. Smaller properties may assign these to existing kitchen staff (section 7's composable-template principle). Not implemented today.

### 18.25 Food Safety / Operational Checks

Support configurable checks such as fridge temperature, freezer temperature, receiving temperature, opening sanitation, closing sanitation, cleaning checklist. Records may include measurement/check, employee, time, exception, corrective action. **Do not hardcode jurisdiction-specific food-safety law** (ties to the same open-decision philosophy as section 18.31's regulated-product note and section 14.19's tax note). Not implemented today.

### 18.26 Opening / Closing Checklists

Restaurant opening may include tables ready, POS ready, cash float, menu availability, reservations reviewed, staff briefing. Kitchen opening may include stations ready, temperature checks, prep complete, equipment operational, stock available. Closing may include open tables resolved, bills settled, cashier closed, wastage recorded, stock secured, cleaning complete, equipment checked, handover complete. Use shared Work Management concepts where appropriate (section 10). Not implemented today.

### 18.27 Billing / Split / Merge / Transfer

Preserve/evolve existing split bill, merge bill, table transfer, order transfer, waiter transfer, hold/resume. Target split-payment scenarios: by item, by seat, equal split, custom amount, multiple tenders. All material transfers/merges should remain auditable.

**CURRENT STATE:** Hold/resume and merge (folding one order's items into another, preserving the emptied original as an audit trail via `mergedIntoOrderId`) already exist and are real, per this section's opening note. Split-payment-by-item/seat and table/waiter transfer as distinct tracked operations are not confirmed and should be verified at Phase 3.

### 18.28 Discounts / Cancellations / Voids / Refunds

These are not the same operation — distinguish Cancel before preparation, Void after production, Refund after payment, each with different operational/inventory/financial/approval/audit consequences. Discounts should support type, amount/percentage, reason, requester, approver, authority/threshold.

**CURRENT STATE:** `KitchenOrder` already has real, attributed discount (`discountAmount`/`discountReason`/`discountedByStaffId`/`discountedAt`) and void (`voidReason`/`voidedByStaffId`/`voidedAt`) fields, and `KitchenOrderStatus` has a distinct `CANCELLED` (separate from `VOIDED`) per the enum read in section 18.8 — genuinely close to this target already. Approval/authority-threshold gating on discounts and voids is not confirmed and ties to the still-not-implemented Approval/Workflow engine (section 11).

### 18.29 Restaurant Cashier

Cashier uses the shared Finance `CashierSession` architecture (section 14.12): Open register → opening float → receive payments → controlled adjustments → cash drops where applicable → close → expected → actual → variance → approval. Cashier is a responsibility/role, not necessarily a dedicated employee (section 7).

**CURRENT STATE:** No `CashierSession` exists anywhere in the schema (confirmed in section 14.12) — this Restaurant-specific instance of that gap is not separately implemented either.

### 18.30 Payment / Room Charge

Restaurant may accept Cash, M-Pesa, Card, Room Charge, Approved Credit Account. Room Charge must validate active in-house stay, correct property, folio eligibility, routing/credit rules, account status. Restaurant retains revenue ownership; Accommodation folio receives guest liability (ties to sections 16.13/16.12).

**CURRENT STATE:** Room-charge linkage already works mechanically (`KitchenOrder.roomId`/`reservationId`, resolved automatically at order-creation time from whichever reservation currently has that room checked in) — but see section 16.12's confirmed gap: the *receiving side* (`ReservationCharge`) is a bare description+amount row, not a typed folio line with source/BU/tax attribution, so the "folio eligibility/routing/credit rules" validation this target describes is not confirmed to exist as a real gate today, only the basic linkage.

### 18.31 Unified F&B Check

Hospitality Core should support a guest settling charges across Restaurant, Bar, Cafeteria while preserving line-level source BU, source order, source property, employee, inventory source, revenue attribution, tax/accounting lineage — unified settlement must not collapse BU identity. Not implemented today; each BU's order model (`KitchenOrder`/`BarOrder`/`CoffeeShopOrder`) is separate, with `Payment.referenceType`/`referenceId` as the only existing cross-BU settlement primitive (section 14.16), which is a one-hop reference, not a unified multi-BU check.

### 18.32 Restaurant Inventory / Procurement

Restaurant inventory includes ingredients, prepared products, packaging, Restaurant beverages, low stock, expiry, wastage, movements, counts. Head Chef/Restaurant Manager should have operational stock visibility without automatically becoming Storekeeper. Target flow: Kitchen/Restaurant need → Internal Stock Request → Store; if unavailable centrally: Purchase Requisition → Procurement sources → Stores receives → AP handles supplier liability (ties directly to section 15's full procurement gap analysis — Internal Stock Request and Purchase Requisition are both confirmed gaps there).

### 18.33 Restaurant Reporting

Target: Sales (revenue, orders, average check, covers, revenue per cover, menu/category sales, service type, payment method), Service (ticket time, table-turn time, wait time, delayed orders, complaints, cancellations), Menu (popularity, availability, modifiers, contribution where correctly calculated), Control (discounts, voids, refunds, wastage, remakes), Inventory (consumption, cost, variance, stock-outs), Staff (service workload, attendance, appropriate operational metrics — **do not automatically turn metrics into employment judgments**, echoing section 13.12's same performance-review principle). Not implemented today as a dedicated Restaurant reporting surface.

### 18.34 Kitchen Reporting

Target: ticket volume, preparation time, station performance, delayed tickets, remakes, wastage, ingredient consumption, prep completion, unavailable items, recipe costing, stock exceptions. Not implemented today.

### 18.35 Restaurant / Kitchen Handover

Restaurant handover may include remaining reservations, open tables, delayed orders, unavailable items, guest complaints, stock concerns, cashier status. Kitchen handover may include prep outstanding, low stock, equipment issue, wastage, station issues, large bookings/events. Not implemented today; ties to section 16.20's Front-Office handover gap as the same class of missing capability.

### 18.36 Restaurant Workspace

Target information architecture:

```
RESTAURANT
  Overview
  Service — POS · Tables/Floor · Reservations/Waitlist · Orders
  Kitchen — KDS · Prep · Stations · Recipes
  Menu
  Inventory
  Suppliers
  Customers / Guests
  Team / Workforce
  Finance
  Reports
  Settings
```

Avoid excessive sidebar depth; use tabs/subviews where appropriate. Role-aware capabilities determine visibility/actions (ties to section 15 of this document's own principles — see the earlier "role-aware workspaces" instruction that a person holding several Housekeeping positions gets one Housekeeping module, not three; the same applies here for anyone holding several Restaurant-domain roles).

## 19. Bar & Lounge

Standard templates: Bar Manager, Bar Supervisor, Bartender, Bar Waiter/Server, Bar Cashier, Barback — not mandatory separate employees (section 7). **Bar is not merely Restaurant with another name.** Core workflows: Quick Sale and Tab Service.

**CURRENT STATE — confirmed directly against the schema:** `BarArea`, `BarTable`, `BarSeat`, `BarDrinkCategory`, `BarDrink`, `BarModifierGroup`/`BarModifier`/`BarDrinkModifierGroup`, `BarOrder`, `BarOrderItem`, `BarOrderItemModifier`, `BarOrderItemComboSelection`, `BarOrderItemConsumption` all already exist. `BarOrderStatus` = `OPEN → PREPARING → SERVED → PAID`, plus `VOIDED`/`CANCELLED` — structurally parallel to `KitchenOrderStatus` (section 18.8), meaning Bar shares the same order-vs-production-state overloading gap the Restaurant domain has, not a separately-invented problem.

### 19.1 Bar Quick Sale

Target: select common items → quantity → payment → complete, with no unnecessary customer/table data where not required.

### 19.2 Bar Tab

Target: Open Tab → Add Drinks → Serve → Continue Adding → Bill → Settlement → Close. Tab may be associated with a table, guest, room, event, or walk-in identifier.

**CURRENT STATE:** `BarOrder`'s existing `OPEN`/`PREPARING`/`SERVED` states and its table/area linkage (`BarTable`/`BarArea`) are consistent with a tab-style flow already being partially supported; whether "tab" (an open, running, addable order) is cleanly distinguished from "quick sale" (a one-shot transaction) in the current implementation is a Phase 3 question, not assumed here.

### 19.3 Bartender Workspace

Needs: Open Tabs, Quick Sale, Popular Items, Search, Fast Quantity, Room Tabs where appropriate, Orders, Payment, Stock availability — administrative functionality should not obstruct service (ties to section 22's peak-hour UX principles).

### 19.4 Bar Inventory

Bar inventory requires specialized quantity semantics: bottle, millilitre, standard pour, double pour, full bottle sale, keg, glass serving, UOM conversions — e.g. 750ml bottle → 25ml single → 50ml double → full bottle.

**CURRENT STATE / gap:** `InventoryItem.unit` is a free-text string ("pieces," "kg," "liters," per its own schema comment read during Phase 1.1) with no structured pour/bottle/keg UOM-conversion model — pour-level consumption semantics are a genuine target gap, not something the generic inventory model already handles.

### 19.5 Theoretical vs Physical Bar Stock

Target control: Opening + Receipts − Theoretical Consumption − Recorded Wastage/Spillage/Breakage = Expected Closing; compare with Physical Closing; the difference is Variance — a key Bar control report. Not implemented today; `StockCount`/`StockCountLine` (section 15.14's current-state note) is the closest existing primitive a theoretical-vs-physical bar report would be built from, but no bar-specific theoretical-consumption calculation exists.

### 19.6 Spillage / Breakage / Complimentary

Must be explicit movements/events, not unexplained inventory losses: Spillage (item, quantity, reason, employee, approval where required), Breakage (item, quantity, reason, employee, evidence/approval where configured), Complimentary (item, quantity, reason, authorized by, source guest/order where applicable).

**CURRENT STATE:** `InventoryMovementType`'s `SPOILAGE`/`BREAKAGE`/`COMPLIMENTARY_USE` sub-causes (section 15.12/18.22) already provide the underlying movement-reason taxonomy; whether Bar-specific capture (tied to a `BarOrder`/`BarOrderItem` rather than a bare inventory movement) exists is a Phase 3 question.

### 19.7 Bar Pricing / Promotions

Target: Happy Hour, time-based pricing, event pricing, bucket pricing, Buy X Get Y, cocktail promotion — pricing rules with effective dates, days, times, items/categories, outlet, stacking rules, authority; promotions should be deterministic and auditable. Not implemented today — `MenuItemPriceOverride` (section 18.9) is the closest existing pricing-variation primitive, but no time/day-based promotion-rule engine exists for any BU.

### 19.8 Regulated Product Controls

Architecture should allow configurable warnings/verification workflows for restricted products where required. **Do not hardcode one jurisdiction's law** (same principle as section 18.25). Not implemented today.

### 19.9 Bar Opening / Closing

Opening may include cash float, opening stock, equipment, ice, glassware, POS, availability, promotion check, briefing. Closing may include open tabs, cashier close, stock count, spillage, breakage, variance, equipment security, cleaning, handover complete. Not implemented today (same gap class as section 18.26).

### 19.10 Bar Reporting

Target: sales, average check, item/category, bartender, payment method, hourly sales, theoretical consumption, actual stock, variance, spillage, breakage, wastage, voids, refunds, discounts, complimentary, cash variance, aged/open tabs, peak hours, transaction volume. Not implemented today.

## 20. Coffee Shop / Cafeteria

Standard templates: Cafeteria Manager, Shift Supervisor, Barista, Counter Attendant, Cashier, Prep Staff — roles may be combined (section 7). Cafeteria is optimized for quick service. Core target lifecycle: `ORDER → PAY → ORDER NUMBER → PREPARE → READY → COLLECT` — **do not force table-service Restaurant workflow where unnecessary.**

**CURRENT STATE — confirmed directly against the schema:** `CoffeeShopCounter`, `CoffeeShopSeatingArea`, `CoffeeShopMenuCategory`, `CoffeeShopMenuItem`, `CoffeeShopModifierGroup`/`CoffeeShopModifier`/`CoffeeShopMenuItemModifierGroup`, `CoffeeShopOrder`, `CoffeeShopOrderItem`, `CoffeeShopOrderItemModifier`, `CoffeeShopOrderItemComboSelection`, `CoffeeShopOrderItemConsumption` all already exist. `CoffeeShopOrderStatus` = `OPEN → PREPARING → SERVED → PAID`, plus `VOIDED`/`CANCELLED` — the same structural pattern as Restaurant/Bar, including the same order-vs-production-state gap (section 18.8).

### 20.1 Cafeteria POS

Counter POS should optimize popular items, categories, fast quantity, quick tender, minimal required fields, walk-in sale, takeaway/dine-in. Customer identification should not be mandatory where operationally unnecessary. Not implemented today as a dedicated quick-service POS surface distinct from the general order-capture flow.

### 20.2 Barista Modifiers

Support size, milk, extra shot, syrup, other configured modifiers — only invoke modifier selection when required; common combinations may have shortcuts/presets.

**CURRENT STATE:** `CoffeeShopModifierGroup`/`CoffeeShopModifier` already exist as real modeling for this — shortcuts/presets for common combinations are not confirmed and would be a UI-layer target, not a data-model gap.

### 20.3 Order Number / Queue

After order/payment, assign an order number. Production queue: `QUEUED`/`PREPARING`/`READY`/`COLLECTED` where appropriate. Customer-facing display may be supported later. Not implemented today — no order-number or customer-facing queue-display concept exists.

### 20.4 Cafeteria Production Routing

One order may route to Barista, Kitchen/Prep, Counter, tracking partial readiness (e.g. "1/2 items ready" — overall order becomes READY when required components complete). Not implemented today as a partial-readiness tracking mechanism, though the underlying per-item station-routing primitive it would build on (`stationId`, section 18.13) already exists as a pattern in the Restaurant domain and could extend here.

### 20.5 Packaging

Packaging is inventory — cup, lid, sleeve, straw, takeaway box, bag, napkin. Recipes/BOM may include packaging consumption. Not implemented today as a distinct packaging-consumption concept, though `RecipeIngredient`'s existing polymorphic design (section 18.19) is deliberately positioned to extend to this without a schema change.

### 20.6 Batch Production

Support target prepared-product production (e.g. 30 samosas, 20 sandwiches, 15 pastries) via a potential Production Batch record: produced, sold, remaining, wasted — supporting better inventory/cost control. Not implemented today.

### 20.7 Cafeteria Wastage

Prepared products may expire or remain at closing — record explicit sold/carried-forward-where-policy-permits/wasted/reason. Not implemented today as a distinct prepared-product wastage flow (ties to section 18.22's Kitchen wastage gap, same underlying inventory-movement taxonomy per section 15.12).

### 20.8 Queue Management

Cafeteria operations should expose waiting, preparing, ready, average completion time, target completion time, high-load state — can drive staffing decisions. Not implemented today.

## 21. Shared F&B Architecture

Target concept:

```
F&B CORE
  Shared
    Catalog · Pricing · Modifiers · Promotions · Orders/commercial primitives
    Payments · Cashier · Inventory · Recipes · Customers
    Accounting integration · Reporting
  Restaurant
    Tables · Reservations · Waitlist · Courses · Kitchen
  Bar
    Tabs · Pour Control · Kegs · Spillage · Breakage · Beverage Variance
  Cafeteria
    Counter · Queue · Order Numbers · Barista · Quick Production · Packaging
```

### 21.1 Shared Core != One Giant Generic Model

Do not interpret shared F&B architecture as one generic Order table with arbitrary JSON containing every possible BU behavior. Shared concepts are reused where semantics genuinely match; specialized domain behavior remains explicit. **Exact persistence architecture will be decided later after Phase 3 repository comparison — this document defines domain boundaries, not a final database inheritance strategy.**

**CURRENT STATE — this principle is already partially validated by the existing implementation:** the current codebase already takes the "specialized, not one generic table" approach at the schema level — `KitchenOrder`, `BarOrder`, and `CoffeeShopOrder` are three separate, parallel model families (each with its own `*OrderItem`/`*OrderItemModifier`/`*OrderItemComboSelection`/`*OrderItemConsumption` set) rather than one polymorphic Order table, while genuinely shared concepts (`Combo`, `RecipeIngredient`, `Payment`, the inventory layer) are real, single, cross-BU models each BU's order family references. This existing shape is direct, verified evidence *for* this principle, not a target invented from nothing — Phase 3 should treat "three parallel order-family models + shared cross-cutting models" as the established pattern to extend (e.g. for the order-vs-production-state split in section 18.8), not a structure to replace with a single generic model.

## 22. High-Throughput / Peak-Hour Operations

**HIGH-THROUGHPUT / OPERATIONAL TEMPO ARCHITECTURE** — a major cross-cutting section. Hospitality Core must account for businesses where the system is used under significant time pressure: Restaurant dinner rush, Bar evening peak, Cafeteria breakfast/lunch rush, mass hotel check-in, morning Housekeeping turnover, conference registration, large Stores receiving session, bulk Laundry intake. **Functional completeness is insufficient if routine transactions require excessive time/clicks.**

### 22.1 Peak-Hour UX Principles

Critical high-throughput interfaces should support one/two-tap common-item entry, favorites, best sellers, recent items, category shortcuts, fast search, barcode support where relevant, rapid quantity entry, minimal unnecessary dialogs, modifier flow only when required, quick walk-in sale, quick table/order creation, keyboard-first desktop workflows, touch-first terminal/tablet workflows, hold/resume, fast tab switching, fast order recall, fast tender selection, background production routing, immediate submission feedback, clear unavailable-item indicators, fast waiter/table switching, and receipt operations that do not unnecessarily block subsequent transactions. **Premium visual design must never make transactional operations slower. Avoid excessive animations in operational POS workflows** — a direct, explicit qualification of this document's parent CLAUDE.md's own "Motion with restraint" design-quality-bar requirement for exactly these operational surfaces.

**CURRENT STATE:** Hold/resume already exists on `KitchenOrder` (section 18's opening note) — a real precedent for this principle. Favorites/best-sellers/recent-items, barcode support, and a keyboard-first/touch-first split are not confirmed to exist today and are target UX work, not data-model gaps.

### 22.2 Rush / Peak Mode

Hospitality Core may support an optional simplified Rush/Peak presentation — e.g. Restaurant: popular items, current table, order lines, HOLD, SEND; Bar: current tab, popular drinks, quantity, SERVE/PAY; Cafeteria: popular products, current order, quick tenders. **Rush Mode MAY simplify presentation. Rush Mode MUST NOT bypass pricing, required modifiers, authorization, inventory, payment integrity, tax, accounting, audit, or branch/BU scope.** Not implemented today.

### 22.3 Kitchen Peak Operation

KDS should support peak-hour visibility: new tickets, preparing, ready, oldest ticket, ticket-time threshold, station load, service type, course, priority. Also record the target concept of **Production Aggregation** — e.g. "Next 15 minutes: Chicken 18, Fries 24, Burger 11" — the Kitchen should understand both individual tickets and aggregate immediate demand. Not implemented today; ties directly to section 18.14's KDS gap and section 18.13's already-real per-item station routing, which is the data this aggregation view would summarize.

### 22.4 Performance Acceptance

Future implementation/testing should evaluate critical workflows such as time/clicks to: open POS; find common item; add item; change quantity; switch tab/table; submit order; recall order; initiate payment; complete cash payment; receive M-Pesa/card result; move to next transaction. **Do not invent exact millisecond targets now** — measurable targets should be defined during implementation/performance planning (recorded as an open decision, section 28).

### 22.5 Concurrent Load

Later verification must test realistic concurrent operation — e.g. multiple waiters submitting orders, multiple KDS stations updating items, multiple cashiers processing payments, a manager reviewing exceptions, inventory movements occurring, room charges posting concurrently. **Do not run a destructive load test in this documentation task** — recorded as a future testing requirement, not performed here.

### 22.6 Degraded Connectivity

Peak operations expose connectivity concerns. Target architecture should at minimum consider connectivity visibility, safe retries, idempotent submissions, duplicate-order prevention, duplicate-payment prevention, clear failure states. **Do not promise full offline POS** — true offline/degraded-operation architecture is recorded as an open decision requiring separate design (section 28), not answered here.

### 22.7 Explicit Business Actions / State Machines

Business state transitions should be expressed through explicit domain actions rather than arbitrary status-field editing — e.g. `CHECK_IN_GUEST`, `CHECK_OUT_GUEST`, `MOVE_ROOM`, `POST_JOURNAL`, `REVERSE_JOURNAL`, `APPROVE_PURCHASE_ORDER`, `RECEIVE_GOODS`, `SERVE_ORDER`, `CLOSE_CASHIER_SESSION`, `APPROVE_LEAVE` — rather than a generic `update status = X`. The domain action should enforce preconditions, permissions, scope, business rules, side effects, audit, and idempotency where required. Exact implementation architecture remains for later phases.

**CURRENT STATE:** The existing codebase already has real, named precedent for this principle — dedicated service functions like `kitchenService.applyKitchenOrderDiscount`, `kitchenService.holdOrder`/`resumeOrder`, `kitchenService.mergeOrders`, and `staffService.updateStaff`'s own Phase 1.1-hardened branch-reassignment check (which enforces preconditions/permissions/scope/audit-shaped reasoning, even without writing a formal audit record — section 26) are each already an explicit domain action, not a bare `update status = X`. This is validating evidence for the principle, not a claim that every state transition in the codebase already follows it — section 18.8's overloaded `KitchenOrderStatus` field is a concrete counter-example in the same domain, still relying on plain status assignment for PREPARING→READY→DELIVERED→PAID.

---

## 23. Cross-Domain Integration Requirements

Each Business Unit remains independently operational, but cross-BU integration is intentional and required by the target model:

- Restaurant charge → Accommodation guest folio (section 16.13).
- Housekeeping defect → Maintenance (section 17.8/16.17).
- Restaurant recipe → Inventory (section 15.13).
- Inventory purchase → Procurement → AP (section 15/14.9).
- Guest request → relevant BU/work queue (section 10/16.16).
- BU revenue → Accounting (section 14.7).
- Restaurant/Bar/Cafeteria order → Restaurant/Bar/Cafeteria revenue and, where room-charged, the guest folio (section 18.30).

Shared integrations must preserve source BU, property, source transaction, responsible employee, financial lineage, and audit history (ties directly to sections 14.16 and 25).

**CURRENT STATE:** The strongest existing cross-domain integration primitive is the transactional-outbox-based internal event bus named in CLAUDE.md's architecture ("REST API + an internal event bus (transactional outbox → Redis Streams) so every module reacts to reservation-ledger changes instead of polling each other") and `publishEvent`/`EventLog` (used, for example, by `inventoryService.ts`'s low-stock event, verified during Phase 1.1). `WorkAssignment`'s cross-BU sync (section 10), `Payment.referenceType`/`referenceId` (sections 14.16/16.13), and — newly confirmed in this checkpoint — the shared `Combo`/`RecipeIngredient`/inventory-layer models each F&B order family already references (section 21.1) are the real, reusable integration primitives this blueprint's later checkpoints should build cross-BU flows on top of, rather than inventing a new integration mechanism per domain.

## 24. Branch Isolation

All target capabilities remain subject to strict property isolation. A branch workspace must not leak another branch's staff, guests, reservations, rooms, orders, payments, inventory, suppliers where scoped, tasks, reports, documents, files, financial transactions, housekeeping, procurement, etc. Organization-wide aggregation belongs in explicit organization/master workspaces available only to appropriately authorized users. **Scope must be enforced server-side; UI filtering is not a security boundary.**

**CURRENT STATE:** This is precisely the guarantee Phase 1.1 spent its entire scope hardening — `attachPropertyContext`/`getUserBranchScope`'s fail-closed three-state model (`UNRESTRICTED`/`OWN_BRANCH`/`NO_ACCESS`, per the Phase 1.1 report sections 9–16) is the concrete server-side enforcement mechanism this principle already depends on today, for every route that wires it in. It is explicitly **single-role, single-branch** underneath (section 6's gap) — the target's multi-role/multi-scope model (section 7) will need to extend this same fail-closed philosophy across multiple concurrent Role Assignments, not replace it. Any Phase 3+ work on multi-scope authorization must preserve the fail-closed invariant Phase 1.1 established (no assignment ⇒ no access, never broad access) as it generalizes from one scope to many. Every Restaurant/Bar/Cafeteria model confirmed in sections 18–20 already carries a `propertyId` (and, for order rows, `tenantId`) directly, per the schema reads performed this checkpoint — this domain's isolation posture depends on the same server-side mechanism, not a separate one.

## 25. Business-Unit Isolation

Repeated from section 23 for emphasis as its own top-level principle per the requested document structure: each BU remains independently operational, but cross-BU integration is intentional (Restaurant→Folio, Housekeeping→Maintenance, Recipe→Inventory, Inventory→Procurement→AP, Guest request→BU/work queue, BU revenue→Accounting, Restaurant/Bar/Cafeteria→shared F&B core per section 21), and every such integration must preserve source BU, property, source transaction, responsible employee, financial lineage, and audit history. Section 21's confirmation that Restaurant/Bar/Cafeteria are already three separate model families sharing common cross-cutting models (not one collapsed generic model) is the concrete evidence this principle is already partially respected by the existing schema, not only a target aspiration.

## 26. Audit Requirements

Important operational/security/financial changes require durable auditability — role assignment, scope change, staff transfer, termination, journal posting/reversal, refund, discount, stock adjustment, wastage, supplier approval, PO approval, cash variance, room move, rate override, checkout override, lost-property custody, financial period reopen. Audit should answer: who, what, when, where, why, before, after, source transaction, approval.

**CURRENT STATE:** No general-purpose audit-log model exists today. The closest existing primitives are `StaffActivityLog` (per the schema's User relation read during Phase 1.1) and `EventLog` (the outbox table, section 23) — neither is a dedicated before/after-state audit trail for the specific sensitive actions listed above. Phase 1.1's own branch-reassignment fix (`BranchReassignmentDeniedError`) enforces the *rule* this section requires audit *evidence* for, but does not itself write an audit record — a real, named gap this blueprint should carry into Phase 3's gap analysis for the Staff-transfer/role-change row specifically. `KitchenOrder`'s discount/void staff-attribution fields (section 18.28) are the closest thing to a genuine per-action audit trail anywhere in the F&B domain, and are worth preserving as a pattern for the general-purpose audit log this section still records as missing.

## 27. Phase 2 — Locked Architectural Decisions

**D1.** StaffMember and User are separate.
**D2.** Not every staff member requires a system account.
**D3.** Position and system Role are separate concepts.
**D4.** Responsibilities and permissions are separate concepts.
**D5.** A staff member may hold multiple positions/responsibilities.
**D6.** A user may hold multiple roles.
**D7.** Role assignments are scope-aware.
**D8.** Temporary/acting assignments must be supported.
**D9.** Hotels are not required to instantiate every standard position.
**D10.** The architecture must support both small role-consolidated properties and large specialized organizations.
**D11.** Multiple roles combine authority, but segregation-of-duties rules can prohibit the same person from executing both sides of a controlled workflow.
**D12.** Department != Business Unit.
**D13.** Work must be surfaced primarily in operational context, not only through a generic task page.
**D14.** Approval/workflow is a shared platform concern.
**D15.** Posted financial records are corrected through controlled reversal/adjustment rather than silent mutation.
**D16.** Accounting is double-entry and operational systems feed accounting events.
**D17.** Procurement, Stores and AP are distinct responsibilities.
**D18.** PO, Goods Receipt, Supplier Invoice and Payment are separate business records.
**D19.** Historical reservation pricing must be preserved independently from current room-type pricing.
**D20.** A guest folio becomes a genuine transaction/subledger concept, not merely a calculated total.
**D21.** Cross-BU room charging preserves the source BU's revenue ownership.
**D22.** Room moves preserve room history rather than overwriting it.
**D23.** Housekeeping completion and room READY are conceptually distinct where inspection is required.
**D24.** Branch isolation is enforced server-side.
**D25.** Organization-wide aggregation belongs in explicit master/organization workspaces.
**D26.** Important operational/security/financial actions require auditability.
**D27.** Existing strong functionality should be preserved and evolved rather than unnecessarily rewritten.

**D28.** Restaurant, Bar and Cafeteria share appropriate F&B foundations but retain specialized operational workflows.
**D29.** Shared F&B architecture must not collapse specialized domains into an uncontrolled generic JSON/order model.
**D30.** Restaurant commercial order state and Kitchen production state are distinct concepts.
**D31.** Restaurant supports table service, reservations/waitlist, server sections, Kitchen routing and course/service workflows where configured.
**D32.** Kitchen preparation and production planning are first-class operational capabilities.
**D33.** Recipes/BOM must support UOM, yield and modifier/variant consumption.
**D34.** Wastage and remakes preserve operational history rather than deleting/rewriting source activity.
**D35.** Restaurant Cashier uses shared CashierSession/financial-control architecture.
**D36.** Cross-BU F&B settlement preserves source BU attribution.
**D37.** Bar supports both quick-sale and tab workflows.
**D38.** Bar inventory requires pour/bottle/keg quantity semantics and theoretical-vs-physical stock controls.
**D39.** Spillage, breakage and complimentary products are explicit controlled events.
**D40.** Cafeteria uses a quick-service order/pay/prepare/ready/collect model rather than being forced through full Restaurant table service.
**D41.** Cafeteria supports queue/order-number and production-routing concepts.
**D42.** Packaging and prepared-product production may participate in inventory/BOM.
**D43.** Hospitality Core interfaces are designed according to operational tempo.
**D44.** Peak/Rush Mode may simplify UI but may not bypass controls.
**D45.** Performance and transaction throughput are product acceptance criteria.
**D46.** Business lifecycle transitions are explicit domain actions rather than arbitrary status mutations.

**D47.** Standard positions are templates, not mandatory individual employees.
**D48.** One employee may hold multiple positions/responsibilities.
**D49.** One User may hold multiple RoleAssignments.
**D50.** RoleAssignments may have independent scopes and effective periods.
**D51.** Acting/temporary authority expires automatically.
**D52.** Multiple roles do not bypass segregation-of-duties.
**D53.** Department and Business Unit remain distinct. *(Restates D12 with the fuller People/Authorization framing from Checkpoint C's brief — same rule, not a new one.)*
**D54.** Spa scheduling considers therapist qualification, availability, service duration/buffer and resources.
**D55.** Package/session consumption preserves usage history.
**D56.** Commission derives from eligible transactions under configurable policy.
**D57.** Sensitive Spa consent/safety information receives stronger access control.
**D58.** Event management covers inquiry through settlement.
**D59.** Accepted commercial/event document changes preserve version history.
**D60.** BEO/event planning coordinates participating departments from one event source.
**D61.** Pool/Recreation supports access, capacity, activities, rentals and safety operations.
**D62.** Transportation is a dispatch/fleet domain.
**D63.** Driver/vehicle eligibility is validated before assignment.
**D64.** Gym supports membership, access, classes, trainers and equipment.
**D65.** Internal hotel laundry and commercial laundry are related but distinct.
**D66.** Housekeeping and Laundry must not maintain contradictory linen truth.
**D67.** Maintenance supports reactive and preventive work.
**D68.** Blocking room defects integrate with Accommodation availability.
**D69.** Security extends beyond incident logging and protects sensitive evidence.
**D70.** System administration is separate from business ownership.
**D71.** IT authority does not automatically grant financial/operational mutation authority.
**D72.** Responsibility, Task Template, Work Item and Assignment are distinct.
**D73.** Operational events may generate work automatically.
**D74.** Critical unfinished work survives shift changes.
**D75.** Approval/workflow is a shared platform capability.
**D76.** Policies support threshold, scope, multi-step approval, delegation and maker-checker.
**D77.** Effective authorization considers permission, scope, resource and workflow/SoD policy.
**D78.** Frontend visibility is not a security boundary.
**D79.** Notification, Work and Approval are distinct domain concepts.
**D80.** Guest, Customer, Corporate Account and Member are distinct concepts where semantics differ.
**D81.** Unified settlement preserves originating BU/property/source ownership.
**D82.** Payment allocation is explicit.
**D83.** Operational, management and financial reporting have different purposes/sources.
**D84.** Financial statements ultimately derive from accounting truth.
**D85.** Audit is first-class and ordinary users cannot rewrite it.
**D86.** Organization-wide aggregation exists only in explicit authorized master/organization contexts.
**D87.** Property selection establishes operational security context, not merely UI filtering.
**D88.** Legitimately variable hotel policies are configurable.
**D89.** Fundamental security/accounting invariants cannot be configured away.
**D90.** Property timezone, business date, shift and accounting period are distinct.
**D91.** Critical operations receive duplicate/concurrency protection where applicable.
**D92.** Failed backend transactions must never be represented as successful.
**D93.** Legitimate mistakes are correctable, but controlled historical transactions use reversal/version/adjustment rather than silent mutation.
**D94.** Important operational exceptions are proactively surfaced to responsible users.
**D95.** Each domain owns explicit lifecycle/state semantics.
**D96.** Material state transitions occur through controlled domain actions.
**D97.** External providers integrate through controlled application/domain adapters.
**D98.** Sensitive data may require stronger resource/field-level controls.
**D99.** Subscription entitlement, authorization and scope remain separate.
**D100.** Historical references generally survive master-data deactivation.
**D101.** Master data, transactions, operational work and configuration remain distinct concepts.
**D102.** End-to-end business scenarios are required for certification, not merely CRUD tests.
**D103.** Hospitality Core distinguishes Platform, Organization, Property and Operational Domain contexts.
**D104.** HR, Finance, Procurement, Stores, Maintenance, Security and IT are organizational functions rather than artificial revenue Business Units.
**D105.** Visual sophistication adapts to operational tempo.
**D106.** High-throughput operations prioritize speed, clarity and error prevention.

## 28. Open Decisions

Not yet decided; recorded explicitly rather than answered by invention:

- Final accounting valuation method (FIFO/weighted-average/other) for inventory costing.
- Exact accounting-period close/reopen policy and elevated-authority definition.
- Final Owner privilege architecture — whether `OWNER = bypass everything` remains the final design, or whether even Owner-initiated changes to posted/controlled records route through reversal/audit controls (section 12.1).
- Exact approval thresholds (amounts, categories, BU/property scope) for every workflow named in section 11.
- Precise organization/department hierarchy implementation (section 5's Department gap).
- Exact acting-role access-propagation rules for temporary/acting assignments (section 8).
- Exact self-inspection policies (segregation of duties in Housekeeping and elsewhere, section 9/17.5).
- Final tax/eTIMS implementation detail (section 14.19).
- Exact cashier register/terminal architecture (section 14.12/16.20/18.29).
- Final hotel-business-date implementation (section 14.14).
- Final folio-window architecture (how far the guest-facing folio view extends, section 16.12).
- Exact credential handling for guest-portal activation (section 16.21).
- Final supplier compliance requirements (section 15.5).
- Exact inventory bin/location depth (section 15.9).
- Final workflow-engine implementation model (section 11/14).
- Exact persistence architecture for the shared F&B core vs. Restaurant/Bar/Cafeteria specialization (section 21.1) — domain boundaries only, no database inheritance strategy decided.
- Whether the current single-field `KitchenOrderStatus`/`BarOrderStatus`/`CoffeeShopOrderStatus` split into separate commercial-order and production-state fields, and if so, the exact migration path from three years of existing order history (section 18.8).
- Measurable peak-hour performance targets (clicks/time per critical workflow) — deferred to implementation/performance planning, not invented in this document (section 22.4).
- True offline/degraded-connectivity POS architecture — explicitly not promised as full offline support (section 22.6).
- Exact bar pour/UOM-conversion data model (section 19.4).
- Whether Restaurant course-level HOLD/FIRE (section 18.12) is modeled on `KitchenOrderItem` directly or as a new first-class Course entity.
- Recurring/subscription Gym billing — dependent on safe recurring-payment architecture not yet designed (section 34.2).
- External physical access-device integration (gym turnstiles, door hardware) (section 34.3).
- Real-time flight-data integration for Transportation (section 32.7); today's flight fields are static capture only.
- Exact Customer/Guest/Corporate-Account/Member identity-resolution model — how the four concepts in section 44 relate at the data-model level.
- Final F&B shared-persistence strategy (restated from above — same open item as the `KitchenOrderStatus` split question, section 21.1/18.8).
- Final status-machine implementation strategy — one convention across every domain enum listed in section 59, or per-domain freedom within the same principles.
- **Platform Super Admin current-state discrepancy:** the Phase 1 audit and the Phase 1.1 report both reference a Platform/Organization-Owner distinction, but neither this document's own schema reads nor Phase 1.1's verification located a distinct Platform Super Admin identity/role in `roleCatalog.ts` (only `OWNER` and `AI_SERVICE` carry `bypassesPermissionChecks`). This document does **not** resolve that discrepancy by assumption (per Checkpoint C's explicit instruction) — it is recorded here as a **Phase 3 verification requirement**: confirm whether Platform Super Admin exists today as a separate mechanism (e.g. outside the tenant-scoped `Role`/`User` model entirely) or is a target-only concept this blueprint should design, before IT & System Administration (section 37.7) or any platform-tenant-boundary work begins.

## 29. Spa & Wellness

Spa is a scheduling/resource/service-delivery domain. Target lifecycle: Service Discovery → Service Selection → Appointment → Therapist/Resource Availability → Therapist Assignment → Pre-Service Requirements → Guest Arrival → Check-In → Treatment → Consumable Usage → Completion → Payment/Room Charge/Package Usage → Commission → Follow-Up. Standard responsibility templates (composable, not mandatory — section 7): Spa Manager, Spa Supervisor, Spa Receptionist, Therapist, Beauty Technician, Spa Attendant.

**CURRENT STATE — confirmed directly against `backend/prisma/schema.prisma`: this is one of the more mature Business Units in the repository, consistent with the Phase 1 audit's "Spa/Conference/Pool/Transport/Gym — OPERATIONAL WITH LIMITATIONS — real domain lifecycles, specialist/control gaps."** Real models already exist: `SpaTreatmentCategory`, `SpaTreatment`, `SpaTreatmentRoom`, `SpaTherapist`, `SpaTherapistAvailability`, `SpaPackage`/`SpaPackageItem`/`SpaPackagePurchase`, `SpaAppointment`, `SpaTreatmentConsumption`, `SpaRetailSale`. `SpaAppointmentStatus` is `BOOKED → CONFIRMED → CHECKED_IN → IN_PROGRESS → COMPLETED → PAID`, plus `CANCELLED`/`NO_SHOW` — this already matches this section's own target appointment-state list almost exactly (the target's illustrative `BOOKED/CONFIRMED/CHECKED_IN/IN_PROGRESS/COMPLETED` plus exceptions is, in fact, the existing enum, not an invented one).

### 29.1 Spa Manager / Reception / Therapist Workspaces

Spa Manager owns service catalogue, therapist workforce, appointments, rooms/resources, treatment standards, guest experience, packages, retail, consumables, commissions, revenue, complaints, utilization, opening/closing, reporting. Spa Reception needs an appointment-centric workspace (Today, Upcoming Appointments, New Appointment, Check-In, Waitlist where configured, Therapist Availability, Room Availability, Packages, Payments). Therapist workspace needs My Schedule, Next Guest, Treatment Information, Relevant Guest Notes, Treatment Checklist, Consumables, Complete Treatment, Follow-Up — and must **not** expose unrelated sensitive guest information (ties directly to section 29.4's consent-data access control). None of these three workspaces exist today as dedicated surfaces; the underlying appointment/therapist data they'd compose already does.

### 29.2 Service Catalogue / Scheduling

A Service may carry name, category, description, duration, buffer/cleanup duration, price, tax, required therapist skill, compatible room/resource, consumables/BOM, consent/safety requirements, commission rule, active/availability state. Availability must consider therapist availability + qualification/skill + service duration + buffer + room availability + required equipment/resource, and must prevent double booking.

**CURRENT STATE:** `SpaTreatment`/`SpaTreatmentRoom`/`SpaTherapist`/`SpaTherapistAvailability` already exist — real scheduling-input data. Whether double-booking prevention for Spa resources uses the same class of DB-level guarantee Accommodation's room-night hold uses (CLAUDE.md's exclusion-constraint architecture, section 16.9's current-state note) or a weaker application-layer check is a Phase 3 verification question, not assumed either way here — this matters directly for section 53.3's Concurrency principle ("two users booking same Spa resource").

### 29.3 Packages / Membership / Commission

Packages must preserve transactional usage history (e.g. 5 massages purchased, 3 used, 2 remaining) — never merely overwrite a remaining-sessions counter without usage records. Membership is supported where configured but not forced onto every property. Commission derives from eligible completed transactions under configurable rules (dimensions: service, employee, product, package, percentage, fixed amount, period), with refund/cancellation impact following policy.

**CURRENT STATE:** `SpaPackage`/`SpaPackageItem`/`SpaPackagePurchase` already exist — real package-purchase tracking; whether purchase-to-usage decrementing already preserves a full usage-record trail (vs. a bare remaining-count field) is a Phase 3 verification question. No commission-calculation model exists today.

### 29.4 Consent / Sensitive Information

Support configurable consent forms, contraindication declarations, allergies/sensitivities, treatment acknowledgements, restricted practitioner notes, signature/confirmation — requiring **stronger privacy controls than ordinary guest preferences** (ties directly to section 61's Privacy/Sensitive Data principle). Not implemented today; no consent/contraindication model exists in the schema, and this is a genuine gap given how sensitive this data category is.

### 29.5 Consumables / Retail / Room Charge / Reporting

Treatment completion may consume oils, creams, towels where consumption semantics apply, disposables, and other supplies; Spa may sell retail products through appropriate POS capability. Spa charge-to-room validates active stay and folio eligibility; Spa retains originating revenue ownership (same pattern as section 18.30's Restaurant room-charge principle). Target reporting: bookings, revenue, treatment mix, therapist utilization, room utilization, no-shows, cancellations, package usage, commission, retail, consumable usage, average transaction, appropriate retention metrics.

**CURRENT STATE:** `SpaTreatmentConsumption` and `SpaRetailSale` already exist — real consumption and retail-sale tracking, directly analogous to `KitchenOrderItemConsumption` (section 18.21). Dedicated Spa reporting surfaces do not exist today.

## 30. Conference & Events

Events are a project/resource/time-based operation. Target lifecycle: Inquiry → Qualification → Proposal/Quote → Tentative Hold → Contract → Deposit → Confirmed Event → Planning → Resources → Staffing → BEO/Event Order → Setup → Execution → Additional Charges → Breakdown → Final Invoice → Settlement → Close. Templates: Events Manager, Event Coordinator, Banqueting Manager, Banqueting Supervisor, Event Service Staff, AV/Technical Staff.

**CURRENT STATE — confirmed directly against the schema, and notably mature:** `ConferenceVenue`, `ConferenceSeatingConfiguration`, `ConferenceBooking` already exist. `ConferenceBookingStatus` is `INQUIRY → QUOTED → TENTATIVE → CONFIRMED → IN_PROGRESS → COMPLETED → PAID`, plus `CANCELLED` — this **already matches almost the entire target commercial lifecycle** described in this section's own opening paragraph (Inquiry→Qualification/Quote→Tentative→Confirmed→...→Close), which is real, verified evidence this domain is substantially built already, not a from-scratch design.

### 30.1 Event Manager Workspace / Inquiry / Venues

Event Manager workspace target: New Inquiries, Quotes Awaiting Response, Tentative Holds, Confirmed Events, Deposits Outstanding, Events This Week, Resource Conflicts, Staffing Gaps, Upcoming Setup, Outstanding Invoices — not implemented today as a dedicated surface. Inquiry capture: customer, contact, event type, date/time, expected attendance, venue, F&B, AV, accommodation, transport, notes, estimated budget where appropriate. Venues support capacity, layout, availability, equipment, setup/cleanup buffer, rates, restrictions, amenities, with possible layouts (Theatre/Classroom/Boardroom/U-Shape/Banquet/Cocktail) and must prevent resource conflicts.

**CURRENT STATE:** `ConferenceVenue`/`ConferenceSeatingConfiguration` already exist — real venue and layout-configuration data; whether resource-conflict prevention has the same DB-level guarantee as Accommodation's exclusion constraint is a Phase 3 verification question (same open point as section 29.2's Spa-resource equivalent).

### 30.2 Quote / Contract / BEO / Event Changes

A Quote/Proposal may include venue, F&B, equipment, accommodation, transport, staffing, other services, tax, discount, deposit, terms — accepted commercial terms must be historically preserved (ties to D19's reservation-pricing-preservation principle, applied here to events). Contract versioning must not silently overwrite accepted contracts — preserve versions and acceptance history (D59). The BEO (Banquet Event Order) is the central operational document (event, date, venue, guest count, layout, timeline, menu, beverages, AV, equipment, staff, setup, special instructions, billing, department responsibilities), with departments seeing only relevant portions. Confirmed events can generate operational work (room setup, AV setup, food preparation, signage, staffing, registration, security, transport). Late changes preserve request, requester, time, operational impact, price impact, approval, affected departments.

**CURRENT STATE:** None of quote/contract versioning, a first-class BEO document, or event-generated work-item creation are confirmed to exist today — genuine gaps. `WorkAssignment` (section 10) is the existing cross-BU primitive event-generated work should route through, consistent with every other domain in this document.

### 30.3 Billing / Reporting

Support deposit, milestone payment, final invoice, additional charge, refund/credit, corporate AR (ties directly to section 14.10's still-not-implemented CustomerAccount/AR gap — Events is one of the domains that most needs it, per the brief's own corporate-billing framing). Target reporting: inquiry conversion, event revenue, venue utilization, attendance, event type, cancellations, average event value, outstanding deposits, resource utilization, profitability once accounting truth exists (section 14). Not implemented today as dedicated reporting.

## 31. Pool & Recreation

Templates: Recreation Manager, Pool Supervisor, Lifeguard, Pool Attendant, Recreation Attendant. Core capabilities: access, capacity, activities, rentals, equipment, safety checks, incidents, maintenance, staff coverage, guest charging.

**CURRENT STATE — confirmed directly against the schema:** `PoolArea`, `PoolActivityCategory`, `PoolActivity`, `PoolInstructor`, `PoolCabana`, `PoolLounger`, `PoolEquipmentItem`, `PoolBooking`, `PoolBookingItem` already exist. `PoolBookingStatus` is only `OPEN → COMPLETED → PAID`, plus `CANCELLED` — a real but comparatively thin lifecycle next to Spa/Conference/Transport's richer status enums, consistent with Pool being one of the less differentiated BUs in the current implementation.

### 31.1 Pool Workspace / Access / Capacity / Lifeguard Coverage

Target workspace: current occupancy, capacity, lifeguards on duty, activities, equipment rentals, overdue rentals, safety checks, incidents, maintenance issues — not implemented today as a dedicated surface. Access may support Hotel Guest, Member, Day Pass, Event Guest, Paid Visitor. Capacity supports maximum/current/warning threshold where configured. Where property policy requires qualified coverage, missing qualified lifeguard coverage becomes an operational exception (ties to section 57's Alerts/Exception architecture) — none of access-type differentiation, capacity thresholds, or lifeguard-coverage exception detection are confirmed to exist today.

### 31.2 Activities / Rentals / Safety

Activities (swimming lesson, aqua aerobics, children's activity, pool event, recreation activity) may include schedule, instructor, capacity, participants, price, resource. Rentals (towel, float, sports equipment, cabana, locker) follow `AVAILABLE → ISSUED → RETURNED`, with `DAMAGED`/`LOST`/`OVERDUE` exceptions. Safety checks are configurable operational checks — **do not hardcode jurisdiction-specific thresholds** (same principle as sections 18.25/19.8); incidents can escalate into Security/Management (ties to section 36's Security domain).

**CURRENT STATE:** `PoolActivity`/`PoolInstructor` and `PoolCabana`/`PoolLounger`/`PoolEquipmentItem` already exist — real activity-scheduling and rental-asset data. A rental issue/return lifecycle with damage/loss/overdue exception states is not confirmed to exist today and should be verified at Phase 3.

### 31.3 Pool Reporting

Target: usage, revenue, capacity, activities, rentals, incidents, equipment damage/loss, staffing, safety-check completion. Not implemented today.

## 32. Transportation / Airport Transfers

Transportation is a dispatch/fleet/service-delivery domain. Target lifecycle: Request → Quote/Rate → Booking → Vehicle Assignment → Driver Assignment → Confirmation → Dispatch → Pickup → Trip → Drop-Off → Completion → Payment/Room Charge → Close. Templates: Transport Manager, Dispatcher, Driver, Fleet/Transport Officer.

**CURRENT STATE — confirmed directly against the schema, and notably mature:** `Vehicle`, `Driver`, `TransferServiceCategory`, `TransferLocation`, `TransferService`, `TransferBooking` already exist. `TransferBookingStatus` is `REQUESTED → CONFIRMED → ASSIGNED → EN_ROUTE → ARRIVED → IN_PROGRESS → COMPLETED → PAID` — this **already closely matches this section's own target dispatch lifecycle** (Request→Booking→Vehicle/Driver Assignment→Confirmation→Dispatch→Pickup→Trip→Drop-Off→Completion), again real, verified evidence rather than a from-scratch design.

### 32.1 Dispatcher Workspace / Trip Booking

Dispatcher needs a timeline/dispatch board (time, pickup, destination, driver, vehicle, status) with attention flags for unassigned trip, late driver, vehicle unavailable, flight delay, maintenance due, licence/certification expiry — not implemented today as a dedicated surface. Trip booking captures customer/guest, pickup, destination, date/time, passengers, luggage, flight details where applicable, vehicle requirement, special instructions, rate, payment, room charge.

**CURRENT STATE:** `TransferBooking` already carries the booking-capture fields this target describes at the data level (per this section's opening note); the dispatch-board/attention-flag *view* over that data does not exist today.

### 32.2 Vehicle / Driver Eligibility / Trip States

Vehicle target data: registration, make/model, capacity, type, status, mileage, fuel type, insurance, inspection/compliance dates, maintenance schedule. Driver eligibility must validate active employment/assignment, appropriate licence/credential, availability, shift, and no conflicting trip before assignment (D63). Trip states: `REQUESTED → CONFIRMED → DISPATCHED → EN_ROUTE_TO_PICKUP → PASSENGER_ON_BOARD → COMPLETED`, exceptions `CANCELLED`/`NO_SHOW`.

**CURRENT STATE:** `Vehicle`/`Driver` already exist as real models; the existing `TransferBookingStatus` enum (this section's opening note) is a close but not identical match to this target's illustrative trip-state list (e.g. `ASSIGNED`/`EN_ROUTE`/`ARRIVED` vs. the target's `DISPATCHED`/`EN_ROUTE_TO_PICKUP`/`PASSENGER_ON_BOARD` — different label granularity, same conceptual shape) — reconciling the exact final state names is a Phase 3 naming decision, not a functional gap. Driver-eligibility validation (licence/credential/conflicting-trip checks) at assignment time is not confirmed to exist as an enforced rule today.

### 32.3 Mileage / Fuel / Flight / Accommodation Integration / Maintenance / Reporting

Mileage may capture opening/closing odometer and trip distance. Fuel may capture vehicle, litres, cost, odometer, supplier/station, receipt, integrating later with expenses/accounting (section 14). Flight information may store flight number/planned time — **real-time flight integration remains optional/future** (open decision). A hotel Reservation can create a transport request without duplicating guest identity (ties to section 44's Guest/Customer architecture). Vehicle defects can create Maintenance work and affect availability (ties to section 35.3). Target reporting: trips, revenue, driver utilization, vehicle utilization, cancellations, no-shows, punctuality, mileage, fuel, maintenance, revenue/cost by vehicle where accounting permits.

**CURRENT STATE:** None of mileage capture, fuel-log capture, flight-detail storage, or vehicle-maintenance linkage are confirmed to exist today as distinct tracked concepts beyond whatever fields `Vehicle`/`TransferBooking` already carry — genuine gaps, and each is recorded as such rather than assumed solved by the domain's otherwise-strong booking lifecycle.

## 33. Gym & Fitness

Gym combines membership, access, classes, trainers, retail, equipment. Templates: Gym Manager, Gym Receptionist, Fitness Trainer, Class Instructor, Gym Attendant.

**CURRENT STATE — confirmed directly against the schema, and notably mature:** `GymMembershipPlan`, `GymMember`, `GymTrainer`, `GymClass`, `GymClassBooking`, `GymAttendance`, `GymPersonalTrainingAppointment`, `GymRetailSale`, `GymFitnessArea`, `GymEquipment` already exist — the fullest model set of any domain covered in this checkpoint, spanning membership, classes, personal training, retail, and equipment in one coherent set.

### 33.1 Member Lifecycle / Membership / Reception / Access

Target member lifecycle: Prospect/Guest → Registration → Membership/Day Pass → Payment → Active → Check-In → Usage → Renewal, exceptions `EXPIRED`/`SUSPENDED`/`CANCELLED`. Membership supports type, duration, start/end, price, benefits, access rules, classes, freeze, renewal, guest passes — **recurring billing remains an implementation decision dependent on safe payment architecture** (open decision). Reception needs Member Lookup, Check-In, Membership Status, Day Pass, Payment, Class Booking, Trainer Booking, Retail. Access validation checks active membership, allowed access, restrictions, capacity where relevant — **hardware access-device integration remains optional** (open decision).

**CURRENT STATE:** `GymMembershipPlan`/`GymMember` already exist as real models; a dedicated Reception workspace and hardware access-device integration are not implemented (the latter explicitly recorded as optional/future, not a gap to close).

### 33.2 Classes / Personal Training / Trainer Commission / Equipment

Classes support instructor, schedule, room/resource, capacity, booking, waitlist, attendance. Personal Training captures member, trainer, date/time, duration, service, package/session. Trainer commission derives from eligible completed services/sales under configurable policy (same D56 principle as Spa). Equipment tracks equipment, location, condition, maintenance, out-of-service, inspection, with defects able to create Maintenance work (section 35.3).

**CURRENT STATE:** `GymClass`/`GymClassBooking`, `GymPersonalTrainingAppointment`, and `GymEquipment` already exist — real, working data for all four of these target concepts. No trainer-commission-calculation model exists today (same gap class as Spa's section 29.3).

### 33.3 Gym Reporting

Target: active members, new memberships, renewals, expiries, attendance, class utilization, trainer utilization, membership revenue, PT revenue, retail, equipment downtime. Not implemented today.

## 34. Laundry

Two related but distinct contexts. **A. Internal Hotel Laundry:** Rooms/Housekeeping/Restaurant/Spa/Gym/Pool/Events → Soiled Items → Laundry → Clean Items → Return. **B. Commercial Guest/Customer Laundry:** Customer Items → Intake → Count → Service → Process → Quality Check → Package → Return → Payment. Templates: Laundry Manager, Laundry Supervisor, Laundry Attendant, Laundry Reception/Cashier where applicable.

**CURRENT STATE — confirmed directly against the schema, with an important pre-existing consolidation already recorded in the code itself:** `LaundryOrder`, `LaundryOrderItem`, `LaundryServiceCategory`, `LaundryService` already exist, with `LaundryOrderStatus` = `REQUESTED → RECEIVED → INSPECTION → SORTING → WASHING → DRYING → IRONING → FOLDING → ...` (further terminal states not re-verified this checkpoint, but the granular multi-stage process lifecycle already matches this section's own target `RECEIVED→SORTING→WASHING→DRYING→IRONING→QC→CLEAN STORE→RETURNED` almost exactly). A legacy `LaundryRequest` model also still exists in the schema — per this repository's own comment (read during Phase 1.1's investigation): *"EPIC 1 gap-closure — Laundry Services' real order model, replacing the old ungated LaundryRequest (left untouched, historical data only, no longer reachable)."* This is direct, first-party evidence that the codebase has already made and recorded the exact "old/new laundry model" distinction the Phase 1 audit's R12 HIGH finding ("duplicate...old/new Laundry...complicate ownership/migration") flags as a risk — `LaundryOrder` is the real, current system; `LaundryRequest` is deliberately retired, not a live parallel system this blueprint needs to reconcile.

### 34.1 Internal Laundry / Commercial Laundry / Tracking Granularity

Internal laundry tracks movement from operational departments into Laundry and back, potentially `RECEIVED → SORTING → WASHING → DRYING → IRONING → QC → CLEAN STORE → RETURNED` (not every item requires every stage). Commercial laundry captures item type, quantity, condition, service, special instructions, expected completion, price. Tracking granularity should be property-appropriate: quantity-level, or piece/tag-level where needed.

**CURRENT STATE:** `LaundryOrder`/`LaundryOrderItem` already implement the multi-stage process lifecycle (this section's opening note); whether the *internal* (department-to-department) vs. *commercial* (guest-facing, paid) distinction this target describes is cleanly separated in the current single `LaundryOrder` model, or conflated, is a Phase 3 verification question.

### 34.2 Services / Loads / Machines / Chemicals / Damage

Services: Wash, Wash & Iron, Dry Clean, Iron Only, Express (`LaundryServiceCategory`/`LaundryService` already exist, matching this concept). Loads (target): Load/Machine/Category/Weight/Started/Completed/Status — not implemented today as a distinct batch-production concept, though this is the same class of gap as section 20.6's Cafeteria Batch Production. Machines (target): capacity/status/availability/maintenance — not implemented today; ties to section 35's Maintenance/Equipment gap. Chemicals (detergent, bleach, softener, stain remover, packaging) may participate in inventory/BOM, same polymorphic pattern as `RecipeIngredient` (section 18.19) — not implemented today. Damage/loss preserves pre-existing condition, damage, missing item, investigation, resolution — not implemented today.

### 34.3 Housekeeping/Linen Coherence / Payment / Reporting

Housekeeping and Laundry **must share a coherent linen lifecycle — do not create two contradictory linen systems** (D66; ties directly to section 17.10's Housekeeping linen-state gap, which this domain's own linen movement must resolve jointly, not separately). Commercial/guest laundry can use configured payment or room charge; Laundry retains revenue ownership (same pattern as sections 18.30/29.5). Target reporting: volume, pieces/kg, turnaround, internal/commercial, machine utilization, rewash, damage/loss, chemical consumption, revenue, overdue requests, linen movement.

**CURRENT STATE:** No dedicated linen-state model exists in either Housekeeping (section 17.10) or Laundry today — this is the same single gap, correctly understood as one problem shared across two domain sections rather than two separate ones, which is exactly the coherence this principle demands.

## 35. Maintenance & Engineering

Maintenance is a shared operational domain. Reactive lifecycle: Issue Reported → Triage → Priority → Assignment → Diagnosis → Work → Parts → Resolution → Verification → Close. Preventive lifecycle: Asset → Maintenance Schedule → Work Order → Service → Record → Next Due. Templates: Chief Engineer/Maintenance Manager, Maintenance Supervisor, Technician, Specialist Technician, External Contractor — **external contractors need not automatically be system Users** (ties to D2's "not every staff member requires a system account," extended here to non-employee contractors).

**CURRENT STATE (Phase 1 audit, section 50): "Maintenance — OPERATIONAL WITH LIMITATIONS — Reactive tasks, not full preventive management."** Confirmed directly against the schema: `MaintenanceTask` exists, with `MaintenancePriority` (`LOW`/`MEDIUM`/`HIGH`/`URGENT`) and `MaintenanceStatus` (starting `REPORTED`, further states not re-verified this checkpoint) — a real reactive-work model, consistent with the audit's own framing. No preventive-maintenance-schedule or asset-register model exists.

### 35.1 Maintenance Dashboard / Work Order

Target dashboard: open work orders, critical/urgent/normal, rooms out of order, equipment down, preventive maintenance due, overdue work, technicians on duty, parts low — not implemented today. Work order target capture: property, BU/department, asset/location/room, issue, priority, reporter, assignee, status, timestamps, diagnosis, work performed, parts, labour, attachments, verification, downtime.

**CURRENT STATE:** `MaintenanceTask` already carries reporter/assignee Staff relations and a priority field (this section's opening note) — a real, if partial, subset of this target capture list; parts/labour/attachments/downtime tracking on the work order itself is not confirmed to exist today.

### 35.2 Room Integration / Asset Register / Preventive Maintenance / Parts / External Vendors

A blocking room defect may move a room into an appropriate unavailable/out-of-order state; repair completion may require Housekeeping/inspection before READY (ties directly to sections 16.17/17.14's existing Accommodation↔Housekeeping↔Maintenance integration gap — this is the same three-way coordination, not a separate one). Asset register may include HVAC, generator, boiler, lift, kitchen equipment, laundry machine, pool equipment, vehicle, gym equipment, IT equipment — a Maintenance asset may link to a Finance Fixed Asset but is **not automatically identical** to one (ties to section 14.18's Fixed Assets gap and section 15.16's Equipment/Fixed-Asset distinction, both already-recorded gaps this section doesn't duplicate). Preventive schedules may use date, interval, runtime, mileage, manufacturer requirement, or policy, generating recurring work. Work-order parts create controlled inventory movements (ties to section 15's inventory-movement architecture). External vendors may flow through Service Procurement → Contractor → Service Acceptance → AP (ties to the still-not-implemented AP/Service-Procurement gap, sections 14.9/15.17).

**CURRENT STATE:** None of a formal asset register, preventive-maintenance scheduling, or parts-consumption-from-work-order exist today — real, named gaps; `Equipment` (section 15.16) is the closest existing model, generic across domains rather than Maintenance-specific.

### 35.3 Reporting

Target: open/closed, response time, resolution time, downtime, recurring faults, preventive completion, asset history, parts, labour, vendor cost, room OOO time, equipment availability. Not implemented today.

## 36. Security

Security must extend beyond incident logging. Templates: Security Manager, Security Supervisor, Security Officer, Control Room Operator.

**CURRENT STATE (Phase 1 audit, section 50): "Security — PARTIALLY IMPLEMENTED — Incident log."** Confirmed directly against the schema: `SecurityLog` exists as a single model — a real incident-log foundation, but, exactly as the audit states, not the fuller domain (patrols, visitor management, key custody, emergency response) this section targets.

### 36.1 Security Workspace / Incident

Target workspace: Active Incidents, Open Investigations, Officers On Duty, Patrols, Visitors/Contractors, Lost & Found Escalations, Safety Alerts, Access Exceptions, Emergency Events — not implemented today. Incident target capture: category, location, time, reporter, people involved, description, severity, immediate action, evidence, witnesses, escalation, follow-up, outcome, status, with appropriately restricted access (ties to section 61's Privacy principle — security investigations are explicitly named there as a sensitive-data category).

**CURRENT STATE:** `SecurityLog`'s exact field set against this target capture list was not individually re-verified this checkpoint (only its existence and the audit's own "incident log" characterization); its richness relative to this target should be a specific Phase 3 gap-analysis item rather than assumed either way.

### 36.2 Patrols / Visitor-Contractor / Physical Key Custody / Emergency Response

Patrols support route, scheduled time, officer, checkpoint, completion, exception — **do not require advanced hardware initially.** Visitor/Contractor tracking (where needed) supports visitor, purpose, host, entry, exit, pass, vehicle — contractors may link to Maintenance/Procurement (ties to section 35.2's external-vendor flow). Physical key/access custody (where configured) tracks asset/key, issued to, time, returned — **do not conflate physical key custody with digital authorization** (a deliberate, important distinction from this document's own RBAC target in section 40, which governs *system* authority, not physical objects). Emergency response supports coordination/logging/escalation for configured emergency procedures — **Hospitality Core does not claim to replace emergency services.**

**CURRENT STATE:** None of patrols, visitor/contractor tracking, physical key custody, or emergency-response coordination exist today beyond whatever `SecurityLog`'s incident capture already provides — genuine gaps, and this domain remains the least built of the ten Business Units confirmed in this checkpoint (Lost & Found, by contrast, already has its own real model — `LostFoundItem`, section 17.9 — which is Housekeeping-owned, not Security-owned, and this section does not duplicate that coverage).

### 36.3 Reporting

Target: incidents, severity/category, location, response, patrol completion, access exceptions, visitor activity, unresolved investigations. Not implemented today.

## 37. IT & System Administration

IT/System Administration is distinct from business ownership. Templates: Organization System Administrator, Property IT Administrator, IT Support, Integration Administrator, Platform Super Administrator.

**IMPORTANT — per Checkpoint C's explicit instruction, this discrepancy is recorded, not resolved:** the Phase 1 audit and the Phase 1.1 report both reference a Platform/Organization-Owner distinction (CLAUDE.md itself separately names "Platform Super Admin" as a concept distinct from Organization Owner — see Phase 1.1's own security-invariant 8, "Platform Super Admin remains separate and functional," which that report marked UNCHANGED/NOT APPLICABLE because "this codebase's role catalog has no distinct Platform Super Admin identity from Organization Owner in the code paths [Phase 1.1] touched"). This document does not resolve that by assumption; it is carried forward as a **Phase 3 verification requirement** (also recorded in section 28's Open Decisions).

**CURRENT STATE:** No models for user sessions, MFA, device/terminal registration, or integration-credential administration exist in the schema (confirmed by the absence of any `Session`/`Device`/`Terminal`/`Integration` model during this checkpoint's schema read) — this entire domain is a genuine, almost total gap, consistent with the Phase 1 audit not rating IT/System Administration at all in its own domain-maturity table (section 50 of that report has no IT row — it was outside that audit's scope, not merely unrated).

### 37.1 System Administrator Authority Boundary

A System Administrator may manage, according to scope: users, access provisioning, role assignments, devices, terminals, integrations, configuration, system health, access/audit information. **IT authority must NOT automatically grant journal approval, supplier payment, refund authority, financial posting, or business transaction override** — a direct, explicit application of this document's segregation-of-duties principle (section 9) to the IT role specifically, since "can administer the system" and "can authorize business transactions" are easily and dangerously conflated in practice.

### 37.2 User Lifecycle / Session Security

Target: Access Requested → Approved → Provisioned → Roles Assigned → Scope Assigned → Active. Position/transfer changes should trigger access review (ties directly to section 13.8's Transfer-workflow gap — "access re-evaluated" is the same requirement, now framed from the IT-administration side rather than the HR-transfer side). Offboarding should trigger account suspension/disable, session revocation, role-assignment closure, scope removal (ties directly to section 13.9's confirmed R3 HIGH gap — termination today does not revoke an active session; this is the same unresolved gap, not a new one). Target session/security capabilities: active sessions, forced logout, password/reset controls, MFA readiness, login history, failed-login visibility, privileged-action logging, suspension/lock, device/session visibility. None of these exist today.

### 37.3 Integrations / Terminals-Devices / Platform Administration

Central controlled administration for integrations (Razzo Pay, M-Pesa, card providers, email, SMS, WhatsApp, media/storage, OTA, tax/e-invoicing, future providers) — **secrets must not be casually exposed in ordinary admin UI.** Terminals/devices (Front Desk Terminal, Restaurant POS, Bar POS, Cashier Terminal, KDS Station) are useful for cashier sessions, printing, configuration, audit, operational identity. Platform staff and hotel organization staff remain distinct; platform access to tenant data requires explicit controlled architecture (ties to the Platform Super Admin discrepancy above).

**CURRENT STATE:** Every specific provider named above (RazzoPay, M-Pesa) already has real, working backend integration code (`razzoPayClient.ts`, M-Pesa Daraja per CLAUDE.md's tech stack) — but there is no *centralized administrative surface* over those credentials distinct from `.env`-style configuration; no Terminal/Device model exists. This is worth stating precisely: the integrations themselves are real, the **administration layer over them** is the gap.

## 38. Shared Work Management

This section extends, rather than replaces, Checkpoint A's Work Management Principle (section 10) — the same underlying primitive (`WorkAssignment`, confirmed real and reused throughout this document) with the fuller conceptual taxonomy Checkpoint C's brief requires.

**Lock the distinctions:** Responsibility != Task Template != Work Item != Assignment. **Responsibility** is a durable expectation attached to organizational responsibility/position (section 13.11). **Task Template** is a repeatable operational instruction. **Work Item** is a concrete work occurrence. **Assignment** is who/which team is responsible. Work sources may include `MANUAL`, `RECURRING`, `EVENT_GENERATED`, `EXCEPTION_GENERATED`, `WORKFLOW_GENERATED` — e.g. checkout → cleaning work; failed room inspection → rework; event confirmation → setup work (section 30.2); maintenance report → work order.

Conceptual common lifecycle: `OPEN → ASSIGNED → ACCEPTED → IN_PROGRESS → COMPLETED → VERIFIED where required → CLOSED`, exceptions `BLOCKED`/`CANCELLED`/`ESCALATED`. Support checklists, notes, evidence, measurements, documents, signatures where required, supervisor verification, escalation, handover. **Unfinished critical work must survive shift changes** (ties directly to section 48's Shift Handover architecture).

**CURRENT STATE:** `WorkAssignment` (Phase 3, RLS-hardened by Phase 1.1's C1 fix) is real, cross-BU infrastructure exactly matching the "Work Item"/"Assignment" half of this taxonomy; it has no `status` beyond `PENDING/IN_PROGRESS/COMPLETED/CANCELLED` (a subset of this target's fuller lifecycle, missing `ASSIGNED`/`ACCEPTED`/`VERIFIED`/`BLOCKED`/`ESCALATED` as distinct states) and no Task Template or Responsibility-to-Work-generation-rule concept at all. Extending `WorkAssignment`'s existing status enum vs. introducing new companion models for Task Template/Responsibility is a Phase 3 design decision, not resolved here.

## 39. Shared Workflow / Approval Engine

This section extends, rather than replaces, Checkpoint A's Approval/Workflow Principle (section 11).

Target concepts: Workflow Definition, Approval Policy, Approval Request, Approval Step, Approver Resolution, Approval Decision, Threshold, Delegation, Escalation, Maker-Checker, Audit. Potential uses (a superset of section 11's original list, now grounded against every domain this document covers): Leave, Purchase Requisition, Purchase Order, Supplier Approval, Stock Adjustment, Wastage, Refund, Discount, Complimentary, Cash Variance, Journal, Supplier Payment, Credit Note, Period Reopen, Staff Transfer, Privileged Access, Expense, Rate Override.

Approval Policy may consider transaction type, amount, property, BU, department, role, sensitivity, requester, risk, emergency status. Multi-step approval supports multiple sequential approval steps with configurable thresholds. Maker-checker: having both permissions does not necessarily permit self-approval — where policy requires, `creator != approver` (this is the general form of the specific rule Phase 1.1's `updateStaff` fix already enforces for one narrow case — a restricted actor cannot grant themselves broader branch scope — see section 27's D11 and the Phase 1.1 report itself). Delegation supports effective-dated acting/delegated approval with scope, limits, start, end, audit. Emergency workflow should be expedited but auditable, never an uncontrolled bypass.

**CURRENT STATE:** Still not implemented (Phase 1 audit: "NOT IMPLEMENTED — isolated decisions only" — unchanged since Checkpoint A's section 11). Nothing evaluated in this checkpoint's schema reads (Spa/Events/Pool/Transport/Gym/Laundry/Maintenance/Security/IT) changes that assessment — every one of those domains' own status fields is a bespoke enum, not an instance of a shared approval engine.

## 40. Final Enterprise RBAC Target

Authorization must answer: *Can USER perform ACTION on RESOURCE within ORGANIZATIONAL SCOPE under applicable POLICY?* Core target: `User → UserRoleAssignment → Role → RolePermission → Permission`. Role assignment carries scope (Organization/Property/Business Unit/Department); multiple role assignments per user; different roles may have different scopes/effective periods. A granular permission taxonomy should eventually represent domain/action semantics, e.g. `restaurant.orders.view`, `restaurant.orders.create`, `restaurant.orders.transfer`, `restaurant.discount.request`, `restaurant.discount.approve`, `finance.journals.create`, `finance.journals.approve`, `finance.journals.post`, `finance.journals.reverse` — exact taxonomy deferred to implementation design.

Conceptually: `Effective Authority = Role Permissions ∩ Assignment Scope ∩ Resource Scope ∩ Workflow Policy ∩ Segregation-of-Duties Rules.` **Frontend hiding is UX. Backend authorization is security. Ambiguous scope fails closed** — this last clause is not a new invention: it is the exact principle Phase 1.1 implemented for the one scope dimension (branch/property) the current system has, via `getUserBranchScope`'s three-state `UNRESTRICTED`/`OWN_BRANCH`/`NO_ACCESS` model (Phase 1.1 report, sections 9–16; this document's own section 24). This target generalizes that already-proven, already-shipped fail-closed pattern from one scope dimension to the full Organization/Property/BU/Department hierarchy and from one role to many — it does not introduce a new philosophy the codebase hasn't already validated in miniature.

**CURRENT STATE:** `User.role` is a single string field (one role, no scope, no effective period — section 6's confirmed gap); `RolePermission` already exists as a real per-role resource-grant table (`{tenantId, role, resource}`), which is a genuine, reusable foundation for the target's `RolePermission`/`Permission` layer — what's missing is exclusively the `UserRoleAssignment` layer (multiple scoped assignments per user) sitting above it, not the permission-grant concept itself.

## 41. Role-Aware Workspaces & Navigation

Do not build completely separate applications per role, and do not show every user the same giant sidebar. Conceptually: `Assigned Roles + Scope + Responsibilities + Installed BUs + Property Context = Workspace.` Multiple roles should merge capabilities into one coherent workspace — e.g. Restaurant Manager + Cashier gets Restaurant operational management plus Cashier capabilities; a Waiter receives a much smaller operational workspace. This is the same principle stated more briefly in Checkpoint B's Restaurant Workspace section (18.36) and the earlier Housekeeping role-aware-workspace note carried through this document — restated here as the general, cross-domain rule those were specific instances of.

Preserve stable navigation; sidebar scroll/expanded state should not reset unnecessarily during navigation. Prefer `Workspace → Page → Tabs/Subviews` over extremely deep sidebars. A cross-platform **My Work** view may aggregate tasks, approvals, shifts, alerts, handovers — it does **not** replace domain-specific operational workspaces (same non-negotiable rule as section 10's original Work Management Principle).

**CURRENT STATE:** Today's navigation is a single role-gated frontend route tree (`web/src/lib/role-nav.tsx`, per the Phase 1 evidence index, and this document's own section 4 current-state note) — one role in, one fixed navigation tree out. There is no capability-merging logic for a user holding several roles simultaneously, because the underlying multi-role model itself doesn't exist yet (section 40's gap) — this is a direct, necessary consequence of that gap, not a separate frontend-only problem.

## 42. Communications / Notifications

Common notification architecture may support In-App, Email, SMS, WhatsApp, Push where supported — channels depend on configured integrations. Examples: guest request assigned, room ready, reservation confirmed, Spa reminder, transport reminder, event update, leave approved, purchase approved, payment confirmed, stock alert, maintenance escalation, certification expiry, approval required. Recipient resolution should derive from responsibility/scope rather than hardcoded addresses. Support delivery status where providers permit (`QUEUED`/`SENT`/`DELIVERED`/`FAILED`) with safe retry. **Critical operational/security alerts should not disappear because of ordinary preference settings** (ties to section 57's Exception-Management architecture — an exception surfaced through this channel must not be silently suppressible the way a marketing notification legitimately can be).

**CURRENT STATE:** `Notification` already exists as a real model (`channel: NotificationChannel`, `type`, `title`, `body`, `recipient` for SMS/EMAIL, with a guest-facing IN_APP variant per the schema comment read this checkpoint) — a genuinely strong, already-working foundation for this entire section, not a gap. Recipient resolution from responsibility/scope (rather than a hardcoded address) and delivery-status tracking (`QUEUED`/`SENT`/`DELIVERED`/`FAILED`) were not individually re-verified this checkpoint and should be a specific, narrow Phase 3 gap-analysis item against this already-real model, rather than treated as a from-scratch build.

## 43. Documents / Attachments / Evidence

Common document/evidence architecture is needed for staff contracts, certifications, supplier contracts, quotations, invoices, receipts, guest registration, consent forms, maintenance photos, incident evidence, event contracts, purchase documentation. Capture owner/entity, document type, sensitivity, uploader, timestamp, version where needed, retention, access scope. **Authorization must apply to the actual document/file, not only its metadata.**

**CURRENT STATE:** `MediaAsset` already exists — a real, polymorphic (`linkedToId`, category-based, Cloudinary-backed) file model, per the schema comment read this checkpoint, explicitly designed the same way as `RecipeIngredient`'s polymorphic pattern (section 18.19) so different categories can point at different kinds of things without a schema change per category. This is a genuine, reusable foundation for this section's general document architecture — but it is scoped around *media* (photos/images, per its `MediaCategory` field), not confirmed to already cover the *document*-shaped items this target lists (contracts, consent forms, invoices, quotations) with their own type/sensitivity/version/retention metadata. Whether `MediaAsset` should be extended to cover both, or a sibling Document model introduced, is a Phase 3 design decision — recorded as an open question, not resolved here.

## 44. Customer / Guest Architecture

Distinguish Guest, Customer, Corporate Account, Member — they may overlap but are not identical concepts (D80). A Guest may stay at the hotel; a Customer may purchase a service without staying; a Corporate Account may pay for another person's service; a Member may hold Gym/Spa entitlements. **Avoid premature over-generalization.** Support reusable identities and controlled duplicate detection for returning people (potential matching: phone, email, legitimate identifiers, manual confirmation) — **do not automatically merge uncertain identities.** Preferences (room, dietary, communication, service) receive sensitivity-appropriate controls; operational communication and marketing consent are distinct.

**CURRENT STATE:** `Guest` already exists and is deliberately BU-agnostic — this document's own earlier sections (18's opening note: `KitchenOrder.guestId`; 30.1's Events customer capture) already confirmed `Guest` carries only `tenantId`, no Accommodation dependency, and is reused via a `findOrCreateGuest` helper across Restaurant and Table-Reservation flows (section 18.5's current-state note) — real, working, cross-BU identity-matching infrastructure. `GymMember` exists as its own model (not a `Guest` subtype) — consistent with this section's own principle that Member is a distinct concept, not something to collapse into Guest. **No CustomerAccount/Corporate-Account concept exists today** (same confirmed gap as sections 14.10/16.8/30.3) — this is the one piece of this four-way distinction genuinely missing from the schema; Guest, and now separately Member, are both real.

## 45. Cross-BU Commerce / Master POS

Every BU remains operationally specialized. Shared commercial concepts may include customer, payment, refund, discount, tax, receipt, invoice, payment allocation — domain transactions remain specialized (Reservation, Restaurant Order, Bar Tab, Spa Appointment, Transport Trip, Laundry Request, Gym Membership, Event Booking) and must **not** collapse into one meaningless generic transaction (D29, restated here at platform scope covering every BU this checkpoint added, not only F&B).

Where business rules allow, one guest/customer may settle several BU liabilities together (Unified Settlement); each allocation retains property, BU, source transaction, tax, revenue ownership, employee, accounting lineage. One payment may settle multiple liabilities (Payment Allocation) — allocation must be explicit. Refund should trace payment, allocation, source transaction, reason, approval, provider, financial reversal/adjustment.

**CURRENT STATE:** `Payment` is already the real, working shared commercial primitive across every BU confirmed in this document (its `referenceType`/`referenceId` soft-reference and required `propertyId`/`businessUnitId`, sections 14.16/18.31, already span Restaurant/Bar/Coffee Shop/Spa/Gym per this checkpoint's own schema reads of `SpaRetailSale`/`GymRetailSale`) — this is genuinely strong, reusable infrastructure. Cross-BU unified settlement (one checkout event spanning several `Payment` rows with explicit allocation) and refund-lineage tracing beyond the single `refundedBy` Staff attribution (section 14.12's current-state note) are not implemented today — the same one-hop-reference limitation already recorded in section 21.1/18.31 for F&B applies identically here, now confirmed to extend across all ten BUs, not only the three F&B ones.

## 46. Reporting & Analytics

Distinguish Operational Reports (arrivals, rooms awaiting inspection, Kitchen delays, transport schedule, low stock, open maintenance), Management Reports (occupancy, ADR, RevPAR, covers, average check, Spa utilization, event conversion, Gym membership, wastage, attendance), and Financial Reports (Trial Balance, P&L, Balance Sheet, Cash Flow, AR Aging, AP Aging) — once GL/accounting exists, financial statements derive from accounting truth (section 14, still the largest single gap in this entire document). Metric governance requires explicit definition, source, period, dimensions, void/refund treatment, currency, timezone/business date for every important metric. Exports (PDF/XLSX/CSV) must enforce exactly the same authorization/scope as the UI they're exported from.

**CURRENT STATE:** No dedicated reporting layer distinguishing these three tiers exists today — every domain section in this document (Restaurant §18.33, Kitchen §18.34, Bar §19.10, Spa §29.5, Events §30.3, Pool §31.3, Transport §32.3, Gym §33.3, Laundry §34.3, Maintenance §35.3, Security §36.3) has independently recorded "not implemented today" for its own reporting — this section's contribution is establishing the *shared three-tier taxonomy* those future reports should be organized under, not a new gap beyond what's already recorded per-domain.

## 47. Audit Architecture

This section extends, rather than replaces, section 26's Audit Requirements (Checkpoint B). Audit should answer WHO did WHAT to WHICH RESOURCE WHEN in WHICH CONTEXT WHY, BEFORE, AFTER, under what APPROVAL, from what SOURCE. Important audit areas: authentication, roles/scopes, staff lifecycle, financial posting, payments/refunds, cashier variance, procurement, stock adjustments, transfers, wastage, reservation/stay overrides, room moves, guest charges, sensitive records, approvals, configuration. **Ordinary application users must not rewrite audit history.** Auditor access should be broad read/query/export according to scope but weak in mutation (restates section 14.15's Auditor role, now placed in its proper cross-cutting home).

**CURRENT STATE:** Unchanged from section 26's assessment — no general-purpose audit-log model exists; `StaffActivityLog` and `EventLog` remain the closest primitives, neither a dedicated before/after audit trail. Nothing in this checkpoint's nine new domains changes that assessment; if anything it confirms the gap is universal (Spa consent changes, Events contract versions, Security incidents, and IT access-provisioning all separately need this same missing capability, per D57/D59/D69/D71).

## 48. Shift Handover

A shared Handover concept, relevant across Front Office, Housekeeping, Restaurant, Kitchen, Bar, Security, Maintenance, Transport, and other domains where appropriate. May capture shift, department/BU, outgoing staff, incoming staff, open issues, unfinished work, priority items, guest/customer issues, exceptions, acknowledgement, time — with domain-specific details attached (e.g. Restaurant handover's remaining reservations, section 18.35; Kitchen's prep outstanding).

**CURRENT STATE:** Not implemented today as a shared model — every domain section that named its own handover need (Front Office §16.20, Restaurant/Kitchen §18.35, and implicitly Housekeeping §17.13, Security §36.1's "Active Incidents" carrying forward, Transportation's dispatcher board) independently confirmed this as a gap; this section establishes the one shared concept those domain-specific handovers should all be instances of, per D34/D74's history-preservation principles, rather than each domain inventing its own.

## 49. Master Organization Dashboard

Maintain an explicit distinction between **Organization Space** and **Property Workspace**. Organization-level authorized executives may see all properties, performance, financial overview, operations, workforce, approvals, risk, inventory, procurement, audit, organization configuration. In Property Workspace, when Property A is active, operational data must remain Property A — **property switching changes operational context, not merely a visual filter.**

**CURRENT STATE:** This is the same distinction section 12.1's Owner/Executive Dashboard target already named at a high level (Checkpoint A); this section makes explicit what that one implied — that "Organization Space" and "Property Workspace" are two structurally different contexts, not one dashboard with a filter toggle. Neither exists as a dedicated workspace today (section 12.1/12.2's confirmed gaps); the underlying enforcement mechanism ("property switching changes operational context, not merely a visual filter") is exactly what `attachPropertyContext`/`getUserBranchScope` (section 40, section 24) already do at the request level — the UI-level workspace built on top of that mechanism does not exist yet.

## 50. Branch / Property Isolation

This section extends section 24 (Checkpoint B's Branch Isolation) with the full resource list Checkpoint C's brief specifies. Backend scope enforcement remains non-negotiable. Relevant resources resolve Tenant/Property/BU/Department ownership and apply to: rooms, stays/reservations, staff, orders, appointments, trips, payments, inventory, suppliers, documents, reports, tasks, approvals, audit, exports, media. Some records may intentionally be organization-wide (organization supplier, corporate account, role template, policy) — sharing must be **explicit**. **Missing property context must never accidentally mean organization-wide access** — this is, verbatim, the exact C2 vulnerability Phase 1.1 closed for the one resource type (branch/property scope on Staff) that existed at the time; this section states it as the permanent, general-purpose rule every one of this checkpoint's nine new domains (and every domain still to be implemented) must also satisfy, not a rule specific to Staff.

**CURRENT STATE:** Unchanged from section 24 — the fail-closed mechanism is real and proven (Phase 1.1), but only for the single scope dimension (Staff branch assignment) it was built to fix. Every model confirmed in this checkpoint (Spa/Events/Pool/Transport/Gym/Laundry appointment and booking rows) already carries `tenantId`/`propertyId` directly per this checkpoint's schema reads — the *data* is scoped; whether every *route* touching that data consistently applies `attachPropertyContext`/branch-scope enforcement the way the Staff routes now do (post-Phase-1.1) was not individually re-verified for these nine domains this checkpoint and is a concrete, prioritized Phase 3 gap-analysis item, directly following the same audit methodology Phase 1.1 already used successfully once.

## 51. Configuration / Policy Architecture

Different hotels legitimately operate differently. Potential configurable policy: Housekeeping self-inspection, Guest ID requirements, check-in override, late checkout, Restaurant discount threshold, refund approval, purchase approval, cash variance tolerance, inventory adjustment approval, Spa cancellation, event deposit, pool capacity, shift lateness threshold. Potential inheritance: Organization Defaults → Property Overrides → BU/Department Overrides where legitimate. **Fundamental invariants are NOT configurable away** — e.g. posted journal balances, tenant isolation, audit integrity (D89).

**CURRENT STATE:** No general-purpose policy/configuration model exists today — every one of the "potential configurable policy" examples above is, in the current codebase, either hardcoded, not yet implemented, or (for Phase 1.1's own fail-closed branch rule) a fixed application-layer invariant rather than a per-property configurable setting. That last point is worth stating precisely: Phase 1.1's fail-closed behavior is intentionally in the "fundamental invariant, not configurable" category (same class as tenant isolation) — a property should never be able to configure itself back into the C2 null-as-wildcard vulnerability, even via a legitimate-sounding policy toggle.

## 52. Business Date / Time / Timezone

Explicitly distinguish calendar timestamp, property timezone, business date, shift, accounting period. Hospitality may treat transactions after midnight as part of the previous operational business day until Night Audit closes it — **do not rely blindly on server-local date.**

**CURRENT STATE:** This restates section 14.14's Night-Audit/hotel-business-date gap (Checkpoint A) at full cross-cutting scope — no hotel-business-date concept exists anywhere in the current schema; every timestamp field encountered across every domain this document has examined (`createdAt`, appointment/booking date-times) is an ordinary calendar timestamp, not a business-date-aware one.

## 53. Performance / Reliability / Peak Operations

This section extends section 22 (Checkpoint B's High-Throughput/Peak-Hour Operations) with final reliability principles covering every domain, not only F&B.

### 53.1 Critical Paths / Duplicate Protection

Critical paths: login/session, property switch, POS, order submission, KDS, payment, check-in/out, Housekeeping update, inventory movement, guest lookup. Critical operations may require idempotency/duplicate protection: payments, order submission, refund, posting, webhook callbacks, room charges, inventory movements.

**CURRENT STATE:** Not confirmed as a systematic, cross-cutting idempotency layer today; individual pieces (e.g. `KitchenOrder`'s hold/merge fields preventing certain double-submission shapes, section 18) exist per-domain rather than as a shared platform guarantee.

### 53.2 Concurrency

Examples: two users assigning the same room; two users booking the same Spa resource; two cashiers paying the same liability; two stores issuing the final stock; two dispatchers assigning the same vehicle. Accommodation's room-night hold (Redis + Postgres exclusion constraint, per CLAUDE.md's own architecture decision) is the one domain in this entire document with a genuinely strong, DB-level answer to this class of problem today — every other domain named in this subsection (Spa resource double-booking, section 29.2; Transport vehicle double-assignment, section 32.2) has the same *concurrency exposure* without the same *guarantee*, a gap this document records rather than assumes is already solved by analogy to Accommodation's strength.

### 53.3 Failure Transparency

**Never show success when the backend failed. Never silently retry unsafe financial actions. Full offline POS remains an open architecture decision unless separately designed** (restates section 22.6's open decision at final scope).

## 54. Search

Provide scoped search appropriate to guest, reservation, room, order, payment, employee, supplier, PO, inventory item, invoice, work order, event, trip, member. **Search results must enforce authorization — global search does not bypass scope.**

**CURRENT STATE:** Not implemented today as a dedicated cross-entity search surface. The authorization-must-apply-to-search-results principle is a direct, necessary extension of section 50's branch-isolation rule ("missing property context must never accidentally mean organization-wide access") to a new surface (search) that doesn't exist yet — recorded now specifically so a future search implementation doesn't accidentally reintroduce a C2-shaped gap through a new code path.

## 55. Bulk Operations

Where safe, support efficient bulk operations: room creation, table creation, inventory import, employee import, shift scheduling, Housekeeping assignment, menu availability, recurring tasks, supplier catalogue. Bulk operations require validation, row-level failure information, authorization, scope, audit. **Sensitive financial bulk actions require stronger controls.**

**CURRENT STATE:** `createStaff`/`listStaff` and most create routes in the current codebase are single-record operations; bulk variants are not confirmed to exist for any domain examined in this checkpoint.

## 56. Editability vs Immutability

Master/configuration records can generally be corrected with audit. **Historical controlled transactions should not be silently rewritten after finalization** — e.g. a posted journal, a completed payment, a closed cashier session, an approved stock adjustment, a finalized invoice, a completed refund. Use reversal, correction, adjustment, credit note, or versioning according to domain semantics. **Lock principle: all legitimate mistakes must be correctable; not all historical records should be directly mutable** (D93).

**CURRENT STATE:** `KitchenOrder`'s void mechanism (section 18.28 — a `VOIDED` status plus reason/staff/timestamp, layered on top of, not overwriting, the order's prior state) is the clearest existing precedent for this principle already working in the current codebase; most other domains' records (e.g. a `Payment` row, a `SpaAppointment`) can, as far as this checkpoint's schema reads could confirm, still be updated in place with no distinct reversal/correction record — whether that's already gated by service-layer convention (unconfirmed) or genuinely open to silent rewrite is a Phase 3 verification question worth prioritizing given this principle's direct tie to financial integrity.

## 57. Alerts / Exception Management

A cross-domain Attention/Exception architecture. Examples: arrival room not ready, cash variance, failed payment, unreconciled settlement, stock variance, expired certification, unassigned trip, late Kitchen ticket, overdue maintenance, event resource conflict, unapproved wastage, guest complaint, open security incident. An Exception may carry type, severity, source, property, BU, owner, age, status, escalation, resolution. **Managers see relevant exceptions according to scope** (ties directly to section 50's branch-isolation principle — an exception feed is exactly the kind of aggregated cross-record view section 54's Search principle also warns must not bypass scope).

**CURRENT STATE:** Not implemented today as a unified cross-domain exception feed. `inventoryService.ts`'s low-stock event (published via `EventLog`, sections 15.15/18/23) is the closest existing precedent — a real, working example of "an operational condition automatically surfaces as something requiring attention" — but it is domain-specific (inventory only) and event-bus-shaped, not a queryable, scoped Exception entity with severity/owner/escalation of its own.

## 58. Notification vs Work vs Approval

Lock this distinction. Notification: *"Room 204 is ready."* Work: *"Inspect Room 204."* Approval: *"Approve purchase request."* They may appear in a unified inbox but retain different semantics and data models (D79). This is the concrete resolution of a tension this document has carried since Checkpoint A: section 10's Work Management Principle, section 11/39's Approval/Workflow Engine, and section 42's Communications/Notifications are three separate architectural concerns that a naive implementation could easily collapse into one generic "inbox item" table — this section exists specifically to prevent that collapse, the same anti-genericization discipline section 21.1 already established for F&B orders, now applied to inbox-shaped concepts instead of order-shaped ones.

**CURRENT STATE:** `Notification` (section 42) and `WorkAssignment` (section 38) already exist as two separate, real models in the current schema — direct, confirmed evidence this distinction is *already respected structurally* today, not only a target aspiration; no Approval model exists yet to complete the third leg (section 39's gap).

## 59. Domain State Machines

Avoid one universal platform status enum. Each domain owns its own lifecycle/state semantics — e.g. `ReservationStatus`, `RoomStatus`, `HousekeepingStatus`, `RestaurantOrderStatus`, `KitchenItemStatus`, `AppointmentStatus`, `TripStatus`, `PurchaseOrderStatus`, `JournalStatus`, `CashierSessionStatus`. Important state transitions occur through explicit domain actions (`CHECK_IN_GUEST`, `CHECK_OUT_GUEST`, `MOVE_ROOM`, `POST_JOURNAL`, `REVERSE_JOURNAL`, `APPROVE_PURCHASE_ORDER`, `RECEIVE_GOODS`, `SERVE_ORDER`, `CLOSE_CASHIER_SESSION`, `APPROVE_LEAVE`), which enforce preconditions, permissions, scope, business rules, side effects, audit, and idempotency where required. This restates section 22.7's Explicit Business Actions principle (Checkpoint B) at full cross-domain scope, now validated against every domain this checkpoint added.

**CURRENT STATE — this principle is already substantially validated by the existing implementation, not only a target aspiration:** `SpaAppointmentStatus`, `ConferenceBookingStatus`, `TransferBookingStatus`, `LaundryOrderStatus`, `PoolBookingStatus` (all confirmed real in sections 29–34 above) are exactly this — separate, domain-owned enums, not one shared platform status field, and several of them (Conference, Transport, Laundry in particular, per this checkpoint's own findings) already closely track this document's own illustrative target lifecycles. The one confirmed counter-example remains section 18.8's `KitchenOrderStatus`/`BarOrderStatus`/`CoffeeShopOrderStatus` overloading commercial and production state in one field — still the sharpest, most concrete gap against this principle anywhere in the document, not a new finding.

## 60. Integration Architecture

External integrations should sit behind controlled services/adapters: `Hospitality Core Domain → Integration Service/Adapter → Provider`. Avoid UI components directly owning provider integration logic. Examples: Razzo Pay, M-Pesa, card processors, email, SMS, WhatsApp, media/storage, OTA, tax/e-invoicing, future providers. Integration concerns include credentials, environment, request identity, idempotency, webhook verification, retry, provider status, audit/logging, reconciliation.

**CURRENT STATE:** Already the real, working shape of the current backend — `razzoPayClient.ts`/`razzoPayWebhookRoutes.ts` and the M-Pesa Daraja integration both already sit in dedicated backend service modules behind the domain services that call them (`paymentService.ts`), not embedded in frontend components, per CLAUDE.md's own architecture and this checkpoint's earlier file-inventory reads (section 14.13). A centralized *administrative* layer over these integrations (section 37.3's gap) is what's missing, not the adapter pattern itself.

## 61. Privacy / Sensitive Data

Not all authorized staff may view all fields. Sensitive areas: HR records, disciplinary cases, salary/payroll, bank information, Spa consent/safety information, security investigations, guest identity documents, payment/provider information, system secrets. Architecture should support stronger resource/field-level access where necessary. **Exports are also data access** (ties directly to section 46's Reporting-export principle).

**CURRENT STATE:** No field-level access-control mechanism exists today — the current permission model (`RolePermission`, section 40) grants access to a whole `resource` string, not individual fields within it. Every sensitive category this section names has already been independently flagged as a gap earlier in this document under its own domain (HR cases, section 13.13; Spa consent, section 29.4; Security investigations, section 36.1) — this section is the one place establishing that they share a single missing capability (field/resource-level sensitivity classification) rather than needing nine separate solutions.

## 62. Subscription / Entitlement

Keep separate: **Entitlement** (can the organization use this module?), **Authorization** (can this user perform this action?), **Scope** (where can they perform it?). Example: Spa installed + user has Therapist role + role assignment scoped to Property A = appropriate Spa capability in Property A.

**CURRENT STATE:** Genuinely strong and real — `SubscriptionPlan`, `Subscription`, `SubscriptionEntitlement`, `SubscriptionEvent`, and `BusinessUnitInstallation` all already exist (confirmed in the schema this checkpoint), giving the Entitlement layer of this three-part model a solid, working foundation already (this is the mechanism `assertBranchLimit`/`checkBranchLimit`, referenced in the Phase 1.1 report's section 5, already builds on). Authorization (section 40) and Scope (section 24/50) are the two legs of this triangle still missing their multi-role/multi-scope target shape — Entitlement is the one leg of the three that's already close to done.

## 63. Master Data Governance

Important master data: Business Units, Properties, Departments, Positions, Roles, Permissions, Chart of Accounts, Tax Codes, Payment Methods, Units of Measure, Inventory Categories, Supplier Categories, Room Types, Rate Plans, Service Categories. Changes require appropriate authorization, validation, audit. **Prefer activation/deactivation where historical references exist.**

**CURRENT STATE:** Mixed — `Property`, `RoomType`, `InventoryItem.category`, `Supplier` categories, `Role` all already exist as real master data with active/inactive-style fields in several cases (e.g. `Property.status`, `EmploymentStatus`); Department, Position, Chart of Accounts, Tax Codes, and Rate Plans do not exist at all (each already recorded as its own gap earlier: sections 5, 13.3, 14.5, 14.19, 16.7 respectively) — this section doesn't add new gaps, it names the shared governance discipline (activation-over-deletion) all of those future models should follow once built.

## 64. Deletion / Historical Integrity

Avoid deleting historical operational records. Prefer domain-appropriate `ACTIVE`/`INACTIVE`/`ARCHIVED`/`CANCELLED`/`VOIDED`/`REVERSED` states. Hard deletion may remain appropriate for safe drafts/configuration where no historical integrity issue exists.

**CURRENT STATE:** This principle is already followed in the one place this document has most closely examined it: `KitchenOrder`'s `mergedIntoOrderId` mechanism (section 18.27) deliberately preserves the emptied original order as an audit trail rather than deleting it, and `WorkAssignment`'s "supersede, don't mutate" design (section 10's current-state note, from the Phase 1.1 report) is the same discipline applied to reassignment. Not confirmed as a universal convention across every domain — several models this checkpoint found (e.g. `SpaAppointment`, `PoolBooking`) were not individually checked for whether their own delete/cancel routes hard-delete or soft-cancel, a concrete, bounded Phase 3 verification task.

## 65. Master Data vs Transactions vs Work vs Configuration

Lock these four conceptual categories. **Master Data:** Room, Menu Item, Supplier, Employee, Service, Vehicle, Inventory Item, Account. **Transactions:** Reservation, Order, Payment, PO, GRN, Appointment, Trip, Journal, Stock Movement. **Operational Work:** Task, Inspection, Maintenance Work Order, Cleaning Assignment, Prep Task. **Configuration:** Policy, Role, Permission, Workflow, Threshold.

**CURRENT STATE:** The current schema already cleanly separates Master Data from Transactions in every domain this document has examined (e.g. `MenuItem` vs. `KitchenOrder`, `SpaTreatment` vs. `SpaAppointment`, `Vehicle` vs. `TransferBooking`) — real, confirmed evidence this categorical separation is already a working convention, not an invented target. Operational Work (`WorkAssignment`, `MaintenanceTask`) also already exists as its own category, distinct from both. Configuration (Policy/Workflow/Threshold specifically) is the one category with essentially no current implementation (sections 39/51's confirmed gaps) — Role/Permission exist but, per section 40, not yet in their full target shape.

## 66. End-to-End Certification Scenarios

Recorded as future regression/certification scenarios, not implemented or tested in this documentation task:

- **Scenario A — Hotel Stay:** Reservation → Deposit → Arrival → Check-In → Room → Restaurant → Room Charge → Spa → Room Charge → Laundry → Room Charge → Folio → Payment → Checkout → Housekeeping → Accounting.
- **Scenario B — Restaurant Procurement Chain:** Menu Sale → Kitchen → Recipe Consumption → Inventory → Low Stock → Requisition → Procurement → PO → GRN → Supplier Invoice → AP → Payment → GL.
- **Scenario C — Event:** Inquiry → Quote → Contract → Deposit → Venue → Accommodation → F&B → Staffing → Transport → Event → Additional Charges → Invoice → Settlement → Accounting.
- **Scenario D — Employee:** Hire → Staff Profile → Position → Assignment → User → Roles → Scope → Schedule → Attendance → Work → Transfer → Access Change → Leave → Offboarding → Access Revocation.
- **Scenario E — Cashier:** Open → Float → Sales → Refund → Cash Drop → Close → Count → Variance → Approval → Reconciliation → GL.

Each scenario deliberately crosses every layer this document has separately specified (master data, transactions, work, approval, audit, accounting) — none of them can be exercised end-to-end today, since Scenario A alone depends on Folio-as-subledger (section 16.12, not implemented), Scenario B depends on AP (section 14.9, not implemented), Scenario C depends on Events' BEO/contract-versioning (section 30.2, not implemented) and CustomerAccount (section 44), Scenario D depends on the multi-role RBAC target (section 40) and the still-open R3 session-revocation gap (section 13.9/37.2), and Scenario E depends on `CashierSession` (section 14.12, not implemented). This is stated plainly rather than left implicit: **these five scenarios are the most useful single yardstick for "is Phase 3+ implementation actually done," precisely because each one is currently blocked by a distinct, already-documented gap.**

## 67. Final Workspace Hierarchy

Target contexts: **1. Platform. 2. Organization. 3. Property. 4. Operational Domain.** Operational domains/workspaces: Accommodation, Housekeeping, Restaurant, Bar, Cafeteria, Spa, Events, Pool, Transportation, Gym, Laundry, Maintenance, Security, HR, Finance, Procurement, Stores, IT. **Users only receive authorized workspaces** — the same fail-closed principle as section 40's RBAC target and section 50's branch isolation, now stated at the level of "which workspace exists for this user at all," not only "what can they do inside it."

**CURRENT STATE:** Today's frontend has, at most, an implicit Organization/Property split (the PropertySwitcher, per section 16.9/24's current-state notes) and a single flat role-gated route tree (section 41's confirmed gap) — the four-tier hierarchy this section specifies (with Platform as a genuinely distinct tier above Organization) does not exist as an explicit architectural layer today.

## 68. Final Business-Unit Principle

The ten service/revenue Business Units remain: Accommodation, Restaurant, Bar & Lounge, Coffee Shop/Cafeteria, Spa & Wellness, Conference & Events, Pool & Recreation, Transportation/Airport Transfers, Gym & Fitness, Laundry. **Organizational functions — HR, Finance, Procurement, Stores, Maintenance, Security, IT, Management — must NOT be artificially converted into revenue Business Units merely because they need workspaces** (D104). This restates section 5's Department-vs-BU distinction (Checkpoint A) at final scope, now that this document has actually specified workspaces for every one of those seven organizational functions (sections 13, 14, 15, 35, 36, 37, and Executive/Governance's section 12) without ever needing to model any of them as a BU.

**CURRENT STATE:** Confirmed consistent with the current `registry.ts` BU registry (Phase 1 audit evidence index), which already lists exactly these ten BUs and no organizational function among them — this principle describes the existing registry's actual shape, not a change to it.

## 69. Final UX Principle

Maintain the approved premium Hospitality Core visual direction: warm, sophisticated, modern, calm, clear, responsive, accessible (per CLAUDE.md's own Quality Bar). But operational context controls interaction density — high-throughput transactional interfaces prioritize speed, clarity, minimal clicks, error prevention, fast feedback (section 22.1's Peak-Hour UX Principles, Checkpoint B), while management/executive interfaces can provide richer analytical presentation. **Visual sophistication must never reduce operational throughput** (D105/D106) — restated here as the final, permanent reconciliation between CLAUDE.md's own design-quality bar and this document's operational-tempo principle, so neither is read as silently overriding the other: a Waiter's order-entry screen and an Owner's Executive Dashboard (section 12.1) both meet the same visual-quality bar, but are held to different interaction-density standards, by design, not by oversight.

## 70. Final Phase 2 Definition

**Hospitality Core is a multi-property hospitality operating platform where specialized operational domains share controlled organizational foundations for people, authorization, work, approvals, customers, payments, inventory, procurement, accounting, communications, reporting and audit while retaining the domain-specific workflows necessary to operate each hospitality business correctly.**

Every section of this document exists to make one clause of that sentence concrete: "specialized operational domains" is sections 12/13/16/17/18/19/20/29/30/31/32/33/34/35/36/37; "share controlled organizational foundations" is sections 38 through 65; "retaining the domain-specific workflows necessary to operate each hospitality business correctly" is the CURRENT STATE discipline running through every one of those sections, refusing to collapse Restaurant into Spa into Transportation into one generic model (section 21.1/45) even while giving them common plumbing.

## 71. Phase 2 Completion Gate — Self-Check

Verifying, section by section, that this document now covers every area Checkpoint C's brief required before COMPLETE status was set:

- **Foundation** (StaffMember/User, Position/Role, Responsibility/Permission separation, multi-position, multi-role, scope, acting assignments, departments, segregation of duties) — sections 4–9. ✓
- **Management** (Owner, GM, Operations) — section 12. ✓
- **People** (HR, employee lifecycle, organization structure, workforce) — section 13. ✓
- **Finance** (accounting target, AP, AR, cashier, reconciliation, night audit, periods, statements) — section 14. ✓
- **Procurement/Stores** (requisition, RFQ, quote comparison, PO, GRN, stores, inventory, three-way match) — section 15. ✓
- **Operations** (Accommodation §16, Housekeeping §17, Restaurant §18, Kitchen §18, Bar §19, Cafeteria §20, Spa §29, Events §30, Pool §31, Transport §32, Gym §33, Laundry §34, Maintenance §35, Security §36, IT §37) — all present. ✓
- **Platform** (Work Management §38, Workflow/Approvals §39, RBAC §40, Role-Aware Workspaces §41, Communications §42, Documents §43, Customer/Guest §44, Cross-BU Commerce §45, Reporting §46, Audit §47, Handovers §48, Master Organization Dashboard §49, Branch Isolation §50, Configuration §51, Business Date §52, Performance/Reliability §53, Search §54, Bulk Operations §55, Historical Integrity §56/64, Exception Management §57, State Machines §59, Integrations §60, Privacy §61, Entitlements §62, Master Data Governance §63, End-to-End Certification Scenarios §66) — all present. ✓

No area from section 48's completion-gate checklist (Checkpoint C's brief) is missing. Phase 2 is legitimately COMPLETE as an architecture baseline under this self-check.

## 72. Document Quality Check — Contradictions & Reconciliations

Re-read against Checkpoint C's own quality-check list:

- **Contradictions / duplicate architecture:** none requiring reconciliation were found that weren't already handled by explicit cross-referencing (e.g. sections 38/39/50/53/59 each explicitly state they *extend* an earlier Checkpoint A/B section rather than replace it, per section 49's "reconcile only where the approved architecture clearly determines the answer, otherwise record as Open Decision" instruction).
- **Conflicting terminology:** none found — Position/Role/Responsibility/Scope/Workspace usage remained consistent from section 4 through section 70.
- **Broken numbering:** verified — sections run 1 through 74 with no gaps or repeats (confirmed by direct heading enumeration before finalizing this report).
- **Lost Checkpoint A/B content:** none — sections 1–28 (Checkpoint A's principles/domains plus Checkpoint B's F&B/tempo domains and their Locked/Open Decision entries) are byte-identical to their pre-Checkpoint-C state except for the deliberate, additive extensions described in this report (D47–D106 appended, new Open Decisions appended, section 1's header/domain list updated).
- **Role-vs-Position, BU-vs-Department confusion:** none found — every new domain section (29–37) uses "template" language for positions and never conflates a Business Unit with an organizational department (section 68 restates this explicitly for the final BU list).
- **Target-state claims presented as current implementation:** actively guarded against throughout — every new domain section (29–37) and every platform section (38–65) carries an explicit CURRENT STATE paragraph grounded in a direct schema read performed this checkpoint (Spa/Conference/Pool/Transport/Gym/Laundry/Maintenance/Security/IT model inventories, `Notification`/`MediaAsset`/`Subscription*` confirmations) or in the Phase 1/1.1 reports — no capability is described as already built without that grounding.
- **Accidental mandatory-role assumptions:** none — every new domain restates the "templates, not mandatory employees" principle (D47) at least once in its opening paragraph.
- **Branch isolation contradictions:** none — section 50 extends rather than contradicts section 24; the one new nuance (whether all nine new domains' routes consistently apply the enforcement mechanism) is recorded as an open Phase 3 verification item, not asserted either way.
- **Financial terminology mistakes:** none found on re-read (Journal/Ledger/AP/AR/Folio usage remained consistent with section 14's original definitions throughout).
- **F&B duplication:** none — sections 18–21 (Checkpoint B) were not restated; new sections reference them by number instead.
- **Generic model overreach:** actively guarded against — sections 21.1, 45, and 58 each explicitly restate the "specialized domains, not one generic model" principle at the specific point where a reader might otherwise assume Checkpoint C's breadth implies genericization.

**No unresolved contradiction required silently overriding a prior locked decision.** The one genuine ambiguity surfaced during this pass — the exact final trip-state label set for Transportation (section 32.2, existing `TransferBookingStatus` vs. this section's own illustrative target labels) — was resolved as a naming-only difference, not a functional contradiction, and recorded as such rather than silently rewritten.

## 73. Remaining Phase 2 Domains

**None.** Every domain and cross-cutting concern named across Checkpoint A, B, and C's briefs is now documented (see section 71's completion-gate self-check). This section is retained, now empty by design, so a future reader scanning for "what's still pending" gets an explicit, unambiguous answer rather than a missing section.

## 74. Phase 2 Completion Statement

Phase 2 — the Role & Hotel Operations Blueprint — is complete as an architecture baseline. Across three checkpoints this document has specified: the foundational people/role/responsibility/scope architecture (sections 4–11); Executive & Governance, HR, Finance & Accounting, Procurement/Stores/Inventory, Accommodation & Front Office, and Housekeeping (sections 12–17, Checkpoint A); Restaurant/Kitchen, Bar & Lounge, Coffee Shop/Cafeteria, Shared F&B Architecture, and High-Throughput/Peak-Hour Operations (sections 18–22, Checkpoint B); and Spa & Wellness, Conference & Events, Pool & Recreation, Transportation, Gym & Fitness, Laundry, Maintenance & Engineering, Security, IT & System Administration, and the full cross-domain platform architecture — Work Management, Workflow/Approvals, RBAC, Role-Aware Workspaces, Communications, Documents, Customer/Guest Architecture, Cross-BU Commerce, Reporting, Audit, Handover, Master Organization Dashboard, Branch Isolation, Configuration, Business Date, Performance/Reliability, Search, Bulk Operations, Editability, Exceptions, State Machines, Integrations, Privacy, Entitlement, Master Data Governance, Historical Integrity, Master-Data/Transaction/Work/Configuration taxonomy, and End-to-End Certification Scenarios (sections 29–70, Checkpoint C) — closing with 106 Locked Architectural Decisions (section 27) and a fully preserved, now-larger Open Decisions register (section 28) recording everything this baseline deliberately does not resolve by invention.

This document remains, as it has since section 2's own opening words, a description of **target** architecture, not implemented software — every CURRENT STATE note throughout was grounded in the Phase 1 audit, the Phase 1.1 security containment report, or a direct read of `backend/prisma/schema.prisma` performed during whichever checkpoint made the claim, and this checkpoint's own broad schema survey confirmed the underlying repository is, on the whole, considerably more mature across its ten Business Units than a from-scratch blueprint would assume — the gaps this document does record (no ledger, no multi-role RBAC, no workflow/approval engine, no CashierSession, no general audit log, no Department/Position/CustomerAccount models, thin IT/System-Administration and Security coverage) are real, specific, and now precisely located against a concrete architecture target, which is exactly what Phase 3's gap analysis and implementation planning needs to begin. No application code, Prisma schema, migration, route, permission, or frontend page was modified to produce this document; nothing was committed, pushed, or deployed. Phase 3 was not started.
