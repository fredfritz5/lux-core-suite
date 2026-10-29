export type UserRole =
  | "OWNER"
  | "GM"
  | "FRONT_DESK"
  | "HOUSEKEEPING"
  | "KITCHEN"
  | "LAUNDRY"
  | "SECURITY"
  | "ACCOUNTING"
  | "AI_SERVICE";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  tenantId?: string;
}

// The guest portal's own identity — deliberately not AuthUser: a guest has
// no role and no tenantId of their own to expose (the session cookie is
// already scoped to one tenant server-side), just enough to greet them and
// show what's already on file.
export interface GuestAuthUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  // True until the guest changes the temporary password emailed to them
  // at activation — the portal nudges a "change your password" banner
  // while this is true.
  passwordIsTemporary: boolean;
}

export interface TenantSettings {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  enabledFacilityTypes: FacilityType[];
}

export type PropertyStatus = "ACTIVE" | "INACTIVE";

export interface Property {
  id: string;
  tenantId: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  status: PropertyStatus;
  createdAt: string;
}

export type RoomCategory =
  | "STANDARD"
  | "SUPERIOR"
  | "DELUXE"
  | "EXECUTIVE"
  | "SUITE"
  | "FAMILY"
  | "ACCESSIBLE"
  | "SPECIALTY"
  | "LONG_STAY";

export type BedType = "SINGLE" | "DOUBLE" | "QUEEN" | "KING" | "TWIN" | "SOFA_BED" | "BUNK_BED";

export type RoomAmenity =
  // Comfort
  | "AIR_CONDITIONING"
  | "HEATING"
  | "CEILING_FAN"
  | "BLACKOUT_CURTAINS"
  | "SOUNDPROOF_ROOM"
  | "PRIVATE_BALCONY"
  | "TERRACE"
  | "SEATING_AREA"
  | "WORK_DESK"
  | "WARDROBE"
  | "IRON"
  | "IRONING_BOARD"
  | "SAFE"
  | "ALARM_CLOCK"
  // Bedroom
  | "PREMIUM_MATTRESS"
  | "LUXURY_LINEN"
  | "EXTRA_PILLOWS"
  | "BABY_COT_AVAILABLE"
  | "MOSQUITO_NET"
  // Bathroom
  | "PRIVATE_BATHROOM"
  | "BATHTUB"
  | "SHOWER"
  | "JACUZZI"
  | "BIDET"
  | "HAIR_DRYER"
  | "BATHROBES"
  | "SLIPPERS"
  | "TOWELS"
  | "COMPLIMENTARY_TOILETRIES"
  | "VANITY_MIRROR"
  // Entertainment
  | "SMART_TV"
  | "CABLE_TV"
  | "NETFLIX_READY"
  | "STREAMING_SERVICES"
  | "BLUETOOTH_SPEAKER"
  // Internet
  | "FREE_WIFI"
  | "ETHERNET_CONNECTION"
  // Kitchen
  | "MINI_FRIDGE"
  | "MICROWAVE"
  | "COFFEE_MACHINE"
  | "ELECTRIC_KETTLE"
  | "DINING_TABLE"
  | "KITCHENETTE"
  | "MINI_BAR"
  // Food & beverage
  | "COMPLIMENTARY_WATER"
  | "COMPLIMENTARY_TEA"
  | "COMPLIMENTARY_COFFEE"
  | "WELCOME_DRINK"
  | "FRUIT_BASKET"
  // Views
  | "OCEAN_VIEW"
  | "POOL_VIEW"
  | "GARDEN_VIEW"
  | "CITY_VIEW"
  | "MOUNTAIN_VIEW"
  | "LAKE_VIEW"
  | "COURTYARD_VIEW"
  // Accessibility
  | "WHEELCHAIR_ACCESSIBLE"
  | "ELEVATOR_ACCESS"
  | "GRAB_RAILS"
  | "WIDE_DOORWAY"
  // Business
  | "OFFICE_CHAIR"
  | "CHARGING_STATION"
  | "USB_CHARGING_PORTS"
  // Security
  | "SMOKE_DETECTOR"
  | "CARBON_MONOXIDE_DETECTOR"
  | "ELECTRONIC_DOOR_LOCK"
  | "CCTV_CORRIDOR";

