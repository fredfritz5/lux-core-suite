// Shared by the per-stay folio (reservationFolio.ts) and the property-wide
// accounting summary (accountingService.ts) — both price a stay's nights
// and a facility booking's duration the exact same way, so the formula
// lives in one place rather than drifting between the two call sites.

export function nightsBetween(checkIn: Date, checkOut: Date): number {
  const ms = checkOut.getTime() - checkIn.getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

export function facilityBookingAmount(
  facility: { pricingMode: "HOURLY" | "FLAT"; basePrice: number },
  booking: { startsAt: Date; endsAt: Date },
): number {
  const hours = Math.max(1, (booking.endsAt.getTime() - booking.startsAt.getTime()) / (1000 * 60 * 60));
  return facility.pricingMode === "HOURLY" ? facility.basePrice * hours : facility.basePrice;
}
