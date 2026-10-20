import { describe, expect, it } from "vitest";
import { businessUnitForPermissionResource } from "../../modules/permissions/permissionService.js";

describe("Business Unit role permission scope", () => {
  it("classifies every Business Unit namespace used by the permission catalogue", () => {
    expect(businessUnitForPermissionResource("accommodation.reservations.view")).toBe("accommodation");
    expect(businessUnitForPermissionResource("restaurant.menu.manage")).toBe("restaurant");
    expect(businessUnitForPermissionResource("bar.orders.view")).toBe("bar");
    expect(businessUnitForPermissionResource("coffeeShop.menu.view")).toBe("coffee_shop");
    expect(businessUnitForPermissionResource("spa.appointments.manage")).toBe("spa");
    expect(businessUnitForPermissionResource("gym.members.view")).toBe("gym");
    expect(businessUnitForPermissionResource("conferenceEvents.bookings.manage")).toBe("conference_events");
    expect(businessUnitForPermissionResource("laundryServices.orders.view")).toBe("laundry_services");
    expect(businessUnitForPermissionResource("poolRecreation.bookings.view")).toBe("pool_recreation");
    expect(businessUnitForPermissionResource("transportation.vehicles.manage")).toBe("transportation");
  });

  it("leaves shared platform permissions available for explicit grants", () => {
    expect(businessUnitForPermissionResource("staff")).toBeNull();
    expect(businessUnitForPermissionResource("inventory_manage")).toBeNull();
    expect(businessUnitForPermissionResource("media")).toBeNull();
  });
});
