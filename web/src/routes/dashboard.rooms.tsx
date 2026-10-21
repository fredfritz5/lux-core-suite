import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BedDouble, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { RoomTypeFormDialog } from "@/components/rooms/RoomTypeFormDialog";
import { AccommodationUnitSheet } from "@/components/accommodation/AccommodationUnitSheet";
import { BulkCreateRoomsDialog } from "@/components/rooms/BulkCreateRoomsDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import { deleteRoom, listRoomTypes, listRooms } from "@/lib/api/tenants";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import { ROOM_CATEGORY_LABELS } from "@/lib/room-taxonomy";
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
import { useEffect, useMemo, useState } from "react";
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

export function RoomsPage() {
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
    enabled: isReady,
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

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = [...(rooms.data ?? [])].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }));
  const shown = useMemo(() => filterAccommodationUnits(all, { search, kind, building, model, status, furnishing }), [all, search, kind, building, model, status, furnishing]);
  const pageSize = 24;
  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize));
  const pageRows = pageAccommodationUnits(shown, page, pageSize);
  const occupied = all.filter((r) => r.status === "OCCUPIED").length;
  const ready = all.filter((r) => r.status === "READY").length;
  const dirty = all.filter((r) => ["DIRTY", "CLEANING", "INSPECTION"].includes(r.status)).length;
  const oos = all.filter((r) => ["OUT_OF_SERVICE", "OUT_OF_ORDER"].includes(r.status)).length;

  if (!user) return null;

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: "Rooms" }]}>
      <PageHeader title="Accommodation Units" subtitle="One branch-scoped inventory for rooms, suites, apartments, homes, and composite units. Availability is determined by the occupancy ledger." />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Occupied" value={String(occupied)} tone="primary" />
        <StatCard label="Ready" value={String(ready)} />
        <StatCard label="Needs cleaning" value={String(dirty)} />
        <StatCard label="Out of service" value={String(oos)} tone="dark" />
      </div>

      <div className="mt-5">
        <Panel title={`Accommodation units · ${all.length}`}>
          {rooms.isLoading ? (
            <div className="grid h-40 place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-subtle" />
            </div>
          ) : rooms.isError ? (
            <ErrorState title="Unable to load rooms" onRetry={() => rooms.refetch()} />
          ) : all.length === 0 ? (
            <EmptyState icon={BedDouble} title="No rooms have been added" description="Select a branch and add the first room below." />
          ) : (
            <div className="grid grid-cols-3 gap-2 p-4 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10">
              {all.map((r) => (
                <div
                  key={r.id}
                  title={`${r.label} · ${r.roomType?.name} · ${r.status}`}
                  className={`aspect-square grid min-h-12 place-items-center rounded-md text-xs font-semibold ring-1 ring-inset ring-current/10 ${TILE[r.status]}`}
                >
                  {r.label}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-5">
        {!filterPropertyId ? (
          <Panel title="Room types & rooms">
            <p className="p-6 text-sm text-subtle">
              Select a specific branch (top of the sidebar) to manage its room types and rooms. "All properties" has
              no single branch to add them to.
            </p>
          </Panel>
        ) : !accommodationActive ? (
          <Panel title="Room types & rooms">
            <p className="p-6 text-sm text-subtle">Enable Accommodation for this branch (from Branches) to manage its room types and rooms.</p>
          </Panel>
        ) : (
          <div className="grid gap-5 xl:grid-cols-2">
            <Panel
              title="Room types"
              action={
                <RoomTypeFormDialog
                  propertyId={filterPropertyId}
                  trigger={
                    <Button type="button" variant="outline" size="sm">
                      <Plus className="h-3.5 w-3.5" /> New room type
                    </Button>
                  }
                />
              }
            >
              <ul className="p-6 space-y-4">
                {(roomTypes.data ?? []).map((rt) => (
                  <li key={rt.id} className="border-b border-hairline pb-4 last:border-0 last:pb-0">
                    <div className="flex justify-between items-start text-sm gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{rt.name}</span>
                          <span className="text-[10px] uppercase tracking-wide text-subtle border border-hairline px-1.5 py-0.5">
                            {ROOM_CATEGORY_LABELS[rt.category]}
                          </span>
                          {!rt.visibility && <span className="text-[10px] uppercase tracking-wide text-subtle">Hidden</span>}
                        </div>
                        <div className="text-xs text-subtle mt-1">
                          {rt.maxOccupancy ? `Sleeps ${rt.maxOccupancy} · ` : ""}
                          {rt.amenities.length} amenities
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-subtle">{currency(rt.basePrice)} / night</span>
                        <RoomTypeFormDialog
                          propertyId={filterPropertyId}
                          existing={rt}
                          trigger={<button className="text-xs text-subtle hover:text-foreground underline">Edit</button>}
                        />
                      </div>
                    </div>
                    <div className="mt-2">
                      <MediaUploader category="ROOM" linkedToId={rt.id} label="Photos" />
                    </div>
                  </li>
                ))}
                {(roomTypes.data ?? []).length === 0 && <p className="text-xs text-subtle">No room types yet. Add one above.</p>}
              </ul>
            </Panel>

            <Panel
              title="Rooms"
              action={
              <div className="flex flex-wrap items-center gap-2">
                  {canManage && <Button type="button" variant="outline" size="sm" disabled={(roomTypes.data ?? []).length === 0} onClick={() => setEditor("new")}><Plus className="h-3.5 w-3.5" /> Add unit</Button>}
                  <BulkCreateRoomsDialog
                    propertyId={filterPropertyId}
                    roomTypes={roomTypes.data ?? []}
                    trigger={
                      <Button type="button" variant="outline" size="sm">
                        <Plus className="h-3.5 w-3.5" /> Bulk create
                      </Button>
                    }
                  />
                </div>
              }
            >
              <div className="space-y-4 p-4">
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  <label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-subtle"/><span className="sr-only">Search units</span><Input value={search} onChange={e => {setSearch(e.target.value);setPage(1);}} className="pl-9" placeholder="Search identifier, type, building" /></label>
                  <Filter label="Unit type" value={kind} onChange={v => {setKind(v);setPage(1);}} options={[["ALL","All unit types"], ...Object.entries(UNIT_KIND_LABEL)]}/>
                  <Filter label="Building" value={building} onChange={v => {setBuilding(v);setPage(1);}} options={[["ALL","All buildings"],["NONE","No building"], ...(buildings.data ?? []).map(b => [b.id,b.name] as [string,string])]}/>
                  <Filter label="Eligible model" value={model} onChange={v => {setModel(v);setPage(1);}} options={[["ALL","All models"], ["HOTEL_LODGE","Hotel & Lodge"], ["SHORT_STAY_RENTAL","Short-Stay"], ["SERVICED_APARTMENT","Serviced Apartment"], ["EXTENDED_STAY","Extended Stay"], ["RESIDENTIAL_RENTAL","Residential Rental"]]}/>
                  <Filter label="Operational status" value={status} onChange={v => {setStatus(v);setPage(1);}} options={[["ALL","All statuses"], ...Object.keys(TILE).map(s => [s,s.replaceAll("_"," ")] as [string,string])]}/>
                  <Filter label="Furnishing" value={furnishing} onChange={v => {setFurnishing(v);setPage(1);}} options={[["ALL","Any furnishing"],["NONE","Not specified"],["FURNISHED","Furnished"],["SEMI_FURNISHED","Semi-furnished"],["UNFURNISHED","Unfurnished"]]}/>
                </div>
                <div className="flex items-center justify-between text-xs text-subtle"><span>Showing {shown.length ? (page-1)*pageSize+1 : 0}–{Math.min(page*pageSize,shown.length)} of {shown.length}</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</Button><Button variant="outline" size="sm" disabled={page>=pageCount} onClick={()=>setPage(page+1)}>Next</Button></div></div>
                {shown.length === 0 ? <EmptyState icon={BedDouble} title={all.length ? "No units match these filters" : "No accommodation units yet"} description={all.length ? "Adjust or clear the filters to see units." : "Create a room, apartment, or other supported unit for this branch."} action={canManage && !all.length && roomTypes.data?.length ? <Button onClick={() => setEditor("new")}>Add the first unit</Button> : undefined}/> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{pageRows.map(r => <article key={r.id} className="rounded-lg border border-hairline bg-background p-4"><button type="button" className="w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setEditor(r)}><div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold text-ink">{r.label}{r.name ? ` · ${r.name}` : ""}</h3><p className="text-xs text-subtle">{UNIT_KIND_LABEL[r.unitKind as AccommodationUnitKind] ?? "Room"} · {r.roomType?.name ?? "Type unavailable"}</p></div><span className={`rounded-full px-2 py-1 text-[10px] uppercase ${TILE[r.status]}`}>{r.status.replaceAll("_"," ")}</span></div><p className="mt-2 text-xs text-subtle">{r.building?.name ?? "No building"} · Capacity {r.roomType?.maxOccupancy ?? "not set"} · {r.furnishing?.replaceAll("_"," ") ?? "Furnishing unspecified"}</p><div className="mt-3 flex flex-wrap gap-1">{(r.eligibleModels ?? []).map(m => <span key={m} className="rounded border border-hairline px-2 py-1 text-[10px]">{MODEL_SHORT_LABEL[m]}</span>)}{!r.isSellable && <span className="rounded bg-muted px-2 py-1 text-[10px]">Not sellable</span>}{r.parentUnitId && <span className="rounded bg-muted px-2 py-1 text-[10px]">Component</span>}</div></button><div className="mt-3 flex justify-between border-t border-hairline pt-2"><span className="text-[11px] text-subtle">{r.parentUnitId ? `Part of ${all.find(x=>x.id===r.parentUnitId)?.label ?? "another unit"}` : all.some(x=>x.parentUnitId===r.id) ? `Composite · ${all.filter(x=>x.parentUnitId===r.id).length} components` : "Independent unit"}</span>{canManage && <button type="button" onClick={()=>{if(confirm(`Remove unit ${r.label}?`))deleteRoomMut.mutate(r.id);}} className="text-subtle hover:text-destructive" aria-label={`Remove ${r.label}`}><Trash2 className="h-4 w-4"/></button>}</div></article>)}</div>}
              </div>
            </Panel>
          </div>
        )}
      </div>
      {filterPropertyId && <AccommodationUnitSheet key={`${filterPropertyId}-${editor === "new" ? "new" : editor?.id ?? "closed"}`} open={Boolean(editor)} onOpenChange={o => !o && setEditor(null)} propertyId={filterPropertyId} room={editor && editor !== "new" ? editor : null} roomTypes={roomTypes.data ?? []} rooms={all} canManage={canManage} canConfigure={canConfigure}/>}
    </OpsShell>
  );
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string,string][] }) { return <label className="grid gap-1 text-xs text-subtle">{label}<select aria-label={label} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={value} onChange={e=>onChange(e.target.value)}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>; }
