import { describe, expect, test } from "bun:test";
import { filterAccommodationUnits, pageAccommodationUnits } from "../../src/lib/accommodation/inventory";
import type { Room } from "../../src/lib/api/types";

const rows = [
  { label: "A101", name: "Garden Flat", roomType: { name: "Apartment" }, property: { name: "North" }, building: { name: "Palm Block" }, buildingId: "b1", unitKind: "APARTMENT", eligibleModels: ["SERVICED_APARTMENT"], status: "READY", furnishing: "FURNISHED" },
  { label: "105", name: null, roomType: { name: "Standard" }, property: { name: "North" }, building: null, buildingId: null, unitKind: "ROOM", eligibleModels: ["HOTEL_LODGE"], status: "OCCUPIED", furnishing: null },
  { label: "B202", name: "Hill House", roomType: { name: "House" }, property: { name: "South" }, building: null, buildingId: null, unitKind: "HOUSE", eligibleModels: ["RESIDENTIAL_RENTAL"], status: "OUT_OF_SERVICE", furnishing: "UNFURNISHED" },
] as unknown as Room[];

const all = { search: "", kind: "ALL", building: "ALL", model: "ALL", status: "ALL", furnishing: "ALL" };

describe("unified accommodation inventory", () => {
  test("searches unit, type, property, and building fields case-insensitively", () => {
    expect(filterAccommodationUnits(rows, { ...all, search: "palm" }).map((r) => r.label)).toEqual(["A101"]);
    expect(filterAccommodationUnits(rows, { ...all, search: "standard" }).map((r) => r.label)).toEqual(["105"]);
  });
  test("combines kind, building, model, status and furnishing filters", () => {
    expect(filterAccommodationUnits(rows, { ...all, kind: "APARTMENT", building: "b1", model: "SERVICED_APARTMENT", status: "READY", furnishing: "FURNISHED" }).map((r) => r.label)).toEqual(["A101"]);
    expect(filterAccommodationUnits(rows, { ...all, building: "NONE" }).map((r) => r.label)).toEqual(["105", "B202"]);
    expect(filterAccommodationUnits(rows, { ...all, model: "HOTEL_LODGE" }).map((r) => r.label)).toEqual(["105"]);
    expect(filterAccommodationUnits(rows, { ...all, furnishing: "NONE" }).map((r) => r.label)).toEqual(["105"]);
  });
  test("paginates with safe positive page values and leaves the input untouched", () => {
    expect(pageAccommodationUnits(rows, 2, 2).map((r) => r.label)).toEqual(["B202"]);
    expect(pageAccommodationUnits(rows, 0, 0)).toEqual([rows[0]]);
    expect(rows).toHaveLength(3);
  });
});
