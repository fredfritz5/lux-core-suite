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
  lastCleanedAt: string | null;
  lastInspectedAt: string | null;
  linenChanged: boolean;
  towelsReplaced: boolean;
  maintenanceNeeded: boolean;
  outOfOrderReason: string | null;
  createdAt: string;
  roomType?: RoomType;
  property?: Property;
  assignedTo?: { id: string; email: string } | null;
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
  property?: Property;
  payments?: Payment[];
}

export interface ReservationFolio {
  reservationId: string;
  charges: {
    room: { label: string; amount: number };
    kitchen: { id: string; label: string; amount: number }[];
    laundry: { id: string; label: string; amount: number }[];
    facilities: { id: string; label: string; amount: number }[];
  };
  totalCharges: number;
  totalPaid: number;
  outstanding: number;
  unpricedLaundryCount: number;
}

export type PaymentMethod = "MPESA" | "CASH" | "CARD";
export type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED";

export interface Payment {
  id: string;
  tenantId: string;
  reservationId: string;
  amount: string;
  method: PaymentMethod;
  status: PaymentStatus;
  phoneNumber: string | null;
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  mpesaReceiptNumber: string | null;
  failureReason: string | null;
  createdAt: string;
  reservation?: Reservation;
}

export type EmploymentStatus = "ACTIVE" | "ON_LEAVE" | "TERMINATED";

export interface StaffUser {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
  fullName: string | null;
  employeeNumber: string | null;
  jobTitle: string | null;
  phone: string | null;
  hireDate: string | null;
  employmentStatus: EmploymentStatus | null;
  managerId: string | null;
  primaryPropertyId: string | null;
  primaryBusinessUnitId: string | null;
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

export type MenuItemCategory = "FOOD" | "BEVERAGE" | "OTHER";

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
  name: string;
  price: string;
  category: MenuItemCategory;
  available: boolean;
  createdAt: string;
  optionGroups?: MenuItemOptionGroup[];
}

export type KitchenOrderStatus = "PENDING" | "PREPARING" | "READY" | "DELIVERED" | "CANCELLED";

export interface KitchenOrderItemOption {
  id: string;
  name: string;
  priceDelta: string;
}

export interface KitchenOrderItem {
  id: string;
  kitchenOrderId: string;
  menuItemId: string;
  quantity: number;
  unitPrice: string;
  menuItem?: MenuItem;
  options?: KitchenOrderItemOption[];
}

export interface KitchenOrder {
  id: string;
  tenantId: string;
  propertyId: string;
  roomId: string | null;
  guestName: string;
  status: KitchenOrderStatus;
  notes: string | null;
  assignedToUserId: string | null;
  createdAt: string;
  room?: Room;
  items?: KitchenOrderItem[];
  assignedToUser?: { id: string; email: string } | null;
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
  createdAt: string;
}

export type PurchaseOrderStatus = "REQUESTED" | "ORDERED" | "RECEIVED" | "PAID";

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  supplierId: string;
  description: string;
  amount: string;
  status: PurchaseOrderStatus;
  createdAt: string;
  supplier?: Supplier;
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
  assignedToUserId: string | null;
  createdAt: string;
  room?: Room;
  guest?: Guest;
  assignedToUser?: { id: string; email: string } | null;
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
  reportedByUserId: string | null;
  assignedToUserId: string | null;
  createdAt: string;
  room?: Room | null;
  reportedBy?: { id: string; email: string } | null;
  assignedTo?: { id: string; email: string } | null;
}

export type GuestRequestSource = "HOUSEKEEPING" | "CONCIERGE" | "KITCHEN" | "LAUNDRY";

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
export type InventoryMovementType = "RECEIVED" | "CONSUMED" | "ADJUSTED" | "WASTAGE";
export type InventoryDepartment = "HOUSEKEEPING" | "KITCHEN" | "LAUNDRY" | "FRONT_DESK" | "OTHER";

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
  createdAt: string;
  recordedBy?: { id: string; email: string } | null;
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
  userId: string;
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
  user?: { id: string; email: string; role: UserRole };
}

export type LeaveType = "ANNUAL" | "SICK" | "UNPAID" | "OTHER";
export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface LeaveRequest {
  id: string;
  tenantId: string;
  propertyId: string;
  userId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: LeaveStatus;
  approvedByUserId: string | null;
  decidedAt: string | null;
  createdAt: string;
  user?: { id: string; email: string; fullName: string | null };
  approvedBy?: { id: string; email: string; fullName: string | null } | null;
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

export type MediaCategory = "ROOM" | "FACILITY" | "GALLERY" | "PROFILE" | "HERO" | "OTHER" | "RESTAURANT_MENU_ITEM" | "SPA_TREATMENT" | "SPA_THERAPIST" | "GYM_TRAINER" | "COFFEE_MENU_ITEM" | "BAR_DRINK" | "POOL_AREA" | "POOL_INSTRUCTOR" | "VEHICLE" | "DRIVER";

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
