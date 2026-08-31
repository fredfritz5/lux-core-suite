import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MapPinned, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import {
  assignDiningAreaStaff,
  createDiningArea,
  deleteDiningArea,
  listDiningAreas,
  updateDiningArea,
  type RestaurantAreaLocation,
  type RestaurantAreaView,
  type RestaurantDiningAreaAmenity,
} from "@/lib/api/restaurant";
import { listStaff } from "@/lib/api/staff";
import { ApiError } from "@/lib/api/client";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const RESTAURANT_AREA_LOCATION_LABELS: Record<RestaurantAreaLocation, string> = {
  INDOOR: "Indoor",
  OUTDOOR: "Outdoor",
  TERRACE: "Terrace",
  GARDEN: "Garden",
  POOLSIDE: "Poolside",
  ROOFTOP: "Rooftop",
};

const RESTAURANT_AREA_VIEW_LABELS: Record<RestaurantAreaView, string> = {
  OCEAN: "Ocean",
  GARDEN: "Garden",
  POOL: "Pool",
  CITY: "City",
  MOUNTAIN: "Mountain",
  NONE: "None",
};

const RESTAURANT_DINING_AREA_AMENITY_LABELS: Record<RestaurantDiningAreaAmenity, string> = {
  OUTDOOR_SEATING: "Outdoor seating",
  PRIVATE_DINING: "Private dining",
  WHEELCHAIR_ACCESSIBLE: "Wheelchair accessible",
  AIR_CONDITIONING: "Air conditioning",
  WIFI: "Wi-Fi",
  SCENIC_VIEW: "Scenic view",
};

export const Route = createFileRoute("/dashboard/restaurant/dining-areas")({
  head: () => ({ meta: [{ title: "Dining Areas — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: DiningAreasPage,
});

function DiningAreasPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({
    queryKey: ["restaurant", "dining-areas", filterPropertyId],
    queryFn: listDiningAreas,
    enabled: isReady,
  });
  const staff = useQuery({
    queryKey: ["staff", filterPropertyId, "restaurant"],
    queryFn: () => listStaff(filterPropertyId, "restaurant"),
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState<RestaurantAreaLocation | "">("");
  const [view, setView] = useState<RestaurantAreaView | "">("");
  const [amenities, setAmenities] = useState<RestaurantDiningAreaAmenity[]>([]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "dining-areas"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const toggleAmenity = (a: RestaurantDiningAreaAmenity) =>
    setAmenities((prev) => (prev.includes(a) ? prev.filter((v) => v !== a) : [...prev, a]));

  const create = useMutation({
    mutationFn: () =>
      createDiningArea({
        name,
        description: description || undefined,
        location: location || undefined,
        view: view || undefined,
        amenities,
      }),
    onSuccess: () => {
      toast.success("Dining area created");
      setName("");
      setDescription("");
      setLocation("");
      setView("");
      setAmenities([]);
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateDiningArea(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteDiningArea(id),
    onSuccess: () => {
      toast.success("Dining area removed");
      invalidate();
    },
    onError,
  });
  // Phase 2 (staff-linking pattern extension, 2026-08-31) — "a waiter
  // should be assignable to a section" from the brief.
  const assignStaff = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string | null }) => assignDiningAreaStaff(id, staffId),
    onSuccess: invalidate,
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = areas.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <MapPinned className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Dining Areas</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Main Dining, Terrace, Rooftop, Poolside, Private Dining — however your restaurant is laid out.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New dining area">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Terrace" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Description (optional)</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Location (optional)</span>
              <Select value={location} onValueChange={(v) => setLocation(v as RestaurantAreaLocation)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select location" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(RESTAURANT_AREA_LOCATION_LABELS) as RestaurantAreaLocation[]).map((l) => (
                    <SelectItem key={l} value={l}>
                      {RESTAURANT_AREA_LOCATION_LABELS[l]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">View (optional)</span>
              <Select value={view} onValueChange={(v) => setView(v as RestaurantAreaView)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select view" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(RESTAURANT_AREA_VIEW_LABELS) as RestaurantAreaView[]).map((v) => (
                    <SelectItem key={v} value={v}>
                      {RESTAURANT_AREA_VIEW_LABELS[v]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <div className="grid gap-1.5 text-sm">
              <span className="text-subtle">Amenities</span>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(RESTAURANT_DINING_AREA_AMENITY_LABELS) as RestaurantDiningAreaAmenity[]).map((a) => (
                  <label key={a} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={amenities.includes(a)} onCheckedChange={() => toggleAmenity(a)} />
                    {RESTAURANT_DINING_AREA_AMENITY_LABELS[a]}
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add dining area
            </button>
          </form>
        </Panel>

        <Panel title="Dining areas">
          {areas.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No dining areas yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((area) => (
                <div key={area.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{area.name}</div>
                    <div className="text-[11px] text-subtle">
                      {area._count?.tables ?? 0} table{area._count?.tables === 1 ? "" : "s"}
                      {area.description ? ` · ${area.description}` : ""}
                    </div>
                    <label className="mt-1.5 flex items-center gap-2 text-[11px] text-subtle">
                      <span>Staff:</span>
                      <select
                        value={area.assignedStaffId ?? ""}
                        onChange={(e) => assignStaff.mutate({ id: area.id, staffId: e.target.value || null })}
                        className="border border-hairline bg-background px-1.5 py-0.5"
                      >
                        <option value="">Not assigned</option>
                        {(staff.data ?? []).map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.fullName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleActive.mutate({ id: area.id, isActive: !area.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        area.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {area.isActive ? "Active" : "Inactive"}
                    </button>
                    <button
                      onClick={() => remove.mutate(area.id)}
                      disabled={remove.isPending || (area._count?.tables ?? 0) > 0}
                      title={(area._count?.tables ?? 0) > 0 ? "Remove this area's tables first" : "Delete"}
                      className="text-subtle hover:text-destructive disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
