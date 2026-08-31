import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Table2, Trash2, UtensilsCrossed } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listDiningAreas } from "@/lib/api/restaurant";
import { createTable, deleteTable, listTables, setTableStatus } from "@/lib/api/restaurant";
import type { RestaurantTableStatus } from "@/lib/api/restaurant";
import { listKitchenOrders } from "@/lib/api/kitchen";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/restaurant/tables")({
  head: () => ({ meta: [{ title: "Tables — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: TablesPage,
});

const STATUS_OPTIONS: RestaurantTableStatus[] = ["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING", "OUT_OF_SERVICE"];
const STATUS_TONE: Record<RestaurantTableStatus, string> = {
  AVAILABLE: "bg-primary text-primary-foreground",
  OCCUPIED: "bg-destructive/15 text-destructive",
  RESERVED: "bg-amber-500/15 text-amber-600",
  CLEANING: "bg-blue-500/15 text-blue-600",
  OUT_OF_SERVICE: "bg-subtle/20 text-subtle",
};

function TablesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({
    queryKey: ["restaurant", "dining-areas", filterPropertyId],
    queryFn: listDiningAreas,
    enabled: isReady,
  });
  const tables = useQuery({
    queryKey: ["restaurant", "tables", filterPropertyId],
    queryFn: () => listTables(),
    enabled: isReady,
  });
  // EPIC 1 gap-closure — "current order" and "assigned waiter" on a
  // table card: a table has no such field of its own, both are derived
  // from whichever KitchenOrder is still open against it.
  const orders = useQuery({
    queryKey: ["kitchen-orders", filterPropertyId],
    queryFn: () => listKitchenOrders(filterPropertyId),
    enabled: isReady,
  });
  const activeOrderByTableId = new Map(
    (orders.data ?? [])
      .filter((o) => o.restaurantTableId && !["PAID", "VOIDED", "CANCELLED"].includes(o.status))
      .map((o) => [o.restaurantTableId as string, o]),
  );

  const [diningAreaId, setDiningAreaId] = useState("");
  const [name, setName] = useState("");
  const [capacity, setCapacity] = useState("4");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["restaurant", "tables"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () => createTable({ diningAreaId, name, capacity: Number(capacity) }),
    onSuccess: () => {
      toast.success("Table added");
      setName("");
      invalidate();
    },
    onError,
  });
  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: RestaurantTableStatus }) => setTableStatus(id, status),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTable(id),
    onSuccess: () => {
      toast.success("Table removed");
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

  const areaRows = areas.data ?? [];
  const tableRows = tables.data ?? [];
  const groupedByArea = areaRows.map((area) => ({ area, tables: tableRows.filter((t) => t.diningAreaId === area.id) }));

  if (!areas.isLoading && areaRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <Table2 className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Tables</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a dining area first — every table belongs to one.</p>
          <Link to="/dashboard/restaurant/dining-areas" className="btn-primary mt-2">
            Go to Dining Areas
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Table2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Tables</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Grouped by dining area — set live floor status as it changes through service.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New table">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !diningAreaId) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Dining area</span>
              <select value={diningAreaId} onChange={(e) => setDiningAreaId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select an area</option>
                {areaRows.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Table name/number</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="T1" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Capacity</span>
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim() || !diningAreaId} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add table
            </button>
          </form>
        </Panel>

        <div className="grid gap-6">
          {groupedByArea.map(({ area, tables: areaTables }) => (
            <Panel key={area.id} title={area.name}>
              {areaTables.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No tables in this area yet.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 p-6 sm:grid-cols-3">
                  {areaTables.map((table) => {
                    const activeOrder = activeOrderByTableId.get(table.id);
                    return (
                    <div key={table.id} className="border border-hairline p-4">
                      <div className="flex items-center justify-between">
                        <div className="font-medium">{table.name}</div>
                        <button onClick={() => remove.mutate(table.id)} className="text-subtle hover:text-destructive">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="text-[11px] text-subtle">Seats {table.capacity}</div>
                      {activeOrder && (
                        <div className="mt-1.5 border-l-2 border-primary/40 pl-2 text-[11px]">
                          <div className="font-medium">{activeOrder.guestName}</div>
                          <div className="text-subtle">
                            {(activeOrder.items ?? []).length} item{(activeOrder.items ?? []).length === 1 ? "" : "s"} · {activeOrder.status.replace(/_/g, " ")}
                            {activeOrder.isOnHold && " · on hold"}
                          </div>
                          <div className="text-subtle">
                            Waiter: {activeOrder.takenByStaff?.fullName ?? "Unassigned"}
                          </div>
                        </div>
                      )}
                      <select
                        value={table.status}
                        onChange={(e) => changeStatus.mutate({ id: table.id, status: e.target.value as RestaurantTableStatus })}
                        className={`mt-3 w-full border-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[table.status]}`}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s.replace(/_/g, " ")}
                          </option>
                        ))}
                      </select>
                      <Link
                        to="/dashboard/kitchen"
                        search={{ tableId: table.id }}
                        className="btn-ghost mt-2 w-full justify-center text-xs"
                      >
                        <UtensilsCrossed className="h-3.5 w-3.5" /> Take order
                      </Link>
                    </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          ))}
        </div>
      </div>
    </OpsShell>
  );
}
