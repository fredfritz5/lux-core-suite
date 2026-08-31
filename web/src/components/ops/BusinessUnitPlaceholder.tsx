import type { ReactNode } from "react";

// Shared by every stub Business Unit's dashboard page (Spa, Restaurant,
// Gym, Conference & Events, Coffee Shop) — proves the registry can install
// and navigate to a non-Accommodation Business Unit without any real
// operational functionality existing yet. Deliberately a single static
// message, no data-fetching, no domain logic — implementing any of these
// for real is its own future Business Unit Epic.
export function BusinessUnitPlaceholder({ icon, name, description }: { icon: ReactNode; name: string; description: string }) {
  return (
    <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
      <div className="text-subtle">{icon}</div>
      <h2 className="font-sans text-lg font-semibold">{name} isn't built yet</h2>
      <p className="max-w-md text-sm text-subtle">
        {description} This Business Unit is registered on the platform — installable, visible in navigation, and
        access-controlled the same as any other — but no operational features exist for it yet.
      </p>
    </div>
  );
}
