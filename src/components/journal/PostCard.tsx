import type { Locale, Messages } from "@/lib/i18n";
import { PostText, Reactions, CommentForm, DeletePostButton, DeleteCommentButton } from "./PostClient";

export type Post = {
  id: string;
  body: string;
  lang: string | null;
  crewOnly: boolean;
  createdAt: string;
  author: string;
  translation: string | null;
  media: { id: string; kind: "photo" | "video"; preview: string; full: string; width: number | null; height: number | null }[];
  comments: { id: string; body: string; translation: string | null; author: string; createdAt: string; mine: boolean }[];
  reactions: { emoji: string; mine: boolean }[];
};

const when = (iso: string, locale: Locale) =>
  new Date(iso).toLocaleString(locale, { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Copenhagen" });

export function PostCard({ post, t, locale, isCrew }: { post: Post; t: Messages; locale: Locale; isCrew: boolean }) {
  return (
    <article id={post.id} className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className="flex items-baseline justify-between gap-2 px-4 pt-3">
        <p className="text-sm font-medium text-sky-950">{post.author}</p>
        <p className="text-xs text-slate-500">{when(post.createdAt, locale)}</p>
      </div>
      {post.crewOnly && <p className="mx-4 mt-1 inline-block rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{t.privateNote}</p>}

      {post.body && (
        <PostText
          original={post.body}
          translation={post.lang && post.lang !== locale ? post.translation : null}
          labels={{ showOriginal: t.showOriginal, showTranslation: t.showTranslation, translated: t.translated }}
        />
      )}

      {post.media.length > 0 && (
        <div className={`mt-3 grid gap-0.5 ${post.media.length > 1 ? "grid-cols-2" : ""}`}>
          {post.media.map((m) =>
            m.kind === "video" ? (
              <video key={m.id} src={m.full} controls playsInline preload="metadata" className="w-full bg-black" />
            ) : (
              <a key={m.id} href={m.full} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed URLs from private storage */}
                <img src={m.preview} alt="" loading="lazy" className={`w-full object-cover ${post.media.length > 1 ? "aspect-square" : ""}`} />
              </a>
            ),
          )}
        </div>
      )}

      <div className="px-4 py-2">
        <Reactions postId={post.id} reactions={post.reactions} />
      </div>

      <section className="border-t border-slate-100 bg-slate-50 px-4 py-3">
        {post.comments.map((c) => (
          <div key={c.id} className="mb-2 text-sm">
            <span className="font-medium text-sky-950">{c.author}</span>{" "}
            <span className="text-slate-700">{c.translation ?? c.body}</span>
            {(c.mine || isCrew) && <DeleteCommentButton commentId={c.id} label={t.remove} />}
          </div>
        ))}
        <CommentForm postId={post.id} placeholder={t.writeComment} send={t.send} />
        {isCrew && <DeletePostButton postId={post.id} label={t.deletePost} confirmText={t.confirmDelete} />}
      </section>
    </article>
  );
}
