# Data Documentation

A data dictionary and data-governance reference for `backend/prisma/schema.prisma` — **137 models** as of this session (`grep -c "^model " schema.prisma`), confirmed directly against production as ~143 tables after migration replay (`docs/Server_Documentation.md` §7). This document does not reproduce the row-level-security mechanism or the reservation ledger's exclusion-constraint guarantee already explained in depth in [`docs/PROJECT_DOCUMENTATION.md` §2.1–2.3](../PROJECT_DOCUMENTATION.md#21-tenant-isolation-row-level-security) — it links there and states only what applies uniformly across the schema.

## Table of contents

1. [Data model overview, by domain](#1-data-model-overview-by-domain)
2. [Tenant/branch scoping pattern](#2-tenantbranch-scoping-pattern)
3. [PII and sensitive data inventory](#3-pii-and-sensitive-data-inventory)
4. [Data retention](#4-data-retention)
5. [Backups](#5-backups)
6. [Data export](#6-data-export)

---

## 1. Data model overview, by domain

Every model below is real, taken directly from `schema.prisma` — organized into the same domain groupings the working codebase itself uses (Business Unit boundaries, `@@map` table-name prefixes). Enums, join/junction tables for many-to-many option groups, and price-override/consumption-ledger tables are named but not separately explained where their purpose is fully conveyed by their name and the model they support.

### Tenant, Identity & Platform

| Model | Purpose | Key relations |
|---|---|---|
| `Tenant` | The paying Organization — the root of every tenant-scoped query and the row RLS policies compare `app.current_tenant_id` against. | Owns every other tenant-scoped model |
| `User` | A login identity (email + password + role) for staff, Owner, or GM. | `Staff` (optional 1:1), `Property` (primary branch) |
| `Staff` | The real workforce record — a person who works here, independent of whether they can log in (`userId` nullable). | `User` (optional), dozens of `*Staff`/`assignedTo` relations across every Business Unit |
| `StaffSkill`, `StaffCertification`, `StaffAvailability` | A staff member's skills, certifications (with approval/expiry status), and weekly availability windows. | `Staff` |
| `Role`, `RolePermission` | Data-driven role catalog (nine system roles seeded per tenant) and the `(role, resource)` grants an Owner configures. | `Tenant` |
| `SuperAdminUser` | A platform-operator identity, deliberately outside the tenant/RLS system entirely — not a `User`. | none (sits above every tenant) |
| `BusinessUnitInstallation` | The queryable fact that a Business Unit is turned on for a tenant (tenant-wide) or one branch (property-scoped). | `Tenant`, `Property?` |
| `SubscriptionPlan`, `Subscription`, `SubscriptionEntitlement`, `SubscriptionEvent` | What a tenant is *allowed* to use (plan, per-unit entitlements) — a separate axis from `BusinessUnitInstallation`'s "what's actually turned on." | `Tenant` |
| `WorkAssignment` | A cross-Business-Unit, polymorphic "who's responsible for this, what's its status" index over Room/MaintenanceTask/GuestServiceRequest assignments. | `Staff`, soft-referenced entity |

### Reservations, Rooms & Guest Identity (Accommodation)

| Model | Purpose | Key relations |
|---|---|---|
| `Property` | A Branch — one physical location under a Tenant. | `Tenant`; parent to nearly every other property-scoped model |
| `RoomType` | A category of room (name, base price, max occupancy, amenities). | `Property`, `Room[]` |
| `Room` | A single physical, bookable room. | `RoomType`, `Property`, `Reservation[]` |
| `Reservation` | The reservation ledger's core row — the no-double-booking exclusion constraint lives on this table. Carries optional pre-arrival ID/registration data. | `Guest`, `Room`, `Property`, `Channel?`, `Payment[]`, and an order relation into every Business Unit (a stay's charges) |
| `Guest` | The one identity record a person's bookings, orders, and portal login all key off — deliberately reused across every Business Unit rather than re-created per module. | `Tenant`; relation into nearly every order/booking model |
| `Channel` | An OTA calendar-sync connection (Booking.com/Airbnb/Other) for one room. | `Room`, `Reservation[]` |
| `GuestServiceRequest` | A guest's Housekeeping or Concierge ask, worked by staff. | `Guest`, `Room?`, `Reservation?`, `Staff?` (assignee) |
| `Facility` | A generic bookable asset (pool, event space, spa space, etc.) distinct from any one Business Unit's own catalog. | `Property`, `FacilityBooking[]` |
| `FacilityBooking` | A booking against a `Facility`. | `Facility`, `Guest?` |

### Restaurant & Kitchen

| Model | Purpose |
|---|---|
| `MenuCategory`, `MenuItem`, `MenuItemPriceOverride`, `MenuItemOptionGroup`, `MenuItemOption` | The shared food & drink catalog every order (dine-in and guest Room Service) reads from. |
| `KitchenStation` | A physical prep station (Grill, Salad) orders can be filtered/displayed by. |
| `KitchenOrder`, `KitchenOrderItem`, `KitchenOrderItemComboSelection`, `KitchenOrderItemOption` | The Kitchen order board — shared by walk-in table service and guest Room Service orders. |
| `KitchenOrderItemConsumption` | The inventory-deduction ledger line an order item's linked recipe generates. |
| `Promotion`, `PromotionRedemption` | Promo codes and their redemption history. |
| `RestaurantDiningArea`, `RestaurantTable` | Physical dining layout and live floor status. |
| `RestaurantTableReservation` | Future-dated table bookings (Confirmed → Seated → Completed), double-booking-protected the same way as `Reservation`. |
| `ItemVariant`, `Combo`, `ComboComponent` | Platform-level, polymorphic size/portion variants and bundled-item combos any catalog-owning Business Unit can adopt. |
| `RecipeIngredient` | Links any Restaurant/Bar/Coffee Shop menu item to the Inventory items (and quantities) one serving consumes. |

### Bar & Lounge

| Model | Purpose |
|---|---|
| `BarArea`, `BarTable`, `BarSeat` | Areas, regular tables, and bar-counter seats — two distinct seating concepts tracked separately. |
| `BarDrinkCategory`, `BarDrink` | Drinks catalog; `BarDrink.isAlcoholic` is a real compliance-relevant flag. |
| `BarModifierGroup`, `BarModifier`, `BarDrinkModifierGroup` | Reusable option groups (Strength, Garnish) and their attachment to drinks. |
| `BarOrder`, `BarOrderItem`, `BarOrderItemModifier`, `BarOrderItemComboSelection`, `BarOrderItemConsumption` | The bar order/tab lifecycle and its own inventory-consumption ledger. |

### Coffee Shop / Cafeteria

| Model | Purpose |
|---|---|
| `CoffeeShopCounter`, `CoffeeShopSeatingArea` | Service points (Main Counter, Drive-Through, Mobile Pickup) and seating. |
| `CoffeeShopMenuCategory`, `CoffeeShopMenuItem` | Menu catalog. |
| `CoffeeShopModifierGroup`, `CoffeeShopModifier`, `CoffeeShopMenuItemModifierGroup` | Reusable option groups. |
| `CoffeeShopOrder`, `CoffeeShopOrderItem`, `CoffeeShopOrderItemComboSelection`, `CoffeeShopOrderItemConsumption`, `CoffeeShopOrderItemModifier` | Order lifecycle, with a visible queue number for counter pickup. |

### Spa & Wellness

| Model | Purpose |
|---|---|
| `SpaTreatmentCategory`, `SpaTreatment` | Treatment menu. |
| `SpaTreatmentRoom` | Physical treatment spaces with a capacity and amenity checklist. |
| `SpaTherapist`, `SpaTherapistAvailability` | Therapist profiles and their real weekly working-hours grid. |
| `SpaPackage`, `SpaPackageItem`, `SpaPackagePurchase` | Bundled-treatment packages and their sale/redemption record. |
| `SpaAppointment` | The real-time appointment engine — double-booking-protected via the same exclusion-constraint pattern as `Reservation`; full Booked→Paid lifecycle. |
| `SpaRetailSale` | Physical product sales (oils, creams, gift sets) tagged to Spa in Inventory. |

### Gym & Fitness

| Model | Purpose |
|---|---|
| `GymMembershipPlan`, `GymMember` | Plan types and members; `GymMember.status` is a real guarded state machine (`gymMemberService.changeMembershipStatus`). |
| `GymTrainer` | Trainer profiles, optionally linked to a `Staff` record. |
| `GymClass`, `GymClassBooking` | Scheduled classes with capacity and member bookings. |
| `GymAttendance` | Plain gym-floor check-in/check-out, independent of any class. |
| `GymPersonalTrainingAppointment` | 1:1 PT sessions, double-booking-protected per trainer. |
| `GymRetailSale` | Retail sales (supplements, apparel) against gym-tagged Inventory. |
| `GymFitnessArea`, `GymEquipment` | Physical areas and tracked equipment. |

### Conference & Events

| Model | Purpose |
|---|---|
| `ConferenceVenue` | A bookable event space, with a capacity and amenity checklist. |
| `ConferenceSeatingConfiguration` | Per-venue seating layouts (the same room seats differently theatre- vs. classroom-style), each with its own capacity. |
| `ConferenceBooking` | The full sales-cycle booking (Inquiry → Quoted → Tentative → Confirmed → In Progress → Completed → Paid). |

### Laundry Services

| Model | Purpose |
|---|---|
| `LaundryServiceCategory`, `LaundryService` | Service catalog (e.g. "Shirt — wash & press") with turnaround time. |
| `LaundryOrder`, `LaundryOrderItem` | The real multi-stage production pipeline (Received → Inspection → Sorting → Washing → Drying → Ironing → Folding → Quality Check → Ready → Collected/Delivered). |
| `LaundryRequest` | An older, now-retired, ungated laundry-request model, kept in the schema for historical/data-preservation reasons but no longer the active laundry pipeline (superseded by `LaundryOrder`, namespaced `laundry_services` for exactly this reason — see `docs/PROJECT_DOCUMENTATION.md` §1). |

### Pool & Recreation

| Model | Purpose |
|---|---|
| `PoolArea` | A physical pool. |
| `PoolActivityCategory`, `PoolActivity` | Sessions, day passes, and lessons, each optionally tied to one pool. |
| `PoolInstructor` | Swim instructor / lifeguard profiles. |
| `PoolCabana`, `PoolLounger`, `PoolEquipmentItem` | Rentable assets, sited at a specific pool (cabanas/loungers) or shared (equipment). |
| `PoolBooking`, `PoolBookingItem` | A single booking mixing activity access, cabana, and equipment rental. |

### Airport Transfers & Transportation

| Model | Purpose |
|---|---|
| `Vehicle` | A tracked vehicle with a guarded status state machine (Available/Assigned/In Trip/Maintenance/Out of Service). |
| `Driver` | Driver profile, optionally linked to `Staff`; carries a license number. |
| `TransferLocation` | Pickup/dropoff/airport/other named points. |
| `TransferServiceCategory`, `TransferService` | Transfer offerings and their pricing. |
| `TransferBooking` | The real dispatch lifecycle (Requested → Confirmed → Assigned → En route → Arrived → In progress → Completed → Paid). |

### Staff & Workforce (operational)

| Model | Purpose |
|---|---|
| `StaffShift` | Scheduled shift with real clock-in/out and attendance marking. |
| `LeaveRequest` | Time-off request and manager decision. |
| `StaffActivityLog` | The "who did what, when" audit feed (room cleaned, guest checked in) surfaced on the Housekeeping page for GMs/Owners. |

### Finance & Payments

| Model | Purpose |
|---|---|
| `Payment` | The single payment ledger every Business Unit's sales write to — M-Pesa/Cash/Card, with a soft (non-FK) `referenceType`/`referenceId` pointer back to whichever order generated the charge. |
| `Expense` | Manually recorded operating expenses (supplies/utilities/payroll/maintenance/other). |
| `Supplier`, `PurchaseOrder` | Vendor directory and purchase orders (Requested → Ordered → Received → Paid). |
| `InventoryItem`, `InventoryBatch`, `InventoryMovement` | Stock catalog, optional batch tracking, and the movement ledger (Received/Consumed/Adjusted/Wastage) every stock action writes to. |
| `StockCount`, `StockCountLine` | Physical stock-count sessions and their line items. |
| `InventoryTransfer` | Cross-branch/cross-unit stock transfer with a request → issue → receive lifecycle. |
| `Equipment` | Generic tracked equipment (distinct from Gym's own `GymEquipment`). |

### Notifications, Events & Content

| Model | Purpose |
|---|---|
| `EventLog` | The transactional-outbox table — every domain event a service publishes inside its own DB transaction, later drained onto the Redis Stream by the dispatcher. See `docs/PROJECT_DOCUMENTATION.md` §2.4. |
| `Notification` | A staff- or guest-facing notification (Automation rules and system events write here). |
| `AutomationRule` | A no-code trigger-event → notification rule an Owner configures. |
| `MediaAsset` | An uploaded (Cloudinary-hosted) image, polymorphically linkable to whatever it illustrates. |
| `HeroContent`, `PolicyEntry`, `FaqEntry`, `FooterContent` | The guest-site CMS content an Owner edits from `/dashboard`'s CMS pages. |
| `MaintenanceTask` | Reported → Assigned → In progress → Completed board, optionally tied to a room, with optional recurring/preventive scheduling. |
| `LostFoundItem` | Found → Claimed → Disposed board. |
| `SecurityLog` | Visitor/incident/patrol log entries. |

---

## 2. Tenant/branch scoping pattern

Every tenant-owned model above carries a `tenantId` column, and the large majority additionally carry a `propertyId` (branch) column — confirmed directly in the field lists read for this document (`Reservation`, `GuestServiceRequest`, `Payment`, `SecurityLog`, `GymMember`, `Vehicle`, `Driver`, and effectively every Business-Unit operational/catalog model all declare both). The exceptions are genuinely structural, not oversights: pure join/junction tables that scope through their parent (e.g. `KitchenOrderItemOption`, `BarDrinkModifierGroup`), and a handful of platform-identity tables that are deliberately tenant-wide by design (`Tenant` itself has no `tenantId`; `SuperAdminUser` has neither `tenantId` nor `propertyId`, since it sits above every tenant).

The `tenantId` column is not just a convention — it is what every Postgres row-level-security policy in this database compares against `current_setting('app.current_tenant_id')`, making tenant isolation a database-enforced guarantee rather than an application habit. `propertyId`, by contrast, is enforced at the **application layer** (`attachPropertyContext` / `getUserBranchScope`), not by RLS. Both mechanisms, their exact enforcement code, and the one real cross-branch bug found and fixed this session are explained in full in [`docs/PROJECT_DOCUMENTATION.md` §2.1–2.2](../PROJECT_DOCUMENTATION.md#21-tenant-isolation-row-level-security) — this document does not re-derive that reasoning, only confirms the pattern applies uniformly across the 137-model schema documented above.

---

## 3. PII and sensitive data inventory

An honest, code-derived inventory of where personally identifiable or otherwise sensitive information actually lives in this schema — not a generic compliance boilerplate table.

| Model | Sensitive field(s) | Nature |
|---|---|---|
| `Guest` | `name`, `phone`, `email`, `passwordHash`, `passwordResetToken` | Guest identity + portal login credential. `passwordHash`/`passwordResetToken` are explicitly stripped before any guest-embedded record leaves the server (`toSafeGuest`, used in `reservationRoutes.ts` and elsewhere). |
| `Reservation` | `idType`, `idNumber` | Guest's government ID type + number, captured only via optional self-service pre-arrival registration or front desk — deliberately just a type + number, no ID photo/document scan is ever stored. |
| `User` | `email`, `passwordHash` | Staff/Owner/GM login credential. |
| `Staff` | `fullName`, `phone`, `email`, `employeeNumber` | Staff contact and identity details (deliberately separate from `User.email`, the login identifier). |
| `SuperAdminUser` | `email`, `passwordHash` | Platform-operator login credential, outside the tenant/RLS boundary entirely. |
| `Payment` | `phoneNumber`, `checkoutRequestId`, `merchantRequestId`, `mpesaReceiptNumber` | M-Pesa transaction identifiers and the payer's phone number — genuinely sensitive financial/transaction data, though the M-Pesa PIN itself never touches this backend (entered by the guest directly on their phone via Safaricom's own STK push UI). |
| `Property` | `phone`, `email` | Branch contact details (business, not personal, but still real-world-identifying). |
| `Supplier` | `phone`, `email` | Vendor contact details. |
| `Driver` | `phone`, `licenseNumber` | Driver contact and license identifier. |
| `RestaurantTableReservation`, and several Business-Unit booking/order models (`GymMember`, `PoolBooking`, `TransferBooking`, etc.) | `guestName`/`phone`/`email` fields for walk-in or phone-taken bookings not yet linked to a `Guest` row | Duplicated contact capture for a not-yet-identified customer — these are consolidated into the shared `Guest` record via `findOrCreateGuest` where a phone number is given, but the raw fields themselves still briefly hold PII before/independent of that link. |

**What is deliberately *not* stored:** no ID document photo/scan (Reservation captures only a type + number), no M-Pesa PIN (Safaricom's own STK push flow never surfaces it to this backend), no card numbers anywhere in the schema (M-Pesa and cash are the only payment methods with real processing; `PaymentMethod.CARD` exists as an enum value but no card-detail-capturing field exists alongside it, consistent with there being no PesaPal or other card processor integration — see `docs/technical/VENDOR_REGISTER.md`), and no KRA PIN / national tax identifier field anywhere in the schema (consistent with KRA eTIMS being unimplemented — `docs/PROJECT_DOCUMENTATION.md` §3).

---

## 4. Data retention

**No automated data retention, deletion, or archival policy exists in code as of this session.** This was checked directly rather than assumed: a repository-wide search for retention/deletion/archival logic (cron jobs, scheduled cleanup tasks, a `node-cron`/`node-schedule` dependency, any `deletedAt`/`archivedAt`/soft-delete timestamp column, any function named around "purge" or "retention") returned no matches anywhere in `backend/src`.

What *does* exist, and should not be confused with a retention policy:

- **Hard deletes for configuration/catalog data.** Many `DELETE` routes exist across the API (room types, drinks, menu items, treatment rooms, facilities, and so on — see `docs/technical/API_REFERENCE.md`), and these do perform real, permanent row deletion. This is a deliberate design choice for data the codebase itself categorizes as *configuration*, not operational history — the same reasoning documented for the branch-deletion fix in `docs/PROJECT_DOCUMENTATION.md` §6 ("installation rows are config data, the same category as room types, not protected operational history").
- **Status-based lifecycle, not deletion, for operational and business-critical records.** A `Reservation`, `Payment`, `GymMember`, `Vehicle`, `Staff` employment record, and so on are never hard-deleted through the normal application flow — they move through a status enum (`CANCELLED`, `REFUNDED`, `TERMINATED`, `OUT_OF_SERVICE`, etc.) and remain queryable forever. `Property` (branch) deletion is explicitly blocked at the service layer if the branch has any real reservation, order, or other activity (`docs/USER_GUIDE.md` §3.2), which is protective against accidental data loss but is not itself a retention *policy* — there is no code path that later deletes or archives that same data after any time period.
- **Guest portal password clearing on checkout** (`checkoutPasswordExpirySubscriber.ts`) revokes portal *login access* the moment a stay checks out by clearing `Guest.passwordHash` — this is an access-control measure, not a data-retention one: the `Guest` row, their reservation history, and every order/payment tied to them remain in the database indefinitely.

This is explicitly a business/legal decision that has not yet been made and then implemented in code — not something this document should invent a number or a rule for. Whoever owns legal/compliance for the business needs to decide (and then have implemented) how long guest PII, staff records, and payment/transaction data should be retained, and whether any of it needs scheduled deletion or anonymization. **The codebase makes no explicit reference anywhere to a specific data protection framework** (no mention of Kenya's Data Protection Act, GDPR, or any other named regime was found in code, comments, or the documentation this session read) — this should be confirmed by whoever owns legal/compliance for the business, not assumed or guessed at here.

---

## 5. Backups

The only backup mechanism confirmed to exist for this system's data is the manual `pg_dump` procedure documented in [`docs/Server_Documentation.md` Appendix A](../Server_Documentation.md#appendix-a-command--environment-reference) — there is no automated/scheduled backup job found anywhere in this repository's own code (no cron entry, no CI/CD step, no `pg_dump` invocation outside that one documented manual command). The working command, run as needed (documented as having been run once before the architecture migration and again immediately before the production switchover):

```bash
sudo -u postgres pg_dump -d hospitality_core -F c > ~/backups/hospitality_core_$(date +%Y%m%d_%H%M%S).dump
```

It uses the Postgres superuser (via `sudo`) to read every tenant's data across row-level security, since the ordinary `app_user` application role is itself subject to RLS and cannot take a full cross-tenant dump; the file is written with plain shell redirection so it lands under the calling user's own file permissions. Disaster-recovery planning, restore procedures, and backup cadence/retention are covered in the server's own operational documentation, not repeated here — see `docs/technical/RUNBOOKS.md` and `docs/technical/INFRASTRUCTURE.md` for that planning; this section exists only to point at where backups currently come from.

---

## 6. Data export

The Owner/GM-facing **Reports** page (`/dashboard/reports`, documented in `docs/USER_GUIDE.md` §3.10) offers two genuinely different export mechanisms, confirmed directly from both the frontend route and the backend API:

- **Reservations, Payments, and Guests as CSV** are **generated entirely client-side in the browser** (`web/src/routes/dashboard.reports.tsx`'s `downloadCsv` helper) from data the page has already fetched via the ordinary `GET /reservations`, `GET /payments`, and `GET /guests` endpoints (`docs/technical/API_REFERENCE.md` §2) — there is no dedicated backend `/export` route for any of these three. The browser builds the CSV text and triggers a `Blob`-based download directly; the backend never sees an "export" request as such for these three reports.
- **Revenue by Department as XLSX** is genuinely **server-generated**: `GET /accounting/revenue-by-department/export` builds a real `.xlsx` workbook (`accounting/reportExportService.ts`'s `generateRevenueByDepartmentWorkbook`) and streams it back with `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` and a `Content-Disposition: attachment` header — this is the one export in the product that is a genuine backend-generated file rather than a client-side reformatting of already-fetched JSON.

No other bulk/scheduled data-export mechanism (a nightly export job, a data-warehouse sync, a public data API) exists in this codebase as of this session.
