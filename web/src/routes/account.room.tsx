import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, DoorOpen, KeyRound, Loader2, Maximize2, Users } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { listMyReservations } from "@/lib/api/guest-portal";
import { formatDate } from "@/lib/format";
import { BED_TYPE_LABELS, ROOM_AMENITY_GROUPS } from "@/lib/room-taxonomy";

export const Route = createFileRoute("/account/room")({
  head: () => ({
    meta: [{ title: "Your Room — Guest Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: RoomInfoPage,
});

function RoomInfoPage() {
  const { isLoading, isReady } = useRequireGuestAuth();

  const reservations = useQuery({
    queryKey: ["guest", "reservations"],
    queryFn: listMyReservations,
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell portal>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  const current = (reservations.data ?? []).find((r) => r.status === "CHECKED_IN");
  const roomType = current?.room?.roomType;

  return (
    <SiteShell portal>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <DoorOpen className="h-5 w-5 text-primary" />
          <div className="eyebrow">Your room</div>
        </div>

        {reservations.isLoading ? (
          <div className="mt-16 grid place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : !current || !roomType ? (
          <div className="mt-8 max-w-lg">
            <h1 className="display-lg">Room info becomes available once you're checked in.</h1>
            <p className="mt-4 text-subtle">
              Once front desk checks you in, everything about your room — layout, amenities, and
              your checkout time — shows up here.
            </p>
            <Link to="/account" className="btn-ghost mt-6 inline-flex">
              Back to portal
            </Link>
          </div>
        ) : (
          <>
            <h1 className="display-lg mt-3">{roomType.name}</h1>
            <p className="mt-2 text-subtle">
              Room {current.room?.label}
              {current.keyLabel ? ` · ${current.keyLabel}` : ""}
            </p>
            {roomType.description && (
              <p className="mt-6 max-w-2xl leading-relaxed">{roomType.description}</p>
            )}

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <InfoTile
                icon={<KeyRound className="h-4 w-4" />}
                label="Checkout"
                value={formatDate(current.checkOut)}
              />
              {roomType.numberOfBeds && (
                <InfoTile
                  icon={<BedDouble className="h-4 w-4" />}
                  label="Beds"
                  value={
                    roomType.bedConfiguration.length > 0
                      ? roomType.bedConfiguration.map((b) => BED_TYPE_LABELS[b]).join(", ")
                      : `${roomType.numberOfBeds}`
                  }
                />
              )}
              {roomType.maxOccupancy && (
                <InfoTile
                  icon={<Users className="h-4 w-4" />}
                  label="Max occupancy"
                  value={`${roomType.maxOccupancy} guests`}
                />
              )}
              {roomType.sizeSqm && (
                <InfoTile
                  icon={<Maximize2 className="h-4 w-4" />}
                  label="Room size"
                  value={`${roomType.sizeSqm} m²`}
                />
              )}
            </div>

            {roomType.amenities.length > 0 && (
              <div className="mt-12">
                <h2 className="font-display text-xl">In your room</h2>
                <div className="mt-6 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
                  {ROOM_AMENITY_GROUPS.map((group) => {
                    const present = group.amenities.filter((a) => roomType.amenities.includes(a));
                    if (present.length === 0) return null;
                    return (
                      <div key={group.label}>
                        <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">
                          {group.label}
                        </div>
                        <ul className="mt-2 grid gap-1 text-sm text-foreground">
                          {present.map((a) => (
                            <li key={a}>
                              {a
                                .replace(/_/g, " ")
                                .toLowerCase()
                                .replace(/^./, (c) => c.toUpperCase())}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(roomType.smokingAllowed ||
              roomType.petsAllowed ||
              roomType.partiesAllowed ||
              roomType.cancellationPolicy) && (
              <div className="mt-12 border-t border-hairline pt-8">
                <h2 className="font-display text-xl">Good to know</h2>
                <ul className="mt-4 grid gap-1.5 text-sm text-subtle">
                  <li>
                    {roomType.smokingAllowed
                      ? "Smoking permitted in this room"
                      : "Non-smoking room"}
                  </li>
                  <li>{roomType.petsAllowed ? "Pets welcome" : "Pets not permitted"}</li>
                  <li>
                    {roomType.partiesAllowed ? "Parties/events permitted" : "No parties or events"}
                  </li>
                  {roomType.cancellationPolicy && <li>{roomType.cancellationPolicy}</li>}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </SiteShell>
  );
}

function InfoTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="bg-card border border-hairline p-5">
      <div className="flex items-center gap-2 text-primary">
        {icon}
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">{label}</span>
      </div>
      <div className="mt-2 font-display text-lg">{value}</div>
    </div>
  );
}
