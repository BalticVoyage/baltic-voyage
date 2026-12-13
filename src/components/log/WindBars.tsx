import { windCss } from "@/lib/windColour";

/** Wind during the passage, one bar an hour, coloured like the weather pages. */
export function WindBars({ winds, label }: { winds: (number | null)[]; label: string }) {
  if (!winds.some((w) => w != null)) return null;
  const top = Math.max(16, ...winds.map((w) => w ?? 0));
  return (
    <div className="flex h-14 items-end gap-0.5" role="img" aria-label={label}>
      {winds.map((w, i) => (
        <div key={i} className="flex-1 rounded-t-sm" style={{ height: `${Math.max(6, ((w ?? 0) / top) * 100)}%`, background: windCss(w) }} />
      ))}
    </div>
  );
}