// Prisma serializes Decimal fields as strings over JSON — never trust these
// to already be numbers; run them through Number(...) before doing math.
export interface RoomType {
  id: string;
  tenantId: string;
  propertyId: string;
  category: RoomCategory;
  name: string;
  description: string | null;
  basePrice: string;
  weekendPrice: string | null;
  holidayPrice: string | null;
  extraAdultCharge: string | null;
  extraChildCharge: string | null;
  maxAdults: number | null;
  maxChildren: number | null;
  maxOccupancy: number | null;
  numberOfBeds: number | null;
  bedConfiguration: BedType[];
  sizeSqm: string | null;
  sizeSqft: string | null;
  amenities: RoomAmenity[];
  includesLaundry: boolean;
  smokingAllowed: boolean;
  petsAllowed: boolean;
  partiesAllowed: boolean;
  extraBedAllowed: boolean;
  childrenAllowed: boolean;
  visibility: boolean;
  minStay: number | null;
  maxStay: number | null;
  instantBooking: boolean;
  advanceBookingWindowDays: number | null;
  cancellationPolicy: string | null;
  refundPolicy: string | null;
  videoTourUrl: string | null;
  tour360Url: string | null;
  createdAt: string;
}

export type RoomStatus =
  | "DIRTY"
  | "CLEANING"
  | "INSPECTION"
  | "READY"
  | "OCCUPIED"
  | "OUT_OF_SERVICE"
  | "OUT_OF_ORDER";

export type AccommodationOperatingModel =
  | "HOTEL_LODGE"
  | "SHORT_STAY_RENTAL"
  | "SERVICED_APARTMENT"
  | "EXTENDED_STAY"
  | "RESIDENTIAL_RENTAL";

export type AccommodationUnitKind =
  | "ROOM"
  | "SUITE"
  | "STUDIO"
  | "APARTMENT"
  | "HOUSE"
  | "VILLA"
  | "CABIN"
  | "TENT"
  | "DORM_ROOM"
  | "BED";

// ---------------------------------------------------------------------------
// P2 Accommodation Setup (UI-1) — response shapes of the existing routes in
// backend/src/modules/accommodation/accommodationSetupRoutes.ts. Mirrors the
// server exactly; nothing here is computed client-side.

// Where a property's active models come from (accommodationModelService.ts
// resolution rule): its own rows, the organization default, or — with no
// configuration at all — Hotel / Lodge.
export type AccommodationModelSource = "PROPERTY" | "TENANT_DEFAULT" | "LEGACY_DEFAULT";

export interface AccommodationModelRow {
  model: AccommodationOperatingModel;
  status: "ACTIVE" | "DISABLED";
  settings: Record<string, unknown>;
}

export interface AccommodationEffectiveModels {
  propertyId: string | null;
  source: AccommodationModelSource;
  active: AccommodationOperatingModel[];
  rows: AccommodationModelRow[];
}

export interface AccommodationModelCatalogEntry {
  model: AccommodationOperatingModel;
  label: string;
  description: string;
  agreement: "HOSPITALITY_STAY" | "RESIDENTIAL_TENANCY";
}

// GET /accommodation/models
export interface AccommodationModelConfiguration {
  propertyId: string | null;
  effective: AccommodationEffectiveModels;
  tenantDefaults: AccommodationModelRow[];
  propertyOverrides: AccommodationModelRow[];
  catalog: AccommodationModelCatalogEntry[];
  resolutionRule: string;
}

export type AccommodationModelScope = "PROPERTY" | "TENANT_DEFAULT";

// PUT /accommodation/models
export interface SetAccommodationModelsResult {
  scope: AccommodationModelScope;
  effective: AccommodationEffectiveModels;
}

export type SetupStepStatus = "DONE" | "DEFAULTED" | "TODO" | "OPTIONAL" | "BASE_PRICE_ONLY" | "NOT_AVAILABLE_YET";

export type SetupStepKey =
  | "operating_models"
  | "location_structure"
  | "units"
  | "offerings"
  | "rates"
  | "operational_services"
  | "staff"
  | "review";

export interface SetupStep {
  key: SetupStepKey;
  label: string;
  status: SetupStepStatus;
  note?: string;
}

// One property of GET /accommodation/setup-status (setupStatusService.ts).
export interface PropertySetupStatus {
  propertyId: string;
  propertyName: string;
  models: { source: AccommodationModelSource; active: AccommodationOperatingModel[] };
  roomTypes: number;
  buildings: { active: number; inactive: number };
  units: {
    total: number;
    sellable: number;
    byKind: Partial<Record<AccommodationUnitKind, number>>;
    inBuildings: number;
    compositeParents: number;
    components: number;
    withoutEligibleModel: number;
    eligibleByModel: Partial<Record<AccommodationOperatingModel, number>>;
  };
  staffAssigned: number;
  steps: SetupStep[];
  warnings: string[];
}

export interface SetupStatusResponse {
  properties: PropertySetupStatus[];
}

// A commitment listed in a 409 body (describeCommitments): kinds and dates
// only — never guest data.
export type OccupancyKind = "RESERVATION_STAY" | "HOLD" | "MAINTENANCE_BLOCK" | "OWNER_BLOCK" | "TENANCY";

