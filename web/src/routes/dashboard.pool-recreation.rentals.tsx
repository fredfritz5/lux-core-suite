import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Armchair, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listAreas } from "@/lib/api/poolAreas";
import {
  listCabanas,
  createCabana,
  deleteCabana,
  listLoungers,
  createLounger,
  deleteLounger,
  listEquipment,
  createEquipment,
  deleteEquipment,
} from "@/lib/api/poolRentals";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/pool-recreation/rentals")({
  head: () => ({ meta: [{ title: "Rentals — Pool & Recreation" }, { name: "robots", content: "noindex" }] }),
  component: RentalsPage,
});

function RentalsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const areas = useQuery({
    queryKey: ["pool-recreation", "areas", filterPropertyId],
    queryFn: listAreas,
    enabled: isReady,
  });
  const cabanas = useQuery({
    queryKey: ["pool-recreation", "cabanas", filterPropertyId],
    queryFn: () => listCabanas(),
    enabled: isReady,
  });
  const loungers = useQuery({
    queryKey: ["pool-recreation", "loungers", filterPropertyId],
    queryFn: () => listLoungers(),
    enabled: isReady,
  });
  const equipment = useQuery({
    queryKey: ["pool-recreation", "equipment", filterPropertyId],
    queryFn: () => listEquipment(),
    enabled: isReady,
  });

  const [poolId, setPoolId] = useState("");
  const [cabanaName, setCabanaName] = useState("");
  const [cabanaCapacity, setCabanaCapacity] = useState("4");
  const [cabanaPrice, setCabanaPrice] = useState("");
  const [loungerName, setLoungerName] = useState("");
  const [equipmentName, setEquipmentName] = useState("");
  const [equipmentQuantity, setEquipmentQuantity] = useState("1");
  const [equipmentPrice, setEquipmentPrice] = useState("");

  const invalidateCabanas = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "cabanas"] });
  const invalidateLoungers = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "loungers"] });
  const invalidateEquipment = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "equipment"] });
  const invalidateAreas = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "areas"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const createCabanaMutation = useMutation({
    mutationFn: () => createCabana({ poolId, name: cabanaName, capacity: Number(cabanaCapacity) || 1, price: Number(cabanaPrice) }),
    onSuccess: () => {
      toast.success("Cabana added");
      setCabanaName("");
      setCabanaPrice("");
      invalidateCabanas();
      invalidateAreas();
    },
    onError,
  });
  const removeCabana = useMutation({
    mutationFn: (id: string) => deleteCabana(id),
    onSuccess: () => {
      invalidateCabanas();
      invalidateAreas();
    },
    onError,
  });

  const createLoungerMutation = useMutation({
    mutationFn: () => createLounger({ poolId, name: loungerName }),
    onSuccess: () => {
      toast.success("Lounger added");
      setLoungerName("");
      invalidateLoungers();
      invalidateAreas();
    },
    onError,
  });
  const removeLounger = useMutation({
    mutationFn: (id: string) => deleteLounger(id),
    onSuccess: () => {
      invalidateLoungers();
      invalidateAreas();
    },
    onError,
  });

  const createEquipmentMutation = useMutation({
    mutationFn: () =>
      createEquipment({ poolId: poolId || undefined, name: equipmentName, quantity: Number(equipmentQuantity) || 1, rentalPrice: Number(equipmentPrice) }),
    onSuccess: () => {
      toast.success("Equipment added");
      setEquipmentName("");
      invalidateEquipment();
      invalidateAreas();
    },
    onError,
  });
  const removeEquipment = useMutation({
    mutationFn: (id: string) => deleteEquipment(id),
    onSuccess: () => {
      invalidateEquipment();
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

  const poolRows = areas.data ?? [];

  if (!areas.isLoading && poolRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <Armchair className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Rentals</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a pool first — cabanas and loungers belong to one.</p>
          <Link to="/dashboard/pool-recreation/areas" className="btn-primary mt-2">
            Go to Pools
          </Link>
        </div>
      </OpsShell>
    );
  }

  const effectivePoolId = poolId || poolRows[0]?.id || "";
  const cabanaRows = (cabanas.data ?? []).filter((c) => c.poolId === effectivePoolId);
  const loungerRows = (loungers.data ?? []).filter((l) => l.poolId === effectivePoolId);
  const equipmentRows = equipment.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Armchair className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Rentals</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Cabanas and loungers are sited at a specific pool. Equipment is loanable gear — often shared across pools, so it doesn't require one.
      </p>

      <div className="mt-6">
        <label className="grid max-w-xs gap-1.5 text-sm">
          <span className="text-subtle">Pool</span>
          <select value={effectivePoolId} onChange={(e) => setPoolId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
            {poolRows.map((pool) => (
              <option key={pool.id} value={pool.id}>
                {pool.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Cabanas">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!cabanaName.trim() || !effectivePoolId || !cabanaPrice) return;
              createCabanaMutation.mutate();
            }}
            className="grid gap-2 p-4 border-b border-hairline"
          >
            <input value={cabanaName} onChange={(e) => setCabanaName(e.target.value)} placeholder="Cabana 1" className="border border-hairline bg-background px-2 py-1.5 text-sm" />
            <div className="flex gap-2">
              <input type="number" min={1} value={cabanaCapacity} onChange={(e) => setCabanaCapacity(e.target.value)} placeholder="Capacity" className="w-1/2 border border-hairline bg-background px-2 py-1.5 text-sm" />
              <input type="number" min={0} step="0.01" value={cabanaPrice} onChange={(e) => setCabanaPrice(e.target.value)} placeholder="Price" className="w-1/2 border border-hairline bg-background px-2 py-1.5 text-sm" />
            </div>
            <button type="submit" disabled={createCabanaMutation.isPending || !cabanaName.trim() || !cabanaPrice} className="btn-primary text-xs justify-center disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
          {cabanaRows.length === 0 ? (
            <p className="p-6 text-center text-sm text-subtle">No cabanas at this pool yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {cabanaRows.map((cabana) => (
                <div key={cabana.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{cabana.name}</div>
                    <div className="text-[11px] text-subtle">Seats {cabana.capacity} · {currency(Number(cabana.price))}</div>
                  </div>
                  <button onClick={() => removeCabana.mutate(cabana.id)} className="text-subtle hover:text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Loungers">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!loungerName.trim() || !effectivePoolId) return;
              createLoungerMutation.mutate();
            }}
            className="flex items-end gap-2 p-4 border-b border-hairline"
          >
            <input value={loungerName} onChange={(e) => setLoungerName(e.target.value)} placeholder="Lounger 1" className="flex-1 border border-hairline bg-background px-2 py-1.5 text-sm" />
            <button type="submit" disabled={createLoungerMutation.isPending || !loungerName.trim()} className="btn-primary text-xs disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
          {loungerRows.length === 0 ? (
            <p className="p-6 text-center text-sm text-subtle">No loungers at this pool yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {loungerRows.map((lounger) => (
                <div key={lounger.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="font-medium">{lounger.name}</div>
                  <button onClick={() => removeLounger.mutate(lounger.id)} className="text-subtle hover:text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Equipment">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!equipmentName.trim() || !equipmentPrice) return;
              createEquipmentMutation.mutate();
            }}
            className="grid gap-2 p-4 border-b border-hairline"
          >
            <input value={equipmentName} onChange={(e) => setEquipmentName(e.target.value)} placeholder="Pool Float" className="border border-hairline bg-background px-2 py-1.5 text-sm" />
            <div className="flex gap-2">
              <input type="number" min={1} value={equipmentQuantity} onChange={(e) => setEquipmentQuantity(e.target.value)} placeholder="Qty" className="w-1/2 border border-hairline bg-background px-2 py-1.5 text-sm" />
              <input type="number" min={0} step="0.01" value={equipmentPrice} onChange={(e) => setEquipmentPrice(e.target.value)} placeholder="Rental price" className="w-1/2 border border-hairline bg-background px-2 py-1.5 text-sm" />
            </div>
            <button type="submit" disabled={createEquipmentMutation.isPending || !equipmentName.trim() || !equipmentPrice} className="btn-primary text-xs justify-center disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
          {equipmentRows.length === 0 ? (
            <p className="p-6 text-center text-sm text-subtle">No equipment yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {equipmentRows.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-[11px] text-subtle">
                      Qty {item.quantity} · {currency(Number(item.rentalPrice))}
                      {item.pool ? ` · ${item.pool.name}` : ""}
                    </div>
                  </div>
                  <button onClick={() => removeEquipment.mutate(item.id)} className="text-subtle hover:text-destructive">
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
