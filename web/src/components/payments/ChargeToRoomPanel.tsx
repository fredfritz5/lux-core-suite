import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BedDouble, Loader2 } from "lucide-react";
import { listRooms } from "@/lib/api/tenants";
import { chargeToRoom, lookupChargeableRoom, type ChargeSourceType } from "@/lib/api/roomCharges";

// Shared "Charge to room" action for Restaurant, Bar and Coffee Shop orders. It never decides anything itself: the server
// checks the stay, the property, the order and the person. The waiter's job here is the human check the system cannot make -
// "is this the right guest?" - so the guest's name is shown before anything is posted. Hidden when the property has no rooms
// (a standalone outlet never sees it).
export function ChargeToRoomPanel({ sourceType, sourceId, propertyId, onDone }: { sourceType: ChargeSourceType; sourceId: string; propertyId?: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [roomId, setRoomId] = useState("");
  // One key per confirmation attempt for this sale: a double tap or retry re-sends the SAME key, so it cannot post twice.
  const idempotencyKey = useMemo(() => `ui-${sourceType}-${sourceId}-${crypto.randomUUID()}`, [sourceType, sourceId]);

  const rooms = useQuery({ queryKey: ["rooms", propertyId], queryFn: () => listRooms(propertyId), staleTime: 60_000 });
  const lookup = useQuery({ queryKey: ["room-charge-lookup", roomId, sourceType], queryFn: () => lookupChargeableRoom(roomId, sourceType), enabled: open && !!roomId, retry: false });
  const post = useMutation({
    mutationFn: () => chargeToRoom({ sourceType, sourceId, reservationId: lookup.data!.reservationId!, idempotencyKey }),
    onSuccess: (p) => {
      toast.success(`Charged to room ${lookup.data?.roomLabel}. It will be settled on the guest's bill at checkout.`);
      if (p.folioLineMatches === false) toast.warning("The amount could not be matched to the folio line. Check the guest's bill.");
      setOpen(false);
      onDone();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not charge to the room."),
  });

  if (rooms.isLoading || !rooms.data || rooms.data.length === 0) return null;

  return (
    <div className="mt-3 border-t border-hairline pt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} className={open ? "btn-primary px-3 py-1.5 text-xs" : "btn-ghost px-3 py-1.5 text-xs"} aria-expanded={open}>
        <BedDouble className="h-3.5 w-3.5" /> Charge to room
      </button>
      {open && (
        <div className="mt-3 grid gap-2 text-xs">
          <label className="grid gap-1">
            <span className="text-subtle">Room</span>
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="h-9 rounded-md border border-hairline bg-background px-2">
              <option value="">Choose a room</option>
              {rooms.data.map((r) => (
                <option key={r.id} value={r.id}>
                  Room {r.label}
                </option>
              ))}
            </select>
          </label>
          {roomId && lookup.isLoading && <Loader2 className="h-4 w-4 animate-spin text-subtle" />}
          {roomId && lookup.isError && <p className="text-destructive">Could not look up that room.</p>}
          {lookup.data && !lookup.data.eligible && <p className="text-destructive">No guest is checked in to room {lookup.data.roomLabel}. This sale cannot be charged to it.</p>}
          {lookup.data?.eligible && (
            <div className="rounded-md bg-primary-wash p-3">
              <p>
                Charge this sale to <b>{lookup.data.guestName ?? "the guest"}</b> in room <b>{lookup.data.roomLabel}</b>?
              </p>
              <p className="mt-1 text-subtle">Nothing is paid now. It is added to the guest's bill and stays recorded as this outlet's sale.</p>
              <button type="button" disabled={post.isPending} onClick={() => post.mutate()} className="mt-2 inline-flex h-9 items-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-60">
                {post.isPending ? "Charging..." : "Confirm charge to room"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