export interface ConflictCommitment {
  kind: OccupancyKind | string;
  roomId: string;
  startDate: string;
  endDate: string | null;
}

export type BuildingStatus = "ACTIVE" | "INACTIVE";

export interface Building {
  id: string;
  tenantId: string;
  propertyId: string;
  name: string;
  code: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  postalCode: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  status: BuildingStatus;
  deactivatedAt: string | null;
  accessInstructions: string | null;
  hasAccessInstructions: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { rooms: number };
}

export interface Room {
  id: string;
  tenantId: string;
  propertyId: string;
  roomTypeId: string;
  label: string;
  name: string | null;
  floor: string | null;
  wing: string | null;
  status: RoomStatus;
  assignedToUserId: string | null;
  // Phase 2 (staff-linking pattern extension, 2026-08-31) — the current
  // field new assignments write to; assignedToUserId/assignedTo are
  // deprecated (see the backend schema's own comment).
  assignedToStaffId: string | null;
  lastCleanedAt: string | null;
  lastInspectedAt: string | null;
  linenChanged: boolean;
  towelsReplaced: boolean;
  maintenanceNeeded: boolean;
  outOfOrderReason: string | null;
  createdAt: string;
  // P2 Package 1 (A2) — additive unit attributes; every existing room reads
  // as a sellable ROOM with no building and no parent.
  buildingId?: string | null;
  unitKind?: AccommodationUnitKind;
  furnishing?: "FURNISHED" | "SEMI_FURNISHED" | "UNFURNISHED" | null;
  bedrooms?: number | null;
  bathrooms?: string | number | null;
  sizeSqm?: string | number | null;
  parentUnitId?: string | null;
  isSellable?: boolean;
  // Content only for callers holding accommodation.inventory.manage;
  // everyone else gets null plus hasAccessInstructions.
  accessInstructions?: string | null;
  hasAccessInstructions?: boolean;
  eligibleModels?: AccommodationOperatingModel[];
  roomType?: RoomType;
  property?: Property;
  building?: Building | null;
  assignedTo?: { id: string; email: string } | null;
  assignedToStaff?: { id: string; fullName: string } | null;
}

export interface Guest {
  id: string;
  tenantId: string;
  name: string;
  phone: string | null;
  email: string | null;
  createdAt: string;
  // Never a raw credential — see backend guestService.toSafeGuest, which
  // is what every endpoint including a Guest relation is required to
  // route through before it reaches the client.
  portalActivatedAt: string | null;
  portalActive: boolean;
  // GET /guests (the list): a real total count, not a capped array —
  // what actually lets "returning guest" mean something. GET /guests/:id
  // (one guest's detail view) instead populates the full array below.
  reservationCount?: number;
  reservations?: Reservation[];
}

export type ReservationStatus =
  | "CONFIRMED"
  | "CHECKING_IN"
  | "CHECKED_IN"
  | "CHECKED_OUT"
  | "CANCELLED"
  | "NO_SHOW";

export type ReservationSource = "DIRECT" | "WALK_IN" | "EXTERNAL_CHANNEL";

export type IdType = "NATIONAL_ID" | "PASSPORT" | "DRIVING_LICENSE" | "OTHER";

export interface Reservation {
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string;
  guestId: string;
  checkIn: string;
  checkOut: string;
  status: ReservationStatus;
  source: ReservationSource;
  createdAt: string;
  idType: IdType | null;
  idNumber: string | null;
  registrationCompletedAt: string | null;
  keyLabel: string | null;
  keyIssuedAt: string | null;
  keyReturnedAt: string | null;
  guest?: Guest;
  room?: Room;
  // Present on the reservation list: the accepted or agreed price lines, which override the room price when any exist.
  accommodationRateLines?: { amount: string | number }[];
  property?: Property;
  payments?: Payment[];
}

export interface ReservationFolio {
  reservationId: string;
  charges: {
    room: { label: string; amount: number };
    kitchen: { id: string; label: string; amount: number }[];
    bar: { id: string; label: string; amount: number }[];
    coffeeShop: { id: string; label: string; amount: number }[];
    transportation: { id: string; label: string; amount: number }[];
    laundry: { id: string; label: string; amount: number }[];
    spa: { id: string; label: string; amount: number }[];
    gymPersonalTraining: { id: string; label: string; amount: number }[];
    conferenceEvents: { id: string; label: string; amount: number }[];
    poolRecreation: { id: string; label: string; amount: number }[];
    facilities: { id: string; label: string; amount: number }[];
    other: { id: string; label: string; amount: number }[];
  };
  totalCharges: number;
  totalPaid: number;
  outstanding: number;
  unpricedLaundryCount: number;
}

