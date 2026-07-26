import { useState } from "react";
import { Upload } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NotConnectedNotice } from "./NotConnectedNotice";

export function SeoModule() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [keywords, setKeywords] = useState("");
  const [ogPreview, setOgPreview] = useState<string | null>(null);

  return (
    <div className="grid gap-6">
      <NotConnectedNotice />
      <div className="grid gap-4 max-w-xl">
        <div>
          <Label>Page title</Label>
          <Input className="mt-1.5" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Baraka Suites — Book Direct" />
          <p className="mt-1 text-xs text-subtle">{title.length}/60 characters — shown in the browser tab and search results.</p>
        </div>
        <div>
          <Label>Meta description</Label>
          <Textarea className="mt-1.5" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          <p className="mt-1 text-xs text-subtle">{description.length}/160 characters</p>
        </div>
        <div>
          <Label>Keywords</Label>
          <Input className="mt-1.5" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="boutique hotel, Diani Beach, direct booking" />
          <p className="mt-1 text-xs text-subtle">Comma-separated.</p>
        </div>
        <div>
          <Label>Social share image</Label>
          <label className="mt-1.5 flex h-32 w-full max-w-sm cursor-pointer items-center justify-center border border-dashed border-hairline bg-stone/30 hover:bg-stone/50 transition">
            {ogPreview ? (
              <img src={ogPreview} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-1.5 text-subtle text-xs">
                <Upload className="h-4 w-4" /> Upload (1200×630 recommended)
              </span>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) setOgPreview(URL.createObjectURL(file));
              }}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
