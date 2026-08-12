# Hospitality Core — Product & Architecture Blueprint
RazzoRisiti Hospitality — July 2026

Reference spec. See [CLAUDE.md](CLAUDE.md) for the working tech stack and
collaboration rules that apply while building this.

## 1. Product Vision

Hospitality Core is an agentic AI-powered hospitality operations platform
that autonomously manages, coordinates, and optimizes hotel and
accommodation operations. It combines reservation management, guest
communication, front desk operations, housekeeping, payments, business
intelligence, and operational AI into a single intelligent operating
system.

Unlike traditional Property Management Systems, which primarily record
operational data, Hospitality Core actively performs operational work
through AI agents — enabling hotels, lodges, resorts, guest houses,
serviced apartments, Airbnb operators, and short-term rental businesses
to increase revenue, reduce manual work, improve guest experience, and
make better operational decisions.

**Core philosophy: the reservation ledger.** Every action revolves
around one object — the reservation. Guest books, AI confirms, payment
is received, check-in occurs, housekeeping cleans the room, guest checks
out, AI requests a review, dashboards update, revenue reports refresh.
The reservation ledger is the operational heartbeat of the business and
the single source of truth every module reads from and writes to.

### Problems solved

| Problem | Business impact | Primary module |
|---|---|---|
| Reservation chaos | Lost bookings, confusion, manual errors | 1. Reservation Management |
| OTA commission dependence | Reduced profitability | 2. Direct Booking Platform |
| Manual guest communication | Staff overload, inconsistent responses | 3. AI Front Desk |
| Slow front desk operations | Long queues, poor guest experience | 4. Front Desk Operations |
| Poor housekeeping coordination | Delayed room readiness | 5. Housekeeping Operations |
| Lack of operational visibility | Decisions made on incomplete information | 7. Operations Intelligence Dashboard |
| Payment reconciliation errors | Revenue leakage, accounting discrepancies | 6. Payment Operations |
| Double booking risk | Guest dissatisfaction, operational disruption | 8. Channel Management |
| Reactive decision making | Missed opportunities, inefficiency | 9. AI Operations Intelligence |

## 2. Architectural Principles

- **Reservation ledger as the single source of truth** — every module
  reads and writes through it; nothing maintains its own shadow copy of
  booking state.
- **Event-driven backbone** — every ledger write emits a domain event
  (booking created, payment received, room status changed) that
  downstream modules subscribe to, so payments, housekeeping, AI agents,
  and dashboards stay consistent without polling each other directly.
- **Multi-tenant from day one** — one platform, one deployment,
  tenant-isolated data; a 12-room guest house and a 150-room hotel group
  run on the same core with modules and limits controlled by tier.
- **Modular monolith first** — clear module boundaries inside one
  deployable service for speed and low operational overhead; boundaries
  are drawn so any module can be extracted into its own service later
  without a rewrite.
- **AI agents propose, humans confirm, until trust is earned** — every
  AI module follows a draft-and-approve or confidence-gated escalation
  pattern in early phases; full autonomy is only granted to a specific
  action once it has a proven accuracy track record on real operational
  data.
- **Adapter pattern for every external system** — OTAs, payment rails,
  and messaging channels are integrated behind a common interface so a
  new channel is a new adapter, not a change to core logic.
- **Everything is auditable** — every reservation change, payment, AI
  action, and staff action is appended to an immutable event log.

## 3. System Architecture Overview

### Layered architecture

| Layer | Components |
|---|---|
| Client layer | Guest booking widget (website), WhatsApp guest channel, staff front-desk app, housekeeping app, owner/GM dashboard, multi-property admin console |
| Application layer | Reservation Service, Booking Service, Front Desk Service, Housekeeping Service, Payments Service, Channel Sync Service, Reporting Service |
| AI agent layer | AI Orchestration Service (LLM tool-calling, guardrails, escalation), AI Front Desk Agent, AI Operations Intelligence Agent, future specialist agents |
| Data layer | PostgreSQL (tenant-partitioned, row-level security), Reservation Ledger + Event/Outbox table, Redis (locks, cache, pub/sub), object storage (ID scans, invoices, receipts) |
| Integration layer | M-Pesa Daraja API, KRA eTIMS, WhatsApp Business API, Anthropic API, OTA/iCal adapters, smart lock APIs (future) |

