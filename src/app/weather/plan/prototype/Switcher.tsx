"use client";
// PROTOTYPE (throwaway): flip between the variants. Only rendered when ?variant= is in the address (crew only).
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

const NAMES: Record<string, string> = { A: "Decision card", B: "Chart first", C: "The sentence" };
const KEYS = Object.keys(NAMES);

export function Switcher({ current }: { current: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const go = (by: number) => {
    const next = KEYS[(KEYS.indexOf(current) + by + KEYS.length) % KEYS.length];
    const q = new URLSearchParams(params.toString());
    q.set("variant", next);
    router.replace(`${path}?${q.toString()}`, { scroll: false });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const btn = "flex h-10 w-10 items-center justify-center rounded-full text-lg hover:bg-white/10";
  return (
    <div className="fixed bottom-[84px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#1c1c1c] px-1.5 py-1 text-white shadow-lg" role="group" aria-label="Prototype variants">
      <button type="button" className={btn} onClick={() => go(-1)} aria-label="Previous variant">
        ‹
      </button>
      <span className="px-2 text-sm whitespace-nowrap">
        <strong>{current}</strong> {NAMES[current]}
      </span>
      <button type="button" className={btn} onClick={() => go(1)} aria-label="Next variant">
        ›
      </button>
    </div>
  );
}
