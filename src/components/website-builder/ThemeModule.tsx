import { useState } from "react";
import { Check } from "lucide-react";
import { NotConnectedNotice } from "./NotConnectedNotice";

// A curated, fixed list on purpose — not a free-text font picker. Letting
// an owner paste any Google Font risks an ugly or illegible combination on
// a site guests are trying to book a room through; a short, considered
// shortlist is the actual product decision here, not a limitation to lift.
const PAIRS = [
  { name: "Cormorant Garamond + Inter", display: "'Cormorant Garamond', serif", body: "'Inter', sans-serif", current: true },
  { name: "Playfair Display + Work Sans", display: "'Playfair Display', serif", body: "'Work Sans', sans-serif", current: false },
  { name: "DM Serif Display + Manrope", display: "'DM Serif Display', serif", body: "'Manrope', sans-serif", current: false },
  { name: "Fraunces + Karla", display: "'Fraunces', serif", body: "'Karla', sans-serif", current: false },
];

export function ThemeModule() {
  const [selected, setSelected] = useState(PAIRS.find((p) => p.current)?.name ?? PAIRS[0].name);

  return (
    <div className="grid gap-6">
      <NotConnectedNotice />
      <div className="grid gap-4 sm:grid-cols-2 max-w-3xl">
        {PAIRS.map((p) => {
          const active = p.name === selected;
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => setSelected(p.name)}
              className={`text-left border p-5 transition ${active ? "border-primary bg-stone/40" : "border-hairline hover:border-primary/40"}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase tracking-widest text-subtle">{p.name}</span>
                {active && <Check className="h-4 w-4 text-primary" />}
              </div>
              <div className="mt-3 text-2xl" style={{ fontFamily: p.display }}>
                Where every stay unfolds.
              </div>
              <div className="mt-1.5 text-sm text-subtle" style={{ fontFamily: p.body }}>
                Real-time availability, direct from the property.
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
