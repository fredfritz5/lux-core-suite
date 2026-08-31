import { format } from "date-fns";
import type { UserRole } from "./api/types";

// RazzoRisiti operates in Kenya and settles via M-Pesa — every amount in
// this app is Kenyan Shillings, never USD.
export function currency(amount: number | string, opts: { compact?: boolean } = {}): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (opts.compact && Math.abs(n) >= 1000) {
    return "KSh " + (n / 1000).toFixed(1) + "k";
  }
  return "KSh " + n.toLocaleString("en-KE", { maximumFractionDigits: 0 });
}

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: "Owner",
  GM: "General Manager",
  FRONT_DESK: "Front Desk",
  HOUSEKEEPING: "Housekeeping",
  KITCHEN: "Kitchen",
  LAUNDRY: "Laundry",
  SECURITY: "Security",
  ACCOUNTING: "Accounting",
  AI_SERVICE: "AI Service",
};

export function roleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

export function formatDate(date: string | Date, pattern = "MMM d, yyyy"): string {
  return format(new Date(date), pattern);
}
