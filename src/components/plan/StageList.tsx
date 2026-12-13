"use client";
import { useTransition } from "react";
import { setStayNights } from "@/app/plan/actions";

type Row = {
  index: number;
  from: string;
  to: string;
  toId: string;
  nm: number;
  hours: number;
  mode: "sail" | "motor" | "canal";
  status: "ok" | "long" | "too_long";
  stayNights: number;
  done: boolean;
};

const MODE_ICON = { sail: "⛵", motor: "⚙️", canal: "🔒" };

export function StageList({ stages, isCrew, labels }: { stages: Row[]; isCrew: boolean; labels: { longDay: string; overMax: string; hours: string; stayNights: string } }) {
  return (
    <ol className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white shadow-sm">
      {stages.map((s) => (
        <li key={s.index} className={`flex items-center gap-3 px-3 py-2 text-sm ${s.done ? "opacity-50" : ""}`}>
          <span className="w-6 shrink-0 text-right text-xs text-slate-400">{s.index + 1}</span>
          <span className="shrink-0" title={s.mode}>
            {MODE_ICON[s.mode]}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-slate-800">
              {s.from} → <span className="font-medium">{s.to}</span>
            </p>
            <p className="text-xs text-slate-500">
              {s.nm.toFixed(0)} nm · {s.hours.toFixed(1)} {labels.hours}
              {s.status !== "ok" && (
                <span className={`ml-2 rounded px-1.5 py-0.5 ${s.status === "too_long" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>
                  {s.status === "too_long" ? labels.overMax : labels.longDay}
                </span>
              )}
            </p>
          </div>
          {isCrew ? <StayStepper id={s.toId} value={s.stayNights} label={labels.stayNights} /> : s.stayNights > 0 && <span className="text-xs text-slate-500">+{s.stayNights} 🌙</span>}
        </li>
      ))}
    </ol>
  );
}

function StayStepper({ id, value, label }: { id: string; value: number; label: string }) {
  const [pending, start] = useTransition();
  const set = (v: number) => start(async () => void (await setStayNights(id, v)));
  return (
    <div className="flex shrink-0 items-center gap-1" title={label}>
      <button disabled={pending || value === 0} onClick={() => set(value - 1)} className="h-7 w-7 rounded-full border border-slate-300 disabled:opacity-30">
        −
      </button>
      <span className="w-8 text-center text-xs">{value > 0 ? `+${value}🌙` : "🌙"}</span>
      <button disabled={pending} onClick={() => set(value + 1)} className="h-7 w-7 rounded-full border border-slate-300 disabled:opacity-30">
        +
      </button>
    </div>
  );
}
