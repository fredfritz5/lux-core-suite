import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createRoom, updateRoom } from "@/lib/api/tenants";
import type { Room, RoomStatus, RoomType } from "@/lib/api/types";

const ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  READY: "Ready",
  OCCUPIED: "Occupied",
  DIRTY: "Dirty",
  CLEANING: "Cleaning",
  INSPECTION: "Inspection",
  OUT_OF_SERVICE: "Out of service",
  OUT_OF_ORDER: "Out of order",
};

interface FormState {
  roomTypeId: string;
  label: string;
  name: string;
  floor: string;
  wing: string;
  status: RoomStatus;
}

function blankForm(defaultRoomTypeId: string): FormState {
  return { roomTypeId: defaultRoomTypeId, label: "", name: "", floor: "", wing: "", status: "READY" };
}

function formFromExisting(r: Room): FormState {
  return {
    roomTypeId: r.roomTypeId,
    label: r.label,
    name: r.name ?? "",
    floor: r.floor ?? "",
    wing: r.wing ?? "",
    status: r.status,
  };
}

// Single-room create and edit share this one form — the earlier gap was
// that single-room creation only asked for room type + label while bulk
// creation also collected floor/wing, so a single-created room ended up
// with strictly less location metadata than a bulk-created one even
// though the backend always accepted both. Same field set either way now.
export function RoomFormDialog({
  propertyId,
  roomTypes,
  existing,
  trigger,
}: {
  propertyId: string;
  roomTypes: RoomType[];
  existing?: Room;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => (existing ? formFromExisting(existing) : blankForm(roomTypes[0]?.id ?? "")));
  const queryClient = useQueryClient();
  const isEdit = Boolean(existing);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = useMutation({
    mutationFn: () =>
      isEdit
        ? updateRoom(existing!.id, {
            roomTypeId: form.roomTypeId,
            label: form.label.trim(),
            name: form.name.trim() || undefined,
            floor: form.floor.trim() || undefined,
            wing: form.wing.trim() || undefined,
            status: form.status,
          })
        : createRoom({
            propertyId,
            roomTypeId: form.roomTypeId,
            label: form.label.trim(),
            name: form.name.trim() || undefined,
            floor: form.floor.trim() || undefined,
            wing: form.wing.trim() || undefined,
          }),
    onSuccess: () => {
      toast.success(isEdit ? "Room updated" : "Room added");
      queryClient.invalidateQueries({ queryKey: ["rooms", propertyId] });
      setOpen(false);
      if (!isEdit) setForm(blankForm(roomTypes[0]?.id ?? ""));
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : (isEdit ? "Could not update the room." : "Could not add the room.")),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">{isEdit ? `Edit room ${existing!.label}` : "New room"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Room type</Label>
            <Select value={form.roomTypeId} onValueChange={(v) => set("roomTypeId", v)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Select a room type" />
              </SelectTrigger>
              <SelectContent>
                {roomTypes.map((rt) => (
                  <SelectItem key={rt.id} value={rt.id}>
                    {rt.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Room number / label</Label>
            <Input className="mt-1.5" value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="e.g. 101" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Floor (optional)</Label>
              <Input className="mt-1.5" value={form.floor} onChange={(e) => set("floor", e.target.value)} placeholder="e.g. 1" />
            </div>
            <div>
              <Label>Block / wing (optional)</Label>
              <Input className="mt-1.5" value={form.wing} onChange={(e) => set("wing", e.target.value)} placeholder="e.g. East" />
            </div>
          </div>
          <div>
            <Label>Display name (optional)</Label>
            <Input className="mt-1.5" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Garden Suite" />
          </div>
          {isEdit && (
            <div>
              <Label>Status</Label>
              <Select value={form.status} onValueChange={(v) => set("status", v as RoomStatus)}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROOM_STATUS_LABELS) as RoomStatus[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {ROOM_STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <button
            onClick={() => {
              if (!form.roomTypeId || !form.label.trim()) {
                toast.error("Room type and room number are required.");
                return;
              }
              save.mutate();
            }}
            disabled={save.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Add room"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
