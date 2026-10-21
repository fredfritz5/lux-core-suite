import type { AccommodationOperatingModel, Room } from "@/lib/api/types";

export interface UnitFilters {
  search: string;
  kind: string;
  building: string;
  model: string;
  status: string;
  furnishing: string;
}

export function filterAccommodationUnits(rows: Room[], filters: UnitFilters): Room[] {
  const term = filters.search.trim().toLowerCase();
  return rows.filter((room) => {
    const matchesSearch = !term || [room.label, room.name, room.roomType?.name, room.property?.name, room.building?.name].some((value) => value?.toLowerCase().includes(term));
    return matchesSearch &&
      (filters.kind === "ALL" || (room.unitKind ?? "ROOM") === filters.kind) &&
      (filters.building === "ALL" || (filters.building === "NONE" ? !room.buildingId : room.buildingId === filters.building)) &&
      (filters.model === "ALL" || (room.eligibleModels ?? []).includes(filters.model as AccommodationOperatingModel)) &&
      (filters.status === "ALL" || room.status === filters.status) &&
      (filters.furnishing === "ALL" || (room.furnishing ?? "NONE") === filters.furnishing);
  });
}

export function pageAccommodationUnits<T>(rows: T[], page: number, pageSize: number): T[] {
  const safePage = Math.max(1, Math.floor(page));
  const safeSize = Math.max(1, Math.floor(pageSize));
  return rows.slice((safePage - 1) * safeSize, safePage * safeSize);
}
