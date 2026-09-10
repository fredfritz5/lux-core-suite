import type { ReactNode } from "react";

// Shared by every stub Business Unit's dashboard page (Spa, Restaurant,
// Gym, Conference & Events, Coffee Shop) — proves the registry can install
// and navigate to a non-Accommodation Business Unit without any real
// operational functionality existing yet. Deliberately a single static
// message, no data-fetching, no domain logic — implementing any of these
// for real is its own future Business Unit Epic.
export function BusinessUnitPlaceholder({ icon, name, description }: { icon: ReactNode; name: string; description: string }) {
  return (
    <div className="relative mt-16 flex flex-col items-center gap-3 overflow-hidden rounded-xl border border-hairline bg-card p-16 text-center shadow-[var(--shadow-sm)]">
      <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-[var(--gradient-brass)]" />
      <div className="grid h-14 w-14 place-items-center rounded-full bg-primary-wash text-primary ring-1 ring-gold/30">{icon}</div>
      <h2 className="font-display text-2xl tracking-[0.02em] text-ink">{name} isn't built yet</h2>
      <p className="max-w-md text-sm text-subtle">
        {description} This Business Unit is registered on the platform (installable, visible in navigation, and
        access-controlled the same as any other), but no operational features exist for it yet.
      </p>
    </div>
  );
}
