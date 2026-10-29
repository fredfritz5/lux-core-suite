import { api } from "./client";

// Phase 2 business date. The date is the property's operating date - changed only by an authorized person, never by the clock.
export interface BusinessDateStatus {
  propertyId: string;
  state: "TIMEZONE_NOT_CONFIGURED" | "NOT_STARTED" | "ACTIVE";
  timezone: string | null;
  currentBusinessDate: string | null;
  localCalendarDate: string | null;
  lagDays: number | null;
  version: number | null;
  financialClose: { status: string; note: string };
}
export interface ReadinessCheck {
  code: string;
  severity: "BLOCKER" | "WARNING" | "INFO";
  count: number;
  message: string;
  acknowledgeable: boolean;
}
export interface CloseReadiness {
  businessDate: string;
  nextBusinessDate: string;
  localCalendarDate: string;
  version: number;
  canClose: boolean;
  checks: ReadinessCheck[];
  financialClose: { status: string };
}

export const getBusinessDate = () => api.get<BusinessDateStatus>("/business-date");
export const setPropertyTimezone = (timezone: string) => api.put<{ timezone: string; changed: boolean }>("/business-date/timezone", { timezone });
export const startBusinessDate = () => api.post<{ currentBusinessDate: string }>("/business-date/initialize", {});
export const getCloseReadiness = () => api.get<CloseReadiness>("/business-date/close-readiness");
export const closeBusinessDay = (input: { expectedBusinessDate: string; expectedVersion: number; acknowledge?: string[]; note?: string }) =>
  api.post<{ closedBusinessDate: string; currentBusinessDate: string; carriedOver: { code: string; count: number }[]; financialClose: { status: string } }>("/business-date/close", input);
