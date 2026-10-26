// AC-S3 — the lessons behind Help & Getting Started, as plain data so the wording and the links can be unit-tested
// (tests/accommodation/help.test.ts). Every `to` is a real, registered dashboard route.

export interface HelpLesson {
  id: string;
  title: string;
  summary: string;
  steps: readonly string[];
  actions: readonly { label: string; to: string }[];
}

export const HELP_LESSONS: readonly HelpLesson[] = [
  {
    id: "room-types",
    title: "Add your room types",
    summary: "A room type is a kind of room you sell, for example Standard or Executive Suite.",
    steps: [
      "Open Rooms, then Room Types, and choose Add room type.",
      "Give it a name, say how many adults and children it sleeps, and enter its price per night.",
    ],
    actions: [{ label: "Open Room Types", to: "/dashboard/accommodation/unit-types" }],
  },
  {
    id: "rooms",
    title: "Add your rooms",
    summary: "Rooms are the real doors guests sleep behind. Each one belongs to a room type.",
    steps: [
      "On Rooms, choose Add rooms or apartments, pick a type and say how many you have. Razzo creates them all.",
      "Already have a list? Use Import from Excel instead: download the template, fill it in, check the preview, then confirm.",
    ],
    actions: [
      { label: "Open Rooms", to: "/dashboard/accommodation/units" },
      { label: "Import from Excel", to: "/dashboard/data-import" },
    ],
  },
  {
    id: "prices",
    title: "Set your prices",
    summary: "The price per night on a room type works straight away. Rate plans add weekly, monthly or seasonal prices.",
    steps: [
      "Check the nightly price on each room type.",
      "For a weekly or monthly package, or a price for certain dates, open Prices and add a rate plan.",
    ],
    actions: [{ label: "Open Prices", to: "/dashboard/accommodation/rates" }],
  },
  {
    id: "reservation",
    title: "Make a reservation",
    summary: "A reservation holds a room for a guest between two dates. Razzo never lets two guests have the same room on the same night.",
    steps: [
      "Open Front Desk or Bookings and choose New reservation.",
      "Pick the dates and a room that is free, then enter the guest's details.",
    ],
    actions: [
      { label: "Open Front Desk", to: "/dashboard/frontdesk" },
      { label: "Open Bookings", to: "/dashboard/reservations" },
    ],
  },
  {
    id: "check-in",
    title: "Check a guest in",
    summary: "Checking in tells Razzo the guest has arrived and the room is now occupied.",
    steps: ["On Front Desk, find the guest under Arrivals and choose Check in."],
    actions: [{ label: "Open Front Desk", to: "/dashboard/frontdesk" }],
  },
  {
    id: "housekeeping",
    title: "Keep rooms clean and ready",
    summary: "After a guest leaves, the room needs cleaning before it can be sold again.",
    steps: [
      "Open Housekeeping to see which rooms are dirty, being cleaned or waiting to be checked.",
      "Mark a room clean when it is done, and ready once it has been checked.",
    ],
    actions: [{ label: "Open Housekeeping", to: "/dashboard/housekeeping" }],
  },
  {
    id: "check-out",
    title: "Check out and settle the bill",
    summary: "The guest's bill lists the room and any extra charges. It must be settled before the guest checks out.",
    steps: [
      "On Front Desk, open the guest under In-house, review the bill and record the payment.",
      "Then choose Check out. The room goes to Housekeeping to be cleaned.",
    ],
    actions: [
      { label: "Open Front Desk", to: "/dashboard/frontdesk" },
      { label: "Open Payments", to: "/dashboard/payments" },
    ],
  },
  {
    id: "reports",
    title: "See how you are doing",
    summary: "Reports show how full you were and how much you took in.",
    steps: ["Open Reports to see occupancy and collections for a period."],
    actions: [{ label: "Open Reports", to: "/dashboard/accommodation/reports" }],
  },
];
