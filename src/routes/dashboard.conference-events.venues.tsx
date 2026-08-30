import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2, Plus, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import {
  createVenue,
  deleteVenue,
  listVenues,
  updateVenue,
  addSeatingConfiguration,
  removeSeatingConfiguration,
  type ConferenceVenue,
  type ConferenceVenueAmenity,
} from "@/lib/api/conferenceEvents";
import { ApiError } from "@/lib/api/client";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/conference-events/venues")({
  head: () => ({ meta: [{ title: "Venues — Conference & Events" }, { name: "robots", content: "noindex" }] }),
  component: VenuesPage,
});

const CONFERENCE_VENUE_AMENITY_LABELS: Record<ConferenceVenueAmenity, string> = {
  PROJECTOR: "Projector",
  LED_SCREEN: "LED screen",
  PA_SYSTEM: "PA system",
  MICROPHONES: "Microphones",
  STAGE: "Stage",
  SOUND_MIXER: "Sound mixer",
  LIGHTING: "Lighting",
  WIFI: "WiFi",
  AIR_CONDITIONING: "Air conditioning",
  POWER_BACKUP: "Power backup",
  WHEELCHAIR_ACCESSIBLE: "Wheelchair accessible",
  RECORDING_AVAILABLE: "Recording available",
  CATERING_AVAILABLE: "Catering available",
  EXTERNAL_CATERING_ALLOWED: "External catering allowed",
};

function VenuesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const venues = useQuery({
    queryKey: ["conference-events", "venues", filterPropertyId],
    queryFn: listVenues,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [capacity, setCapacity] = useState("");
  const [amenities, setAmenities] = useState<ConferenceVenueAmenity[]>([]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["conference-events", "venues"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");
  const toggleAmenity = (a: ConferenceVenueAmenity) =>
    setAmenities((prev) => (prev.includes(a) ? prev.filter((v) => v !== a) : [...prev, a]));

  const create = useMutation({
    mutationFn: () =>
      createVenue({ name, description: description || undefined, capacity: Number(capacity), amenities }),
    onSuccess: () => {
      toast.success("Venue created");
      setName("");
      setDescription("");
      setCapacity("");
      setAmenities([]);
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateVenue(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteVenue(id),
    onSuccess: () => {
      toast.success("Venue removed");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = venues.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Conference & Events · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CalendarRange className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Venues</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Each venue can have several seating configurations — the same hall might seat 200 theatre-style, 100 classroom-style, or 30 boardroom-style.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New venue">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !capacity) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Grand Ballroom" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Description (optional)</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Nominal capacity</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid gap-1.5 text-sm">
              <span className="text-subtle">Amenities</span>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(CONFERENCE_VENUE_AMENITY_LABELS) as ConferenceVenueAmenity[]).map((a) => (
                  <label key={a} className="flex items-center gap-2 text-xs">
                    <Checkbox checked={amenities.includes(a)} onCheckedChange={() => toggleAmenity(a)} />
                    {CONFERENCE_VENUE_AMENITY_LABELS[a]}
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim() || !capacity} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add venue
            </button>
          </form>
        </Panel>

        <Panel title="Venues">
          {venues.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No venues yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((venue) => (
                <VenueRow
                  key={venue.id}
                  venue={venue}
                  onToggleActive={() => toggleActive.mutate({ id: venue.id, isActive: !venue.isActive })}
                  onDelete={() => remove.mutate(venue.id)}
                  invalidate={invalidate}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function VenueRow({
  venue,
  onToggleActive,
  onDelete,
  invalidate,
}: {
  venue: ConferenceVenue;
  onToggleActive: () => void;
  onDelete: () => void;
  invalidate: () => void;
}) {
  const [configName, setConfigName] = useState("");
  const [configCapacity, setConfigCapacity] = useState("");
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const addConfig = useMutation({
    mutationFn: () => addSeatingConfiguration(venue.id, { name: configName, capacity: Number(configCapacity) }),
    onSuccess: () => {
      setConfigName("");
      setConfigCapacity("");
      invalidate();
    },
    onError,
  });
  const removeConfig = useMutation({
    mutationFn: (configId: string) => removeSeatingConfiguration(venue.id, configId),
    onSuccess: invalidate,
    onError,
  });

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">{venue.name}</div>
          <div className="text-[11px] text-subtle">
            Capacity {venue.capacity}
            {venue.description ? ` · ${venue.description}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Dialog>
            <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="font-sans">Photo — {venue.name}</DialogTitle>
              </DialogHeader>
              <MediaUploader category="CONFERENCE_VENUE" linkedToId={venue.id} label="Photo" />
            </DialogContent>
          </Dialog>
          <button
            onClick={onToggleActive}
            className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
              venue.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
            }`}
          >
            {venue.isActive ? "Active" : "Inactive"}
          </button>
          <button onClick={onDelete} className="text-subtle hover:text-destructive">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 pl-2">
        {venue.seatingConfigurations.length > 0 && (
          <div className="grid gap-1.5">
            {venue.seatingConfigurations.map((config) => (
              <div key={config.id} className="flex items-center justify-between text-xs text-subtle">
                <span>
                  {config.name} · {config.capacity} seats
                </span>
                <button onClick={() => removeConfig.mutate(config.id)} className="text-subtle hover:text-destructive">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          <input
            value={configName}
            onChange={(e) => setConfigName(e.target.value)}
            placeholder="Theatre, Classroom, Boardroom…"
            className="flex-1 border border-hairline bg-background px-2 py-1 text-xs"
          />
          <input
            type="number"
            min={1}
            value={configCapacity}
            onChange={(e) => setConfigCapacity(e.target.value)}
            placeholder="Seats"
            className="w-20 border border-hairline bg-background px-2 py-1 text-xs"
          />
          <button
            onClick={() => configName.trim() && configCapacity && addConfig.mutate()}
            disabled={!configName.trim() || !configCapacity || addConfig.isPending}
            className="btn-ghost text-xs disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
