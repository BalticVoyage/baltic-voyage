import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { PostCard, type Post } from "@/components/journal/PostCard";

export default async function JournalPage() {
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id ?? "";
  const { data: me } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  const isCrew = me?.role === "crew";

  const { data: rows, error } = await supabase
    .from("posts")
    .select(
      `id, body, lang, visibility, created_at,
       author:profiles!posts_author_id_fkey(display_name),
       media(id, kind, path, preview_path, width, height, sort),
       post_translations(locale, body),
       comments(id, body, lang, translations, created_at, author_id, author:profiles!comments_author_id_fkey(display_name)),
       reactions(emoji, user_id)`,
    )
    .order("created_at", { ascending: false })
    .limit(30);

  // Private bucket: give the browser short-lived signed links.
  const paths = (rows ?? []).flatMap((p) => p.media.flatMap((m) => [m.preview_path ?? m.path, m.path]));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage.from("media").createSignedUrls([...new Set(paths)], 60 * 60 * 6);
    signed?.forEach((s) => s.path && s.signedUrl && urls.set(s.path, s.signedUrl));
  }

  const posts: Post[] = (rows ?? []).map((p) => ({
    id: p.id,
    body: p.body,
    lang: p.lang,
    crewOnly: p.visibility === "crew",
    createdAt: p.created_at,
    author: (p.author as unknown as { display_name: string | null } | null)?.display_name ?? "",
    translation: p.post_translations.find((tr) => tr.locale === locale)?.body ?? null,
    media: [...p.media]
      .sort((a, b) => a.sort - b.sort)
      .map((m) => ({
        id: m.id,
        kind: m.kind as "photo" | "video",
        preview: urls.get(m.preview_path ?? m.path) ?? "",
        full: urls.get(m.path) ?? "",
        width: m.width,
        height: m.height,
      })),
    comments: [...p.comments]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => ({
        id: c.id,
        body: c.body,
        translation: (c.translations as Record<string, string> | null)?.[locale] ?? null,
        author: (c.author as unknown as { display_name: string | null } | null)?.display_name ?? "",
        createdAt: c.created_at,
        mine: c.author_id === userId,
      })),
    reactions: p.reactions.map((r) => ({ emoji: r.emoji, mine: r.user_id === userId })),
  }));

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="journal" />
      <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-3 pb-24">
        {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error.message}</p>}
        {posts.length === 0 && !error && <p className="p-6 text-center text-slate-500">{t.noPosts}</p>}
        {posts.map((p) => (
          <PostCard key={p.id} post={p} t={t} locale={locale} isCrew={isCrew} />
        ))}
      </div>
      {isCrew && (
        <Link
          href="/journal/new"
          className="fixed right-4 rounded-full bg-sky-800 px-5 py-3 font-medium text-white shadow-lg hover:bg-sky-900"
          style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          + {t.newPost}
        </Link>
      )}
    </main>
  );
}