export type PaymentMethod = "MPESA" | "CASH" | "CARD";
export type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";

export interface Payment {
  id: string;
  tenantId: string;
  propertyId: string;
  // Restaurant Business Unit Program, Phase 16 (Master POS rollup) —
  // which Business Unit this sale belongs to, e.g. "restaurant", "bar",
  // "coffee_shop", "accommodation".
  businessUnitId: string;
  reservationId: string | null;
  referenceType: string | null;
  referenceId: string | null;
  amount: string;
  subtotal: string | null;
  discountAmount: string;
  discountReason: string | null;
  taxAmount: string;
  serviceChargeAmount: string;
  method: PaymentMethod;
  status: PaymentStatus;
  phoneNumber: string | null;
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  mpesaReceiptNumber: string | null;
  failureReason: string | null;
  refundReason: string | null;
  refundedAt: string | null;
  createdAt: string;
  reservation?: Reservation | null;
  // Master POS rollup — a human-readable description of what was sold,
  // resolved server-side per Business Unit (a real per-order lookup for
  // Kitchen/Bar/Coffee Shop, a prettified label for every other unit, the
  // guest+room for a reservation charge). See paymentService.ts's
  // listPaymentsForMasterPos.
  description: string;
  // Set only for a CARD payment still awaiting the guest/payer to
  // actually complete it on Razzo Pay's hosted checkout page — see
  // CardCheckoutDialog, the shared UI every CARD-paying flow uses to
  // show this link and wait.
  checkoutUrl?: string | null;
}

export type EmploymentStatus = "ACTIVE" | "ON_LEAVE" | "TERMINATED";

// Phase D3.1 — Staff is the real workforce entity; user is optional
// (nullable) since most staff never get a system login at all. See
// backend schema.prisma's Staff model comment.
export interface Staff {
  id: string;
  fullName: string;
  employeeNumber: string | null;
  jobTitle: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  hireDate: string | null;
  employmentStatus: EmploymentStatus;
  managerId: string | null;
  primaryPropertyId: string | null;
  primaryBusinessUnitId: string | null;
  responsibilities: string[];
  user: { id: string; email: string; role: UserRole } | null;
}

export interface StaffActivityLogEntry {
  id: string;
  tenantId: string;
  propertyId: string;
  userId: string;
  action: string;
  refLabel: string | null;
  createdAt: string;
  user?: { id: string; email: string };
}

export interface DashboardReport {
  occupancy: number;
  adr: number;
  revpar: number;
  revenueToday: number;
  totalRooms: number;
  occupiedRooms: number;
  cancellationAnalysis: {
    totalReservations: number;
    cancelled: number;
    noShow: number;
    cancellationRate: number;
    noShowRate: number;
  };
  staffProductivity: {
    userId: string;
    email: string;
    role: UserRole;
    roomsCleaned: number;
    checkInsHandled: number;
  }[];
  revenueByDay: { day: string; revenue: number; rooms: number }[];
  bookingSources: { source: ReservationSource; count: number }[];
}

// --- Kitchen ---
// Phase D2 (Restaurant/Kitchen unification) — MenuItem now carries a real
// categoryId (MenuCategory) instead of the old FOOD/BEVERAGE/OTHER enum,
// and the richer fields RestaurantMenuItem used to have. This is the same
// underlying table src/lib/api/restaurantMenu.ts's RestaurantMenuItem
// client type also describes — kept as two separate TS interfaces (one
// per call site's needs) rather than merged into one, same as the
// backend keeps two thin route files over one shared service.

export interface MenuCategory {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  isGuestVisible: boolean;
  createdAt: string;
}

export interface MenuItemOption {
  id: string;
  groupId: string;
  name: string;
  priceDelta: string;
}

export interface MenuItemOptionGroup {
  id: string;
  menuItemId: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: MenuItemOption[];
}

export interface MenuItem {
  id: string;
  tenantId: string;
  propertyId: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  // EPIC 1 gap-closure — base-level fields; an item WITH variants still
  // lets each variant override these individually.
  sku: string | null;
  costPrice: string | null;
  prepTimeMinutes: number | null;
  dietaryTags: string[];
  isActive: boolean;
  available: boolean;
  isGuestVisible: boolean;
  displayOrder: number;
  createdAt: string;
  category?: { id: string; name: string };
  optionGroups?: MenuItemOptionGroup[];
  stationId?: string | null;
  station?: { id: string; name: string } | null;
}

export type KitchenOrderStatus = "PENDING" | "PREPARING" | "READY" | "DELIVERED" | "PAID" | "VOIDED" | "CANCELLED";

export interface KitchenOrderItemOption {
  id: string;
  name: string;
  priceDelta: string;
}

