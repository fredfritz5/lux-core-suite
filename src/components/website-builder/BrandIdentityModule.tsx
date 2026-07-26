import { useState } from "react";
import { Upload } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NotConnectedNotice } from "./NotConnectedNotice";

const BUTTON_STYLES = ["Solid", "Outline", "Pill"] as const;
const BORDER_RADII = ["Sharp", "Soft", "Round"] as const;
const TYPOGRAPHY_PAIRS = [
  "Cormorant Garamond + Inter (current default)",
  "Playfair Display + Work Sans",
  "DM Serif Display + Manrope",
];

function ImageSlot({ label }: { label: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <div>
      <Label>{label}</Label>
      <label className="mt-1.5 flex h-28 w-full max-w-[220px] cursor-pointer items-center justify-center border border-dashed border-hairline bg-stone/30 hover:bg-stone/50 transition">
        {preview ? (
          <img src={preview} alt={label} className="h-full w-full object-contain p-2" />
        ) : (
          <span className="flex flex-col items-center gap-1.5 text-subtle text-xs">
            <Upload className="h-4 w-4" /> Upload
          </span>
        )}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setPreview(URL.createObjectURL(file));
          }}
        />
      </label>
    </div>
  );
}

export function BrandIdentityModule() {
  const [hotelName, setHotelName] = useState("");
  const [tagline, setTagline] = useState("");
  const [primary, setPrimary] = useState("#2F6B4F");
  const [secondary, setSecondary] = useState("#1F2933");
  const [accent, setAccent] = useState("#C9A227");
  const [typography, setTypography] = useState(TYPOGRAPHY_PAIRS[0]);
  const [radius, setRadius] = useState<(typeof BORDER_RADII)[number]>("Sharp");
  const [buttonStyle, setButtonStyle] = useState<(typeof BUTTON_STYLES)[number]>("Solid");

  return (
    <div className="grid gap-8">
      <NotConnectedNotice />

      <div>
        <div className="text-[11px] uppercase tracking-widest text-subtle">Marks</div>
        <div className="mt-4 flex flex-wrap gap-6">
          <ImageSlot label="Logo" />
          <ImageSlot label="Dark logo" />
          <ImageSlot label="Favicon" />
        </div>
      </div>

      <div className="border-t border-hairline pt-8 grid gap-4 max-w-xl">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Name &amp; tagline</div>
        <div>
          <Label>Hotel name</Label>
          <Input className="mt-1.5" value={hotelName} onChange={(e) => setHotelName(e.target.value)} placeholder="Baraka Suites" />
        </div>
        <div>
          <Label>Tagline</Label>
          <Input className="mt-1.5" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="A quiet address on the coast." />
        </div>
      </div>

      <div className="border-t border-hairline pt-8">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Colors</div>
        <div className="mt-4 grid grid-cols-3 gap-4 max-w-md">
          {[
            ["Primary", primary, setPrimary],
            ["Secondary", secondary, setSecondary],
            ["Accent", accent, setAccent],
          ].map(([label, value, setter]) => (
            <div key={label as string}>
              <Label>{label as string}</Label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="color"
                  value={value as string}
                  onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                  className="h-9 w-9 shrink-0 border border-hairline cursor-pointer"
                />
                <span className="text-xs text-subtle font-mono">{value as string}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-hairline pt-8 grid gap-4 max-w-md">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Typography &amp; shape</div>
        <div>
          <Label>Typeface pairing</Label>
          <Select value={typography} onValueChange={setTypography}>
            <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TYPOGRAPHY_PAIRS.map((t) => (
                <SelectItem key={t} value={t}>{t}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label>Border radius</Label>
            <Select value={radius} onValueChange={(v) => setRadius(v as typeof radius)}>
              <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BORDER_RADII.map((r) => (
                  <SelectItem key={r} value={r}>{r}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Button style</Label>
            <Select value={buttonStyle} onValueChange={(v) => setButtonStyle(v as typeof buttonStyle)}>
              <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BUTTON_STYLES.map((b) => (
                  <SelectItem key={b} value={b}>{b}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </div>
  );
}
