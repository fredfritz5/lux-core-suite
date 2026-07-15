import roomSuite from "@/assets/room-suite.jpg";
import roomDeluxe from "@/assets/room-deluxe.jpg";
import roomVilla from "@/assets/room-villa.jpg";

export type RoomStatus = "occupied" | "vacant-ready" | "vacant-dirty" | "ooo";
export type ReservationStatus =
  | "confirmed"
  | "in-house"
  | "arrived"
  | "departed"
  | "cancelled"
  | "no-show";

export interface RoomType {
  id: string;
  name: string;
  subtitle: string;
  price: number;
  size: string;
  beds: string;
  capacity: number;
  image: string;
  amenities: string[];
  description: string;
}

export const roomTypes: RoomType[] = [
  {
    id: "executive-suite",
    name: "Executive Suite",
    subtitle: "Skyline view · 62 m²",
    price: 620,
    size: "62 m²",
    beds: "King",
    capacity: 2,
    image: roomSuite,
    amenities: ["Skyline view", "Lounge", "Nespresso", "Marble bath", "Butler"],
    description:
      "A corner suite framed by floor-to-ceiling windows over the skyline. Handcrafted walnut, a marble bath, and turndown service at dusk.",
  },
  {
    id: "deluxe-king",
    name: "Deluxe King",
    subtitle: "Interior · 42 m²",
    price: 380,
    size: "42 m²",
    beds: "King",
    capacity: 2,
    image: roomDeluxe,
    amenities: ["King bed", "Marble bath", "Rain shower", "Espresso"],
    description:
      "Warm walnut millwork, brushed brass fixtures, and a marble bath with a rain shower. Our signature everyday luxury room.",
  },
  {
    id: "garden-villa",
    name: "Garden Villa",
    subtitle: "Private pool · 128 m²",
    price: 1240,
    size: "128 m²",
    beds: "King + daybed",
    capacity: 3,
    image: roomVilla,
    amenities: [
      "Private plunge pool",
      "Garden terrace",
      "Butler",
      "Outdoor shower",
    ],
    description:
      "A standalone villa surrounded by tropical greenery with a private plunge pool and dedicated butler service.",
  },
];

export interface Reservation {
  id: string;
  code: string;
  guest: string;
  initials: string;
  roomType: string;
  room: string;
  status: ReservationStatus;
  nights: number;
  arrival: string;
  departure: string;
  total: number;
  source: "Direct" | "Booking.com" | "Expedia" | "Airbnb" | "Corporate";
  vip?: boolean;
  eta?: string;
}

export const reservations: Reservation[] = [
  { id: "r1", code: "LUM-48210", guest: "Marcus Sterling", initials: "MS", roomType: "Executive Suite", room: "402", status: "confirmed", nights: 3, arrival: "Today", departure: "Fri", total: 1860, source: "Direct", vip: true, eta: "14:00" },
  { id: "r2", code: "LUM-48211", guest: "Elena Halloway", initials: "EH", roomType: "Deluxe King", room: "210", status: "arrived", nights: 2, arrival: "Today", departure: "Thu", total: 760, source: "Booking.com", eta: "13:20" },
  { id: "r3", code: "LUM-48212", guest: "Kenji Watanabe", initials: "KW", roomType: "Garden Villa", room: "V-04", status: "confirmed", nights: 5, arrival: "Today", departure: "Sun", total: 6200, source: "Direct", vip: true, eta: "16:15" },
  { id: "r4", code: "LUM-48213", guest: "Amira Nasir", initials: "AN", roomType: "Deluxe King", room: "308", status: "in-house", nights: 4, arrival: "Mon", departure: "Fri", total: 1520, source: "Expedia" },
  { id: "r5", code: "LUM-48214", guest: "Julien Moreau", initials: "JM", roomType: "Executive Suite", room: "512", status: "in-house", nights: 2, arrival: "Yesterday", departure: "Tomorrow", total: 1240, source: "Direct" },
  { id: "r6", code: "LUM-48215", guest: "Priya Nair", initials: "PN", roomType: "Deluxe King", room: "215", status: "departed", nights: 3, arrival: "Sat", departure: "Today", total: 1140, source: "Airbnb" },
  { id: "r7", code: "LUM-48216", guest: "Oliver Bennett", initials: "OB", roomType: "Executive Suite", room: "601", status: "confirmed", nights: 1, arrival: "Tomorrow", departure: "Fri", total: 620, source: "Corporate" },
  { id: "r8", code: "LUM-48217", guest: "Sofia Andrade", initials: "SA", roomType: "Garden Villa", room: "V-01", status: "confirmed", nights: 7, arrival: "Sat", departure: "Next Sat", total: 8680, source: "Direct", vip: true },
];

export interface RoomInventory {
  number: string;
  floor: number;
  type: string;
  status: RoomStatus;
  guest?: string;
}

