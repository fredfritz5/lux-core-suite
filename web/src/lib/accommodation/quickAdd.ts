// UX-5 — pure helpers behind the "Add rooms or apartments" dialog, kept out of
// the component so they can be tested without rendering anything. The server
// (quickSetupService.generateLabels) builds the labels the same way; this copy
// exists only so the Owner sees, before clicking, exactly what they will get.

// "Standard Room" -> "SR-", "Deluxe Room Suite" -> "DRS-", "Suite" -> "SU-".
// A starting suggestion only — the Owner can type anything, or nothing for
// plain numbers like 101.
export function suggestPrefix(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const letters = words.length === 1 ? words[0].slice(0, 2) : words.slice(0, 3).map((w) => w[0]).join("");
  return `${letters.toUpperCase()}-`;
}

// Exactly prefix + number — no zero padding, so what is typed is what is made.
export function previewLabels(prefix: string, start: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${prefix}${start + i}`);
}

// "SR-1, SR-2, SR-3 … SR-12" for the dialog's live preview.
export function summarizeLabels(labels: string[]): string {
  if (labels.length === 0) return "";
  if (labels.length <= 4) return labels.join(", ");
  return `${labels.slice(0, 3).join(", ")} … ${labels[labels.length - 1]}`;
}
