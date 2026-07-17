import { api } from "./client";
import type { DashboardReport } from "./types";

export function getDashboardReport() {
  return api.get<DashboardReport>("/reports/dashboard");
}
