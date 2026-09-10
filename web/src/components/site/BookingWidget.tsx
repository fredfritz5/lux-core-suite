import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { useNavigate, useParams } from "@tanstack/react-router";

function defaultDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function BookingWidget({ floating = false }: { floating?: boolean }) {
  const { tenantSlug } = useParams({ strict: false }) as { tenantSlug?: string };
  const navigate = useNavigate();
  const [checkIn, setCheckIn] = useState(defaultDate(1));
  const [checkOut, setCheckOut] = useState(defaultDate(3));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // book.tsx has its own real room-type picker for these dates
        // (availability grid, prices, "Select") — no separate rooms-
        // browse page needed as a detour before it.
        navigate({ to: `/${tenantSlug}/guest/book`, search: { checkIn, checkOut } });
      }}
      className={`bg-card border border-hairline shadow-[var(--shadow-lift)] rounded-sm ${
        floating ? "backdrop-blur-md bg-white/95" : ""
      }`}
    >
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] divide-y md:divide-y-0 md:divide-x divide-hairline">
        <Field
          icon={<CalendarDays className="h-4 w-4" />}
          label="Arrival"
          value={checkIn}
          onChange={setCheckIn}
        />
        <Field
          icon={<CalendarDays className="h-4 w-4" />}
          label="Departure"
          value={checkOut}
          onChange={setCheckOut}
        />
        <div className="p-3 md:p-4 flex items-stretch">
          <button type="submit" className="btn-primary w-full md:w-auto md:px-10">
            Check availability
          </button>
        </div>
      </div>
    </form>
  );
}

function Field({
  icon,
  label,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-left px-6 py-5 hover:bg-stone/60 transition cursor-pointer">
      <div className="flex items-center gap-2 text-subtle text-[11px] tracking-[0.2em] uppercase">
        {icon}
        {label}
      </div>
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full bg-transparent outline-none font-display text-xl text-foreground"
      />
    </label>
  );
}
