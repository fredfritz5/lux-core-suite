import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Route as RouteIcon, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listServiceCategories, createService, deleteService, listServices, updateService } from "@/lib/api/transportationServices";
import { listLocations } from "@/lib/api/transportationLocations";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/transportation/services")({
  head: () => ({ meta: [{ title: "Services — Transportation" }, { name: "robots", content: "noindex" }] }),
  component: ServicesPage,
});

function ServicesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const categories = useQuery({
    queryKey: ["transportation", "service-categories", filterPropertyId],
    queryFn: listServiceCategories,
    enabled: isReady,
  });
  const locations = useQuery({
    queryKey: ["transportation", "locations", filterPropertyId],
    queryFn: listLocations,
    enabled: isReady,
  });
  const [categoryFilter, setCategoryFilter] = useState("");
  const services = useQuery({
    queryKey: ["transportation", "services", categoryFilter, filterPropertyId],
    queryFn: () => listServices(categoryFilter || undefined),
    enabled: isReady,
  });

  const [categoryId, setCategoryId] = useState("");
  const [pickupLocationId, setPickupLocationId] = useState("");
  const [dropoffLocationId, setDropoffLocationId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [estimatedDurationMinutes, setEstimatedDurationMinutes] = useState("");
  const [capacity, setCapacity] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transportation", "services"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () =>
      createService({
        categoryId,
        pickupLocationId: pickupLocationId || undefined,
        dropoffLocationId: dropoffLocationId || undefined,
        name,
        price: Number(price),
        estimatedDurationMinutes: estimatedDurationMinutes ? Number(estimatedDurationMinutes) : undefined,
        capacity: capacity ? Number(capacity) : undefined,
      }),
    onSuccess: () => {
      toast.success("Service created");
      setName("");
      setPrice("");
      setEstimatedDurationMinutes("");
      setCapacity("");
      invalidate();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { isAvailable?: boolean } }) => updateService(id, patch),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteService(id),
    onSuccess: () => {
      toast.success("Service removed");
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

  const categoryRows = categories.data ?? [];
  const locationRows = locations.data ?? [];
  const serviceRows = services.data ?? [];

  if (!categories.isLoading && categoryRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <RouteIcon className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Services</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a service category first — every service belongs to one.</p>
          <Link to="/dashboard/transportation/service-categories" className="btn-primary mt-2">
            Go to Categories
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <RouteIcon className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Services</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Pickup and dropoff are optional — a fixed airport route usually has both, but an hourly charter often has neither.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New service">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !categoryId || !price) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Category</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a category</option>
                {categoryRows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="JKIA to CBD" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Pickup (optional)</span>
                <select value={pickupLocationId} onChange={(e) => setPickupLocationId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                  <option value="">None</option>
                  {locationRows.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Dropoff (optional)</span>
                <select value={dropoffLocationId} onChange={(e) => setDropoffLocationId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                  <option value="">None</option>
                  {locationRows.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Price</span>
                <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Duration (min)</span>
                <input type="number" min={1} value={estimatedDurationMinutes} onChange={(e) => setEstimatedDurationMinutes(e.target.value)} placeholder="Optional" className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Capacity</span>
                <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Optional" className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>
            <button type="submit" disabled={create.isPending || !name.trim() || !categoryId || !price} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add service
            </button>
          </form>
        </Panel>

        <Panel
          title="Services"
          action={
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="border border-hairline bg-background px-2 py-1 text-xs">
              <option value="">All categories</option>
              {categoryRows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          }
        >
          {services.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : serviceRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No services yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {serviceRows.map((service) => (
                <div key={service.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{service.name}</div>
                    <div className="text-[11px] text-subtle">
                      {currency(Number(service.price))}
                      {service.estimatedDurationMinutes ? ` · ${service.estimatedDurationMinutes} min` : ""}
                      {service.capacity ? ` · up to ${service.capacity}` : ""} · {service.category?.name}
                      {service.pickupLocation ? ` · from ${service.pickupLocation.name}` : ""}
                      {service.dropoffLocation ? ` · to ${service.dropoffLocation.name}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggle.mutate({ id: service.id, patch: { isAvailable: !service.isAvailable } })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        service.isAvailable ? "bg-primary text-primary-foreground" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {service.isAvailable ? "Available" : "Unavailable"}
                    </button>
                    <button onClick={() => remove.mutate(service.id)} className="text-subtle hover:text-destructive">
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
