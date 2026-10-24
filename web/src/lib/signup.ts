// UX-3 — the pure rules behind the three-step registration, kept out of the page so they can be tested.

export interface SignupValues {
  selectedUnitIds: string[];
  orgName: string;
  email: string;
  password: string;
  confirmPassword: string;
  propertyName: string;
  address: string;
  phone: string;
}

export type SignupStepKey = "units" | "account" | "property";

// One plain-language message per problem, or null when the step is fine. The server validates everything
// again on POST /tenants; this only stops obvious mistakes before a round trip.
export function validateSignupStep(step: SignupStepKey, v: SignupValues): string | null {
  if (step === "units") {
    return v.selectedUnitIds.length === 0 ? "Choose at least one service you run." : null;
  }
  if (step === "account") {
    if (!v.orgName.trim()) return "Enter your business name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return "Enter a valid email address.";
    if (v.password.length < 8) return "Your password needs at least 8 characters.";
    if (v.password !== v.confirmPassword) return "The two passwords don't match.";
    return null;
  }
  return v.propertyName.trim() ? null : "Enter your property's name.";
}

export interface PlanLike {
  id: string;
  displayOrder: number;
  maxBusinessUnits: number | null;
  maxProperties: number | null;
}

// The smallest plan (by display order) that fits the chosen services and allows at least one property —
// the rule the old wizard only suggested, now applied for the person. Entitlements are still enforced by
// the server when the subscription is created.
export function recommendPlan<T extends PlanLike>(plans: T[], serviceCount: number): T | undefined {
  return [...plans]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .find((p) => (p.maxBusinessUnits === null || p.maxBusinessUnits >= serviceCount) && (p.maxProperties === null || p.maxProperties >= 1));
}

// Accommodation first (it is what this product leads with), everything else in the order given.
export function orderBusinessUnits<T extends { id: string }>(units: T[]): T[] {
  return [...units].sort((a, b) => Number(b.id === "accommodation") - Number(a.id === "accommodation"));
}
