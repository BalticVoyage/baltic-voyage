"use client";
import { useState, useTransition } from "react";
import { addComment, deleteComment, deletePost, toggleReaction } from "@/app/journal/actions";

const EMOJIS = ["❤️", "⛵", "👏", "😂", "😮"];

export function PostText({
  original,
  translation,
  labels,
}: {
  original: string;
  translation: string | null;
  labels: { showOriginal: string; showTranslation: string; translated: string };
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const text = translation && !showOriginal ? translation : original;
  return (
    <div className="px-4 pt-2">
      <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{text}</p>
      {translation && (
        <button onClick={() => setShowOriginal(!showOriginal)} className="mt-1 text-xs text-sky-700 hover:underline">
          {showOriginal ? labels.showTranslation : `${labels.translated} · ${labels.showOriginal}`}
        </button>
      )}
    </div>
  );
}

export function Reactions({ postId, reactions }: { postId: string; reactions: { emoji: string; mine: boolean }[] }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-1.5">
      {EMOJIS.map((e) => {
        const count = reactions.filter((r) => r.emoji === e).length;
        const mine = reactions.some((r) => r.emoji === e && r.mine);
        return (
          <button
            key={e}
            disabled={pending}
            onClick={() => start(() => toggleReaction(postId, e))}
            className={`rounded-full border px-2.5 py-1 text-sm ${mine ? "border-sky-300 bg-sky-50" : "border-slate-200"} ${count ? "" : "opacity-60"}`}
          >
            {e} {count > 0 && <span className="text-xs text-slate-600">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function CommentForm({ postId, placeholder, send }: { postId: string; placeholder: string; send: string }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        start(async () => {
          const res = await addComment(postId, text);
          if (res?.ok) setText("");
        });
      }}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm"
      />
      <button disabled={pending || !text.trim()} className="rounded-full bg-sky-800 px-3 py-1.5 text-sm text-white disabled:opacity-40">
        {send}
      </button>
    </form>
  );
}

export function DeletePostButton({ postId, label, confirmText }: { postId: string; label: string; confirmText: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() => confirm(confirmText) && start(async () => void (await deletePost(postId)))}
      className="mt-3 text-xs text-red-700 hover:underline"
    >
      {label}
    </button>
  );
}

export function DeleteCommentButton({ commentId, label }: { commentId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button disabled={pending} onClick={() => start(() => deleteComment(commentId))} className="ml-2 text-xs text-slate-400 hover:text-red-700">
      {label}
    </button>
  );
}
