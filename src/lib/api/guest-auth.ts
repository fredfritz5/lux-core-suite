import { api } from "./client";
import type { GuestAuthUser } from "./types";

// Same "no tenant id anywhere" pattern as lib/api/public.ts — the backend
// resolves which hotel this is from the browser's own page origin.

export function registerGuestAccount(input: { phone: string; email: string; password: string }) {
  return api.post<{ guest: GuestAuthUser }>("/guest-auth/register", input);
}

export function loginGuest(email: string, password: string) {
  return api.post<{ guest: GuestAuthUser }>("/guest-auth/login", { email, password });
}

export function setGuestPasswordFromToken(token: string, password: string) {
  return api.post<{ guest: GuestAuthUser }>("/guest-auth/set-password", { token, password });
}

export function requestGuestPasswordReset(email: string) {
  return api.post<{ message: string }>("/guest-auth/forgot-password", { email });
}

export function logoutGuest() {
  return api.post<void>("/guest-auth/logout");
}

export function getGuestMe() {
  return api.get<{ guest: GuestAuthUser }>("/guest-auth/me");
}

export function updateGuestProfile(input: { name: string; email: string; phone: string }) {
  return api.patch<{ guest: GuestAuthUser }>("/guest-auth/me", input);
}

export function changeGuestPassword(input: { currentPassword: string; newPassword: string }) {
  return api.post<{ guest: GuestAuthUser }>("/guest-auth/change-password", input);
}