export interface KitchenOrderItemComboSelection {
  id: string;
  itemType: string;
  itemId: string;
  itemName: string;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
}

export interface KitchenOrderItem {
  id: string;
  kitchenOrderId: string;
  menuItemId: string | null;
  comboId: string | null;
  comboName: string | null;
  variantId: string | null;
  variantName: string | null;
  stationId: string | null;
  stationName: string | null;
  quantity: number;
  unitPrice: string;
  // EPIC 1 gap-closure — a voided LINE, distinct from voiding the whole
  // order (KitchenOrder.voidedAt below).
  voidedAt: string | null;
  voidedByStaffId: string | null;
  voidReason: string | null;
  menuItem?: MenuItem | null;
  options?: KitchenOrderItemOption[];
  comboSelections?: KitchenOrderItemComboSelection[];
}

export type KitchenOrderType = "DINE_IN" | "TAKEAWAY" | "ROOM_SERVICE" | "COUNTER";

export interface KitchenOrder {
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string | null;
  restaurantTableId: string | null;
  reservationId: string | null;
  guestName: string;
  // Restaurant Business Unit Program, Phase 12.
  guestId: string | null;
  tableReservationId: string | null;
  status: KitchenOrderStatus;
  orderType: KitchenOrderType;
  notes: string | null;
  discountAmount: string;
  discountReason: string | null;
  discountedByStaffId: string | null;
  voidReason: string | null;
  voidedByStaffId: string | null;
  // EPIC 1 gap-closure — a layered "parked" flag, not a status value; see
  // backend schema.prisma's own comment on KitchenOrder.isOnHold.
  isOnHold: boolean;
  holdReason: string | null;
  heldAt: string | null;
  mergedIntoOrderId: string | null;
  takenByStaffId: string | null;
  assignedToStaffId: string | null;
  createdAt: string;
  room?: Room;
  restaurantTable?: { id: string; name: string } | null;
  guest?: { id: string; name: string; phone: string | null } | null;
  tableReservation?: { id: string; startsAt: string; partySize: number } | null;
  items?: KitchenOrderItem[];
  takenByStaff?: { id: string; fullName: string } | null;
  assignedToStaff?: { id: string; fullName: string } | null;
}

// --- Laundry ---

export type LaundryStatus = "REQUESTED" | "IN_PROGRESS" | "READY" | "DELIVERED";

export interface LaundryRequest {
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string;
  itemsDescription: string;
  status: LaundryStatus;
  createdAt: string;
  room?: Room;
}

// --- Security ---

export type SecurityLogType = "VISITOR" | "INCIDENT" | "PATROL";

export interface SecurityLog {
  id: string;
  tenantId: string;
  propertyId: string;
  type: SecurityLogType;
  description: string;
  resolvedAt: string | null;
  createdAt: string;
}

// --- Suppliers ---

export type SupplierCategory = "FOOD" | "LINEN" | "MAINTENANCE" | "OTHER";

export interface Supplier {
  id: string;
  tenantId: string;
  name: string;
  phone: string | null;
  email: string | null;
  category: SupplierCategory;
  businessUnitId: string | null;
  createdAt: string;
}

// Phase D-inventory — which suppliers carry a given InventoryItem, at
// what price/SKU/lead time, and which is preferred. One row per
// (supplier, item) pair.
export interface SupplierItem {
  id: string;
  tenantId: string;
  supplierId: string;
  inventoryItemId: string;
  supplierSku: string | null;
  unitCost: string | null;
  leadTimeDays: number | null;
  isPreferred: boolean;
  lastPurchasedAt: string | null;
  lastPurchasePrice: string | null;
  createdAt: string;
  supplier?: { id: string; name: string };
  inventoryItem?: { id: string; name: string; unit: string };
}

export interface PurchaseOrderLine {
  id: string;
  tenantId: string;
  purchaseOrderId: string;
  inventoryItemId: string;
  quantityOrdered: string;
  quantityReceived: string;
  unitCost: string;
  inventoryItem?: { id: string; name: string; unit: string };
}

export type PurchaseOrderStatus = "REQUESTED" | "ORDERED" | "RECEIVED" | "PAID";

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  supplierId: string;
  description: string;
  amount: string;
  status: PurchaseOrderStatus;
  // Restaurant Business Unit Program, Phase 11 — both optional; when both
  // are set, marking this PO received auto-credits this quantity onto
  // the linked InventoryItem instead of a separate manual "Receive stock".
  inventoryItemId: string | null;
  quantity: string | null;
  businessUnitId: string | null;
  requestedByStaffId: string | null;
  expenseId: string | null;
  createdAt: string;
  supplier?: Supplier;
  inventoryItem?: { id: string; name: string; unit: string } | null;
  requestedBy?: { id: string; fullName: string } | null;
  lines?: PurchaseOrderLine[];
}

