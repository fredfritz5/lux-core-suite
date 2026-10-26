import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AgreedPrice } from "@/lib/api/accommodationRates";

// A price agreed with the guest for one booking: a flat amount for these dates, or a discount, with a written reason.
// Shown only to people who may manage rates; the server checks the same permission and records the reason.
export type AgreedPriceMode = "RATE_CARD" | "FLAT_TOTAL" | "PERCENT_OFF" | "AMOUNT_OFF";
export interface AgreedPriceDraft { mode: AgreedPriceMode; value: string; reason: string }
export const emptyAgreedPrice: AgreedPriceDraft = { mode: "RATE_CARD", value: "", reason: "" };

// Returns the price to send, undefined for the normal rate, or the sentence to show when the draft is not complete.
export function buildAgreedPrice(draft: AgreedPriceDraft): { price?: AgreedPrice; problem?: string } {
  if (draft.mode === "RATE_CARD") return {};
  const value = draft.value.trim();
  const reason = draft.reason.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0) return { problem: "Enter the agreed amount or discount as a number above 0." };
  if (reason.length < 3) return { problem: "Write a short reason for the agreed price." };
  if (draft.mode === "FLAT_TOTAL") return { price: { kind: "FLAT_TOTAL", amount: value, reason } };
  return { price: { kind: "NEGOTIATED", ...(draft.mode === "PERCENT_OFF" ? { percentOff: value } : { amountOff: value }), reason } };
}

export function AgreedPriceFields({ draft, onChange }: { draft: AgreedPriceDraft; onChange: (next: AgreedPriceDraft) => void }) {
  return (
    <fieldset className="grid gap-3 rounded-md border border-hairline p-3">
      <legend className="px-1 text-xs font-medium text-subtle">Price for this stay</legend>
      <div>
        <Label>How to price</Label>
        <select aria-label="How to price this stay" value={draft.mode} onChange={(e) => onChange({ ...draft, mode: e.target.value as AgreedPriceMode })} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
          <option value="RATE_CARD">Use the room price</option>
          <option value="FLAT_TOTAL">Agreed total for these dates</option>
          <option value="PERCENT_OFF">Discount (%)</option>
          <option value="AMOUNT_OFF">Discount (amount)</option>
        </select>
      </div>
      {draft.mode !== "RATE_CARD" && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>{draft.mode === "FLAT_TOTAL" ? "Agreed total" : draft.mode === "PERCENT_OFF" ? "Percentage off" : "Amount off"}</Label>
            <Input className="mt-1.5" inputMode="decimal" value={draft.value} onChange={(e) => onChange({ ...draft, value: e.target.value })} />
          </div>
          <div>
            <Label>Reason (kept on record)</Label>
            <Input className="mt-1.5" maxLength={300} value={draft.reason} onChange={(e) => onChange({ ...draft, reason: e.target.value })} placeholder="e.g. Two-week contract" />
          </div>
        </div>
      )}
    </fieldset>
  );
}
