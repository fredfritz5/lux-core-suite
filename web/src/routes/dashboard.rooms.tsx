import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, FileSpreadsheet, Loader2, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { RoomSheet } from "@/components/accommodation/RoomSheet";
import { QuickAddUnitsDialog } from "@/components/accommodation/QuickAddUnitsDialog";
import { InventorySectionNav } from "@/components/accommodation/InventorySectionNav";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { listRoomTypes, listRooms } from "@/lib/api/tenants";
import { filterRooms, pageRooms, ROOM_STATUS_LABEL, summariseRooms } from "@/lib/accommodation/inventory";
import { useNavForRole } from "@/lib/role-nav";
import type { Room } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/rooms")({
  head: () => ({ meta: [
    { title: "Rooms | Razzo Stay" },
    { name: "description", content: "See every room, who is in it, and what needs cleaning." },
    { name: "robots", content: "noindex" },
  ] }),
  component: () => <RoomsPage />,
});

const TILE: Record<Room["status"], string> = {
  OCCUPIED: "bg-primary text-primary-foreground",
  READY: "bg-hairline text-foreground",
  DIRTY: "bg-destructive/15 text-destructive",
  CLEANING: "bg-destructive/15 text-destructive",
  INSPECTION: "bg-info-bg text-info",
  OUT_OF_SERVICE: "bg-stone text-subtle",
  OUT_OF_ORDER: "bg-stone text-subtle",
};

const PAGE_SIZE = 24;

