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

const when = (iso: string, locale: Locale) => new Date(iso).toLocaleString(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });

/** One story in the voyage thread: photos first, then our words in the book face, then the family's replies. */
export function PostCard({ post, t, locale, isCrew }: { post: Post; t: Messages; locale: Locale; isCrew: boolean }) {
  const many = post.media.length > 1;
  return (
    <article id={post.id} className="flex scroll-mt-4 flex-col gap-2.5">
      {post.media.length > 0 && (
        <div className={`grid gap-1.5 ${many ? "grid-cols-2" : ""}`}>
          {post.media.map((m, i) => {
            const wide = !many || (i === 0 && post.media.length !== 2);
            const shape = wide ? "col-span-2 aspect-[4/3] rounded-[14px]" : "aspect-square rounded-xl";
            return m.kind === "video" ? (
              <video key={m.id} src={m.full} controls playsInline preload="metadata" className={`w-full bg-ink object-cover ${shape}`} />
            ) : (
              <a key={m.id} href={m.full} target="_blank" rel="noreferrer" className={wide ? "col-span-2" : ""}>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed URLs from private storage */}
                <img src={m.preview} alt="" loading="lazy" className={`w-full bg-shoal object-cover ${shape}`} />
              </a>
            );
          })}
        </div>
      )}

      {post.body && (
        <PostText
          original={post.body}
          translation={post.lang && post.lang !== locale ? post.translation : null}
          labels={{ showOriginal: t.showOriginal, showTranslation: t.showTranslation, translated: t.translated }}
        />
      )}
      <p className="text-[13px] text-muted">
        {post.author}, {when(post.createdAt, locale)}
        {post.crewOnly && <span className="ml-2 rounded-full bg-caution-pale px-2 py-0.5 text-xs font-bold text-caution">{t.privateNote}</span>}
      </p>

      <Reactions postId={post.id} reactions={post.reactions} />

      <section className="flex flex-col gap-1.5 border-t border-hair pt-2.5" aria-label={t.comments}>
        {post.comments.map((c) => (
          <p key={c.id} className="text-sm">
            <span className="font-bold">{c.author}</span> <span>{c.translation ?? c.body}</span>
            {(c.mine || isCrew) && <DeleteCommentButton commentId={c.id} label={t.remove} />}
          </p>
        ))}
        <CommentForm postId={post.id} placeholder={t.writeComment} send={t.send} />
        {isCrew && <DeletePostButton postId={post.id} label={t.deletePost} confirmText={t.confirmDelete} />}
      </section>
    </article>
  );
}
