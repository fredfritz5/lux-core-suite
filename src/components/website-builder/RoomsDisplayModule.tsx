import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionDisplayModule } from "./SectionDisplayModule";

export function RoomsDisplayModule() {
  const [layout, setLayout] = useState("Grid");
  const [showPricing, setShowPricing] = useState(true);
  const [showAvailability, setShowAvailability] = useState(true);

  return (
    <SectionDisplayModule
      defaultHeading="Rest, unhurried."
      defaultIntro="Real-time availability, direct from the property."
      extraFields={
        <>
          <div>
            <Label>Layout</Label>
            <Select value={layout} onValueChange={setLayout}>
              <SelectTrigger className="mt-1.5 max-w-[200px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Grid">Grid</SelectItem>
                <SelectItem value="List">List</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm w-fit">
            <Checkbox checked={showPricing} onCheckedChange={(c) => setShowPricing(Boolean(c))} />
            Show pricing on cards
          </label>
          <label className="flex items-center gap-2 text-sm w-fit">
            <Checkbox checked={showAvailability} onCheckedChange={(c) => setShowAvailability(Boolean(c))} />
            Show live availability badge
          </label>
        </>
      }
    />
  );
}
