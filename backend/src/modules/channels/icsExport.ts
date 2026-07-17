interface BusyPeriod {
  reservationId: string;
  checkIn: Date;
  checkOut: Date;
}

function formatDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function formatTimestamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

// A plain hand-written formatter rather than a library — generating a
// handful of non-recurring VEVENT blocks is simple enough that a parsing
// library (needed for the much harder incoming-feed direction, see
// otaSyncPoller.ts) would be overkill here.
export function buildAvailabilityIcs(roomLabel: string, busyPeriods: BusyPeriod[]): string {
  const now = formatTimestamp(new Date());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hospitality Core//Room Availability//EN", "CALSCALE:GREGORIAN"];

  for (const period of busyPeriods) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${period.reservationId}@hospitalitycore`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${formatDateOnly(period.checkIn)}`,
      `DTEND;VALUE=DATE:${formatDateOnly(period.checkOut)}`,
      `SUMMARY:Reserved — Room ${roomLabel}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
