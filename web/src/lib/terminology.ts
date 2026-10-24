// UX-4 — one place for the customer-facing words of the Accommodation screens.
//
// Only labels live here. API enums (HOTEL_LODGE, ...), database names, route paths and permission keys are
// never changed by a wording decision, and legal or accounting terms (invoice, receipt, tax) are left alone.
// The five operating-model names are in accommodation-taxonomy.ts (MODEL_LABEL), which is the model source
// of truth; the rest of the wording is below.

export const TERMS = {
  // Where a unit may be sold. Was "Model Eligibility".
  eligibility: "Where this unit can be rented",
  eligibilityShort: "Where it can be rented",
  // What guests pay. Was "Rate Plans" / "Pricing & Rate Plans".
  prices: "Prices",
  pricesSubtitle: "What guests pay for each room or apartment, and when it changes.",
  // A stay's running account. Was "Folio". Invoices and receipts keep their legal names.
  guestBill: "Guest bill",
  guestBills: "Guest bills",
  // Settings that cover every property of the business, and the one-property exception. Used only where a
  // multi-property Owner has to choose; a single-property Owner never sees either.
  businessDefaults: "Business defaults",
  thisPropertyOnly: "This property only",
  payments: "Payments",
  today: "Today",
  bookings: "Bookings",
  guests: "Guests",
  housekeeping: "Housekeeping",
  reports: "Reports",
} as const;