### Core data model

| Entity | Purpose |
|---|---|
| Tenant / Property | One accommodation business; may hold multiple physical properties under one account |
| Room / Room Type | Physical inventory unit and its rate/availability rules |
| Reservation (the ledger) | Central record of a guest stay — dates, room, source, status, payment, history |
| Guest | Guest profile, contact details, preferences, stay history |
| Payment / Invoice | Transactions, reconciliation state, receipts |
| HousekeepingTask | Room status transitions and cleaning assignments |
| Conversation / Message | AI Front Desk conversation history per guest, per channel |
| Event Log (outbox) | Immutable append-only record of every state change across all modules |
| ChannelMapping | Links internal room types to external OTA/iCal listings |

## 4. Phased Roadmap Overview

| Phase | Timeframe | Modules delivered | Key outcome |e
|---|---|---|---|
| 0. Foundation | Weeks 1–2 | Platform skeleton, reservation ledger | A tenant can be created and a room-night cannot be double-sold |
| 1. Core Operations | Weeks 3–5 | 1, 4, 5, 6 | A property can run a full guest stay end-to-end |
| 2. Direct Distribution | Weeks 6–9 | 2, 3 | Guests book and get served without staff typing every message |
| 3. Visibility & Sync | Weeks 10–12 | 7, 8 | GM has a live dashboard; OTA calendars sync automatically |
| 4. Operational Intelligence | Weeks 13–16+ | 9 | Owner gets a daily briefing with real numbers and recommendations |
| 5. Future AI agents | Post-launch, data-gated | Revenue Manager, Housekeeping Optimizer, Maintenance Planner, Fraud Detection, Marketing Assistant, AI GM | Increasing autonomy once each agent has a proven track record |

## 5. Phase-by-Phase Architecture

### Phase 0 — Platform Foundation (Weeks 1–2)

**Goal:** Stand up the multi-tenant skeleton and the reservation ledger
before any user-facing module exists, so every later module inherits
correct behaviour rather than retrofitting it.

**Modules delivered:** None directly — this phase builds the substrate
every module depends on.

**New architecture components**
- PostgreSQL schema with tenant_id on every table and row-level security
  policies enforcing isolation at the database layer, not just in
  application code
- Reservation ledger's no-double-booking guarantee backed by a Postgres
  exclusion constraint on room + date-range, so an overlapping booking
  is rejected by the database itself
- Tenant / property provisioning service
- Authentication and role-based access control (owner, GM, front desk,
  housekeeping, AI service account)
- Reservation Ledger collection with atomic, Redis-backed room-night
  holds — the mechanism that makes double-booking structurally
  impossible within the platform
- Smart Availability Engine (real-time availability calculation against
  the ledger)
- Event / outbox collection wired to Redis Streams for downstream
  consumers
- Base API gateway and internal service boundaries (modular monolith,
  module-per-folder)

**Data model additions:** Tenant, Property, Room, Room Type,
Reservation, User/Staff, EventLog

**Exit criteria:** A staff user can create a property, add rooms, and
create overlapping-date reservations where the second attempt is
correctly rejected at the data layer — not just in application code.

### Phase 1 — Core Operations (Weeks 3–5)

**Goal:** Make one pilot property fully operable end-to-end —
reservations, front desk, housekeeping, and payments — without any AI
or external booking channel yet.

**Modules delivered:** Module 1 (Reservation Management), Module 4
(Front Desk Operations), Module 5 (Housekeeping Operations), Module 6
(Payment Operations)

**New architecture components**
- Reservation lifecycle service: new bookings, edits, extensions, early
  checkout, room changes, cancellations, no-shows; full reservation
  timeline per booking
- Front desk PWA: digital pre-arrival check-in, express check-in,
  digital registration forms, ID capture, room key tracking, express
  checkout
- Housekeeping PWA: room status state machine (dirty → cleaning →
  inspection → ready → occupied → out of service), task assignment,
  cleaning progress tracking, automatic room-readiness notification to
  front desk, maintenance flagging
