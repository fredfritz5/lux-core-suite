import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2, Search } from "lucide-react";
import { searchReservations } from "@/lib/api/reservations";

export function HeaderSearch({ dark }: { dark?: boolean }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const trimmed = query.trim();

  const results = useQuery({
    queryKey: ["header-search", trimmed],
    queryFn: () => searchReservations(trimmed),
    enabled: trimmed.length > 1,
  });

  return (
    <div className="relative flex-1 max-w-md">
      <div
        className={`flex items-center gap-3 px-4 h-10 border ${dark ? "border-white/10" : "border-hairline"}`}
      >
        <Search className="h-4 w-4 text-subtle shrink-0" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          className="bg-transparent outline-none text-sm flex-1 min-w-0"
          placeholder="Search reservations, guests, rooms…"
        />
      </div>

      {open && trimmed.length > 1 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-card border border-hairline shadow-lg max-h-80 overflow-y-auto">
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
                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-subtle">
                      {r.status.replace(/_/g, " ")}
                    </span>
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
