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
}

export interface TenantSettings {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  enabledFacilityTypes: FacilityType[];
}

export interface Property {
  id: string;
  tenantId: string;
  name: string;
  createdAt: string;
}

// Prisma serializes Decimal fields as strings over JSON — never trust these
// to already be numbers; run them through Number(...) before doing math.
export interface RoomType {
  id: string;
  tenantId: string;
  propertyId: string;
  name: string;
  basePrice: string;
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
  status: RoomStatus;
  assignedToUserId: string | null;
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

export interface StaffUser {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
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
  createdAt: string;
  room?: Room;
  items?: KitchenOrderItem[];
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
  createdAt: string;
  room?: Room;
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
  createdAt: string;
  room?: Room;
  guest?: Guest;
}

// --- Media ---

export type MediaCategory = "ROOM" | "FACILITY" | "GALLERY" | "PROFILE" | "HERO" | "OTHER";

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