- Payments service: M-Pesa Daraja integration (Paybill and Till), cash
  recording, card payment support, invoice and receipt generation,
  reconciliation dashboard matching payments to reservations

**Data model additions:** Payment, Invoice, Receipt, HousekeepingTask,
RoomStatusEvent, RegistrationForm

**External integrations:** M-Pesa Daraja API, KRA eTIMS

**Exit criteria:** A guest can be booked, checked in, assigned only to
an inspected/ready room, pay by M-Pesa or cash, and check out — fully
tracked in the ledger — for a pilot property, with zero manual paper
processes.

### Phase 2 — Direct Distribution & Guest Channel (Weeks 6–9)

**Goal:** Give the property a commission-free booking channel and an AI
agent that can carry guest conversations.

**Modules delivered:** Module 2 (Direct Booking Platform), Module 3 (AI
Front Desk)

**New architecture components**
- Embeddable booking widget (JS) calling the Reservation Service
  directly — no OTA in the loop
- Mobile-first booking flow, shareable booking links, promo codes,
  corporate rates, referral tracking
- AI Orchestration Service: LLM tool-calling into the Reservation
  Service for availability, booking, and modification; property-specific
  knowledge base (policies, FAQs, house rules)
- WhatsApp Business API integration for the AI Front Desk agent;
  conversation state machine per guest per channel
- Escalation logic: low-confidence or policy-sensitive requests hand
  off to a human; every AI action writes to the audit trail
- Revenue-generation prompts: room upgrades, breakfast upsell, airport
  transfer, early/late check-in offers
- Operational coordination hooks: AI can notify reception, housekeeping,
  maintenance, or management directly from a conversation

**Data model additions:** PromoCode, ReferralCode, Conversation,
Message, AIActionAuditLog

**External integrations:** WhatsApp Business API, Anthropic API (LLM)

**AI guardrail:** The AI Front Desk answers FAQs and executes standard
bookings/modifications autonomously. Anything outside policy — unusual
discounts, disputes, refund requests — is drafted for staff approval or
escalated to a human, never sent to a guest unreviewed in this phase.

**Exit criteria:** A guest can complete a booking entirely through the
website widget or WhatsApp with no staff involvement, and that booking
lands in the same ledger as walk-ins and phone bookings with no
double-entry.

### Phase 3 — Visibility & Channel Sync (Weeks 10–12)

**Goal:** Replace the unverifiable monthly PDF with a live dashboard,
and close the highest-frequency double-booking gap by syncing OTA
calendars automatically.

**Modules delivered:** Module 7 (Operations Intelligence Dashboard),
Module 8 (Channel Management)

**New architecture components**
- Reporting Service backed by materialized views / read replicas off
  the event log, so dashboard queries never touch the transactional
  path
- Live occupancy, revenue by day/week/month/source, booking trend
  charts, cancellation analysis, staff productivity, live housekeeping
  status, revenue-source breakdown (direct vs OTA vs corporate vs
  walk-in)
- Channel Adapter interface: a common contract (pull_bookings,
  push_availability, map_room_type) that any external channel plugs
  into
- iCal/ICS sync worker: imports and exports availability with
  Booking.com, Airbnb, and other ICS-compatible platforms on a short
  polling interval
- Booking-source tracking on every reservation for the revenue-source
  breakdown above
- Certified OTA API adapters (Booking.com, Jumia Travel) are designed
  against the same interface but scheduled once certification is
  granted — this phase ships the ICS-based mitigation, not the
  certified real-time connection

**How Channel Management actually keeps every platform in sync
(decided 2026-07-13, ahead of building this phase):**

The industry term for pushing availability/rates/restrictions to an OTA
is **ARI** (Availability, Rates, Inventory). Certified partner programs
(Booking.com, Expedia, Airbnb) grant two capabilities once approved: an
API to push ARI updates that land in seconds, and either a webhook (the
OTA calls us the instant a guest books) or a polling endpoint to pull
new bookings. Getting certified is a formal application process on the
OTA's timeline — this is exactly why the adapter interface is built
now, against iCal, so a certified adapter is a drop-in later, not a
redesign.

