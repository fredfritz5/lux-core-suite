import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { RoomTypeFormDialog } from "@/components/rooms/RoomTypeFormDialog";
import { BulkCreateRoomsDialog } from "@/components/rooms/BulkCreateRoomsDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import {
  createProperty,
  createRoom,
  deleteProperty,
  listProperties,
  listRoomTypes,
  listRooms,
} from "@/lib/api/tenants";
import { currency } from "@/lib/format";
import { ROOM_CATEGORY_LABELS } from "@/lib/room-taxonomy";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/properties")({
  head: () => ({ meta: [{ title: "Properties — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <PropertiesPage />
    </PropertyProvider>
  ),
});

function NewPropertyForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => createProperty(name),
    onSuccess: () => {
      toast.success("Property created");
      setName("");
      onCreated();
    },
    onError: () => toast.error("Could not create the property."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create.mutate();
      }}
      className="flex gap-3"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="New property name"
        className="flex-1 border-b border-foreground/60 bg-transparent px-1 py-2 outline-none font-semibold text-lg"
      />
      <button
        type="submit"
        disabled={!name.trim() || create.isPending}
        className="btn-primary disabled:opacity-50"
      >
        {create.isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Plus className="h-4 w-4" />
        )}
        Add
      </button>
    </form>
  );
}

function DeletePropertyButton({
  propertyId,
  propertyName,
  onDeleted,
}: {
  propertyId: string;
  propertyName: string;
  onDeleted: () => void;
}) {
  const remove = useMutation({
    mutationFn: () => deleteProperty(propertyId),
    onSuccess: () => {
      toast.success(`${propertyName} deleted`);
      onDeleted();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Could not delete this property."),
  });

  return (
    <AlertDialog>
      <AlertDialogTrigger className="text-subtle hover:text-destructive">
        <Trash2 className="h-4 w-4" />
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {propertyName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This can only succeed if the property has never had a reservation, order, or other real
            activity — if it has, deletion will be blocked rather than destroying that history. This
            can't be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => remove.mutate()}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function PropertyCard({
  propertyId,
  propertyName,
  onDeleted,
}: {
  propertyId: string;
  propertyName: string;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const [roomLabel, setRoomLabel] = useState("");
  const [roomTypeId, setRoomTypeId] = useState("");

  const roomTypes = useQuery({
    queryKey: ["room-types", propertyId],
    queryFn: () => listRoomTypes(propertyId),
  });
  const rooms = useQuery({ queryKey: ["rooms", propertyId], queryFn: () => listRooms(propertyId) });

  const createRoomMut = useMutation({
    mutationFn: () => createRoom({ propertyId, roomTypeId, label: roomLabel }),
    onSuccess: () => {
      setRoomLabel("");
      queryClient.invalidateQueries({ queryKey: ["rooms", propertyId] });
      toast.success("Room added");
    },
    onError: () => toast.error("Could not add the room."),
  });

  return (
    <Panel
      title={propertyName}
      action={
        <DeletePropertyButton
          propertyId={propertyId}
          propertyName={propertyName}
          onDeleted={onDeleted}
        />
      }
    >
      <div className="p-6 grid gap-8 md:grid-cols-2">
        <div>
          <div className="flex items-center justify-between">
            <div className="eyebrow">Room types</div>
            <RoomTypeFormDialog
              propertyId={propertyId}
              trigger={
                <button type="button" className="btn-ghost text-xs">
                  <Plus className="h-3.5 w-3.5" /> New room type
                </button>
              }
            />
          </div>
          <ul className="mt-4 space-y-4">
            {(roomTypes.data ?? []).map((rt) => (
              <li key={rt.id} className="border-b border-hairline pb-4">
                <div className="flex justify-between items-start text-sm gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{rt.name}</span>
                      <span className="text-[10px] uppercase tracking-wide text-subtle border border-hairline px-1.5 py-0.5">
                        {ROOM_CATEGORY_LABELS[rt.category]}
                      </span>
                      {!rt.visibility && (
                        <span className="text-[10px] uppercase tracking-wide text-subtle">
                          Hidden
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-subtle mt-1">
                      {rt.maxOccupancy ? `Sleeps ${rt.maxOccupancy} · ` : ""}
                      {rt.amenities.length} amenities
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-subtle">{currency(rt.basePrice)} / night</span>
                    <RoomTypeFormDialog
                      propertyId={propertyId}
                      existing={rt}
                      trigger={
                        <button className="text-xs text-subtle hover:text-foreground underline">
                          Edit
                        </button>
                      }
                    />
                  </div>
                </div>
                <div className="mt-2">
                  <MediaUploader category="ROOM" linkedToId={rt.id} label="Photos" />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <div className="eyebrow">Rooms</div>
            <BulkCreateRoomsDialog
              propertyId={propertyId}
              roomTypes={roomTypes.data ?? []}
              trigger={
                <button type="button" className="btn-ghost text-xs">
                  <Plus className="h-3.5 w-3.5" /> Bulk create
                </button>
              }
            />
          </div>
          <ul className="mt-4 flex flex-wrap gap-2">
            {(rooms.data ?? []).map((r) => (
              <li key={r.id} className="border border-hairline px-3 py-1 text-sm">
                {r.label}
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (roomLabel.trim() && roomTypeId) createRoomMut.mutate();
            }}
            className="mt-4 flex gap-2"
          >
            <select
              value={roomTypeId}
              onChange={(e) => setRoomTypeId(e.target.value)}
              className="border-b border-foreground/60 bg-transparent px-1 py-1.5 text-sm outline-none"
            >
              <option value="">Room type…</option>
              {(roomTypes.data ?? []).map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.name}
                </option>
              ))}
            </select>
            <input
              value={roomLabel}
              onChange={(e) => setRoomLabel(e.target.value)}
              placeholder="Label (e.g. K1)"
              className="flex-1 border-b border-foreground/60 bg-transparent px-1 py-1.5 text-sm outline-none"
            />
            <button type="submit" disabled={createRoomMut.isPending} className="btn-ghost text-xs">
              Add
            </button>
          </form>
        </div>
      </div>
    </Panel>
  );
}

function PropertiesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const properties = useQuery({
    queryKey: ["properties"],
    queryFn: listProperties,
    enabled: isReady,
  });
  const queryClient = useQueryClient();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Properties</h1>
      </div>

      <div className="mt-8">
        <Panel title="Add a property">
          <div className="p-6">
            <NewPropertyForm
              onCreated={() => queryClient.invalidateQueries({ queryKey: ["properties"] })}
            />
          </div>
        </Panel>
      </div>

      {properties.isLoading ? (
        <div className="mt-8 grid h-40 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {(properties.data ?? []).map((p) => (
            <PropertyCard
              key={p.id}
              propertyId={p.id}
              propertyName={p.name}
              onDeleted={() => queryClient.invalidateQueries({ queryKey: ["properties"] })}
            />
          ))}
        </div>
      )}
    </OpsShell>
  );
}
