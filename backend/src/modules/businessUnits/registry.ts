import { accommodationBusinessUnit } from "./definitions/accommodation.js";
import { spaBusinessUnit } from "./definitions/spa.js";
import { restaurantBusinessUnit } from "./definitions/restaurant.js";
import { gymBusinessUnit } from "./definitions/gym.js";
import { conferenceEventsBusinessUnit } from "./definitions/conferenceEvents.js";
import { coffeeShopBusinessUnit } from "./definitions/coffeeShop.js";
import type { BusinessUnitDefinition } from "./businessUnitContract.js";

// The platform's full catalog of Business Units. Adding a future unit
// (Airport Transfer, Laundry, Kids Club, ...) means writing one new file
// under definitions/ implementing BusinessUnitDefinition and adding it to
// this array — no other platform file (server.ts, role-nav.tsx,
// permissionCatalog.ts) needs to change for it to gain routes, nav, and a
// customer portal presence. spa/restaurant/gym/conferenceEvents/coffeeShop
// are deliberate placeholders (see each file's own header comment) — real
// enough to prove an organization can run without Accommodation, not real
// enough to be mistaken for actual Restaurant/Spa/Gym/Conference/Coffee
// Shop functionality, which is explicitly out of scope this phase.
export const BUSINESS_UNITS: BusinessUnitDefinition[] = [
  accommodationBusinessUnit,
  spaBusinessUnit,
  restaurantBusinessUnit,
  gymBusinessUnit,
  conferenceEventsBusinessUnit,
  coffeeShopBusinessUnit,
];
