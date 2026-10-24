import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ListChecks } from "lucide-react";
import { useActiveBusinessUnits, useHasDerived } from "@/hooks/use-capabilities";
import { usePropertyContext } from "@/hooks/use-property-context";
import { accommodationKeys, getGuidedSetup } from "@/lib/api/accommodation";

// A gentle "pick up where you left off" bar for the Owner, shown while the guided setup is unfinished.
// It reads the same server-derived setup the guide shows, so it needs no stored state: finish a step
// anywhere in the product and the count here moves. Hidden once every required step is done, for people
// who are not the Owner, and whenever the setup cannot be read (it never shows an error of its own).
export function SetupBanner() {
  const isOwnerAdmin = useHasDerived("platform.ownerAdministration");
  const { filterPropertyId, properties, isLoading } = usePropertyContext();
  const propertyId = filterPropertyId ?? (properties.length === 1 ? properties[0].id : undefined);
  // Only businesses that run Accommodation have an Accommodation setup to finish.
  const { units } = useActiveBusinessUnits();
  const runsAccommodation = Boolean(units?.some((u) => u.id === "accommodation"));
  const setup = useQuery({
    queryKey: accommodationKeys.guidedSetup(propertyId ?? ""),
    queryFn: () => getGuidedSetup(propertyId!),
    enabled: isOwnerAdmin && !isLoading && Boolean(propertyId) && runsAccommodation,
    retry: false,
  });

  if (!isOwnerAdmin || !setup.data || setup.data.complete) return null;
  const next = setup.data.steps.find((s) => s.key === setup.data!.nextStepKey);
  return (
    <Link
      to="/dashboard/setup"
      className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-gold/40 bg-gold-soft/50 px-4 py-3 text-sm transition-colors hover:border-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      aria-label={`Finish setting up ${setup.data.propertyName}: ${setup.data.doneCount} of ${setup.data.total} steps done`}
    >
      <ListChecks className="h-4 w-4 shrink-0 text-gold-dark" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold text-ink">Finish setting up {setup.data.propertyName}</span>
        <span className="ml-2 text-subtle">
          {setup.data.doneCount} of {setup.data.total} steps done{next ? ` · next: ${next.title}` : ""}
        </span>
      </span>
      <span className="inline-flex items-center gap-1 font-semibold text-primary">
        Continue <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
