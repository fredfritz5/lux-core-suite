import { describe, expect, test } from "bun:test";
import { filterRooms, pageRooms, ROOM_STATUS_LABEL, summariseRooms } from "../../src/lib/accommodation/inventory";
import type { Room } from "../../src/lib/api/types";

const room = (label: string, roomTypeId: string, status: Room["status"], extra: Partial<Room> = {}) =>
  ({ id: label, label, roomTypeId, status, name: null, ...extra }) as unknown as Room;

const rows = [
  room("101", "t1", "READY"),
  room("102", "t1", "OCCUPIED"),
  room("103", "t2", "DIRTY", { name: "Garden view" }),
  room("104", "t2", "CLEANING"),
  room("105", "t2", "INSPECTION"),
  room("106", "t1", "OUT_OF_SERVICE"),
  room("107", "t1", "READY", { isSellable: false }),
];

describe("rooms page helpers (AC-S3)", () => {
  test("search matches room number or name, case-insensitively", () => {
    expect(filterRooms(rows, { search: "garden", typeId: "ALL", status: "ALL" }).map((r) => r.label)).toEqual(["103"]);
    expect(filterRooms(rows, { search: "10", typeId: "ALL", status: "ALL" })).toHaveLength(7);
  });

  test("filters by room type and by status, and combines them", () => {
    expect(filterRooms(rows, { search: "", typeId: "t2", status: "ALL" })).toHaveLength(3);
    expect(filterRooms(rows, { search: "", typeId: "ALL", status: "READY" })).toHaveLength(2);
    expect(filterRooms(rows, { search: "", typeId: "t1", status: "OCCUPIED" }).map((r) => r.label)).toEqual(["102"]);
  });

  test("every room status has plain wording", () => {
    for (const status of ["READY", "OCCUPIED", "DIRTY", "CLEANING", "INSPECTION", "OUT_OF_SERVICE", "OUT_OF_ORDER"] as const) {
      expect(ROOM_STATUS_LABEL[status].length).toBeGreaterThan(0);
    }
    expect(ROOM_STATUS_LABEL.DIRTY).toBe("Needs cleaning");
  });

  test("the at-a-glance counts: a room that is ready but not for sale is not ready to sell", () => {
    expect(summariseRooms(rows)).toEqual({ occupied: 1, available: 1, needsCleaning: 3, outOfService: 1 });
  });

  test("paginates with safe positive page values and leaves the input untouched", () => {
    const copy = [...rows];
    expect(pageRooms(rows, 1, 3).map((r) => r.label)).toEqual(["101", "102", "103"]);
    expect(pageRooms(rows, 3, 3).map((r) => r.label)).toEqual(["107"]);
    expect(pageRooms(rows, -5, 0).map((r) => r.label)).toEqual(["101"]);
    expect(rows).toEqual(copy);
  });
});
