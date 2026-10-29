# P2-05 Operational Notifications — Implementation Report

Status levels: **Backend complete — Yes. Integrated with existing modules — Yes (approvals, cashier sessions, work assignments, housekeeping, kitchen). UI complete — a small inbox page + bell link (yes, minimal by design). End-to-end tested — backend on real PostgreSQL and browser (see final report). Production released — No.**

## What it is
A **recipient-addressed in-app inbox for work that matters** — not marketing and not the old property-wide feed. The pre-existing `notifications` table (staff feed, guest messages, outbound email/SMS) is untouched; the bell shows both counts.

## Model — `operational_notifications`
tenant, property, Business Unit, **one recipient user**, type, short title/body (≤160/≤500, no guest names/contacts/payment amounts), related resource (type + id), `dedupeKey`, `createdAt`, `readAt`, `acknowledgedAt`. Unique `(tenant, recipient, dedupeKey)` ⇒ duplicate events and retries cannot create a second copy. DB trigger: content and addressing immutable; `readAt`/`acknowledgedAt` write-once; no direct delete; RLS forced. In-app is the only channel (delivery state is simply "delivered on creation").

## How notifications come to exist (atomic with what they announce)
1. **Same transaction, recipient known:** a task assigned (`syncWorkAssignmentForEntity` — the single choke point used by housekeeping cleaning, maintenance and guest-service requests) → the assignee; the previous assignee is told the task was reassigned/withdrawn; re-syncing the same person is *not* news. An approval decided → its requester. Rolled back ⇒ no notification (tested).
2. **Outbox + consumer, recipients from live authority:** `approval.requested` → people who can **actually decide** that request at that branch/unit now (never the requester); `cashier.discrepancy_pending` → holders of `cashier.session.review` at that branch/unit (never opener/closer; none for a balanced session); `room.awaiting_inspection` (a status the backend genuinely produces) → holders of `housekeeping.rooms.inspect` at that branch; `kitchen_order.ready` → the waiter who took the order. Bar/coffee-shop "ready" events do not exist in the backend, so none were invented.
Recipients are resolved with the scope-aware resolver per assignment — never "everyone in the department", never another branch/unit/organization.

## Reliability
* Outbox event written inside the business transaction → rolled-back business changes never reach the consumer (tested: failed duplicate approval leaves one event).
* Consumer: 3 attempts with backoff; the stream message is acknowledged **only after success**; unacknowledged messages are **replayed on the next start** (`replayPending`). All handlers are idempotent.
* Worker restart/replay path is implemented and code-reviewed; it is **not** covered by an automated Redis integration test (the consumer function itself is tested directly, including duplicate delivery).

## Revocation and privacy
Every list read re-checks whether the person can still open the target (approval: requester or current decider; cashier session: opener or review/view holder; task: still the assignee and not cancelled; room: inspect/housekeeping key; kitchen order: took it or holds `kitchen_orders`). If not, the item shows a neutral line ("You no longer have access to this item."), `canOpen=false`, no target id. Tested: revoked approver, reassigned cleaner.

## API (`/my-notifications`, `requireAuth` only — strictly the caller's own rows)
`GET /` (unread filter, cursor/limit, `unreadCount`) · `GET /unread-count` · `POST /:id/read` · `POST /read-all` · `POST /:id/acknowledge` (acknowledge implies read). Anyone else's id, or another tenant's, is 404.

## UI
`/dashboard/notifications` (registered, authenticated-only): list, unread filter, mark read, mark all read, acknowledge, real links only where a screen exists today (housekeeping, orders), mobile-safe (375 px verified). Bell: "My notifications · N unread" link and combined unread count.

## Migration
`20261031110000_p2_05_operational_notifications` (additive, no history fabricated).

## Tests — `p205Notifications.test.ts` (8, real PostgreSQL)
Approval request recipients (deciders only; excludes requester, other unit, other branch), duplicate delivery, decision to requester, revocation; rollback atomicity; assigned work/reassignment/no-spam; room inspection branch scoping; kitchen ready to the waiter only (+ nothing for an untaken order); cash variance (hotel and Restaurant-only org; none when balanced); personal inbox API (counts, read, all, acknowledge, paging, cross-user/cross-tenant 404); DB guards.

## Known limitations
No push/email/SMS/WhatsApp; no deep link for approvals, cash reviews or tasks until their role screens exist; recipient resolution scans up to 1,000 active staff per event (fine now, needs an index/cache at scale); housekeeping "cleaning assigned" is covered by the shared assignment hook, but there is no separate "cleaning completed" notification; approval-executed/failed outcomes are not announced.
