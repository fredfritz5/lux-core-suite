import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { NotConnectedNotice } from "./NotConnectedNotice";

// Rooms Display, Facilities, Dining, Spa, and Experiences are all the same
// shape underneath: "how does this section present itself on the guest
// site" (heading, intro copy, whether it shows at all), plus whichever
// fields are specific to that one section. Shared here instead of five
// near-identical form files.
export function SectionDisplayModule({
  defaultHeading,
  defaultIntro,
  extraFields,
}: {
  defaultHeading: string;
  defaultIntro: string;
  extraFields?: ReactNode;
}) {
  const [heading, setHeading] = useState(defaultHeading);
  const [intro, setIntro] = useState(defaultIntro);
  const [enabled, setEnabled] = useState(true);

  return (
    <div className="grid gap-6">
      <NotConnectedNotice />
      <div className="grid gap-4 max-w-xl">
        <label className="flex items-center gap-2 text-sm w-fit">
          <Checkbox checked={enabled} onCheckedChange={(c) => setEnabled(Boolean(c))} />
          Show this section on the homepage
        </label>
        <div>
          <Label>Section heading</Label>
          <Input className="mt-1.5" value={heading} onChange={(e) => setHeading(e.target.value)} disabled={!enabled} />
        </div>
        <div>
          <Label>Intro text</Label>
          <Textarea className="mt-1.5" rows={2} value={intro} onChange={(e) => setIntro(e.target.value)} disabled={!enabled} />
        </div>
        {extraFields}
      </div>
    </div>
  );
}
