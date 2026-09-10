// Shared by every per-Business-Unit Reports page. Each of those pages'
// report shape differs (Bar has "sales by table", Spa has "sales by
// therapist", Gym has "sales by trainer", etc.) so this doesn't try to
// know about any specific report's fields — a page hands it its own
// {title, rows} sections (already-known field names, ~2 lines to build)
// and this handles the actual CSV serialization/download the same way
// for all of them, matching the exact client-side pattern
// dashboard.reports.tsx already uses for Reservations/Payments/Guests.
export interface ReportExportSection {
  title: string;
  rows: (string | number)[][];
}

export function downloadReportCsv(filename: string, summary: [string, string | number][], sections: ReportExportSection[]) {
  const lines: string[] = [];
  const csvRow = (cells: (string | number)[]) => cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",");

  lines.push(csvRow(["Summary"]));
  for (const [label, value] of summary) lines.push(csvRow([label, value]));

  for (const section of sections) {
    lines.push("");
    lines.push(csvRow([section.title]));
    for (const row of section.rows) lines.push(csvRow(row));
  }

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// Simple case-insensitive substring filter shared by every report
// page's "search" box — filters an already-fetched, already-aggregated
// breakdown list (top items, sales by category, etc.) by name, not a
// server round-trip, since these lists are small and already in memory.
export function filterByName<T>(rows: T[], query: string, getName: (row: T) => string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => getName(r).toLowerCase().includes(q));
}
