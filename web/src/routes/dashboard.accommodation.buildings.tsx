import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Building2, Loader2, MapPin, Pencil, Plus, Search, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { OpsShell } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BuildingFormSheet } from "@/components/accommodation/BuildingFormSheet";
import { InventorySectionNav } from "@/components/accommodation/InventorySectionNav";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { usePropertyContext } from "@/hooks/use-property-context";
import { canPerform } from "@/lib/capabilities/actions";
import { accommodationKeys, conflictFrom, listBuildings, setBuildingStatus } from "@/lib/api/accommodation";
import { listRooms, updateRoom } from "@/lib/api/tenants";
import type { Building, Room } from "@/lib/api/types";
import { useNavForRole } from "@/lib/role-nav";

gsap.registerPlugin(useGSAP);
export const Route = createFileRoute("/dashboard/accommodation/buildings")({
  head: () => ({ meta: [{ title: "Buildings & Locations | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: BuildingsPage,
});

export function filterBuildings(rows: Building[], search: string, status: string) {
  const term = search.trim().toLowerCase();
  return rows.filter((b) => (status === "ALL" || b.status === status) && (!term || [b.name, b.code, b.city, b.region, b.addressLine1].some((v) => v?.toLowerCase().includes(term))));
}

function BuildingsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const snapshot = useCapabilities();
  const { filterPropertyId: propertyId, properties, setSelectedPropertyId } = usePropertyContext();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [form, setForm] = useState<Building | "new" | null>(null);
  const [detail, setDetail] = useState<Building | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const canManage = canPerform(snapshot, "accommodation.manageInventory");
  useEffect(() => { setForm(null); setDetail(null); }, [propertyId]);
  const enabled = isReady && Boolean(propertyId);
  const buildings = useQuery({ queryKey: accommodationKeys.buildings(propertyId ?? ""), queryFn: () => listBuildings(propertyId!), enabled });
  const rooms = useQuery({ queryKey: ["rooms", propertyId], queryFn: () => listRooms(propertyId!), enabled });
  const shown = useMemo(() => filterBuildings(buildings.data ?? [], search, status), [buildings.data, search, status]);
  const selectedDetail = detail && detail.propertyId === propertyId ? buildings.data?.find((b) => b.id === detail.id) ?? null : null;
  const selectedForm = form === "new" || form?.propertyId === propertyId ? form : null;
  const active = (buildings.data ?? []).filter((b) => b.status === "ACTIVE").length;
  const branch = properties.find((p) => p.id === propertyId);
  useGSAP(() => { if (!buildings.data || matchMedia("(prefers-reduced-motion: reduce)").matches) return; gsap.from("[data-building-card]", { autoAlpha: 0, y: 10, duration: .35, stagger: .04 }); }, { scope: pageRef, dependencies: [buildings.data?.length] });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  return <OpsShell brand="Hospitality" role={`Accommodation · ${user!.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: "Buildings & Locations" }]}>
    <div ref={pageRef}>
      <PageHeader title="Buildings & Locations" subtitle={propertyId ? `Branch: ${branch?.name ?? "Selected branch"}. Group units by physical address or block; buildings remain optional.` : "Choose a branch to manage its locations."} actions={propertyId && canManage ? <Button onClick={() => setForm("new")}><Plus className="h-4 w-4" /> Add building</Button> : undefined} />
      <InventorySectionNav active="buildings" />
      {!propertyId ? <div className="mt-6 rounded-xl border border-hairline bg-card p-5"><h2 className="font-display text-xl text-ink">Choose a branch</h2><div className="mt-4 grid gap-2 sm:grid-cols-2">{properties.map((p) => <Button key={p.id} variant="outline" onClick={() => setSelectedPropertyId(p.id)}>{p.name}</Button>)}</div></div> : <>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Metric label="Buildings" value={buildings.data?.length ?? 0} /><Metric label="Active" value={active} /><Metric label="Assigned units" value={rooms.isSuccess ? (rooms.data ?? []).filter((r) => r.buildingId).length : "Pending"} />
        </div>
        <div className="mt-5 flex flex-col gap-3 rounded-xl border border-hairline bg-card p-3 sm:flex-row">
          <label className="relative flex-1"><Search className="absolute left-3 top-3.5 h-4 w-4 text-subtle" /><span className="sr-only">Search buildings</span><Input value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" placeholder="Search name, code or location" /></label>
          <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-11 rounded-md border border-input bg-card px-3 text-sm"><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select>
        </div>
        {buildings.isLoading ? <div className="grid h-56 place-items-center" aria-busy="true"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div> : buildings.isError ? <div className="mt-5 rounded-xl border border-hairline bg-card"><ErrorState title="Buildings could not be loaded" description={buildings.error instanceof Error ? buildings.error.message : undefined} onRetry={() => void buildings.refetch()} /></div> : shown.length === 0 ? <div className="mt-5 rounded-xl border border-hairline bg-card"><EmptyState icon={Building2} title={buildings.data?.length ? "No buildings match these filters" : "No buildings yet"} description="Units can remain unassigned. Add a building only when a branch has physical locations or blocks to organize." action={canManage && !buildings.data?.length ? <Button onClick={() => setForm("new")}>Add the first building</Button> : undefined} /></div> :
          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{shown.map((b) => <BuildingCard key={b.id} building={b} canManage={canManage} onView={() => setDetail(b)} onEdit={() => setForm(b)} />)}</div>}
      </>}
      {propertyId && <BuildingFormSheet key={`form-${propertyId}`} open={canManage && Boolean(selectedForm)} onOpenChange={(o) => !o && setForm(null)} propertyId={propertyId} building={selectedForm === "new" ? null : selectedForm} />}
      {propertyId && <BuildingDetails key={`${propertyId}-${selectedDetail?.id ?? "closed"}`} open={Boolean(selectedDetail)} onOpenChange={(o) => !o && setDetail(null)} building={selectedDetail} unitsLoading={rooms.isLoading} unitsError={rooms.isError} onRetryUnits={() => void rooms.refetch()} rooms={rooms.data ?? []} propertyId={propertyId} canManage={canManage} />}
    </div>
  </OpsShell>;
}

function Metric({ label, value }: { label: string; value: number | string }) { return <div className="rounded-xl border border-hairline bg-card p-4"><div className="text-2xl font-semibold tabular-nums text-ink">{value}</div><div className="text-xs uppercase tracking-[.12em] text-subtle">{label}</div></div>; }
function address(b: Building) { return [b.addressLine1, b.addressLine2, b.city, b.region, b.country, b.postalCode].filter(Boolean).join(", ") || "Address not added"; }
function BuildingCard({ building: b, canManage, onView, onEdit }: { building: Building; canManage: boolean; onView: () => void; onEdit: () => void }) { return <article data-building-card className="overflow-hidden rounded-xl border border-hairline bg-card shadow-sm">
  <div className="border-l-2 border-gold p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-display text-xl text-ink">{b.name}</p><p className="text-xs font-semibold uppercase tracking-[.14em] text-gold-dark">{b.code}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${b.status === "ACTIVE" ? "bg-primary-wash text-primary" : "bg-surface-secondary text-subtle"}`}>{b.status}</span></div></div>
  <div className="border-y border-hairline px-4 py-3 text-sm text-subtle"><p className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{address(b)}</p><p className="mt-2">{b._count?.rooms ?? 0} assigned unit{b._count?.rooms === 1 ? "" : "s"}</p></div>
  <div className="flex gap-2 p-3"><Button variant="outline" className="flex-1" onClick={onView}>View details</Button>{canManage && <Button variant="ghost" aria-label={`Edit ${b.name}`} onClick={onEdit}><Pencil className="h-4 w-4" /></Button>}</div>
  </article>; }

function BuildingDetails({ open, onOpenChange, building, rooms, propertyId, canManage, unitsLoading, unitsError, onRetryUnits }: { unitsLoading: boolean; unitsError: boolean; onRetryUnits: () => void; open: boolean; onOpenChange: (o: boolean) => void; building: Building | null; rooms: Room[]; propertyId: string; canManage: boolean }) {
  const qc = useQueryClient(); const [error, setError] = useState<string | null>(null);
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: accommodationKeys.buildings(propertyId) }), qc.invalidateQueries({ queryKey: ["rooms", propertyId] }), qc.invalidateQueries({ queryKey: accommodationKeys.setupStatus(propertyId) })]); };
  const assign = useMutation({ mutationFn: ({ roomId, buildingId }: { roomId: string; buildingId: string | null }) => updateRoom(roomId, { buildingId }, propertyId), onSuccess: async () => { await refresh(); toast.success("Unit location updated"); }, onError: (e: Error) => setError(e.message) });
  const toggle = useMutation({ mutationFn: () => setBuildingStatus(propertyId, building!.id, building!.status !== "ACTIVE"), onSuccess: async () => { await refresh(); toast.success("Building status updated"); onOpenChange(false); }, onError: (e) => { const c = conflictFrom(e); setError(c ? `${c.message} Review ${c.commitments.length} future commitment(s).` : e instanceof Error ? e.message : "Status could not be changed."); } });
  if (!building) return null; const assigned = rooms.filter((r) => r.buildingId === building.id);
  return <Sheet open={open} onOpenChange={onOpenChange}><SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-xl"><div className="border-b border-hairline bg-surface-secondary px-5 py-4 pr-12"><SheetTitle className="font-display text-2xl font-normal text-ink">{building.name}</SheetTitle><SheetDescription>{building.code} · {building.status}</SheetDescription></div><div className="space-y-5 p-5">
    <section><h3 className="text-xs font-semibold uppercase tracking-[.16em] text-gold-dark">Location</h3><p className="mt-2 text-sm text-ink">{address(building)}</p>{building.latitude != null && <p className="mt-1 text-xs text-subtle">{building.latitude}, {building.longitude}</p>}</section>
    <section><h3 className="text-xs font-semibold uppercase tracking-[.16em] text-gold-dark">Access</h3>{canManage && building.accessInstructions ? <p className="mt-2 whitespace-pre-wrap rounded-md border border-hairline bg-surface-secondary p-3 text-sm">{building.accessInstructions}</p> : building.hasAccessInstructions ? <p className="mt-2 flex gap-2 text-sm text-subtle"><ShieldAlert className="h-4 w-4" />Instructions are restricted to inventory managers.</p> : <p className="mt-2 text-sm text-subtle">No access instructions recorded.</p>}</section>
    <section>{unitsLoading ? <p role="status">Loading units...</p> : unitsError ? <ErrorState title="Units could not be loaded" onRetry={onRetryUnits} /> : <><div className="flex items-center justify-between"><h3 className="text-xs font-semibold uppercase tracking-[.16em] text-gold-dark">Assigned units ({assigned.length})</h3></div><ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline">{assigned.length ? assigned.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 p-3"><div><p className="text-sm font-medium">{r.label}</p><p className="text-xs text-subtle">{r.floor || "No floor"}{r.wing ? ` · ${r.wing}` : ""}</p></div>{canManage && <Button size="sm" variant="ghost" disabled={assign.isPending || toggle.isPending} onClick={() => assign.mutate({ roomId: r.id, buildingId: null })}>Remove</Button>}</li>) : <li className="p-4 text-sm text-subtle">No units assigned.</li>}</ul></>}</section>
    {canManage && !unitsLoading && !unitsError && building.status === "ACTIVE" && <section><h3 className="text-xs font-semibold uppercase tracking-[.16em] text-gold-dark">Assign or move a unit</h3><select aria-label="Assign or move unit" disabled={assign.isPending || toggle.isPending} defaultValue="" onChange={(e) => { if (e.target.value) assign.mutate({ roomId: e.target.value, buildingId: building.id }); e.target.value = ""; }} className="mt-2 h-11 w-full rounded-md border border-input bg-card px-3 text-sm"><option value="">Choose a unit…</option>{rooms.filter((r) => r.buildingId !== building.id).map((r) => <option key={r.id} value={r.id}>{r.label}{r.name ? ` — ${r.name}` : ""}{r.buildingId ? " (move from another building)" : " (unassigned)"}</option>)}</select><p className="mt-1 text-xs text-subtle">Selecting a unit already in another building moves it here after the server confirms it belongs to this branch.</p></section>}
    {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
    {canManage && <Button variant="outline" className="w-full" disabled={toggle.isPending} onClick={() => toggle.mutate()}>{building.status === "ACTIVE" ? "Deactivate building" : "Reactivate building"}</Button>}
  </div></SheetContent></Sheet>;
}
