import {
  BedDouble,
  CalendarRange,
  ConciergeBell,
  Home,
  KeyRound,
  type LucideIcon,
} from "lucide-react";
import type { AccommodationOperatingModel } from "@/lib/api/types";

// Operating models are told apart by icon + name, never by five new
// colours (design plan §2.2).
export const MODEL_ICON: Record<AccommodationOperatingModel, LucideIcon> = {
  HOTEL_LODGE: BedDouble,
  SHORT_STAY_RENTAL: KeyRound,
  SERVICED_APARTMENT: ConciergeBell,
  EXTENDED_STAY: CalendarRange,
  RESIDENTIAL_RENTAL: Home,
};
