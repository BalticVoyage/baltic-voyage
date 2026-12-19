import type { Messages } from "@/lib/i18n";
import type { Comfort, SailSeg } from "@/lib/weather";

/** Labels the sail plan and the comfort line need (all td* messages fit). */
export type SailLabels = Pick<
  Messages,
  | "tdHowSail" | "tdSailNote" | "tdPort" | "tdStbd" | "tdReef1" | "tdReef2"
  | "tdSegBeat" | "tdSegClose" | "tdSegReach" | "tdSegBroad" | "tdSegRun" | "tdSegMotor"
  | "tdEasy" | "tdSome" | "tdLively" | "tdHeelSome" | "tdHeelLots" | "tdSeaAhead" | "tdSeaBeam" | "tdSeaBehind" | "tdFlat" | "tdNoWaves"
>;
export type PlanSeg = Omit<SailSeg, "start" | "end"> & { start: string; end: string };

export const COMFORT_DOT = ["#1f7a63", "#c98a12", "#b23a2a"];

/** "Close-hauled on port tack, 9–12 kn" and the like, with a reef hint. */
export function segText(g: Omit<SailSeg, "start" | "end">, L: SailLabels) {
  const tack = g.tack === "port" ? L.tdPort : L.tdStbd;
  const w = String(g.tws === g.twsMax ? g.tws : `${g.tws}–${g.twsMax}`);
  const n1 = (x: number) => String(Math.round(x));
  const base =
    g.kind === "beat"
      ? L.tdSegBeat.replace("{w}", w).replace("{s}", n1(g.nm * 1.45)).replace("{n}", n1(g.nm))
      : g.kind === "close"
        ? L.tdSegClose.replace("{tack}", tack).replace("{w}", w)
        : g.kind === "reach"
          ? L.tdSegReach.replace("{tack}", tack).replace("{w}", w)
          : g.kind === "broad"
            ? L.tdSegBroad.replace("{tack}", tack).replace("{w}", w)
            : g.kind === "run"
              ? L.tdSegRun.replace("{w}", w)
              : L.tdSegMotor.replace("{n}", n1(g.nm));
  return g.reef ? `${base}, ${g.reef === 2 ? L.tdReef2 : L.tdReef1}` : base;
}

/** Comfort level (0 easy, 1 some motion, 2 lively), its word, and the heel and sea detail. */
export function comfortText(c: Comfort, L: SailLabels) {
  const level = Math.max(c.heel, c.sea ?? 0);
  const w = c.waveM != null ? (Math.round(c.waveM * 10) / 10).toLocaleString() : "";
  const sea = c.sea == null ? L.tdNoWaves : c.sea === 0 ? L.tdFlat : (c.seaFrom === "ahead" ? L.tdSeaAhead : c.seaFrom === "beam" ? L.tdSeaBeam : L.tdSeaBehind).replace("{w}", w);
  const heel = c.heel === 2 ? L.tdHeelLots : c.heel === 1 ? L.tdHeelSome : null;
  return { level, word: [L.tdEasy, L.tdSome, L.tdLively][level], detail: [heel, sea].filter(Boolean).join(", ") };
}

/** Stretch by stretch: how the passage is sailed, with reefs. */
export function SailPlan({ plan, L, note = L.tdSailNote }: { plan: PlanSeg[]; L: SailLabels; note?: string }) {
  if (!plan.length) return null;
  return (
    <div className="mt-5">
      <h3 className="text-[15px] font-bold">{L.tdHowSail}</h3>
      <ol className="mt-2 flex flex-col">
        {plan.map((g, i) => (
          <li key={i} className="flex gap-3 border-t border-hair py-2 text-sm first:border-t-0">
            <span className="w-[92px] shrink-0 text-muted tabular-nums">
              {g.start}–{g.end}
            </span>
            <span className="flex items-start gap-2">
              <span className={`mt-1.5 h-2 w-3 shrink-0 rounded-sm ${g.kind === "motor" ? "border border-dashed border-ink/60" : "bg-magenta"}`} aria-hidden="true" />
              {segText(g, L)}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-1 text-[12px] text-muted">{note}</p>
    </div>
  );
}
