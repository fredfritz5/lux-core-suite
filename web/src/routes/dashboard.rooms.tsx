import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BedDouble, FileSpreadsheet, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { AccommodationUnitSheet } from "@/components/accommodation/AccommodationUnitSheet";
import { QuickAddUnitsDialog } from "@/components/accommodation/QuickAddUnitsDialog";
import { BulkCreateRoomsDialog } from "@/components/rooms/BulkCreateRoomsDialog";
import { InventorySectionNav } from "@/components/accommodation/InventorySectionNav";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import { deleteRoom, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { useNavForRole } from "@/lib/role-nav";
import type { RoomStatus } from "@/lib/api/types";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { listBuildings, accommodationKeys } from "@/lib/api/accommodation";
import { UNIT_KIND_LABEL, MODEL_SHORT_LABEL } from "@/lib/accommodation-taxonomy";
import type { Room, AccommodationUnitKind } from "@/lib/api/types";
import { useEffect, useState } from "react";
import { filterAccommodationUnits, pageAccommodationUnits } from "@/lib/accommodation/inventory";

export const Route = createFileRoute("/dashboard/rooms")({
  head: () => ({ meta: [
    { title: "Rooms | Razzo Stay" },
    { name: "description", content: "Manage room inventory, types, readiness, and service status." },
    { property: "og:title", content: "Rooms | Razzo Stay" },
    { property: "og:description", content: "Manage room inventory, types, readiness, and service status." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: () => <RoomsPage />,
});

const TILE: Record<RoomStatus, string> = {
  OCCUPIED: "bg-primary text-primary-foreground",
  READY: "bg-hairline text-foreground",
  DIRTY: "bg-destructive/15 text-destructive",
  CLEANING: "bg-destructive/15 text-destructive",
  INSPECTION: "bg-info-bg text-info",
  OUT_OF_SERVICE: "bg-stone text-subtle",
  OUT_OF_ORDER: "bg-stone text-subtle",
};

export function RoomsPage({ section = "units" }: { section?: "units" | "eligibility" }) {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const capabilities = useCapabilities();
  const canManage = canPerform(capabilities, "accommodation.manageInventory");
  const canConfigure = canPerform(capabilities, "accommodation.configureEligibility");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("ALL");
  const [building, setBuilding] = useState("ALL");
  const [model, setModel] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [furnishing, setFurnishing] = useState("ALL");
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Room | "new" | null>(null);

  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady && Boolean(filterPropertyId),
  });

  // Room type/room management (moved here from Branches, 2026-09-01 — for
  // consistency with every other Business Unit, whose own catalog lives on
  // its own page, scoped to whichever branch the sidebar's PropertySwitcher
  // currently has selected, not embedded in the generic Branches list) only
  // makes sense once a single, specific branch is selected — "All
  // properties" has no one branch to create a room type/room against.
  const activeUnits = useQuery({
    queryKey: ["my-business-units", filterPropertyId],
    queryFn: () => getMyBusinessUnits(filterPropertyId),
    enabled: isReady && !!filterPropertyId,
  });
  const accommodationActive = (activeUnits.data ?? []).some((u) => u.id === "accommodation");
  const buildings = useQuery({ queryKey: accommodationKeys.buildings(filterPropertyId ?? ""), queryFn: () => listBuildings(filterPropertyId!), enabled: isReady && !!filterPropertyId && accommodationActive });
  useEffect(() => { setEditor(null); setPage(1); }, [filterPropertyId]);

  const roomTypes = useQuery({
    queryKey: ["room-types", filterPropertyId],
    queryFn: () => listRoomTypes(filterPropertyId),
    enabled: isReady && !!filterPropertyId && accommodationActive,
  });

  const deleteRoomMut = useMutation({
    mutationFn: (roomId: string) => deleteRoom(roomId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["rooms", filterPropertyId] });
      toast.success("Room removed");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not remove the room."),
  });

  const all = [...(rooms.data ?? [])].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }));
  const shown = filterAccommodationUnits(all, { search, kind, building, model, status, furnishing });
  const pageSize = 24;
  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize));
  const pageRows = pageAccommodationUnits(shown, page, pageSize);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <OpsShell brand="Accommodation" role={`Branch operations · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: section === "units" ? "Units" : "Model eligibility" }]}>
      <PageHeader title={section === "units" ? "Accommodation Units" : "Where this unit can be rented"} subtitle={section === "units" ? "One branch-scoped inventory for rooms, suites, apartments, homes, and composite units." : "Review and configure which active operating models each shared physical unit can serve."} />
      <InventorySectionNav active={section} />

      <div className="mt-5">
        {!filterPropertyId ? (
          <Panel title="Select a branch"><p className="p-6 text-sm text-subtle">Choose one branch in the header to view or edit its shared Accommodation inventory.</p></Panel>
        ) : !accommodationActive ? (
          <Panel title="Accommodation not installed"><p className="p-6 text-sm text-subtle">Accommodation is not active for this branch.</p></Panel>
        ) : rooms.isLoading ? (
          <Panel title="Loading units"><div className="grid h-40 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div></Panel>
        ) : rooms.isError ? (
          <ErrorState title="Unable to load accommodation units" onRetry={() => void rooms.refetch()} />
        ) : (
          <Panel title={section === "units" ? `Accommodation units · ${all.length}` : `Eligibility by unit · ${shown.length}`} action={section === "units" && canManage ? <div className="flex flex-wrap items-center gap-2"><QuickAddUnitsDialog propertyId={filterPropertyId} roomTypes={roomTypes.data ?? []} trigger={<Button type="button" size="sm"><Plus className="h-3.5 w-3.5" /> Add rooms or apartments</Button>} /><Button asChild variant="outline" size="sm"><Link to="/dashboard/data-import"><FileSpreadsheet className="h-3.5 w-3.5" /> Import from Excel</Link></Button><details className="relative"><summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-md border border-input px-3 text-sm hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">More ways to add</summary><div className="absolute right-0 z-20 mt-1 grid w-64 gap-2 rounded-md border border-hairline bg-card p-3 shadow-lg"><p className="text-xs text-subtle">For one unit at a time with every detail: building, furnishing, bedrooms, eligibility.</p><Button type="button" variant="outline" size="sm" disabled={(roomTypes.data ?? []).length === 0} onClick={() => setEditor("new")}><Plus className="h-3.5 w-3.5" /> Add one unit with details</Button><BulkCreateRoomsDialog propertyId={filterPropertyId} roomTypes={roomTypes.data ?? []} trigger={<Button type="button" variant="outline" size="sm"><Plus className="h-3.5 w-3.5" /> Bulk create (one type)</Button>} /></div></details></div> : undefined}>
            <div className="space-y-4 p-4">
                {section === "eligibility" && <p className="text-sm text-subtle">Eligibility is persisted on each shared unit. Open a unit to edit eligibility; only operating models enabled for this branch can be selected.</p>}
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  <label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-subtle"/><span className="sr-only">Search units</span><Input value={search} onChange={e => {setSearch(e.target.value);setPage(1);}} className="pl-9" placeholder="Search identifier, type, building" /></label>
                  <Filter label="Unit type" value={kind} onChange={v => {setKind(v);setPage(1);}} options={[["ALL","All unit types"], ...Object.entries(UNIT_KIND_LABEL)]}/>
                  <Filter label="Building" value={building} onChange={v => {setBuilding(v);setPage(1);}} options={[["ALL","All buildings"],["NONE","No building"], ...(buildings.data ?? []).map(b => [b.id,b.name] as [string,string])]}/>
                  <Filter label="Eligible model" value={model} onChange={v => {setModel(v);setPage(1);}} options={[["ALL","All models"], ["HOTEL_LODGE","Hotel / Lodge"], ["SHORT_STAY_RENTAL","Short-Stay"], ["SERVICED_APARTMENT","Serviced Apartment"], ["EXTENDED_STAY","Extended Stay"], ["RESIDENTIAL_RENTAL","Residential Rental"]]}/>
                  <Filter label="Operational status" value={status} onChange={v => {setStatus(v);setPage(1);}} options={[["ALL","All statuses"], ...Object.keys(TILE).map(s => [s,s.replaceAll("_"," ")] as [string,string])]}/>
                  <Filter label="Furnishing" value={furnishing} onChange={v => {setFurnishing(v);setPage(1);}} options={[["ALL","Any furnishing"],["NONE","Not specified"],["FURNISHED","Furnished"],["SEMI_FURNISHED","Semi-furnished"],["UNFURNISHED","Unfurnished"]]}/>
                </div>
                <div className="flex items-center justify-between text-xs text-subtle"><span>Showing {shown.length ? (page-1)*pageSize+1 : 0}–{Math.min(page*pageSize,shown.length)} of {shown.length}</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</Button><Button variant="outline" size="sm" disabled={page>=pageCount} onClick={()=>setPage(page+1)}>Next</Button></div></div>
                {shown.length === 0 ? <EmptyState icon={BedDouble} title={all.length ? "No units match these filters" : "No accommodation units yet"} description={all.length ? "Adjust or clear the filters to see units." : "Add the rooms or apartments you rent out — type them in, or import a spreadsheet. Either way you end up with the same units."} action={section === "units" && canManage && !all.length ? <div className="flex flex-wrap justify-center gap-2"><QuickAddUnitsDialog propertyId={filterPropertyId} roomTypes={roomTypes.data ?? []} trigger={<Button>Add rooms or apartments</Button>} /><Button asChild variant="outline"><Link to="/dashboard/data-import">Import from Excel</Link></Button></div> : undefined}/> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{pageRows.map(r => <article key={r.id} className="rounded-lg border border-hairline bg-background p-4"><button type="button" className="w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setEditor(r)}><div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold text-ink">{r.label}{r.name ? ` · ${r.name}` : ""}</h3><p className="text-xs text-subtle">{UNIT_KIND_LABEL[r.unitKind as AccommodationUnitKind] ?? "Room"} · {r.roomType?.name ?? "Type unavailable"}</p></div><span className={`rounded-full px-2 py-1 text-[10px] uppercase ${TILE[r.status]}`}>{r.status.replaceAll("_"," ")}</span></div><p className="mt-2 text-xs text-subtle">{r.building?.name ?? "No building"} · Capacity {r.roomType?.maxOccupancy ?? "not set"} · {r.furnishing?.replaceAll("_"," ") ?? "Furnishing unspecified"}</p><div className="mt-3 flex flex-wrap gap-1">{(r.eligibleModels ?? []).map(m => <span key={m} className="rounded border border-hairline px-2 py-1 text-[10px]">{MODEL_SHORT_LABEL[m]}</span>)}{!r.isSellable && <span className="rounded bg-muted px-2 py-1 text-[10px]">Not sellable</span>}{r.parentUnitId && <span className="rounded bg-muted px-2 py-1 text-[10px]">Component</span>}</div></button><div className="mt-3 flex justify-between border-t border-hairline pt-2"><span className="text-[11px] text-subtle">{r.parentUnitId ? `Part of ${all.find(x=>x.id===r.parentUnitId)?.label ?? "another unit"}` : all.some(x=>x.parentUnitId===r.id) ? `Composite · ${all.filter(x=>x.parentUnitId===r.id).length} components` : "Independent unit"}</span>{section === "units" && canManage && <button type="button" onClick={()=>{if(confirm(`Remove unit ${r.label}?`))deleteRoomMut.mutate(r.id);}} className="text-subtle hover:text-destructive" aria-label={`Remove ${r.label}`}><Trash2 className="h-4 w-4"/></button>}</div></article>)}</div>}
              </div>
          </Panel>
        )}
      </div>
      {filterPropertyId && <AccommodationUnitSheet key={`${filterPropertyId}-${editor === "new" ? "new" : editor?.id ?? "closed"}`} open={Boolean(editor)} onOpenChange={o => !o && setEditor(null)} propertyId={filterPropertyId} room={editor && editor !== "new" ? editor : null} roomTypes={roomTypes.data ?? []} rooms={all} canManage={canManage} canConfigure={canConfigure}/>}
    </OpsShell>
  );
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string,string][] }) { return <label className="grid gap-1 text-xs text-subtle">{label}<select aria-label={label} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={value} onChange={e=>onChange(e.target.value)}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>; }