Every adapter (Booking.com, Airbnb, the interim iCal adapter)
implements the identical interface:
- `pushAvailability(roomType, dateRange, isAvailable)`
- `pullBookings(since)`

The loop that achieves "the hotel only updates its own system, every
channel adjusts automatically": a write to our reservation ledger — from
*any* source — fires an outbox event; the Channel Sync Service reacts
by calling `pushAvailability` on every *other* connected channel. A
booking that arrives *from* an OTA (webhook or poll) is written into
our own ledger through the exact same `createReservation()` used by
direct/walk-in bookings, tagged `source: EXTERNAL_CHANNEL` — which
fires the same event, which pushes the update out to every remaining
channel. One ledger, one event stream, every channel treated
identically regardless of where a booking actually originated.

```
Reservation Ledger (Postgres) --event--> Outbox/Redis Streams --> Channel Sync Service
                                                                  /      |       \
                                                        Booking.com   Airbnb    iCal (interim)
                                                          adapter    adapter    adapter
```

**Why this sync is deterministic plumbing, not an AI decision:** closing
out a room the instant it's booked is a correctness-critical path — it
needs to be instant and unambiguous every time, which is the opposite
of what an LLM call should be on the critical path. The AI layer
(Module 9, Phase 4) sits *on top* of this deterministic sync instead:
watching for sync failures or drift and raising plain-language alerts,
and — on the rare occasion two channels genuinely collide within the
sync gap (a real limit of connecting independently-operated systems,
not a bug any architecture fully eliminates) — drafting the guest
communication and a relocation suggestion for staff to approve, never
sent automatically. Same draft-and-approve guardrail as every other AI
module.

**Data model additions:** ChannelMapping (tenant/property/roomType →
each OTA's own listing/room ID — the OTA has no concept of our internal
IDs), SyncLog, DashboardSnapshot / materialized views

**External integrations:** iCal/ICS feeds from OTAs, OTA APIs (adapter
designed now, connected once certified)

**Exit criteria:** The owner/GM opens a live dashboard instead of
waiting for a PDF, and every number on it traces back to a ledger
event. OTA-sold dates block internally within the polling window,
removing the highest-frequency double-booking cases. The exit criteria
deliberately does not claim double-booking across channels is fully
eliminated — only our own ledger's writes carry that absolute
guarantee; cross-channel sync narrows the risk window and gives us a
recovery process for the rare case it isn't narrow enough.

### Phase 4 — Operational Intelligence (Weeks 13–16+)

**Goal:** Move from reporting what happened to proactively surfacing
what should happen next, still entirely in an advisory capacity.

**Modules delivered:** Module 9 (AI Operations Intelligence)

**New architecture components**
- Insight Engine: scheduled jobs analyzing the event ledger for revenue
  opportunities, occupancy forecasts, cancellation risk, and
  operational anomalies (unusually low occupancy, delayed turnover,
  payment irregularities)
- Pricing Recommendations engine operating within manager-defined bands
  — suggests, does not change rates itself
- Guest Sentiment Monitoring: summarizes reviews and guest messages,
  surfaces recurring issues
- Daily Management Briefing generator: LLM-produced natural-language
  summary grounded in ledger data, delivered via WhatsApp or web, with
  one or two recommended actions

**Data model additions:** Forecast, Alert, SentimentScore, Briefing

**AI guardrail:** This module recommends; the GM or owner approves. No
pricing change, refund, or guest-facing action is executed
automatically in this phase — autonomy is earned in Phase 5, module by
module, once each recommendation type has a demonstrated accuracy track
record.

**Exit criteria:** The owner can ask, in effect, 'how did we do this
week' and receive a written, numbers-backed answer with real anomalies
and recommendations — replacing the monthly PDF with a daily, verifiable
conversation.

### Phase 5 — Future AI Agent Layer (post-launch, data-gated)

Sequenced after the core platform is live and has accumulated enough
real operational history to train and validate against — not bound to
a fixed week number.

