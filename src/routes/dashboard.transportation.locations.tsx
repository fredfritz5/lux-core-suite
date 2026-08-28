import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MapPin, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createLocation, deleteLocation, listLocations, updateLocation } from "@/lib/api/transportationLocations";
import type { TransferLocationType } from "@/lib/api/transportationLocations";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/transportation/locations")({
  head: () => ({ meta: [{ title: "Locations — Transportation" }, { name: "robots", content: "noindex" }] }),
  component: LocationsPage,
});

const TYPE_LABEL: Record<TransferLocationType, string> = {
  PICKUP: "Pickup",
  DROPOFF: "Dropoff",
  AIRPORT: "Airport",
  OTHER: "Other",
};

function LocationsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const locations = useQuery({
    queryKey: ["transportation", "locations", filterPropertyId],
    queryFn: listLocations,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [type, setType] = useState<TransferLocationType>("OTHER");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transportation", "locations"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createLocation({ name, address: address || undefined, type }),
    onSuccess: () => {
      toast.success("Location added");
      setName("");
      setAddress("");
      invalidate();
    },
    onError,
  });
  const changeType = useMutation({
    mutationFn: ({ id, type: t }: { id: string; type: TransferLocationType }) => updateLocation(id, { type: t }),
    onSuccess: invalidate,
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateLocation(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteLocation(id),
    onSuccess: () => {
      toast.success("Location removed");
      invalidate();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "This location is used by one or more services. Update or remove those first."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = locations.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <MapPin className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Locations</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        A location like "JKIA Airport" can serve as either a pickup or a dropoff point on different services — the type here is just a label for
        filtering, not a restriction.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New location">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="JKIA Airport" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Address (optional)</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value as TransferLocationType)} className="border border-hairline bg-background px-3 py-2">
                {(Object.keys(TYPE_LABEL) as TransferLocationType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add location
            </button>
          </form>
        </Panel>

        <Panel title="Locations">
          {locations.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No locations yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((location) => {
                const usageCount = (location._count?.pickupServices ?? 0) + (location._count?.dropoffServices ?? 0);
                return (
                  <div key={location.id} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="font-medium">{location.name}</div>
                      <div className="text-[11px] text-subtle">
                        {location.address ?? "No address"} · used by {usageCount} service{usageCount === 1 ? "" : "s"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={location.type}
                        onChange={(e) => changeType.mutate({ id: location.id, type: e.target.value as TransferLocationType })}
                        className="border border-hairline bg-background px-2 py-1 text-xs"
                      >
                        {(Object.keys(TYPE_LABEL) as TransferLocationType[]).map((t) => (
                          <option key={t} value={t}>
                            {TYPE_LABEL[t]}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => toggle.mutate({ id: location.id, isActive: !location.isActive })}
                        className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                          location.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                        }`}
                      >
                        {location.isActive ? "Active" : "Inactive"}
                      </button>
                      <button
                        onClick={() => remove.mutate(location.id)}
                        disabled={remove.isPending || usageCount > 0}
                        title={usageCount > 0 ? "Update or remove services using this location first" : "Delete"}
                        className="text-subtle hover:text-destructive disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
