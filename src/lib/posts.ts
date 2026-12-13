import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Post } from "@/components/journal/PostCard";
import type { Locale } from "./i18n";

export const POST_COLS = `id, body, lang, visibility, created_at, day,
  author:profiles!posts_author_id_fkey(display_name),
  media(id, kind, path, preview_path, width, height, sort, taken_at),
  post_translations(locale, body),
  comments(id, body, lang, translations, created_at, author_id, author:profiles!comments_author_id_fkey(display_name)),
  reactions(emoji, user_id)`;

type Row = {
  id: string; body: string; lang: string | null; visibility: string; created_at: string; day: string | null;
  author: unknown; media: { id: string; kind: string; path: string; preview_path: string | null; width: number | null; height: number | null; sort: number; taken_at: string | null }[];
  post_translations: { locale: string; body: string }[];
  comments: { id: string; body: string; lang: string | null; translations: unknown; created_at: string; author_id: string; author: unknown }[];
  reactions: { emoji: string; user_id: string }[];
};

/** Posts as PostCard wants them, with short-lived signed links to the photos (private bucket). */
export async function toPosts(db: SupabaseClient, rows: Row[], locale: Locale, userId: string): Promise<(Post & { day: string | null })[]> {
  const paths = rows.flatMap((p) => p.media.flatMap((m) => [m.preview_path ?? m.path, m.path]));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await db.storage.from("media").createSignedUrls([...new Set(paths)], 60 * 60 * 6);
    signed?.forEach((s) => s.path && s.signedUrl && urls.set(s.path, s.signedUrl));
  }
  const name = (a: unknown) => (a as { display_name: string | null } | null)?.display_name ?? "";
  return rows.map((p) => ({
    id: p.id,
    day: p.day,
    body: p.body,
    lang: p.lang,
    crewOnly: p.visibility === "crew",
    createdAt: p.created_at,
    author: name(p.author),
    translation: p.post_translations.find((tr) => tr.locale === locale)?.body ?? null,
    media: [...p.media]
      .sort((a, b) => a.sort - b.sort)
      .map((m) => ({ id: m.id, kind: m.kind as "photo" | "video", preview: urls.get(m.preview_path ?? m.path) ?? "", full: urls.get(m.path) ?? "", width: m.width, height: m.height })),
    comments: [...p.comments]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => ({ id: c.id, body: c.body, translation: (c.translations as Record<string, string> | null)?.[locale] ?? null, author: name(c.author), createdAt: c.created_at, mine: c.author_id === userId })),
    reactions: p.reactions.map((r) => ({ emoji: r.emoji, mine: r.user_id === userId })),
  }));
}
