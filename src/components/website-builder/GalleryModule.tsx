import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { NotConnectedNotice } from "./NotConnectedNotice";

// Upload/delete is real (the same GALLERY media category already shown on
// /dashboard/settings). Grouping those photos into named albums is new and
// not backed by anything yet — MediaAsset has no album field — so it's
// scaffolded here as a plain local list, not wired to a real grouping.
export function GalleryModule() {
  const [albums, setAlbums] = useState(["Rooms & Suites", "Dining", "Grounds"]);
  const [newAlbum, setNewAlbum] = useState("");

  return (
    <div className="grid gap-8">
      <div>
        <div className="text-[11px] uppercase tracking-widest text-subtle">Photos</div>
        <p className="mt-1 text-sm text-subtle">These appear on your public site's Gallery page.</p>
        <div className="mt-4">
          <MediaUploader category="GALLERY" label="Gallery photos" />
        </div>
      </div>

      <div className="border-t border-hairline pt-8">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Albums</div>
        <div className="mt-4 max-w-2xl">
          <NotConnectedNotice />
        </div>
        <ul className="mt-4 max-w-md divide-y divide-hairline border border-hairline">
          {albums.map((a) => (
            <li key={a} className="flex items-center justify-between px-4 py-3 text-sm">
              {a}
              <button
                type="button"
                onClick={() => setAlbums((prev) => prev.filter((x) => x !== a))}
                className="text-subtle hover:text-destructive text-xs"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex max-w-md gap-2">
          <Label className="sr-only">New album name</Label>
          <Input value={newAlbum} onChange={(e) => setNewAlbum(e.target.value)} placeholder="Spa & Wellness" />
          <button
            type="button"
            className="btn-ghost text-xs shrink-0"
            onClick={() => {
              if (!newAlbum.trim()) return;
              setAlbums((prev) => [...prev, newAlbum.trim()]);
              setNewAlbum("");
            }}
          >
            Add album
          </button>
        </div>
      </div>
    </div>
  );
}
