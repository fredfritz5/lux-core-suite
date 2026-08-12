import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, PackageSearch, Plus } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  claimLostFoundItem,
  createLostFoundItem,
  disposeLostFoundItem,
  listLostFoundItems,
} from "@/lib/api/lostFound";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { getMyPermissions } from "@/lib/api/permissions";
import { useNavForRole } from "@/lib/role-nav";
import type { LostFoundCategory, LostFoundItem, LostFoundStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/lost-found")({
  head: () => ({
    meta: [{ title: "Lost & Found — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <PropertyProvider>
      <LostFoundPage />
    </PropertyProvider>
  ),
});

const CATEGORY_LABELS: Record<LostFoundCategory, string> = {
  ELECTRONICS: "Electronics",
  CLOTHING: "Clothing",
  JEWELRY: "Jewelry",
  DOCUMENTS: "Documents",
  BAGS: "Bags",
  TOYS: "Toys",
  OTHER: "Other",
};

const COLUMNS: { key: LostFoundStatus; label: string; tone: string }[] = [
  { key: "FOUND", label: "Found", tone: "bg-primary/15 text-primary" },
  { key: "CLAIMED", label: "Claimed", tone: "bg-primary text-primary-foreground" },
  { key: "DISPOSED", label: "Disposed", tone: "bg-hairline text-subtle" },
];

function LostFoundPage() {
  const { user, isLoading, isReady } = useRequireAuth([
    "OWNER",
    "GM",
    "FRONT_DESK",
    "HOUSEKEEPING",
    "SECURITY",
  ]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const permissions = useQuery({
    queryKey: ["my-permissions"],
    queryFn: getMyPermissions,
    enabled: isReady,
  });
  const canManage =
    (permissions.data?.resources ?? []).includes("lost_found_manage") || user?.role === "OWNER";

  const items = useQuery({
    queryKey: ["lost-found-items", filterPropertyId],
    queryFn: () => listLostFoundItems({ propertyId: filterPropertyId }),
    enabled: isReady,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["lost-found-items"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doClaim = useMutation({
    mutationFn: ({
      id,
      ...rest
    }: {
      id: string;
      claimedByName: string;
      claimedByContact?: string;
    }) => claimLostFoundItem(id, rest),
    onSuccess: invalidate,
    onError,
  });
  const doDispose = useMutation({
    mutationFn: ({ id, ...rest }: { id: string; resolutionNotes?: string }) =>
      disposeLostFoundItem(id, rest),
    onSuccess: invalidate,
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = items.data ?? [];

  return (
    <OpsShell
      brand="Hospitality"
      role={`Lost & Found · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <PackageSearch className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Lost &amp; Found</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewItemDialog onCreated={invalidate} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every item logged, from found to claimed or disposed.
      </p>

      {items.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const columnItems = all.filter((i) => i.status === col.key);
            return (
              <div key={col.key} className="border border-hairline bg-card p-4">
                <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3">
                  <span
                    className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${col.tone}`}
                  >
                    {col.label}
                  </span>
                  <span className="text-xs text-subtle">{columnItems.length}</span>
                </div>
                <div className="grid gap-3">
                  {columnItems.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      canManage={canManage}
                      onClaim={(input) => doClaim.mutate({ id: item.id, ...input })}
                      onDispose={(input) => doDispose.mutate({ id: item.id, ...input })}
                    />
                  ))}
                  {columnItems.length === 0 && (
                    <div className="border border-dashed border-hairline p-6 text-center text-xs text-subtle">
                      Nothing here
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </OpsShell>
  );
}

function ItemCard({
  item,
  canManage,
  onClaim,
  onDispose,
}: {
  item: LostFoundItem;
  canManage: boolean;
  onClaim: (input: { claimedByName: string; claimedByContact?: string }) => void;
  onDispose: (input: { resolutionNotes?: string }) => void;
}) {
  return (
    <div className="border border-hairline p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold">{item.description}</div>
      </div>
      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-subtle">
        {CATEGORY_LABELS[item.category]}
      </div>
      <div className="mt-1 text-[11px] text-subtle">
        {item.room?.label ? `Room ${item.room.label}` : item.foundLocation || "No location noted"}
      </div>
      {item.status === "CLAIMED" && (
        <div className="mt-1 text-[11px] text-subtle">
          Claimed by {item.claimedByName}
          {item.claimedByContact ? ` · ${item.claimedByContact}` : ""}
        </div>
      )}
      {item.status === "DISPOSED" && item.resolutionNotes && (
        <div className="mt-1 text-[11px] text-subtle">{item.resolutionNotes}</div>
      )}

      {canManage && item.status === "FOUND" && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <ClaimDialog onClaim={onClaim} />
          <DisposeDialog onDispose={onDispose} />
        </div>
      )}
    </div>
  );
}

function ClaimDialog({
  onClaim,
}: {
  onClaim: (input: { claimedByName: string; claimedByContact?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [claimedByName, setClaimedByName] = useState("");
  const [claimedByContact, setClaimedByContact] = useState("");

  const submit = () => {
    if (!claimedByName.trim()) {
      toast.error("Who's claiming this item?");
      return;
    }
    onClaim({
      claimedByName: claimedByName.trim(),
      claimedByContact: claimedByContact.trim() || undefined,
    });
    setOpen(false);
    setClaimedByName("");
    setClaimedByContact("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-[11px] px-2 py-1">Mark claimed</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Who's claiming this item?</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Guest name</Label>
            <Input
              className="mt-1.5"
              value={claimedByName}
              onChange={(e) => setClaimedByName(e.target.value)}
            />
          </div>
          <div>
            <Label>Contact (optional)</Label>
            <Input
              className="mt-1.5"
              value={claimedByContact}
              onChange={(e) => setClaimedByContact(e.target.value)}
              placeholder="Phone or email"
            />
          </div>
          <button onClick={submit} className="btn-primary mt-2 justify-center">
            Mark claimed
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DisposeDialog({
  onDispose,
}: {
  onDispose: (input: { resolutionNotes?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState("");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-[11px] px-2 py-1">Dispose</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Dispose of this item</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Notes (optional)</Label>
            <Textarea
              className="mt-1.5"
              rows={3}
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              placeholder="Donated to charity, discarded, ..."
            />
          </div>
          <button
            onClick={() => {
              onDispose({ resolutionNotes: resolutionNotes.trim() || undefined });
              setOpen(false);
              setResolutionNotes("");
            }}
            className="btn-primary mt-2 justify-center"
          >
            Confirm disposal
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewItemDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [foundLocation, setFoundLocation] = useState("");
  const [category, setCategory] = useState<LostFoundCategory>("OTHER");
  const [description, setDescription] = useState("");

  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  const rooms = useQuery({
    queryKey: ["rooms", propertyId],
    queryFn: () => listRooms(propertyId || undefined),
    enabled: open && Boolean(propertyId),
  });

  const create = useMutation({
    mutationFn: () =>
      createLostFoundItem({
        propertyId,
        roomId: roomId || undefined,
        foundLocation: foundLocation.trim() || undefined,
        category,
        description,
      }),
    onSuccess: () => {
      toast.success("Item logged");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setRoomId("");
      setFoundLocation("");
      setCategory("OTHER");
      setDescription("");
    },
    onError: () => toast.error("Could not log this item."),
  });

  const submit = () => {
    if (!propertyId || !description.trim()) {
      toast.error("Select a property and describe the item.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Log item
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Log a found item</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Property</Label>
            <Select
              value={propertyId}
              onValueChange={(v) => {
                setPropertyId(v);
                setRoomId("");
              }}
            >
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select property" />
              </SelectTrigger>
              <SelectContent>
                {(properties.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Room (leave blank if found in a public area)</Label>
            <Select value={roomId} onValueChange={setRoomId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="No specific room" />
              </SelectTrigger>
              <SelectContent>
                {(rooms.data ?? []).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Where exactly (optional)</Label>
            <Input
              className="mt-1.5"
              value={foundLocation}
              onChange={(e) => setFoundLocation(e.target.value)}
              placeholder="Poolside chair 3, lobby sofa, shuttle van..."
            />
          </div>
          <div>
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as LostFoundCategory)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(CATEGORY_LABELS) as LostFoundCategory[]).map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Description</Label>
            <Textarea
              className="mt-1.5"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Black leather wallet, initials J.K."
            />
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Log item"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
