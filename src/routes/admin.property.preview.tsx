import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { getMyTenant, listRoomTypes } from "@/lib/api/tenants";
import { listFacilities } from "@/lib/api/facilities";
import { currency } from "@/lib/format";
import type { FacilityType } from "@/lib/api/types";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/property/preview")({
  component: PropertyPreview,
});

const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Restaurant table",
  OTHER: "Facility",
};

// Not the real guest site — a same-visual-language stand-in an admin can
// look at before they've connected a real domain (the guest site itself
// only renders on a tenant's own connected domain, so there's otherwise no
// way to see it at all pre-domain). Pulls the exact same rooms/facilities
// data through the authenticated admin API instead of the public,
// domain-resolved one.
function PropertyPreview() {
  const { selectedPropertyId } = usePropertyContext();
  const tenant = useQuery({ queryKey: ["tenant", "me"], queryFn: getMyTenant });
  const roomTypes = useQuery({
    queryKey: ["room-types", selectedPropertyId],
    queryFn: () => listRoomTypes(selectedPropertyId),
  });
  const facilities = useQuery({
    queryKey: ["facilities", selectedPropertyId],
    queryFn: () => listFacilities(selectedPropertyId),
  });

  const isLoading = tenant.isLoading || roomTypes.isLoading || facilities.isLoading;
  const propertyName = tenant.data?.name ?? "Your property";

  if (isLoading) {
    return (
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <div className="sticky top-0 z-20 border-b border-border bg-secondary/97 px-6 py-3 backdrop-blur-xl md:px-10">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/admin/property">
              <PrimaryButton variant="ghost-dark" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Property
              </PrimaryButton>
            </Link>
            <span className="text-xs text-white/70">
              Preview only — this is roughly what guests will see once a domain is connected. Not your live site.
            </span>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1400px] px-6 py-16 md:px-10">
        <div className="max-w-2xl">
          <div className="text-eyebrow">Preview</div>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-[-0.03em] md:text-5xl">
            {propertyName}
          </h1>
          <p className="mt-4 text-base text-muted-foreground">
            Reserve directly with the property. Real-time availability, instant confirmation, and settlement via
            M-Pesa or card — no booking fees.
          </p>
        </div>

        <section className="mt-20">
          <div className="mb-10">
            <div className="text-eyebrow">Accommodation</div>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-[-0.03em] md:text-4xl">
              Choose your room
            </h2>
          </div>
          {(roomTypes.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No room types published yet.</p>
          ) : (
            <div className="grid gap-8 md:grid-cols-3">
              {(roomTypes.data ?? []).map((r) => (
                <article
                  key={r.id}
                  className="flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card p-8 shadow-elegant"
                >
                  <div>
                    <div className="text-eyebrow text-primary/70">Suite</div>
                    <div className="mt-3 font-display text-2xl font-semibold tracking-tight text-foreground">
                      {r.name}
                    </div>
                  </div>
                  <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">From</div>
                      <div className="mt-1 font-display text-3xl font-semibold tracking-tight text-foreground">
                        {currency(r.basePrice)}
                        <span className="ml-1 text-sm font-normal text-muted-foreground">/ night</span>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {(facilities.data ?? []).length > 0 && (
          <section className="mt-20">
            <div className="mb-10">
              <div className="text-eyebrow">Facilities</div>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-[-0.03em] md:text-4xl">
                Book a space
              </h2>
            </div>
            <div className="grid gap-8 md:grid-cols-3">
              {(facilities.data ?? []).map((f) => (
                <article
                  key={f.id}
                  className="flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card p-8 shadow-elegant"
                >
                  <div>
                    <div className="text-eyebrow text-primary/70">{FACILITY_TYPE_LABELS[f.type]}</div>
                    <div className="mt-3 font-display text-2xl font-semibold tracking-tight text-foreground">
                      {f.name}
                    </div>
                    {f.capacity && <p className="mt-2 text-sm text-muted-foreground">Up to {f.capacity} people</p>}
                  </div>
                  <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Price</div>
                      <div className="mt-1 font-display text-3xl font-semibold tracking-tight text-foreground">
                        {currency(f.basePrice)}
                        {f.pricingMode === "HOURLY" && (
                          <span className="ml-1 text-sm font-normal text-muted-foreground">/ hour</span>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <GlassPanel className="mt-20 flex items-center gap-3 p-6">
          <p className="text-sm text-muted-foreground">
            This preview won't include your final branding/theme customization or the real booking flow — it's a
            content check, not a pixel-perfect replica of the live site.
          </p>
        </GlassPanel>
      </div>
    </div>
  );
}
