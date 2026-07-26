import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionDisplayModule } from "./SectionDisplayModule";

export function DiningModule() {
  const [highlight, setHighlight] = useState("");

  return (
    <SectionDisplayModule
      defaultHeading="Dining"
      defaultIntro="A kitchen that runs on real orders, not a static menu PDF."
      extraFields={
        <div>
          <Label>Menu highlight</Label>
          <Input className="mt-1.5" value={highlight} onChange={(e) => setHighlight(e.target.value)} placeholder="Fresh catch, daily." />
        </div>
      }
    />
  );
}
