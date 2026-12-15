"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import exifr from "exifr";
import { createClient } from "@/lib/supabase/client";
import { createPost, type NewMedia } from "@/app/journal/actions";

type Labels = { placeholder: string; addPhotos: string; crewOnly: string; publish: string; uploading: string; remove: string; error: string };
type Picked = { file: File; url: string };

const PREVIEW_MAX = 1600;

/** Smaller JPEG for the feed; the original is kept for the photo book. */
async function makePreview(file: File): Promise<{ blob: Blob; width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, PREVIEW_MAX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob ? { blob, width: bitmap.width, height: bitmap.height } : null;
  } catch {
    return null;
  }
}

async function readExif(file: File): Promise<{ takenAt: string | null; lat: number | null; lon: number | null }> {
  try {
    const e = await exifr.parse(file, { gps: true, pick: ["DateTimeOriginal", "GPSLatitude", "GPSLongitude", "GPSLatitudeRef", "GPSLongitudeRef"] });
    const taken = e?.DateTimeOriginal instanceof Date ? e.DateTimeOriginal.toISOString() : null;
    return { takenAt: taken, lat: typeof e?.latitude === "number" ? e.latitude : null, lon: typeof e?.longitude === "number" ? e.longitude : null };
  } catch {
    return { takenAt: null, lat: null, lon: null };
  }
}

export function Composer({ labels, day }: { labels: Labels; day?: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [crewOnly, setCrewOnly] = useState(false);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Free the local thumbnail URLs when leaving the page.
  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);
  useEffect(() => () => pickedRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  async function publish() {
    setError(null);
    const supabase = createClient();
    const id = crypto.randomUUID();
    const media: NewMedia[] = [];
    try {
      for (const [i, { file }] of picked.entries()) {
        setProgress(`${labels.uploading} ${i + 1}/${picked.length}`);
        const isVideo = file.type.startsWith("video/");
        const ext = (file.name.split(".").pop() ?? (isVideo ? "mp4" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${id}/${i}-original.${ext}`;
        const up = await supabase.storage.from("media").upload(path, file, { contentType: file.type || undefined });
        if (up.error) throw up.error;

        if (isVideo) {
          media.push({ kind: "video", path, previewPath: null, width: null, height: null, takenAt: null, lat: null, lon: null });
          continue;
        }
        const [exif, preview] = await Promise.all([readExif(file), makePreview(file)]);
        let previewPath: string | null = null;
        if (preview) {
          previewPath = `${id}/${i}-preview.jpg`;
          const pv = await supabase.storage.from("media").upload(previewPath, preview.blob, { contentType: "image/jpeg" });
          if (pv.error) throw pv.error;
        }
        media.push({ kind: "photo", path, previewPath, width: preview?.width ?? null, height: preview?.height ?? null, ...exif });
      }
      setProgress(labels.publish + "…");
      const res = await createPost({ id, body, visibility: crewOnly ? "crew" : "all", media, day });
      if (res.error) throw new Error(res.error);
      router.push(day ? `/journal#d-${day}` : "/journal");
      router.refresh();
    } catch (e) {
      setError(`${labels.error}: ${e instanceof Error ? e.message : String(e)}`);
      setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 border border-rule">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={labels.placeholder}
        rows={6}
        className="w-full resize-y rounded-lg border border-slate-300 p-3 text-[15px]"
      />
      {picked.length > 0 && (
        <div className="grid grid-cols-3 gap-1">
          {picked.map((p, i) => (
            <div key={p.url} className="relative">
              {p.file.type.startsWith("video/") ? (
                <video src={p.url} className="aspect-square w-full rounded object-cover" muted playsInline />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- local preview
                <img src={p.url} alt="" className="aspect-square w-full rounded object-cover" />
              )}
              <button
                onClick={() => {
                  URL.revokeObjectURL(p.url);
                  setPicked(picked.filter((_, j) => j !== i));
                }}
                className="absolute right-1 top-1 rounded-full bg-black/60 px-2 text-xs text-white"
                aria-label={labels.remove}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      <label className="block cursor-pointer rounded-lg border border-dashed border-slate-300 p-3 text-center text-sm text-sky-800 hover:bg-sky-50">
        📷 {labels.addPhotos}
        <input
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            setPicked([...picked, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
            e.target.value = "";
          }}
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={crewOnly} onChange={(e) => setCrewOnly(e.target.checked)} />
        {labels.crewOnly}
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        onClick={publish}
        disabled={busy || (!body.trim() && picked.length === 0)}
        className="min-h-[52px] w-full rounded-[14px] bg-magenta font-bold text-white disabled:opacity-40"
      >
        {progress ?? labels.publish}
      </button>
    </div>
  );
}
