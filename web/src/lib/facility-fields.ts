import type { FacilityType } from "@/lib/api/types";

// One structured field set per facility type, replacing a single generic
// "paste JSON" box — a pool and a conference room genuinely need different
// information, so each type gets its own real form fields. Still saved into
// the same flexible Facility.settings JSON column underneath (see
// schema.prisma) — this is a frontend-only concept, no migration needed.
// OTHER intentionally has no entry here — it keeps the free-form JSON box,
// since by definition it can't have a real template.
export type FacilitySettingsValue = string | string[] | boolean | number | undefined;
export type FacilitySettings = Record<string, FacilitySettingsValue>;

export type FieldDef =
  | { key: string; label: string; kind: "select"; options: string[] }
  | { key: string; label: string; kind: "checkboxes"; options: string[] }
  | { key: string; label: string; kind: "boolean" }
  | { key: string; label: string; kind: "text" }
  | { key: string; label: string; kind: "textarea"; placeholder?: string }
  | { key: string; label: string; kind: "number" }
  | { key: string; label: string; kind: "time" };

export const FACILITY_TYPE_FIELDS: Partial<Record<FacilityType, FieldDef[]>> = {
  EVENT_SPACE: [
    {
      key: "seatingStyle",
      label: "Seating style",
      kind: "select",
      options: [
        "Theatre",
        "Banquet",
        "Classroom",
        "Boardroom",
        "U-Shape",
        "Cabaret",
        "Cocktail",
        "Hollow Square",
      ],
    },
    {
      key: "avEquipment",
      label: "AV equipment",
      kind: "checkboxes",
      options: [
        "Projector",
        "Microphones",
        "LED Screen",
        "Stage",
        "PA System",
        "Sound Mixer",
        "Lighting System",
        "Laser Pointer",
        "Clicker",
        "Video Recording",
      ],
    },
    {
      key: "facilities",
      label: "Facilities",
      kind: "checkboxes",
      options: ["Air Conditioning", "Wi-Fi", "Power Backup", "Wheelchair Accessible"],
    },
    { key: "cateringAvailable", label: "Catering available", kind: "boolean" },
    { key: "externalCateringAllowed", label: "External catering allowed", kind: "boolean" },
    { key: "halfDayRate", label: "Half-day rate (KSh)", kind: "number" },
    { key: "fullDayRate", label: "Full-day rate (KSh)", kind: "number" },
  ],
  CONFERENCE_ROOM: [
    {
      key: "seatingStyle",
      label: "Seating style",
      kind: "select",
      options: ["Boardroom", "Theatre", "Classroom", "U-Shape", "Banquet"],
    },
    {
      key: "equipment",
      label: "Equipment",
      kind: "checkboxes",
      options: [
        "Projector",
        "TV Display",
        "Whiteboard",
        "Flip Chart",
        "HDMI",
        "Video Conferencing",
        "Speakerphone",
        "High-Speed Internet",
      ],
    },
    { key: "airConditioning", label: "Air conditioning", kind: "boolean" },
    { key: "naturalLighting", label: "Natural lighting", kind: "boolean" },
    { key: "coffeeStation", label: "Coffee station", kind: "boolean" },
    { key: "dailyRate", label: "Daily rate (KSh)", kind: "number" },
  ],
  POOL: [
    {
      key: "poolType",
      label: "Pool type",
      kind: "select",
      options: ["Indoor", "Outdoor", "Infinity", "Rooftop", "Children's Pool", "Heated Pool"],
    },
    { key: "openingTime", label: "Opening time", kind: "time" },
    { key: "closingTime", label: "Closing time", kind: "time" },
    {
      key: "facilities",
      label: "Facilities",
      kind: "checkboxes",
      options: [
        "Lifeguard On Duty",
        "Pool Bar",
        "Children's Pool",
        "Changing Rooms",
        "Lockers",
        "Towels Provided",
        "Showers",
        "Jacuzzi",
      ],
    },
    { key: "includedForGuests", label: "Included for guests (no extra charge)", kind: "boolean" },
    { key: "dayPassPrice", label: "Day pass price (KSh)", kind: "number" },
  ],
  GYM: [
    { key: "openingTime", label: "Opening time", kind: "time" },
    { key: "closingTime", label: "Closing time", kind: "time" },
    {
      key: "equipment",
      label: "Equipment",
      kind: "textarea",
      placeholder:
        "Treadmills, Cross Trainers, Exercise Bikes, Bench Press, Squat Rack, Free Weights...",
    },
    {
      key: "facilities",
      label: "Facilities",
      kind: "checkboxes",
      options: [
        "Personal Trainer",
        "Changing Rooms",
        "Lockers",
        "Sauna",
        "Steam Room",
        "Towels",
        "Water Station",
      ],
    },
  ],
  SPA: [
    {
      key: "services",
      label: "Services",
      kind: "checkboxes",
      options: [
        "Swedish Massage",
        "Deep Tissue Massage",
        "Aromatherapy",
        "Facial",
        "Body Scrub",
        "Pedicure",
        "Manicure",
        "Steam Bath",
        "Sauna",
        "Jacuzzi",
      ],
    },
    { key: "treatmentRooms", label: "Treatment rooms", kind: "number" },
    { key: "couplesRoom", label: "Couples room available", kind: "boolean" },
    { key: "numberOfTherapists", label: "Number of therapists", kind: "number" },
    { key: "openingTime", label: "Opening time", kind: "time" },
    { key: "closingTime", label: "Closing time", kind: "time" },
    { key: "consultationRequired", label: "Consultation required before booking", kind: "boolean" },
  ],
  RESTAURANT_TABLE: [
    {
      key: "location",
      label: "Location",
      kind: "select",
      options: ["Indoor", "Outdoor", "Terrace", "Garden", "Poolside", "Rooftop"],
    },
    {
      key: "view",
      label: "View",
      kind: "select",
      options: [
        "Ocean View",
        "Garden View",
        "Pool View",
        "City View",
        "Mountain View",
        "No Special View",
      ],
    },
  ],
};
