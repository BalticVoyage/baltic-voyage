"use client";
import { useRouter } from "next/navigation";
import { locales, type Locale } from "@/lib/locales";

export function LanguageSwitcher({ current }: { current: Locale }) {
  const router = useRouter();
  return (
    <div className="flex gap-1 text-xs">
      {locales.map((l) => (
        <button
          key={l}
          onClick={() => {
            document.cookie = `locale=${l}; path=/; max-age=31536000; samesite=lax`;
            router.refresh();
          }}
          className={`rounded px-2 py-1 uppercase ${l === current ? "bg-sky-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