// --- Stock counts ---

export type StockCountStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export interface StockCountLine {
  id: string;
  stockCountId: string;
  itemId: string;
  expectedQuantity: string;
  actualQuantity: string | null;
  variance: string | null;
  varianceReason: string | null;
  item?: { id: string; name: string; unit: string };
}

export interface StockCount {
  id: string;
  tenantId: string;
  propertyId: string;
  businessUnitId: string | null;
  status: StockCountStatus;
  notes: string | null;
  countedByStaffId: string | null;
  startedAt: string;
  completedAt: string | null;
  countedBy?: { id: string; fullName: string } | null;
  lines?: StockCountLine[];
  _count?: { lines: number };
}

// --- Inventory transfers ---

export type InventoryTransferStatus = "REQUESTED" | "ACCEPTED" | "REJECTED" | "ISSUED" | "RECEIVED" | "CANCELLED";

export interface InventoryTransfer {
  id: string;
  tenantId: string;
  propertyId: string;
  fromBusinessUnitId: string;
  toBusinessUnitId: string;
  itemId: string;
  toItemId: string | null;
  quantity: string;
  status: InventoryTransferStatus;
  notes: string | null;
  requestedByStaffId: string | null;
  respondedByStaffId: string | null;
  createdAt: string;
  item?: { id: string; name: string; unit: string; businessUnitId: string | null };
  toItem?: { id: string; name: string; unit: string; businessUnitId: string | null } | null;
  requestedBy?: { id: string; fullName: string } | null;
  respondedBy?: { id: string; fullName: string } | null;
}

// --- Equipment ---

export type EquipmentStatus = "OPERATIONAL" | "UNDER_MAINTENANCE" | "OUT_OF_SERVICE" | "RETIRED";

export interface Equipment {
  id: string;
  tenantId: string;
  propertyId: string;
  businessUnitId: string | null;
  name: string;
  category: string | null;
  serialNumber: string | null;
  purchaseDate: string | null;
  purchaseCost: string | null;
  status: EquipmentStatus;
  notes: string | null;
  warrantyExpiresAt: string | null;
  maintenanceIntervalDays: number | null;
  nextMaintenanceDueAt: string | null;
  lastMaintenanceAt: string | null;
  createdAt: string;
}

// --- Accounting ---

export type ExpenseCategory = "SUPPLIES" | "UTILITIES" | "PAYROLL" | "MAINTENANCE" | "OTHER";

export interface Expense {
  id: string;
  tenantId: string;
  propertyId: string;
  category: ExpenseCategory;
  description: string;
  amount: string;
  businessUnitId: string | null;
  createdAt: string;
}

export interface AccountingSummary {
  totalRevenue: number;
  totalExpenses: number;
  netIncome: number;
}

export interface RevenueByDepartment {
  room: number;
  kitchen: number;
  laundry: number;
  facilities: number;
  bar: number;
  coffeeShop: number;
  spa: number;
  conferenceEvents: number;
  poolRecreation: number;
  transportation: number;
  gym: number;
  foodAndBeverage: number;
  total: number;
}

// --- Notifications ---

export type NotificationChannel = "IN_APP" | "SMS" | "EMAIL";
export type NotificationStatus = "PENDING" | "SENT" | "FAILED";

export interface Notification {
  id: string;
  tenantId: string;
  channel: NotificationChannel;
  type: string;
  title: string;
  body: string;
  recipient: string | null;
  status: NotificationStatus;
  readAt: string | null;
  createdAt: string;
}

// --- OTA Channels ---

export type ChannelPlatform = "BOOKING_COM" | "AIRBNB" | "OTHER";

export interface Channel {
  id: string;
  tenantId: string;
  roomId: string;
  platform: ChannelPlatform;
  importUrl: string;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  commissionRatePercent: string | null;
  createdAt: string;
  room?: Room;
}

export interface OtaChannelReportRow {
  channelId: string;
  platform: ChannelPlatform;
  roomLabel: string;
  commissionRatePercent: number | null;
  totalReservations: number;
  cancelled: number;
  noShow: number;
  cancellationRate: number;
  revenue: number;
  commission: number | null;
  netRevenue: number | null;
}

// --- Facilities ---

export type FacilityType =
  | "EVENT_SPACE"
  | "CONFERENCE_ROOM"
  | "POOL"
  | "GYM"
  | "SPA"
  | "RESTAURANT_TABLE"
  | "OTHER";

export type FacilityPricingMode = "HOURLY" | "FLAT";

export interface Facility {
  id: string;
  tenantId: string;
  propertyId: string;
  type: FacilityType;
  name: string;
  description: string | null;
  capacity: number | null;
  settings: Record<string, unknown> | null;
  pricingMode: FacilityPricingMode;
  basePrice: string;
  createdAt: string;
  property?: Property;
}

