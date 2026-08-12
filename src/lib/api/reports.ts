import { api } from "./client";
import type { DashboardReport } from "./types";

export function getDashboardReport(propertyId?: string) {
  return api.get<DashboardReport>(
    propertyId ? `/reports/dashboard?propertyId=${propertyId}` : "/reports/dashboard",
  );
}
