# Owner, Branch, Permissions, and Subscription Billing Plan

## Required user journeys

### Owner
1. Login resolves to the organization portfolio.
2. Portfolio navigation contains governance and cross-branch reporting only.
3. Selecting a branch stores its Property ID and resolves a permitted operational landing page.
4. Branch navigation contains only that branch's active Business Units and shared operations.
5. Return to Portfolio clears branch scope and restores organization navigation.

### General Manager and staff
1. Login resolves directly to the assigned branch.
2. No portfolio route, selector, aggregate, or other branch is discoverable.
3. Effective access is the intersection of tenant, assigned property, role grants, active Business Units, and subscription entitlement.

## Permission architecture

- PostgreSQL tenant RLS remains the first boundary.
- Staff assignment supplies the property boundary.
- `RolePermission` supplies explicit capability grants.
- Business Unit resources are grouped for all ten units, plus platform/shared resources.
- A `BUSINESS_UNIT` role must enforce its `businessUnitId`; the current informational-only scope is a defect.
- Owners may configure every non-bypass human role. Owner and AI service bypass roles cannot be weakened through the grid.
- Backend catalog is authoritative; frontend labels never define permission existence.
- Changes are serialized with the existing tenant advisory lock and invalidate the authorization cache.

## Subscription billing data model

Add tenant-scoped records protected by RLS:

- `SubscriptionInvoice`: billing period, plan snapshot, subtotal, tax, total, currency, due date, status, paid timestamp.
- `SubscriptionPaymentAttempt`: invoice, provider, provider reference, amount, currency, status, checkout URL, failure reason, timestamps.
- `SubscriptionWebhookEvent`: provider event ID, payload hash/body, received/processed timestamps, outcome; unique provider event ID for idempotency.

Money uses decimal database columns and one invoice currency. Plan prices are copied onto invoices so later plan edits do not rewrite history.

## Billing state machine

`DRAFT -> OPEN -> PAYMENT_PENDING -> PAID`

Failure paths: `PAYMENT_PENDING -> OPEN` for retry, `OPEN -> VOID`, and overdue processing to `PAST_DUE`. A verified successful webhook is the only automated path to `PAID`; browser polling only reads status and never confirms money.

Subscription access transitions are transactional with invoice settlement. Webhook handling locks the attempt/invoice, rejects amount/currency/reference mismatches, records the webhook once, marks the invoice paid, and activates/renews the subscription in one transaction.

## API surface

- `GET /subscription-plans`
- `GET /subscriptions/me`
- `GET /subscriptions/me/invoices`
- `POST /subscriptions/me/invoices` to quote/create the next payable invoice
- `POST /subscriptions/me/invoices/:id/checkout`
- `GET /subscriptions/me/invoices/:id`
- `POST /payments/razzo-pay/subscription-webhook`

Owner-only mutations require organization billing authority. Read routes remain tenant-scoped. Provider secrets stay in environment variables.

## Subscription & Billing interface

- Current plan, status, renewal/trial date, branch and Business Unit limits.
- All available plans with exact prices and included limits.
- Upgrade/downgrade preview before confirmation.
- Amount due and a Pay subscription action.
- Checkout status with retry and safe polling.
- Invoice/payment history with status and receipt reference.
- Business Unit entitlements displayed separately from branch installations.

## Acceptance gates

- Owner branch selection never resolves back to Portfolio.
- Restaurant-only, Spa-only, and mixed branches land correctly.
- GM cross-branch query/header/path attempts fail.
- Every backend permission key appears once in the Owner grid and is grouped correctly.
- Business Unit role scope is enforced by APIs, not only described in UI.
- Duplicate webhooks cannot double-pay or extend a subscription twice.
- Wrong signature, amount, currency, tenant, invoice, or provider reference cannot settle an invoice.
- Failed checkout leaves the invoice payable and exposes a retry.
- Builds, migrations, RLS tests, authorization tests, and billing integration tests pass before deployment.
