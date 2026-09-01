# Product Roadmap and Technical Debt

This document has two genuinely different halves, and they are kept in different sections deliberately: **technical debt** (code-derived, this document can speak with real confidence) and **product roadmap** (a business decision this document must not invent). Read the note at the start of the roadmap section carefully before treating anything there as a commitment.

---

## Part 1 — Technical debt

### 1.1 Known gaps carried forward from PROJECT_DOCUMENTATION.md

`docs/PROJECT_DOCUMENTATION.md` Section 7 ("Known gaps / backlog") is the authoritative source for this list; summarized briefly here, not re-copied in full — read that section directly for the full reasoning behind each item:

- **PesaPal payment integration** — not started, no code exists.
- **KRA eTIMS compliant receipts** — not started, no code exists.
- **WhatsApp Business API / guest-facing "AI Front Desk"** — not started as an integration; the LLM provider abstraction (`llmAdapter.ts`) is deliberately designed so this could be added without a rewrite, but no client, webhook, or route exists today.
- **Certified OTA APIs (Booking.com, Jumia Travel)** — not started; only generic iCal/ICS polling exists today.
- **A formally-named, pluggable `ChannelAdapter` interface for OTA sync specifically** — not yet built as its own TypeScript interface with multiple implementations, unlike the equivalent, already-realized pattern in the notifications module (`NotificationChannelAdapter`). Flagged as a real architectural gap because the project's working agreement calls for designing this contract early, and today's OTA sync is a single concrete ICS implementation, not an interface with swappable backends.
- **Deploy verification, in progress as of the last recorded entry in `Server_Documentation.md`** — three post-switchover changes were deployed and both processes restarted healthy, but live click-through verification of all three was still being confirmed directly as of that document's last entry, not fully closed out.
- No dedicated `TODO.md` or architecture-audit/backlog file existed anywhere in the repository as of that document's writing, beyond `Server_Documentation.md` and `PROJECT_DOCUMENTATION.md` themselves.

### 1.2 `TODO`/`FIXME`/`HACK` comment scan (this document's own finding)

A repository-wide search across `backend/src` and `web/src` for the literal markers `// TODO`, `// FIXME`, `// HACK` (and their colon-suffixed variants `TODO:`, `FIXME:`, `HACK:`) returned **zero matches in either tree**. This is worth stating plainly rather than silently omitting: it does not mean the codebase has no debt (Sections 1.1 and 1.3 list plenty), only that engineers working in this codebase have not been leaving inline debt markers in comments — known gaps appear to be tracked in `PROJECT_DOCUMENTATION.md` and the working plan file referenced in Section 1.3 instead of in code comments. Worth confirming this convention (or lack of one) with whoever has been writing the code, since a future engineer might reasonably expect to find `TODO`s and not find any.

### 1.3 Structural technical debt — from the project's internal planning file

A plan file exists at `C:\Users\Administrator\.claude\plans\scalable-waddling-hippo.md` (outside this repository, in the local Claude Code planning directory) titled "Hospitality Core — Organization/Branch Isolation, Inventory, and Staff Architecture." It is dated by its own content to a research pass against this exact codebase (`epic-1-business-platform`) and documents real, specific findings, not speculation — its own framing is "audit first," and it explicitly notes where the codebase turned out to be *more* complete than assumed (branch isolation, shifts/attendance, staff-without-login are already real and working) alongside what is genuinely missing. Because this file lives outside the repository and is internal planning material rather than a committed document, treat the items below as **sourced technical-debt findings**, not as evidence of an approved work plan — see Part 2 for that distinction.

Debt items drawn from that file, organized by the same three areas it uses:

**Organization / Branch / Guest Portal**
- Facility booking (`POST/GET /guest/facility-bookings`) has no branch-restriction check for guests — a logged-in guest at a multi-property tenant could book a facility at a branch they hold no reservation at. Every other guest Business-Unit route enforces this correctly; the legacy `Facility` system was missed.
- `Facility`/`FacilityBooking` has zero relation to Business Unit installation (no `businessUnitId`, no FK), yet is still the sole backend for two live guest-facing surfaces (the public "Experiences" marketing page and the guest's own facility-booking flow), even though richer, native per-unit models (Spa, Gym, Pool, Conference) have since superseded it for those domains.
- Bar, Coffee Shop, and Spa have fully-built backend guest routes with **zero guest-portal frontend** — `customerPortal: []` is explicit in two of the three unit definitions; the third looks like an oversight rather than a deliberate deferral.
- `RoomType` has no photo support at all (no `MediaCategory` value, no image field, no upload UI), unlike the sibling Facilities admin page which already has this pattern to copy.
- Guests have no in-app notifications — `Notification` carries no `guestId`/`propertyId`; guest-facing events (Lost & Found, Housekeeping, Guest Services) never call `notifyGuest` or publish a domain event at all.
- A handful of tenant-wide "picker" queries (staff picker, reservation picker, supplier picker) omit `filterPropertyId` from their query key/backend call — plausibly intentional as cross-branch reference pickers, but not confirmed case-by-case.
- The inventory-movements query key omits `filterPropertyId` while the sibling inventory-items query in the same file includes it — a stale-cache risk across a branch switch.

**Inventory / Stock Management**
- No unit-of-measure conversion concept (`unit` is a bare string; no "1 carton = 24 bottles" modeling).
- No batch/lot number or expiry-date tracking on `InventoryItem` or `InventoryMovement`.
- Only 4 of roughly 20 commonly-needed stock-movement types exist (`RECEIVED`/`CONSUMED`/`ADJUSTED`/`WASTAGE`); no before/after balance snapshot stored on the movement row itself.
- Recipe-based auto-deduction is keyed only on the base item id, not variants/modifiers — a Small and a Large of the same dish consume identical ingredient quantities today.
- No structured physical stock-count (expected vs. actual, variance) workflow — the closest analog is a manual, unstructured adjustment.
- No cross-Business-Unit stock transfer model or movement type.
- No duplicate-prevention on `InventoryItem` creation (Supplier has a DB-level unique-name constraint; `InventoryItem` has neither a unique constraint nor a UI-level warning).
- `InventoryDepartment` has no enum value for Conference, Pool, or Transportation — they fall into `OTHER`.
- No Owner/GM consolidated cross-branch, cross-Business-Unit inventory rollup page (parallel to what Finance/Suppliers/Staff already have).
- No distinct Equipment/Asset register — a bottle of gin and a projector would currently be modeled identically in `InventoryItem` if entered at all, with no distinct non-consumable lifecycle (maintenance, depreciation).

**Staff / Workforce**
- **6 of 10 Business Units have no dedicated staff-linking entity.** Spa, Gym, Pool, and Transportation each have a proven pattern (a dedicated domain-staff-profile model with `staffId? @unique` and a `linkXToStaff` service function); Restaurant, Bar, Coffee Shop, Conference & Events, Laundry Services, and (partially) Accommodation/Housekeeping only have transaction-level `staffId` attribution columns on order/task models, with no persistent roster entity of their own.
- **No generic work-assignment/task model.** Task assignment today is ad hoc — one bespoke `staffId`/`assignedToStaffId` column per domain model — rather than a shared "who's responsible for this, what's its status, when's it due" concept. The plan file frames a shared `WorkAssignment` model as a legitimate, deliberate design decision (not just a missing feature) and records that decision as made in favor of one shared model, additive alongside the existing per-domain columns rather than replacing them.
- `Room.assignedToUserId` and `LostFoundItem.reportedByUserId`/`resolvedByUserId` still point at `User`, not `Staff` — inconsistent with the rest of the schema's migration to Staff-as-attribution, and a real gap: a housekeeper without a login account cannot be the recorded assignee of a room-cleaning task today.
- No skills/certifications model — nothing tracks licensing, certification expiry, or gates an assignment on having the right qualification.
- No availability-distinct-from-shift concept ("available but not yet scheduled" vs. "on leave" vs. "off day").
- No staff-duplicate-detection on creation using multiple signals (name + phone) — Supplier and reservation flows already do something similar; Staff does not.
- `User.primaryPropertyId`/`primaryBusinessUnitId` are marked dead/deprecated in the schema's own comments, while the `Staff`-side equivalents are the real, enforced fields — worth confirming nothing still reads the `User`-side copies before building further on top of them.

### 1.4 A note on trusting Section 1.3

The plan file above is real, was genuinely found on this machine, and its findings read as specific and code-grounded (file names, model names, exact gap descriptions) rather than generic. It is nonetheless an **internal working document**, not a committed engineering backlog owned by this repository — it was not found inside the repository itself, and nothing in this documentation effort can confirm whether the phased plan it proposes has been reviewed or approved by the project owner. Treat its technical-debt *findings* (what's missing, described above) as trustworthy engineering observations about the current codebase; treat its *proposed roadmap* (the phase ordering) per the framing in Part 2 below, not as a decided plan.

---

## Part 2 — Product roadmap

### 2.1 The honest state of this section

**No formal, business-approved product roadmap exists in this repository.** Deciding what to build next, and in what order, is a business decision for the project owner — this document provides the technical debt inventory above as input to that decision, not a roadmap itself.

### 2.2 What does exist: an internal, undated phased plan (not a commitment)

The same plan file referenced in Part 1 (`scalable-waddling-hippo.md`, outside this repository, in the local Claude Code planning directory) does contain a real, phased sequence — an 8-phase roadmap ordered so each phase only depends on what already exists or on an earlier phase in that same list. It is summarized here strictly as **"a phased plan exists in the project's working files as of the writing of this document — undated internal planning, not a committed customer-facing roadmap"**:

| Phase | Scope (as described in the plan file) |
|---|---|
| 1 | Close two specific security/data gaps: the guest facility-booking branch leak, and the inventory-movements query-key inconsistency. |
| 2 | Extend the proven staff-linking pattern to the 6 remaining Business Units; migrate two stray `User`-pointing FKs to `Staff`. |
| 3 | Build a shared `WorkAssignment` model plus skills/certifications and availability models. |
| 4 | Inventory depth: unit-of-measure conversions, batch/expiry tracking, full movement-type taxonomy, duplicate-prevention, new department enum values. |
| 5 | Inventory: structured stock counts, cross-Business-Unit transfers, a distinct Equipment/Asset register. |
| 6 | Guest Portal completion: Bar/Coffee-Shop/Spa guest pages, Room Type photos, guest-facing in-app notifications. |
| 7 | Migrate Facilities' guest-facing surfaces onto each relevant Business Unit's native model before any deprecation of the legacy `Facility`/`FacilityBooking` tables. |
| 8 | Master/Owner inventory and staff rollup views, once Phases 2–5 exist to aggregate. |

This table is reproduced here **only as a record of what internal planning currently says**, not as a promise of what will be built or when. It has no dates, no resourcing, and — as far as this documentation effort can determine — no recorded sign-off from the project owner as a committed plan. Before treating any phase above as "next," confirm directly with the project owner whether this ordering still reflects actual business priority; the plan file itself is a snapshot from one research pass, not a living, owner-maintained roadmap document.

### 2.3 Template — ready for the business to fill in

Use this structure once real product priorities are decided. Replace every placeholder; do not treat the Phase 1–8 table above as pre-filling it.

**Now / Next / Later**

| Now | Next | Later |
|---|---|---|
| `[TO BE DEFINED BY THE BUSINESS]` | `[TO BE DEFINED BY THE BUSINESS]` | `[TO BE DEFINED BY THE BUSINESS]` |

**Quarter-by-quarter**

| Quarter | Theme | Scope | Owner | Status |
|---|---|---|---|---|
| `[TO BE DEFINED BY THE BUSINESS]` | `[TO BE DEFINED BY THE BUSINESS]` | `[TO BE DEFINED BY THE BUSINESS]` | `[TO BE DEFINED BY THE BUSINESS]` | `[TO BE DEFINED BY THE BUSINESS]` |
