import type { Room, RoomStatus } from "@/lib/api/types";

// AC-S3 — the Rooms page helpers: plain filters, paging, and the at-a-glance counts. Pure functions, unit-tested in
// tests/accommodation/unified-inventory.test.ts. (The filters used to include building, eligible model and furnishing.)

export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  READY: "Ready",
  OCCUPIED: "Occupied",
  DIRTY: "Needs cleaning",
  CLEANING: "Being cleaned",
  INSPECTION: "Waiting to be checked",
  OUT_OF_SERVICE: "Out of service",
  OUT_OF_ORDER: "Out of order",
};

export interface RoomFilters {
  search: string;
  typeId: string; // "ALL" or a room type id
  status: string; // "ALL" or a RoomStatus
}

export function filterRooms(rows: Room[], filters: RoomFilters): Room[] {
  const term = filters.search.trim().toLowerCase();
  return rows.filter((room) => {
    const matchesSearch = !term || [room.label, room.name].some((value) => value?.toLowerCase().includes(term));
    return matchesSearch
      && (filters.typeId === "ALL" || room.roomTypeId === filters.typeId)
      && (filters.status === "ALL" || room.status === filters.status);
  });
}

export function pageRooms<T>(rows: T[], page: number, pageSize: number): T[] {
  const safePage = Math.max(1, Math.floor(page));
  const safeSize = Math.max(1, Math.floor(pageSize));
  return rows.slice((safePage - 1) * safeSize, safePage * safeSize);
}

export interface RoomSummary {
  occupied: number;
  available: number; // ready and allowed to be sold
  needsCleaning: number; // dirty, being cleaned, or waiting to be checked
  outOfService: number; // out of service or out of order
}

export function summariseRooms(rows: Room[]): RoomSummary {
  const summary: RoomSummary = { occupied: 0, available: 0, needsCleaning: 0, outOfService: 0 };
  for (const room of rows) {
    if (room.status === "OCCUPIED") summary.occupied += 1;
    else if (room.status === "READY" && room.isSellable !== false) summary.available += 1;
    else if (room.status === "DIRTY" || room.status === "CLEANING" || room.status === "INSPECTION") summary.needsCleaning += 1;
    else if (room.status === "OUT_OF_SERVICE" || room.status === "OUT_OF_ORDER") summary.outOfService += 1;
  }
  return summary;
}
