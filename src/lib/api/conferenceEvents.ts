import { api } from "./client";

export interface ConferenceSeatingConfiguration {
  id: string;
  venueId: string;
  name: string;
  capacity: number;
  createdAt: string;
}

export interface ConferenceVenue {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  seatingConfigurations: ConferenceSeatingConfiguration[];
}

export interface ConferenceEventsDashboardStats {
  venueCount: number;
  seatingConfigurationCount: number;
  totalCapacity: number;
}

export function getConferenceEventsDashboard() {
  return api.get<ConferenceEventsDashboardStats>("/conference-events/dashboard");
}

export function listVenues() {
  return api.get<ConferenceVenue[]>("/conference-events/venues");
}

export function createVenue(input: { name: string; description?: string; capacity: number; displayOrder?: number }) {
  return api.post<ConferenceVenue>("/conference-events/venues", input);
}

export function updateVenue(
  id: string,
  input: Partial<{ name: string; description: string; capacity: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<ConferenceVenue>(`/conference-events/venues/${id}`, input);
}

export function deleteVenue(id: string) {
  return api.delete<void>(`/conference-events/venues/${id}`);
}

export function addSeatingConfiguration(venueId: string, input: { name: string; capacity: number }) {
  return api.post<ConferenceSeatingConfiguration>(`/conference-events/venues/${venueId}/seating-configurations`, input);
}

export function removeSeatingConfiguration(venueId: string, configId: string) {
  return api.delete<void>(`/conference-events/venues/${venueId}/seating-configurations/${configId}`);
}
