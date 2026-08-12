import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Trash2, Upload } from "lucide-react";
import { deleteMedia, listMedia, mediaUrl, uploadMedia } from "@/lib/api/media";
import type { MediaCategory } from "@/lib/api/types";

// Reused across every "attach photos to X" surface (room types, facilities,
// the general gallery) — same category/linkedToId shape the backend and
// the public site's listPublicMedia already key off of.
export function MediaUploader({
  category,
  linkedToId,
  label = "Photos",
}: {
  category: MediaCategory;
  linkedToId?: string;
  label?: string;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const queryKey = ["media", category, linkedToId ?? "none"];
  const media = useQuery({ queryKey, queryFn: () => listMedia({ category, linkedToId }) });

  const upload = useMutation({
    mutationFn: (file: File) => uploadMedia({ file, category, linkedToId }),
    onSuccess: () => {
      toast.success("Photo uploaded");
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ["public-media"] });
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not upload the photo."),
  });

  const remove = useMutation({
    mutationFn: deleteMedia,
    onSuccess: () => {
      toast.success("Photo removed");
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ["public-media"] });
    },
    onError: () => toast.error("Could not remove the photo."),
  });

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) upload.mutate(file);
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase tracking-widest text-subtle">{label}</div>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={upload.isPending}
          className="btn-ghost text-xs"
        >
          {upload.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`mt-2 grid grid-cols-3 gap-2 border border-dashed p-2 transition ${isDragging ? "border-primary bg-primary/5" : "border-hairline"}`}
      >
        {media.isLoading ? (
          <div className="col-span-3 grid h-16 place-items-center">
            <Loader2 className="h-4 w-4 animate-spin text-subtle" />
          </div>
        ) : (media.data ?? []).length === 0 ? (
          <div className="col-span-3 grid h-16 place-items-center text-[11px] text-subtle">
            Drop an image here, or click Upload
          </div>
        ) : (
          (media.data ?? []).map((asset) => (
            <div key={asset.id} className="group relative aspect-square overflow-hidden bg-stone">
              <img
                src={mediaUrl(asset)}
                alt={asset.altText ?? ""}
                className="h-full w-full object-cover"
              />
              <button
                onClick={() => remove.mutate(asset.id)}
                className="absolute right-1 top-1 hidden rounded-full bg-black/60 p-1 text-white group-hover:block"
                title="Remove photo"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