// AC-S3 — the Rooms page answers five questions: which rooms we have, which are occupied, which are free, which need
// cleaning, which are out of service, and how to add or change one. Also served at /dashboard/accommodation/units.
export function RoomsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  const capabilities = useCapabilities();
  const canManage = canPerform(capabilities, "accommodation.manageInventory");
  const [search, setSearch] = useState("");
  const [typeId, setTypeId] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Room | "new" | null>(null);

  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(filterPropertyId), enabled: isReady && Boolean(filterPropertyId) });
  const units = useQuery({ queryKey: ["my-business-units", filterPropertyId], queryFn: () => getMyBusinessUnits(filterPropertyId), enabled: isReady && Boolean(filterPropertyId) });
  const accommodationActive = (units.data ?? []).some((u) => u.id === "accommodation");
  const roomTypes = useQuery({ queryKey: ["room-types", filterPropertyId], queryFn: () => listRoomTypes(filterPropertyId), enabled: isReady && Boolean(filterPropertyId) && accommodationActive });
  useEffect(() => { setEditor(null); setPage(1); }, [filterPropertyId]);

  const all = useMemo(() => [...(rooms.data ?? [])].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" })), [rooms.data]);
  const typeName = useMemo(() => new Map((roomTypes.data ?? []).map((t) => [t.id, t.name])), [roomTypes.data]);
  const shown = filterRooms(all, { search, typeId, status });
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const pageRows = pageRooms(shown, page, PAGE_SIZE);
  const summary = summariseRooms(all);

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }
  if (!user) return null;

  const addActions = canManage && filterPropertyId && accommodationActive ? (
    <div className="flex flex-wrap gap-2">
      <QuickAddUnitsDialog
        propertyId={filterPropertyId}
        roomTypes={roomTypes.data ?? []}
        trigger={<Button size="sm"><Plus className="mr-1 h-4 w-4" /> Add rooms or apartments</Button>}
      />
      <Button size="sm" variant="outline" onClick={() => setEditor("new")}>Add one room</Button>
      <Button asChild size="sm" variant="outline"><Link to="/dashboard/data-import"><FileSpreadsheet className="mr-1 h-4 w-4" /> Import from Excel</Link></Button>
    </div>
  ) : null;

  return (
    <OpsShell brand="Accommodation" role={`Branch operations · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: "Rooms" }]}>
      <PageHeader title="Rooms" subtitle="Every room you sell, and where it stands today." />
      <InventorySectionNav active="units" />

      <div className="mt-5">
        {!filterPropertyId ? (
          <Panel title="Select a branch"><p className="p-6 text-sm text-subtle">Choose a branch in the header to see its rooms.</p></Panel>
        ) : units.isSuccess && !accommodationActive ? (
          <Panel title="Accommodation is not switched on here"><p className="p-6 text-sm text-subtle">Accommodation is not active for this branch.</p></Panel>
        ) : rooms.isLoading ? (
          <Panel title="Loading rooms"><div className="grid h-40 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div></Panel>
        ) : rooms.isError ? (
          <ErrorState title="Unable to load rooms" onRetry={() => void rooms.refetch()} />
        ) : (
          <Panel title={`Rooms · ${all.length}`} action={addActions}>
            <div className="space-y-4 p-4">
              <ul className="flex flex-wrap gap-2 text-sm" aria-label="Rooms at a glance">
                <li className="rounded-md border border-hairline px-3 py-1.5"><strong>{summary.occupied}</strong> occupied</li>
                <li className="rounded-md border border-hairline px-3 py-1.5"><strong>{summary.available}</strong> ready to sell</li>
                <li className="rounded-md border border-hairline px-3 py-1.5"><strong>{summary.needsCleaning}</strong> need cleaning</li>
                <li className="rounded-md border border-hairline px-3 py-1.5"><strong>{summary.outOfService}</strong> out of service</li>
              </ul>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="relative">
                  <Search className="absolute left-3 top-3 h-4 w-4 text-subtle" />
                  <span className="sr-only">Search rooms</span>
                  <Input className="pl-9" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search by room number or name" />
                </label>
                <label className="grid gap-1 text-sm"><span className="sr-only">Room type</span>
                  <select aria-label="Room type" className="h-10 rounded-md border border-input bg-background px-3" value={typeId} onChange={(e) => { setTypeId(e.target.value); setPage(1); }}>
                    <option value="ALL">All room types</option>
                    {(roomTypes.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm"><span className="sr-only">Status</span>
                  <select aria-label="Status" className="h-10 rounded-md border border-input bg-background px-3" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
                    <option value="ALL">Any status</option>
                    {Object.entries(ROOM_STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              {shown.length === 0 ? (
                <EmptyState
                  icon={BedDouble}
                  title={all.length ? "No rooms match these filters" : "No rooms yet"}
                  description={all.length ? "Clear a filter to see more." : "Add the rooms you sell: type them in, or import a spreadsheet. Either way you end up with the same rooms."}
                />
              ) : (
                <>
                  <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {pageRows.map((room) => (
                      <li key={room.id}>
                        <button
                          type="button"
                          onClick={() => setEditor(room)}
                          className={`w-full rounded-lg border border-hairline p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${TILE[room.status] ?? "bg-hairline"}`}
                        >
                          <span className="block text-base font-semibold">{room.label}</span>
                          <span className="block text-xs opacity-80">{typeName.get(room.roomTypeId) ?? "No type"}{room.floor ? ` · floor ${room.floor}` : ""}</span>
                          <span className="mt-1 block text-xs font-medium">{ROOM_STATUS_LABEL[room.status] ?? room.status}{room.isSellable === false ? " · not for sale" : ""}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center justify-between text-xs text-subtle">
                    <span>Showing {(page - 1) * PAGE_SIZE + 1} to {Math.min(page * PAGE_SIZE, shown.length)} of {shown.length}</span>
                    <span className="flex gap-2">
                      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                      <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)}>Next</Button>
                    </span>
                  </div>
                </>
              )}
            </div>
          </Panel>
        )}
      </div>

      {filterPropertyId && (
        <RoomSheet
          key={`${filterPropertyId}-${editor === "new" ? "new" : editor?.id ?? "closed"}`}
          open={Boolean(editor)}
          onOpenChange={(o) => { if (!o) setEditor(null); }}
          propertyId={filterPropertyId}
          room={editor && editor !== "new" ? editor : null}
          roomTypes={roomTypes.data ?? []}
          canManage={canManage}
        />
      )}
    </OpsShell>
  );
}