export type FacilityBookingStatus = "CONFIRMED" | "CANCELLED";

export interface FacilityBooking {
  id: string;
  tenantId: string;
  facilityId: string;
  guestId: string;
  startsAt: string;
  endsAt: string;
  status: FacilityBookingStatus;
  createdAt: string;
  facility?: Facility;
  guest?: Guest;
}

// --- Guest service requests (Housekeeping + Concierge) ---

export type GuestServiceCategory = "HOUSEKEEPING" | "CONCIERGE";
export type GuestServiceRequestStatus = "REQUESTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export interface GuestServiceRequest {
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string | null;
  reservationId: string | null;
  guestId: string;
  category: GuestServiceCategory;
  type: string;
  details: string | null;
  status: GuestServiceRequestStatus;
  assignedToStaffId: string | null;
  createdAt: string;
  room?: Room;
  guest?: Guest;
  assignedToStaff?: { id: string; fullName: string } | null;
}

// --- Maintenance ---

export type MaintenanceCategory =
  | "ELECTRICAL"
  | "PLUMBING"
  | "HVAC"
  | "APPLIANCE"
  | "FURNITURE"
  | "STRUCTURAL"
  | "PEST_CONTROL"
  | "OTHER";

export type MaintenancePriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export type MaintenanceStatus = "REPORTED" | "ASSIGNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export interface MaintenanceTask {
  blockedReason?: string | null;
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string | null;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  description: string;
  cost: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  isRecurring: boolean;
  recurAfterDays: number | null;
  nextDueAt: string | null;
  reportedByStaffId: string | null;
  assignedToStaffId: string | null;
  createdAt: string;
  room?: Room | null;
  reportedBy?: { id: string; fullName: string } | null;
  assignedTo?: { id: string; fullName: string } | null;
}

export type GuestRequestSource = "HOUSEKEEPING" | "CONCIERGE" | "KITCHEN" | "LAUNDRY" | "ENQUIRY";

export interface GuestRequestQueueItem {
  id: string;
  source: GuestRequestSource;
  summary: string;
  guestLabel: string;
  roomLabel: string | null;
  status: string;
  isOpen: boolean;
  createdAt: string;
}

export type LostFoundCategory = "ELECTRONICS" | "CLOTHING" | "JEWELRY" | "DOCUMENTS" | "BAGS" | "TOYS" | "OTHER";
export type LostFoundStatus = "FOUND" | "CLAIMED" | "DISPOSED";

export interface LostFoundItem {
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string | null;
  foundLocation: string | null;
  category: LostFoundCategory;
  status: LostFoundStatus;
  description: string;
  claimedByName: string | null;
  claimedByContact: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  reportedByUserId: string | null;
  resolvedByUserId: string | null;
  createdAt: string;
  room?: Room | null;
  reportedBy?: { id: string; email: string } | null;
  resolvedBy?: { id: string; email: string } | null;
}

export type InventoryCategory = "LINENS" | "TOILETRIES" | "CLEANING_SUPPLIES" | "FOOD_BEVERAGE" | "OFFICE_SUPPLIES" | "OTHER";
// Phase D-inventory — the full taxonomy (Phase 4 added most of these
// enum values; only RECEIVED/CONSUMED/ADJUSTED/WASTAGE were ever
// actually written by anything until this pass wired the rest).
export type InventoryMovementType =
  | "RECEIVED"
  | "CONSUMED"
  | "ADJUSTED"
  | "WASTAGE"
  | "PURCHASE_RETURN"
  | "SPOILAGE"
  | "EXPIRY"
  | "DAMAGE"
  | "BREAKAGE"
  | "COMPLIMENTARY_USE"
  | "TRANSFER_IN"
  | "TRANSFER_OUT"
  | "RETURN_TO_SUPPLIER"
  | "LOSS"
  | "THEFT"
  | "RECLASSIFICATION"
  | "STOCK_COUNT";

// The subset recordWastage's `type` accepts — one "Log wastage" action
// with a cause dropdown, rather than several near-identical actions.
export type WastageType = "WASTAGE" | "DAMAGE" | "BREAKAGE" | "SPOILAGE" | "COMPLIMENTARY_USE" | "LOSS" | "THEFT";

export type InventoryDepartment = "HOUSEKEEPING" | "KITCHEN" | "LAUNDRY" | "FRONT_DESK" | "BAR" | "COFFEE_SHOP" | "SPA" | "GYM" | "OTHER";

