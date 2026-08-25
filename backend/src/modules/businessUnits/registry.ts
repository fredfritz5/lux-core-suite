import { accommodationBusinessUnit } from "./definitions/accommodation.js";
import { spaBusinessUnit } from "./definitions/spa.js";
import { restaurantBusinessUnit } from "./definitions/restaurant.js";
import { gymBusinessUnit } from "./definitions/gym.js";
import { conferenceEventsBusinessUnit } from "./definitions/conferenceEvents.js";
import { coffeeShopBusinessUnit } from "./definitions/coffeeShop.js";
import { barBusinessUnit } from "./definitions/bar.js";
import { laundryServicesBusinessUnit } from "./definitions/laundryServices.js";
import { poolRecreationBusinessUnit } from "./definitions/poolRecreation.js";
import { transportationBusinessUnit } from "./definitions/transportation.js";
import type { BusinessUnitDefinition } from "./businessUnitContract.js";

// The platform's full catalog of Business Units. This array now holds
// all 10 Epics of the roadmap — Accommodation (EPIC 1), Restaurant
// (EPIC 2), Spa (EPIC 3), Gym (EPIC 4), Conference & Events (EPIC 5),
// Coffee Shop (EPIC 6), Bar & Lounge (EPIC 7), Laundry Services
// (EPIC 8), Pool & Recreation (EPIC 9), and Airport Transfers &
// Transportation (EPIC 10) — all real, fully built units, not
// placeholders. Each file's own header comment documents its actual
// scope. Adding any future unit beyond the roadmap still means writing
// one new file under definitions/ implementing BusinessUnitDefinition
// and adding it to this array — no other platform file (server.ts,
// role-nav.tsx, permissionCatalog.ts) needs to change for it to gain
// routes, nav, and a customer portal presence. Laundry Services is
// deliberately namespaced "laundry_services", not "laundry" — see its
// own file's header comment for why (a genuinely separate, pre-existing
// LaundryRequest system already occupies that name).
export const BUSINESS_UNITS: BusinessUnitDefinition[] = [
  accommodationBusinessUnit,
  spaBusinessUnit,
  restaurantBusinessUnit,
  gymBusinessUnit,
  conferenceEventsBusinessUnit,
  coffeeShopBusinessUnit,
  barBusinessUnit,
  laundryServicesBusinessUnit,
  poolRecreationBusinessUnit,
  transportationBusinessUnit,
];
