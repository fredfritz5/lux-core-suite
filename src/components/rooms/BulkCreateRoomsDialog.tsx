import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createRoomsBulk } from "@/lib/api/tenants";
import type { RoomType } from "@/lib/api/types";

// The backend takes an explicit labels[] array rather than a count — this
// "quick-fill" strip is purely a client-side convenience that generates
// that array from a prefix + starting number + count, then hands the user
// an editable list so a gap in numbering or a non-numeric label is still
// easy to fix by hand before submitting.
export function BulkCreateRoomsDialog({
  propertyId,
  roomTypes,
  trigger,
}: {
  propertyId: string;
  roomTypes: RoomType[];
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [roomTypeId, setRoomTypeId] = useState("");
  const [prefix, setPrefix] = useState("");
  const [startNumber, setStartNumber] = useState("1");
  const [count, setCount] = useState("5");
  const [floor, setFloor] = useState("");
  const [wing, setWing] = useState("");
  const [labels, setLabels] = useState<string[]>([]);
  const queryClient = useQueryClient();

  const quickFill = () => {
    const start = Number(startNumber) || 1;
    const n = Math.min(Math.max(Number(count) || 0, 1), 200);
    setLabels(Array.from({ length: n }, (_, i) => `${prefix}${start + i}`));
  };

  const create = useMutation({
    mutationFn: () =>
      createRoomsBulk({
        propertyId,
        roomTypeId,
        labels,
        floor: floor.trim() || undefined,
        wing: wing.trim() || undefined,
      }),
    onSuccess: (created) => {
      toast.success(`${created.length} rooms created`);
      queryClient.invalidateQueries({ queryKey: ["rooms", propertyId] });
      setOpen(false);
      setLabels([]);
      setPrefix("");
      setStartNumber("1");
      setCount("5");
      setFloor("");
      setWing("");
    },
    onError: () => toast.error("Could not create these rooms."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans">Bulk create rooms</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label>Room type</Label>
            <Select value={roomTypeId} onValueChange={setRoomTypeId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder="Choose a room type…" />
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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Floor (optional, applied to all)</Label>
              <Input className="mt-1.5" value={floor} onChange={(e) => setFloor(e.target.value)} />
            </div>
            <div>
              <Label>Wing/block (optional, applied to all)</Label>
              <Input className="mt-1.5" value={wing} onChange={(e) => setWing(e.target.value)} />
            </div>
          </div>

          <div className="border border-hairline p-4">
            <div className="eyebrow">Quick-fill labels</div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div>
                <Label>Prefix</Label>
                <Input
                  className="mt-1.5"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="e.g. K"
                />
              </div>
              <div>
                <Label>Start #</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  value={startNumber}
                  onChange={(e) => setStartNumber(e.target.value)}
                />
              </div>
              <div>
                <Label>Count</Label>
                <Input
                  className="mt-1.5"
                  type="number"
                  min={1}
                  max={200}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                />
              </div>
            </div>
            <button type="button" onClick={quickFill} className="btn-ghost text-xs mt-3">
              Generate labels
            </button>
          </div>

          {labels.length > 0 && (
            <div>
              <Label>{labels.length} rooms — edit any label before creating</Label>
              <div className="mt-2 flex flex-wrap gap-2 max-h-48 overflow-y-auto">
                {labels.map((label, i) => (
                  <div key={i} className="flex items-center gap-1 border border-hairline px-2 py-1">
                    <input
                      value={label}
                      onChange={(e) =>
                        setLabels((ls) => ls.map((l, j) => (j === i ? e.target.value : l)))
                      }
                      className="w-20 bg-transparent text-sm outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setLabels((ls) => ls.filter((_, j) => j !== i))}
                    >
                      <X className="h-3 w-3 text-subtle" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            onClick={() => {
              if (!roomTypeId) {
                toast.error("Choose a room type.");
                return;
              }
              if (labels.length === 0 || labels.some((l) => !l.trim())) {
                toast.error("Generate labels and make sure none are empty.");
                return;
              }
              create.mutate();
            }}
            disabled={create.isPending}
            className="btn-primary w-full justify-center"
          >
            {create.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              `Create ${labels.length || ""} rooms`
            )}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
