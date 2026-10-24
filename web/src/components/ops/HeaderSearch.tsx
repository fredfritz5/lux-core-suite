import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2, Search } from "lucide-react";
import { searchReservations } from "@/lib/api/reservations";
import { useActiveBusinessUnits, useCapabilities } from "@/hooks/use-capabilities";
import { can } from "@/lib/capabilities/model";
import { useIsMobile } from "@/hooks/use-mobile";

// WP-8A2 — the header search reads GET /reservations/search, which the
// backend gates with accommodation.reservations.view behind the
// Accommodation installation gate (WP-8A1). It is only offered to users
// who hold that capability at a branch where Accommodation is active;
// everyone else (Kitchen, Laundry, Security, Housekeeping, a
// Restaurant-only tenant) gets an empty spacer instead of a box that can
// only ever answer 403.
export function HeaderSearch({ dark }: { dark?: boolean }) {
  const snapshot = useCapabilities();
  const { units } = useActiveBusinessUnits();
  const allowed = can(snapshot, "accommodation.reservations.view") && Boolean(units?.some((u) => u.id === "accommodation"));
  if (!allowed) return <div className="flex-1" aria-hidden="true" />;
  return <ReservationSearch dark={dark} />;
}

function ReservationSearch({ dark }: { dark?: boolean }) {
  const isMobile = useIsMobile();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const trimmed = query.trim();

  const results = useQuery({
    queryKey: ["header-search", trimmed],
    queryFn: () => searchReservations(trimmed),
    enabled: trimmed.length > 1,
  });

  return (
    <div className="relative max-w-md flex-1">
      <div className={`flex h-10 items-center gap-3 rounded-md border px-3 transition-colors focus-within:border-harbor focus-within:ring-2 focus-within:ring-harbor/15 ${dark ? "border-white/10 bg-white/5" : "border-hairline bg-surface-secondary"}`}>
        <Search className="h-4 w-4 text-subtle shrink-0" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          placeholder={isMobile ? "Search…" : "Search bookings, guests, rooms"}
          title="Search reservations, guests and rooms"
          aria-label="Search reservations, guests, and rooms"
        />
      </div>

      {open && trimmed.length > 1 && (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-md border border-hairline bg-card shadow-[var(--shadow-md)]">
          {results.isLoading ? (
            <div className="grid h-16 place-items-center">
              <Loader2 className="h-4 w-4 animate-spin text-subtle" />
            </div>
          ) : (results.data ?? []).length === 0 ? (
            <p className="p-4 text-sm text-subtle">No matches for "{trimmed}".</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(results.data ?? []).slice(0, 8).map((r) => (
                <li key={r.id}>
                  <Link
                    to="/dashboard/reservations"
                    className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-stone/60 transition"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{r.guest?.name}</div>
                      <div className="text-[11px] text-subtle">
                        {r.room?.roomType?.name} · Room {r.room?.label} · {r.guest?.phone}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-subtle">{r.status.replace(/_/g, " ")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
