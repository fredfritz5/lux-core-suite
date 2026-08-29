import { listGuestServiceRequests } from "../guestServices/guestServiceRequestService.js";
import { listKitchenOrders } from "../kitchen/kitchenService.js";
import { listOrders as listLaundryOrders } from "../laundryServices/laundryOrderService.js";

export type GuestRequestSource = "HOUSEKEEPING" | "CONCIERGE" | "KITCHEN" | "LAUNDRY";

export interface GuestRequestQueueItem {
  id: string;
  source: GuestRequestSource;
  summary: string;
  guestLabel: string;
  roomLabel: string | null;
  status: string;
  isOpen: boolean;
  createdAt: Date;
}

const OPEN_KITCHEN_STATUSES = new Set(["PENDING", "PREPARING", "READY"]);
// EPIC 1 gap-closure — sourced from the real LaundryOrder production
// pipeline now (the old LaundryRequest module is retired); "open" means
// anywhere before the two pickup/dropoff terminal states.
const OPEN_LAUNDRY_STATUSES = new Set([
  "REQUESTED", "RECEIVED", "INSPECTION", "SORTING", "WASHING", "DRYING", "IRONING", "FOLDING", "QUALITY_CHECK", "READY",
]);
const OPEN_GUEST_SERVICE_STATUSES = new Set(["REQUESTED", "IN_PROGRESS"]);

// Front Desk and GM are the only two roles that need the whole guest-
// request picture across departments — Housekeeping/Kitchen/Laundry each
// already have their own department-scoped views (dashboard.housekeeping,
// dashboard.kitchen, dashboard.laundry-services.orders) and don't lose
// anything by not having this aggregate too. See the schema.prisma
// comment on GuestServiceRequest for why Kitchen/Laundry orders live in
// their own tables instead of being folded into that one — this
// function is the read-side merge that gives Front Desk/GM one queue
// without duplicating or regressing either module's richer state.
export async function listGuestRequestsQueue(
  tenantId: string,
  filters: { propertyId?: string },
): Promise<GuestRequestQueueItem[]> {
  const [guestServiceRequests, kitchenOrders, laundryOrders] = await Promise.all([
    listGuestServiceRequests(tenantId, { propertyId: filters.propertyId }),
    listKitchenOrders(tenantId, filters.propertyId),
    listLaundryOrders(tenantId, filters.propertyId),
  ]);

  const fromGuestServiceRequests: GuestRequestQueueItem[] = guestServiceRequests.map((r) => ({
    id: r.id,
    source: r.category,
    summary: r.type,
    guestLabel: r.guest.name,
    roomLabel: r.room?.label ?? null,
    status: r.status,
    isOpen: OPEN_GUEST_SERVICE_STATUSES.has(r.status),
    createdAt: r.createdAt,
  }));

  const fromKitchenOrders: GuestRequestQueueItem[] = kitchenOrders.map((o) => ({
    id: o.id,
    source: "KITCHEN",
    summary: `${o.items.length} item${o.items.length === 1 ? "" : "s"}`,
    guestLabel: o.guestName,
    roomLabel: o.room?.label ?? null,
    status: o.status,
    isOpen: OPEN_KITCHEN_STATUSES.has(o.status),
    createdAt: o.createdAt,
  }));

  const fromLaundryOrders: GuestRequestQueueItem[] = laundryOrders.map((l) => ({
    id: l.id,
    source: "LAUNDRY",
    summary: `${l.items.length} item${l.items.length === 1 ? "" : "s"} — ${l.items.map((i) => i.service.name).join(", ")}`,
    guestLabel: l.guest?.name ?? l.guestName ?? "Walk-in guest",
    roomLabel: l.room?.label ?? null,
    status: l.status,
    isOpen: OPEN_LAUNDRY_STATUSES.has(l.status),
    createdAt: l.createdAt,
  }));

  return [...fromGuestServiceRequests, ...fromKitchenOrders, ...fromLaundryOrders].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
}
