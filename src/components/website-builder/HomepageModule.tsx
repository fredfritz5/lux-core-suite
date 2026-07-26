import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, GripVertical, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { getHero, updateHero } from "@/lib/api/cms";
import { NotConnectedNotice } from "./NotConnectedNotice";

const DEFAULT_SECTIONS = ["Intro", "Featured rooms", "Facilities", "Newsletter"];

// Headline/subheadline/video/hero-image are real, reusing the exact same
// /cms/hero endpoint as dashboard.content.tsx — this module and that page
// edit the same underlying row, on purpose (one homepage, one source of
// truth), not a second copy. CTA text/link and section ordering are new
// concepts with no backend field yet — scaffolded, not wired.
export function HomepageModule() {
  const queryClient = useQueryClient();
  const hero = useQuery({ queryKey: ["cms", "hero"], queryFn: getHero });
  const [headline, setHeadline] = useState("");
  const [subheadline, setSubheadline] = useState("");
  const [videoUrl, setVideoUrl] = useState("");

  useEffect(() => {
    if (hero.data) {
      setHeadline(hero.data.headline ?? "");
      setSubheadline(hero.data.subheadline ?? "");
      setVideoUrl(hero.data.videoUrl ?? "");
    }
  }, [hero.data]);

  const save = useMutation({
    mutationFn: () => updateHero({ headline, subheadline, videoUrl }),
    onSuccess: () => {
      toast.success("Homepage hero updated");
      queryClient.invalidateQueries({ queryKey: ["cms", "hero"] });
    },
    onError: () => toast.error("Could not save. Check the video URL is a valid link, if provided."),
  });

  const [ctaLabel, setCtaLabel] = useState("Reserve a stay");
  const [ctaLink, setCtaLink] = useState("/book");
  const [sections, setSections] = useState(DEFAULT_SECTIONS.map((label) => ({ label, enabled: true })));

  const move = (index: number, direction: -1 | 1) => {
    setSections((prev) => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  return (
    <div className="grid gap-8">
      {hero.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="grid gap-4 max-w-2xl">
          <p className="text-xs text-subtle -mt-2">Leave any field blank to use the built-in default copy.</p>
          <div>
            <Label>Headline</Label>
            <Input className="mt-1.5" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Where every stay unfolds like a private ritual." />
          </div>
          <div>
            <Label>Subheadline</Label>
            <Textarea className="mt-1.5" rows={2} value={subheadline} onChange={(e) => setSubheadline(e.target.value)} />
          </div>
          <div>
            <Label>Hero video URL (optional, replaces the hero image)</Label>
            <Input className="mt-1.5" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://.../hero.mp4" />
          </div>
          <div>
            <MediaUploader category="HERO" label="Hero image (used when no video is set)" />
          </div>
          <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary mt-2 w-fit">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save hero"}
          </button>
        </div>
      )}

      <div className="border-t border-hairline pt-8">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Hero call to action &amp; section order</div>
        <div className="mt-4 max-w-2xl">
          <NotConnectedNotice />
        </div>
        <div className="mt-6 grid gap-4 max-w-2xl sm:grid-cols-2">
          <div>
            <Label>Button label</Label>
            <Input className="mt-1.5" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />
          </div>
          <div>
            <Label>Button links to</Label>
            <Input className="mt-1.5" value={ctaLink} onChange={(e) => setCtaLink(e.target.value)} />
          </div>
        </div>

        <div className="mt-6 max-w-2xl">
          <Label>Homepage sections, in order</Label>
          <ul className="mt-2 divide-y divide-hairline border border-hairline">
            {sections.map((s, i) => (
              <li key={s.label} className="flex items-center gap-3 px-4 py-3">
                <GripVertical className="h-4 w-4 text-subtle shrink-0" />
                <Checkbox
                  checked={s.enabled}
                  onCheckedChange={(c) =>
                    setSections((prev) => prev.map((x, j) => (j === i ? { ...x, enabled: Boolean(c) } : x)))
                  }
                />
                <span className={`flex-1 text-sm ${s.enabled ? "" : "text-subtle line-through"}`}>{s.label}</span>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="p-1 text-subtle hover:text-foreground disabled:opacity-30">
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === sections.length - 1} className="p-1 text-subtle hover:text-foreground disabled:opacity-30">
                  <ChevronDown className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
