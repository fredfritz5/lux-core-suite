import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, Loader2, Plus } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { RoomTypeFormDialog } from "@/components/rooms/RoomTypeFormDialog";
import { InventorySectionNav } from "@/components/accommodation/InventorySectionNav";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { listRoomTypes } from "@/lib/api/tenants";
import { getAccommodationModels, accommodationKeys } from "@/lib/api/accommodation";
import { currency } from "@/lib/format";
import { ROOM_CATEGORY_LABELS } from "@/lib/room-taxonomy";

export const Route = createFileRoute("/dashboard/accommodation/unit-types")({
  head: () => ({ meta: [{ title: "Unit Types | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: UnitTypesPage,
});

function UnitTypesPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { properties, filterPropertyId, setSelectedPropertyId } = usePropertyContext();
  const caps = useCapabilities();
  const canManage = canPerform(caps, "accommodation.manageUnitTypes");
  const types = useQuery({ queryKey: ["room-types", filterPropertyId], queryFn: () => listRoomTypes(filterPropertyId), enabled: isReady && Boolean(filterPropertyId) });
  const models = useQuery({ queryKey: accommodationKeys.models(filterPropertyId ?? ""), queryFn: () => getAccommodationModels(filterPropertyId!), enabled: isReady && Boolean(filterPropertyId) });
  const isHotelOnly = models.data?.effective.active.length === 1 && models.data.effective.active[0] === "HOTEL_LODGE";
  const title = isHotelOnly ? "Room Types" : "Unit Types";
  if (isLoading || !isReady) return <div className="grid min-h-64 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  if (!user) return null;
  return <OpsShell brand="Accommodation" role={`Branch operations · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: title }]}>
    <PageHeader title={title} subtitle="RoomType is the shared type catalog for every Accommodation model; records remain in this branch and are reused by existing hotel workflows." />
    <InventorySectionNav active="types" />
    {!filterPropertyId ? <Panel title="Select a branch"><div className="flex flex-wrap gap-2 p-5">{properties.map((p) => <Button key={p.id} variant="outline" onClick={() => setSelectedPropertyId(p.id)}>{p.name}</Button>)}</div></Panel> : <Panel title={`${title} · ${types.data?.length ?? 0}`} action={canManage ? <RoomTypeFormDialog propertyId={filterPropertyId} trigger={<Button size="sm"><Plus className="h-4 w-4" /> Add {isHotelOnly ? "room type" : "unit type"}</Button>} /> : undefined}>
      {types.isLoading ? <div className="grid h-40 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div> : types.isError ? <ErrorState title={`Unable to load ${title.toLowerCase()}`} onRetry={() => void types.refetch()} /> : (types.data ?? []).length === 0 ? <EmptyState icon={BedDouble} title={`No ${title.toLowerCase()} yet`} description="Create a type that describes capacity, facilities, and the existing price fields used by the hotel booking flow." action={canManage ? <RoomTypeFormDialog propertyId={filterPropertyId} trigger={<Button><Plus className="h-4 w-4" /> Add first type</Button>} /> : undefined} /> : <ul className="divide-y divide-hairline px-5">{types.data!.map((type) => <li key={type.id} className="grid gap-3 py-4 sm:grid-cols-[1fr_auto] sm:items-center"><div><div className="flex flex-wrap items-center gap-2"><h2 className="font-medium">{type.name}</h2><span className="rounded border border-hairline px-2 py-0.5 text-[10px] uppercase text-subtle">{ROOM_CATEGORY_LABELS[type.category]}</span>{!type.visibility && <span className="text-xs text-subtle">Hidden</span>}</div><p className="mt-1 text-xs text-subtle">{type.maxOccupancy ? `Capacity ${type.maxOccupancy} · ` : ""}{type.amenities.length} amenities</p><MediaUploader category="ROOM" linkedToId={type.id} label="Photos" /></div><div className="flex items-center gap-3 sm:justify-end"><span className="text-xs text-subtle">{currency(type.basePrice)} / night</span>{canManage && <RoomTypeFormDialog propertyId={filterPropertyId} existing={type} trigger={<Button variant="outline" size="sm">Edit</Button>} />}</div></li>)}</ul>}
    </Panel>}
  </OpsShell>;
}