| Agent | What it does | Autonomy gate |
|---|---|---|
| AI Revenue Manager | Dynamic pricing by demand, seasonality, occupancy, competitor signal | Recommends within band first; autonomous execution only after a proven accuracy track record |
| AI Housekeeping Optimizer | Optimizes task routing, cleaner assignment, staffing levels | Suggests schedules; GM approves until reliability is demonstrated |
| AI Maintenance Planner | Predicts maintenance needs from usage patterns and incident history | Flags for review; no automatic work orders initially |
| AI Fraud & Revenue Leakage Detection | Flags suspicious transactions, discrepancies, unusual refunds | Flags patterns for investigation; never accuses — humans decide |
| AI Marketing Assistant | Generates campaigns, segments guests, automates follow-ups | Drafts content and audiences; a human sends |
| AI General Manager | Executive assistant synthesizing across all modules, answers natural-language questions, proposes prioritized actions | Advisory only — the capstone agent, built last because it depends on every other module being reliable first |

## 6. Cross-Cutting Concerns

**Multi-tenancy:** Every table carries a tenant_id, with row-level
security policies enforcing isolation at the database layer. A tenant
may represent a single guest house or a multi-property group;
multi-property tenants get consolidated cross-property reporting for
free because it is the same ledger, filtered.

**Event-driven backbone, concretely:** A write to the reservation
ledger is wrapped in a transaction that also writes an outbox row.
A background dispatcher publishes outbox entries to Redis Streams.
Payments, housekeeping, the AI Front Desk, the dashboard, and future AI
agents each subscribe to the events relevant to them. This is what
makes 'every module communicates through the ledger' an enforceable
architecture rather than a design intention.

**AI guardrails:** Every AI module follows the same rule set through
Phase 4: draft-and-approve for anything a guest sees beyond a standard
FAQ answer, confidence-based escalation to a human for ambiguous or
policy-sensitive requests, and an immutable audit entry for every
action the AI takes, tied back to the reservation it relates to.
Autonomy is extended one action at a time in Phase 5, only once that
specific action type has a track record to justify it.

**Security:**
- Role-based access control per staff type, plus a distinct AI service
  account with its own scoped permissions.
- Encryption at rest for guest PII, ID scans, and payment data.
- The audit log is append-only — no module, including admin tooling,
  can silently rewrite history.

## 7. Technology Stack Summary

See [CLAUDE.md](CLAUDE.md) for the enforced working defaults. Original
recommendation for reference:

| Layer | Recommended technology |
|---|---|
| Backend | Node.js / TypeScript modular monolith (module-per-domain), REST + internal event bus |
| Database | PostgreSQL with row-level security for tenant isolation; Redis for locks, cache, and pub/sub |
| Front end | Mobile-first progressive web apps for front desk and housekeeping; React (Next.js) web dashboard for owners/GMs; embeddable JS booking widget |
| Messaging / AI | WhatsApp Business API; Anthropic API for LLM orchestration and the AI Front Desk / Operations Intelligence agents |
| Payments | M-Pesa Daraja API (Paybill and Till); card processor of choice; KRA eTIMS for compliant receipts |
| Channel sync | iCal/ICS polling workers now; certified OTA APIs (Booking.com, Jumia Travel) behind the same adapter interface once certification completes |
| Infrastructure | Containerized deployment, tenant-partitioned PostgreSQL, object storage for documents and scanned IDs, background workers for sync and reporting jobs |

## 8. Sequencing Notes

- Phases 0–1 must be sequential — nothing in later phases is
  trustworthy without a correct ledger and lock mechanism underneath
  it.
- Phases 2 and 3 can run partially in parallel once Phase 1 is stable,
  since the direct-booking widget and the dashboard both consume the
  ledger but don't depend on each other.
- Certified OTA API integration (as opposed to the ICS workaround) is
  scheduled by the OTA's own certification timeline, not RazzoRisiti's
  — build the adapter interface early (Phase 3) so plugging in the
  certified connection later is a drop-in, not a redesign.
- No AI module gains autonomous, unreviewed authority over pricing,
  refunds, or guest-facing promises until it has a measurable accuracy
  track record on this property's own data — this is a deliberate
  trust-building constraint, not a technical limitation.
