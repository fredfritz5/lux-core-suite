import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { createRoom, deleteRoom, updateRoom } from "@/lib/api/tenants";
import type { Room, RoomType } from "@/lib/api/types";

// AC-S2 — one simple form for one room: its number, its type, an optional name and floor, and whether it can be sold.
// (The old unit form also asked for a unit kind, building, parent unit, furnishing, bedrooms and eligible models;
// none of those are needed to run a hotel, and the server no longer requires any of them.)
interface Form {
  label: string;
  roomTypeId: string;
  name: string;
  floor: string;
  sellable: boolean;
}

function initial(room: Room | null, roomTypes: RoomType[]): Form {
  return {
    label: room?.label ?? "",
    roomTypeId: room?.roomTypeId ?? roomTypes[0]?.id ?? "",
    name: room?.name ?? "",
    floor: room?.floor ?? "",
    sellable: room?.isSellable ?? true,
  };
}

export function RoomSheet({
  open,
  onOpenChange,
  propertyId,
  room,
  roomTypes,
  canManage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  room: Room | null;
  roomTypes: RoomType[];
  canManage: boolean;
}) {
  const [form, setForm] = useState<Form>(() => initial(room, roomTypes));
  const queryClient = useQueryClient();
  useEffect(() => { if (open) setForm(initial(room, roomTypes)); }, [open, room, roomTypes]);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["rooms", propertyId] });
  const save = useMutation({
    mutationFn: async () => {
      if (!form.label.trim()) throw new Error("Enter the room number.");
      if (!form.roomTypeId) throw new Error("Choose a room type first. Add one under Room Types if you have none yet.");
      const details = { name: form.name.trim() || undefined, floor: form.floor.trim() || undefined, isSellable: form.sellable };
      if (room) return updateRoom(room.id, { roomTypeId: form.roomTypeId, label: form.label.trim(), ...details }, propertyId);
      return createRoom({ propertyId, roomTypeId: form.roomTypeId, label: form.label.trim(), ...details });
    },
    onSuccess: async () => {
      toast.success(room ? "Room updated" : "Room added");
      await refresh();
      onOpenChange(false);
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not save this room."),
  });
  const remove = useMutation({
    mutationFn: () => deleteRoom(room!.id),
    onSuccess: async () => {
      toast.success("Room removed");
      await refresh();
      onOpenChange(false);
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Could not remove this room. A room with bookings cannot be removed; mark it out of service instead."),
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="font-display text-2xl">{room ? `Room ${room.label}` : "Add a room"}</SheetTitle>
          <SheetDescription>{room ? "Change this room's details." : "Add one room. To add many at once, use Add rooms or apartments."}</SheetDescription>
        </SheetHeader>
        <form
          className="mt-6 grid gap-4"
          onSubmit={(event) => { event.preventDefault(); if (canManage) save.mutate(); }}
        >
          <label className="grid gap-1.5 text-sm"><Label>Room number *</Label>
            <Input value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="101" disabled={!canManage} />
          </label>
          <label className="grid gap-1.5 text-sm"><Label>Room type *</Label>
            <select aria-label="Room type" className="h-10 rounded-md border border-input bg-background px-3" value={form.roomTypeId} onChange={(e) => set("roomTypeId", e.target.value)} disabled={!canManage}>
              {roomTypes.length === 0 && <option value="">No room types yet</option>}
              {roomTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm"><Label>Name (optional)</Label>
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Garden view" disabled={!canManage} />
          </label>
          <label className="grid gap-1.5 text-sm"><Label>Floor (optional)</Label>
            <Input value={form.floor} onChange={(e) => set("floor", e.target.value)} placeholder="1" disabled={!canManage} />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={form.sellable} onChange={(e) => set("sellable", e.target.checked)} disabled={!canManage} />
            <span><span className="font-medium">Can be sold</span><span className="block text-xs text-subtle">Untick to keep this room off the booking list without removing it.</span></span>
          </label>
          {room && <p className="text-sm"><span className="font-medium">Status: </span>{room.status.replace(/_/g, " ").toLowerCase()}<span className="block text-xs text-subtle">The status changes through Housekeeping and Front Desk, not here.</span></p>}
          {!canManage && <p className="rounded-md bg-muted p-3 text-sm">You can look at this room but not change it.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-6">
            <div>
              {room && canManage && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive"
                  disabled={remove.isPending}
                  onClick={() => { if (window.confirm(`Remove room ${room.label}? This cannot be undone.`)) remove.mutate(); }}
                >
                  {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Remove room"}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
              {canManage && <Button type="submit" disabled={save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : room ? "Save changes" : "Add room"}</Button>}
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
