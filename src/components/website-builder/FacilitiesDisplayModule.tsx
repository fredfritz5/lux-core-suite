import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionDisplayModule } from "./SectionDisplayModule";

export function FacilitiesDisplayModule() {
  const [layout, setLayout] = useState("Grid");

  return (
    <SectionDisplayModule
      defaultHeading="Every amenity, quietly considered."
      defaultIntro="Pool, gym, spa, and event space, all bookable directly."
      extraFields={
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
      }
    />
  );
}
