import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Armchair, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listAreas, listTables, createTable, deleteTable, listSeats, createSeat, deleteSeat } from "@/lib/api/bar";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/bar/seating")({
  head: () => ({ meta: [{ title: "Seating — Bar & Lounge" }, { name: "robots", content: "noindex" }] }),
  component: SeatingPage,
});

function SeatingPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({ queryKey: ["bar", "areas", filterPropertyId], queryFn: listAreas, enabled: isReady });
  const tables = useQuery({
    queryKey: ["bar", "tables", filterPropertyId],
    queryFn: () => listTables(),
    enabled: isReady,
  });
  const seats = useQuery({
    queryKey: ["bar", "seats", filterPropertyId],
    queryFn: () => listSeats(),
    enabled: isReady,
  });

  const [areaId, setAreaId] = useState("");
  const [tableName, setTableName] = useState("");
  const [tableCapacity, setTableCapacity] = useState("4");
  const [seatName, setSeatName] = useState("");

  const invalidateTables = () => queryClient.invalidateQueries({ queryKey: ["bar", "tables"] });
  const invalidateSeats = () => queryClient.invalidateQueries({ queryKey: ["bar", "seats"] });
  const invalidateAreas = () => queryClient.invalidateQueries({ queryKey: ["bar", "areas"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const createTableMutation = useMutation({
    mutationFn: () => createTable({ areaId, name: tableName, capacity: Number(tableCapacity) || 1 }),
    onSuccess: () => {
      toast.success("Table added");
      setTableName("");
      invalidateTables();
      invalidateAreas();
    },
    onError,
  });
  const removeTable = useMutation({
    mutationFn: (id: string) => deleteTable(id),
    onSuccess: () => {
      invalidateTables();
      invalidateAreas();
    },
    onError,
  });

  const createSeatMutation = useMutation({
    mutationFn: () => createSeat({ areaId, name: seatName }),
    onSuccess: () => {
      toast.success("Bar seat added");
      setSeatName("");
      invalidateSeats();
      invalidateAreas();
    },
    onError,
  });
  const removeSeat = useMutation({
    mutationFn: (id: string) => deleteSeat(id),
    onSuccess: () => {
      invalidateSeats();
      invalidateAreas();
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

  if (!areas.isLoading && areaRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <Armchair className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Seating</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create an area first — every table and seat belongs to one.</p>
          <Link to="/dashboard/bar/areas" className="btn-primary mt-2">
            Go to Areas
          </Link>
        </div>
      </OpsShell>
    );
  }

  const effectiveAreaId = areaId || areaRows[0]?.id || "";
  const tableRows = (tables.data ?? []).filter((t) => t.areaId === effectiveAreaId);
  const seatRows = (seats.data ?? []).filter((s) => s.areaId === effectiveAreaId);

  return (
    <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Armchair className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Seating</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Tables (regular seating) and bar seats (counter stools) — two genuinely different guest experiences.</p>

      <div className="mt-6">
        <label className="grid max-w-xs gap-1.5 text-sm">
          <span className="text-subtle">Area</span>
          <select
            value={effectiveAreaId}
            onChange={(e) => setAreaId(e.target.value)}
            className="border border-hairline bg-background px-3 py-2"
          >
            {areaRows.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Tables">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!tableName.trim() || !effectiveAreaId) return;
              createTableMutation.mutate();
            }}
            className="flex items-end gap-2 p-4 border-b border-hairline"
          >
            <label className="grid flex-1 gap-1.5 text-xs">
              <span className="text-subtle">Name</span>
              <input value={tableName} onChange={(e) => setTableName(e.target.value)} placeholder="T1" className="border border-hairline bg-background px-2 py-1.5 text-sm" />
            </label>
            <label className="grid w-20 gap-1.5 text-xs">
              <span className="text-subtle">Capacity</span>
              <input
                type="number"
                min={1}
                value={tableCapacity}
                onChange={(e) => setTableCapacity(e.target.value)}
                className="border border-hairline bg-background px-2 py-1.5 text-sm"
              />
            </label>
            <button type="submit" disabled={createTableMutation.isPending || !tableName.trim()} className="btn-primary text-xs disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
          {tableRows.length === 0 ? (
            <p className="p-6 text-center text-sm text-subtle">No tables in this area yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {tableRows.map((table) => (
                <div key={table.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{table.name}</div>
                    <div className="text-[11px] text-subtle">Seats {table.capacity}</div>
                  </div>
                  <button onClick={() => removeTable.mutate(table.id)} className="text-subtle hover:text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Bar Seats">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!seatName.trim() || !effectiveAreaId) return;
              createSeatMutation.mutate();
            }}
            className="flex items-end gap-2 p-4 border-b border-hairline"
          >
            <label className="grid flex-1 gap-1.5 text-xs">
              <span className="text-subtle">Name / number</span>
              <input value={seatName} onChange={(e) => setSeatName(e.target.value)} placeholder="Seat 1" className="border border-hairline bg-background px-2 py-1.5 text-sm" />
            </label>
            <button type="submit" disabled={createSeatMutation.isPending || !seatName.trim()} className="btn-primary text-xs disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
          {seatRows.length === 0 ? (
            <p className="p-6 text-center text-sm text-subtle">No bar seats in this area yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {seatRows.map((seat) => (
                <div key={seat.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="font-medium">{seat.name}</div>
                  <button onClick={() => removeSeat.mutate(seat.id)} className="text-subtle hover:text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
