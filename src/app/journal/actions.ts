"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { translateToAll } from "@/lib/translate";
import { localDate, tzFor } from "@/lib/tz";

export type NewMedia = {
  kind: "photo" | "video";
  path: string;
  previewPath: string | null;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  lat: number | null;
  lon: number | null;
};

const point = (lat: number | null | undefined, lon: number | null | undefined) =>
  lat != null && lon != null ? `SRID=4326;POINT(${lon} ${lat})` : null;

/** Create a logbook post. Files are already uploaded to media/<postId>/ by the browser. */
export async function createPost(input: { id: string; body: string; visibility: "all" | "crew"; media: NewMedia[]; day?: string }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "not logged in" };

  // Place the post where the first geotagged photo was taken, else at the boat's last position.
  const geoPhoto = input.media.find((m) => m.lat != null && m.lon != null);
  let geom = point(geoPhoto?.lat, geoPhoto?.lon);
  if (!geom) {
    const { data } = await supabase.rpc("latest_position");
    geom = point(data?.[0]?.lat, data?.[0]?.lon);
  }

  // The day of the voyage it belongs to: the one it was written for, else today at the boat.
  let day = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : null;
  if (!day) {
    const { data } = await supabase.rpc("latest_position");
    const p = data?.[0];
    day = localDate(Date.now() / 1000, p ? tzFor(p.lat, p.lon) : "Europe/Copenhagen");
  }

  const { error } = await supabase.from("posts").insert({
    id: input.id,
    day,
    author_id: auth.user.id,
    body: input.body.trim(),
    visibility: input.visibility,
    geom,
  });
  if (error) return { error: error.message };

  if (input.media.length) {
    const { error: mediaError } = await supabase.from("media").insert(
      input.media.map((m, i) => ({
        post_id: input.id,
        kind: m.kind,
        path: m.path,
        preview_path: m.previewPath,
        width: m.width,
        height: m.height,
        taken_at: m.takenAt,
        geom: point(m.lat, m.lon),
        sort: i,
      })),
    );
    if (mediaError) return { error: mediaError.message };
  }

  await storeTranslations(input.id, input.body);
  revalidatePath("/journal");
  return { ok: true };
}

async function storeTranslations(postId: string, body: string) {
  const { sourceLang, translations } = await translateToAll(body);
  const admin = createAdminClient();
  if (sourceLang) await admin.from("posts").update({ lang: sourceLang }).eq("id", postId);
  const rows = Object.entries(translations).map(([locale, text]) => ({ post_id: postId, locale, body: text }));
  if (rows.length) await admin.from("post_translations").upsert(rows);
}

export async function deletePost(postId: string) {
  const supabase = await createClient();
  const { data: files } = await supabase.from("media").select("path, preview_path").eq("post_id", postId);
  const paths = (files ?? []).flatMap((f) => [f.path, f.preview_path]).filter(Boolean) as string[];
  if (paths.length) await supabase.storage.from("media").remove(paths);
  const { error } = await supabase.from("posts").delete().eq("id", postId);
  revalidatePath("/journal");
  return error ? { error: error.message } : { ok: true };
}

export async function addComment(postId: string, body: string) {
  const text = body.trim();
  if (!text) return { error: "empty" };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "not logged in" };
  const { data, error } = await supabase
    .from("comments")
    .insert({ post_id: postId, author_id: auth.user.id, body: text })
    .select("id")
    .single();
  if (error) return { error: error.message };

  const { sourceLang, translations } = await translateToAll(text);
  if (sourceLang || Object.keys(translations).length) {
    await createAdminClient().from("comments").update({ lang: sourceLang, translations }).eq("id", data.id);
  }
  revalidatePath("/journal");
  return { ok: true };
}

export async function deleteComment(commentId: string) {
  const supabase = await createClient();
  await supabase.from("comments").delete().eq("id", commentId);
  revalidatePath("/journal");
}

export async function toggleReaction(postId: string, emoji: string) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;
  const { data: existing } = await supabase
    .from("reactions")
    .select("emoji")
    .match({ post_id: postId, user_id: auth.user.id, emoji })
    .maybeSingle();
  if (existing) await supabase.from("reactions").delete().match({ post_id: postId, user_id: auth.user.id, emoji });
  else await supabase.from("reactions").insert({ post_id: postId, user_id: auth.user.id, emoji });
  revalidatePath("/journal");
}
