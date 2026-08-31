// Shared semantic status vocabulary for the whole app. Every Business Unit's
// STATUS_TONE-style map should resolve to one of these tones and render it
// via <Badge variant={tone}> (see src/components/ui/badge.tsx) instead of
// hand-rolled Tailwind color classes, so a "cancelled" reads the same way in
// Restaurant orders, Spa appointments, and Subscription status everywhere.
export type StatusTone = "success" | "warning" | "error" | "info" | "neutral" | "gold";
