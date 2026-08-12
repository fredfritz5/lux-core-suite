// Known domain events a rule can trigger on. This list exists purely for
// the UI — a helpful dropdown and "available fields" hint instead of a
// free-text field where a typo silently means the rule never fires. The
// backend doesn't validate triggerEvent against this list at all
// (AutomationRule.triggerEvent is a plain string, matching EventLog.type,
// which is also a plain string) — adding a new triggerable event anywhere
// in the app is just adding one entry here, no backend change, no
// migration.
export interface AutomationEventDef {
  type: string;
  label: string;
  fields: string[];
}

export const AUTOMATION_EVENTS: AutomationEventDef[] = [
  {
    type: "reservation.created",
    label: "Reservation created",
    fields: ["guestName", "roomLabel", "checkIn", "checkOut"],
  },
  {
    type: "reservation.checked_in",
    label: "Guest checked in",
    fields: ["reservationId", "roomId"],
  },
  {
    type: "reservation.checked_out",
    label: "Guest checked out",
    fields: ["reservationId", "roomId"],
  },
  {
    type: "reservation.cancelled",
    label: "Reservation cancelled",
    fields: ["guestName", "roomLabel"],
  },
  { type: "reservation.no_show", label: "Guest no-show", fields: ["guestName", "roomLabel"] },
  {
    type: "payment.completed",
    label: "Payment received",
    fields: ["guestName", "amount", "method"],
  },
  { type: "room.ready", label: "Room passed inspection", fields: ["roomLabel"] },
  { type: "kitchen_order.ready", label: "Kitchen order ready", fields: ["guestName", "roomLabel"] },
  {
    type: "inventory.low_stock",
    label: "Inventory item below par level",
    fields: ["itemName", "currentQuantity", "parLevel", "unit"],
  },
  {
    type: "staff.shift_absent",
    label: "Staff marked absent",
    fields: ["userEmail", "date", "period"],
  },
];
