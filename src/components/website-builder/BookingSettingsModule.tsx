import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NotConnectedNotice } from "./NotConnectedNotice";

const TIMEZONES = ["Africa/Nairobi", "Africa/Dar_es_Salaam", "Africa/Kampala", "Africa/Lagos"];

export function BookingSettingsModule() {
  const [timezone, setTimezone] = useState(TIMEZONES[0]);
  const [checkIn, setCheckIn] = useState("14:00");
  const [checkOut, setCheckOut] = useState("11:00");
  const [depositPercent, setDepositPercent] = useState("30");
  const [cancellationDays, setCancellationDays] = useState("2");

  return (
    <div className="grid gap-6">
      <NotConnectedNotice />

      <div className="max-w-md">
        <Label>Currency</Label>
        <Input className="mt-1.5" value="KSh (Kenyan Shilling)" disabled />
        <p className="mt-1.5 text-xs text-subtle">
          Fixed platform-wide right now, not a per-property setting — every payment on this platform settles
          in KES via M-Pesa.
        </p>
      </div>

      <div className="grid gap-4 max-w-md border-t border-hairline pt-6">
        <div>
          <Label>Timezone</Label>
          <Select value={timezone} onValueChange={setTimezone}>
            <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TIMEZONES.map((tz) => (
                <SelectItem key={tz} value={tz}>{tz}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label>Check-in time</Label>
            <Input type="time" className="mt-1.5" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
          </div>
          <div>
            <Label>Check-out time</Label>
            <Input type="time" className="mt-1.5" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="grid gap-4 max-w-md border-t border-hairline pt-6">
        <div>
          <Label>Deposit required</Label>
          <div className="mt-1.5 flex items-center gap-2">
            <Input type="number" min={0} max={100} value={depositPercent} onChange={(e) => setDepositPercent(e.target.value)} className="max-w-[100px]" />
            <span className="text-sm text-subtle">% of stay total</span>
          </div>
        </div>
        <div>
          <Label>Free cancellation window</Label>
          <div className="mt-1.5 flex items-center gap-2">
            <Input type="number" min={0} value={cancellationDays} onChange={(e) => setCancellationDays(e.target.value)} className="max-w-[100px]" />
            <span className="text-sm text-subtle">days before check-in</span>
          </div>
        </div>
        <div>
          <Label>Cancellation policy summary shown to guests</Label>
          <Textarea className="mt-1.5" rows={2} placeholder="Full refund up to 2 days before arrival." />
          <p className="mt-1.5 text-xs text-subtle">
            The full legal policy text is managed separately, under Content → Policies.
          </p>
        </div>
      </div>
    </div>
  );
}