export interface InventoryItem {
  id: string;
  tenantId: string;
  propertyId: string;
  name: string;
  category: InventoryCategory;
  unit: string;
  currentQuantity: string;
  parLevel: string;
  reorderQuantity: string | null;
  supplierId: string | null;
  // EPIC 1 gap-closure — which Business Unit owns this stock item
  // ("restaurant"/"bar"/"coffee_shop"/etc.), null for pre-existing/
  // ungrouped stock (Housekeeping/Laundry/Front Desk).
  businessUnitId: string | null;
  // Phase D-inventory — current per-unit cost; the input real COGS/
  // wastage-cost reporting needs. Null until a receipt/PO line sets it.
  unitCost: string | null;
  trackBatches: boolean;
  createdAt: string;
  supplier?: Supplier | null;
}

export interface InventoryMovement {
  id: string;
  tenantId: string;
  itemId: string;
  type: InventoryMovementType;
  quantity: string;
  department: InventoryDepartment | null;
  note: string | null;
  recordedByUserId: string | null;
  // Phase D-inventory — the item's unitCost snapshotted at this exact
  // movement, so a later cost edit never rewrites this movement's own
  // cost figure.
  unitCostAtMovement: string | null;
  createdAt: string;
  recordedBy?: { id: string; email: string } | null;
  recordedByStaff?: { id: string; fullName: string } | null;
  item?: { id: string; name: string; unit: string };
}

// Phase 3 (shared workforce foundation) / Phase 8 (owner rollup,
// 2026-08-31) — this was backend-only until now; the type shape mirrors
// the WorkAssignment Prisma model directly.
export type WorkAssignmentStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type WorkAssignmentPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export interface WorkAssignment {
  id: string;
  tenantId: string;
  propertyId: string;
  businessUnitId: string | null;
  staffId: string;
  assignedEntityType: string;
  assignedEntityId: string;
  priority: WorkAssignmentPriority;
  status: WorkAssignmentStatus;
  dueAt: string | null;
  assignedByStaffId: string | null;
  notes: string | null;
  completedAt: string | null;
  createdAt: string;
  staff?: { id: string; fullName: string } | null;
  assignedBy?: { id: string; fullName: string } | null;
}

export type ShiftPeriod = "MORNING" | "AFTERNOON" | "NIGHT";
export type ShiftAttendanceStatus =
  | "SCHEDULED"
  | "PRESENT"
  | "ABSENT"
  | "LATE"
  | "ON_LEAVE"
  | "EARLY_DEPARTURE"
  | "OVERTIME";

export interface StaffShift {
  id: string;
  tenantId: string;
  propertyId: string;
  staffId: string;
  date: string;
  period: ShiftPeriod;
  status: ShiftAttendanceStatus;
  note: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  actualClockIn: string | null;
  actualClockOut: string | null;
  lateMinutes: number | null;
  overtimeMinutes: number | null;
  createdAt: string;
  staff?: { id: string; fullName: string; jobTitle: string | null; user: { id: string; email: string; role: UserRole } | null };
}

export type LeaveType = "ANNUAL" | "SICK" | "UNPAID" | "OTHER";
export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface LeaveRequest {
  id: string;
  tenantId: string;
  propertyId: string;
  staffId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: LeaveStatus;
  approvedByStaffId: string | null;
  decidedAt: string | null;
  createdAt: string;
  staff?: { id: string; fullName: string; jobTitle: string | null };
  approvedByStaff?: { id: string; fullName: string } | null;
}

export interface AutomationRule {
  id: string;
  tenantId: string;
  name: string;
  triggerEvent: string;
  notificationTitle: string;
  notificationBody: string;
  enabled: boolean;
  createdAt: string;
}

// --- Media ---

export type MediaCategory = "ROOM" | "FACILITY" | "GALLERY" | "PROFILE" | "HERO" | "OTHER" | "RESTAURANT_MENU_ITEM" | "SPA_TREATMENT" | "SPA_THERAPIST" | "GYM_TRAINER" | "COFFEE_MENU_ITEM" | "BAR_DRINK" | "POOL_AREA" | "POOL_INSTRUCTOR" | "VEHICLE" | "DRIVER" | "CONFERENCE_VENUE";

export interface MediaAsset {
  id: string;
  tenantId: string;
  category: MediaCategory;
  linkedToId: string | null;
  url: string;
  altText: string | null;
  createdAt: string;
}

export interface HeroContent {
  id: string;
  tenantId: string;
  headline: string | null;
  subheadline: string | null;
  videoUrl: string | null;
  updatedAt: string;
}

export interface PolicyEntry {
  id: string;
  tenantId: string;
  title: string;
  body: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface FaqEntry {
  id: string;
  tenantId: string;
  question: string;
  answer: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface FooterContent {
  id: string;
  tenantId: string;
  tagline: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  updatedAt: string;
}