export const roomInventory: RoomInventory[] = Array.from({ length: 32 }).map((_, i) => {
  const floor = 4;
  const number = `${floor}${String(i + 1).padStart(2, "0")}`;
  const statuses: RoomStatus[] = ["occupied", "occupied", "occupied", "vacant-ready", "vacant-ready", "vacant-dirty", "ooo"];
  const status = statuses[i % statuses.length];
  const type = i % 4 === 0 ? "Suite" : i % 3 === 0 ? "Deluxe" : "King";
  return { number, floor, type, status };
});

export const kpis = {
  occupancy: { value: 92.4, delta: 2.4, unit: "%" },
  adr: { value: 482, delta: 12.5, unit: "$" },
  revpar: { value: 445.36, delta: 4.8, unit: "$" },
  revenueToday: { value: 124800, delta: 8.2, unit: "$" },
};

export const revenueByDay = [
  { day: "Mon", revenue: 84200, rooms: 148 },
  { day: "Tue", revenue: 92400, rooms: 156 },
  { day: "Wed", revenue: 88100, rooms: 152 },
  { day: "Thu", revenue: 104200, rooms: 172 },
  { day: "Fri", revenue: 118600, rooms: 188 },
  { day: "Sat", revenue: 132400, rooms: 196 },
  { day: "Sun", revenue: 124800, rooms: 192 },
];

export const bookingSources = [
  { name: "Direct", value: 42, color: "var(--emerald)" },
  { name: "Booking.com", value: 24, color: "var(--gold)" },
  { name: "Expedia", value: 18, color: "oklch(0.55 0.15 250)" },
  { name: "Airbnb", value: 10, color: "oklch(0.62 0.22 25)" },
  { name: "Corporate", value: 6, color: "oklch(0.55 0.02 260)" },
];

export const housekeepingTasks = [
  { id: "h1", room: "402", type: "Full Service", assignee: "Maria G.", status: "in-progress", priority: "high", elapsed: "18m" },
  { id: "h2", room: "215", type: "Checkout Clean", assignee: "Amelia R.", status: "pending", priority: "high", elapsed: "—" },
  { id: "h3", room: "308", type: "Turndown", assignee: "Sofia L.", status: "queued", priority: "normal", elapsed: "—" },
  { id: "h4", room: "512", type: "Extra Linens", assignee: "David K.", status: "in-progress", priority: "normal", elapsed: "6m" },
  { id: "h5", room: "601", type: "Deep Clean", assignee: "—", status: "pending", priority: "high", elapsed: "—" },
  { id: "h6", room: "210", type: "Turndown", assignee: "Maria G.", status: "done", priority: "normal", elapsed: "22m" },
];

/* ---- Owner portfolio ---- */
export const properties = [
  { id: "p1", name: "Lumière Grand Paris", city: "Paris, FR", rooms: 148, occupancy: 92.4, revenue: 124800, delta: 6.8 },
  { id: "p2", name: "Lumière Bosphorus", city: "Istanbul, TR", rooms: 96, occupancy: 87.1, revenue: 68400, delta: 4.2 },
  { id: "p3", name: "Lumière Ubud Villas", city: "Bali, ID", rooms: 42, occupancy: 96.2, revenue: 84200, delta: 12.1 },
  { id: "p4", name: "Lumière Marina", city: "Dubai, AE", rooms: 214, occupancy: 78.4, revenue: 186400, delta: -1.4 },
  { id: "p5", name: "Lumière Sur-Mer", city: "Nice, FR", rooms: 68, occupancy: 84.6, revenue: 52100, delta: 3.9 },
];

/* ---- Super admin tenants ---- */
export const tenants = [
  { id: "t1", name: "Aurelia Hotel Group", plan: "Enterprise", properties: 24, mrr: 48200, status: "active", health: 98 },
  { id: "t2", name: "Meridian Resorts", plan: "Enterprise", properties: 18, mrr: 36400, status: "active", health: 96 },
  { id: "t3", name: "Casa Blanca Boutique", plan: "Growth", properties: 6, mrr: 4800, status: "active", health: 92 },
  { id: "t4", name: "Nordic Fjord Lodges", plan: "Growth", properties: 9, mrr: 7200, status: "trial", health: 88 },
  { id: "t5", name: "Serengeti Camps", plan: "Starter", properties: 3, mrr: 1200, status: "past-due", health: 62 },
  { id: "t6", name: "Kyoto Ryokan Collective", plan: "Growth", properties: 12, mrr: 9600, status: "active", health: 94 },
];

export const platformStats = {
  activeTenants: 214,
  properties: 1842,
  mrr: 486400,
  uptime: 99.98,
};

export function currency(n: number, opts: { compact?: boolean } = {}) {
  if (opts.compact && n >= 1000) {
    return "$" + (n / 1000).toFixed(1) + "k";
  }
  return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
