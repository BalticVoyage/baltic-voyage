"use client";
// Plan the next 3 days (2 more as an outlook). Every choice is saved at once; the family sees it read-only.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { VoyageMap, type MapPin, type MapRoute } from "@/components/VoyageMap";
import type { DayChoice, DayNode, DayRun, PathPick, ThreeDays, Tone } from "@/lib/threeDays";
import type { Messages } from "@/lib/i18n";
import { saveDays } from "../actions";

export type TdLabels = Pick<Messages, Extract<keyof Messages, `td${string}`>>;

const TONE_CLS: Record<Tone, string> = { go: "bg-go-pale text-go", caution: "bg-caution-pale text-caution", nogo: "bg-nogo-pale text-nogo", rest: "bg-rest-pale text-ink" };
const TONE_DOT: Record<Tone, string> = { go: "#1f7a63", caution: "#c98a12", nogo: "#b23a2a", rest: "#7a93b0" };

type Step = { key: string; node: DayNode; ci: number; c: DayChoice; ri: number; run: DayRun | undefined };

/** Day choices (index per day, null = follow the recommendation) and departures (run index per node and choice). */
function initial(d: ThreeDays) {
  const picks: (number | null)[] = d.days.map(() => null);
  const times: Record<string, number> = {};
  if (d.saved) {
    let key = d.root;
    d.saved.forEach((sp, k) => {
      const node = d.nodes[key];
      const ci = node?.choices.findIndex((c) => c.id === sp.choice) ?? -1;
      if (!node || ci < 0) return;
      picks[k] = ci;
      const c = node.choices[ci];
      const ri = c.runs.findIndex((r) => r.t === sp.t);
      if (ri >= 0) times[`${key}/${c.id}`] = ri;
      key = c.next;
    });
  }
  return { picks, times };
}

function usePlan(d: ThreeDays) {
  const start = useMemo(() => initial(d), [d]);
  const [picks, setPicks] = useState(start.picks);
  const [times, setTimes] = useState(start.times);
  const [touched, setTouched] = useState<number | null>(null);
  const { steps, later } = useMemo(() => {
    const steps: Step[] = [];
    let key = d.root;
    for (let k = 0; k < d.days.length; k++) {
      const node = d.nodes[key];
      if (!node) break;
      const ci = picks[k] ?? Math.max(0, node.choices.findIndex((c) => c.recommended));
      const c = node.choices[ci];
      const ri = times[`${key}/${c.id}`] ?? c.runIdx;
      steps.push({ key, node, ci, c, ri, run: c.runs[ri] });
      key = c.next;
    }
    return { steps, later: d.later[key] ?? [] };
  }, [d, picks, times]);
  return {
    steps,
    later,
    touched,
    pick: (k: number, ci: number) => {
      // A new choice changes where the following days start: they go back to their recommendation.
      setPicks((p) => p.map((x, i) => (i === k ? ci : i > k ? null : x)));
      setTouched(k);
    },
    shift: (k: number, by: number) => {
      const st = steps[k];
      const n = Math.max(0, Math.min(st.c.runs.length - 1, st.ri + by));
      setTimes((m) => ({ ...m, [`${st.key}/${st.c.id}`]: n }));
      setTouched(k);
    },
  };
}

function Strip({ bands, run }: { bands: string[]; run?: DayRun }) {
  const left = run ? (Math.max(0, run.depH - 6) / 16) * 100 : 0;
  const width = run ? (Math.min(16, Math.max(0.5, run.arrH - Math.max(6, run.depH))) / 16) * 100 : 0;
  return (
    <div aria-hidden="true">
      <div className="relative flex h-11 gap-0.5">
        {bands.map((b, i) => (
          <span key={i} className="flex-1 rounded-[3px]" style={{ background: b }} />
        ))}
        {run && <span className="absolute inset-y-[-4px] rounded-md border-[3px] border-magenta transition-all duration-300 motion-reduce:transition-none" style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }} />}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted">
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>21</span>
      </div>
    </div>
  );
}

/** The same facts for every departure, always in the same place, so times are easy to compare. */
function Facts({ run, nm, L }: { run: DayRun; nm: number; L: TdLabels }) {
  const cell = "flex flex-col gap-0.5 rounded-[14px] bg-mist px-3 py-2.5";
  const label = "text-[12px] text-muted";
  const value = "text-[17px] font-bold tabular-nums leading-tight";
  return (
    <div className="flex flex-col gap-1.5" aria-live="polite">
      <div className={`flex items-baseline gap-3 rounded-[14px] px-3.5 py-3 transition-colors ${TONE_CLS[run.tone]}`}>
        <span className="h-2.5 w-2.5 shrink-0 self-center rounded-full" style={{ background: TONE_DOT[run.tone] }} aria-hidden="true" />
        <p className="text-[15px] leading-snug">
          <strong>{run.assess}.</strong> {run.why}.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <div className={cell}>
          <span className={label}>{L.tdUnderWay}</span>
          <span className={value}>{run.dur}</span>
          <span className="text-[12px] text-muted">{nm} nm</span>
        </div>
        <div className={cell}>
          <span className={label}>{L.tdWind}</span>
          <span className={value}>{run.windKn} kn</span>
          <span className="text-[12px] text-muted">{L.tdGusts.replace("{dir}", run.windDir).replace("{g}", String(run.gust))}</span>
        </div>
        <div className={cell}>
          <span className={label}>{L.tdMotoring}</span>
          <span className={value}>{run.motorMin ? `${run.motorMin} min` : L.tdNone}</span>
          <span className="text-[12px] text-muted">{run.motorMin ? L.tdLightWind : L.tdAllSail}</span>
        </div>
        <Comfort run={run} L={L} cell={cell} label={label} value={value} />
      </div>
    </div>
  );
}

const COMFORT_DOT = ["#1f7a63", "#c98a12", "#b23a2a"];
function Comfort({ run, L, cell, label, value }: { run: DayRun; L: TdLabels; cell: string; label: string; value: string }) {
  const c = run.comfort;
  if (!c) return null;
  const lv = Math.max(c.heel, c.sea ?? 0);
  const w = c.waveM != null ? (Math.round(c.waveM * 10) / 10).toLocaleString() : "";
  const sea = c.sea == null ? L.tdNoWaves : c.sea === 0 ? L.tdFlat : (c.seaFrom === "ahead" ? L.tdSeaAhead : c.seaFrom === "beam" ? L.tdSeaBeam : L.tdSeaBehind).replace("{w}", w);
  const heel = c.heel === 2 ? L.tdHeelLots : c.heel === 1 ? L.tdHeelSome : null;
  return (
    <div className={cell}>
      <span className={label}>{L.tdComfort}</span>
      <span className={`flex items-center gap-1.5 ${value}`}>
        <span className="h-2 w-2 rounded-full" style={{ background: COMFORT_DOT[lv] }} aria-hidden="true" />
        {[L.tdEasy, L.tdSome, L.tdLively][lv]}
      </span>
      <span className="text-[12px] text-muted">{[heel, sea].filter(Boolean).join(", ")}</span>
    </div>
  );
}

/** Stretch by stretch: how the passage is sailed, with reefs. */
function SailPlan({ run, L }: { run: DayRun; L: TdLabels }) {
  if (!run.plan.length) return null;
  const tack = (t: string | null) => (t === "port" ? L.tdPort : L.tdStbd);
  const text = (g: DayRun["plan"][number]) => {
    const w = String(g.tws === g.twsMax ? g.tws : `${g.tws}–${g.twsMax}`);
    const n1 = (x: number) => String(Math.round(x));
    const base =
      g.kind === "beat"
        ? L.tdSegBeat.replace("{w}", w).replace("{s}", n1(g.nm * 1.45)).replace("{n}", n1(g.nm))
        : g.kind === "close"
          ? L.tdSegClose.replace("{tack}", tack(g.tack)).replace("{w}", w)
          : g.kind === "reach"
            ? L.tdSegReach.replace("{tack}", tack(g.tack)).replace("{w}", w)
            : g.kind === "broad"
              ? L.tdSegBroad.replace("{tack}", tack(g.tack)).replace("{w}", w)
              : g.kind === "run"
                ? L.tdSegRun.replace("{w}", w)
                : L.tdSegMotor.replace("{n}", n1(g.nm));
    return g.reef ? `${base}, ${g.reef === 2 ? L.tdReef2 : L.tdReef1}` : base;
  };
  return (
    <div className="mt-5">
      <h3 className="text-[15px] font-bold">{L.tdHowSail}</h3>
      <ol className="mt-2 flex flex-col">
        {run.plan.map((g, i) => (
          <li key={i} className="flex gap-3 border-t border-hair py-2 text-sm first:border-t-0">
            <span className="w-[92px] shrink-0 text-muted tabular-nums">
              {g.start}–{g.end}
            </span>
            <span className="flex items-start gap-2">
              <span className={`mt-1.5 h-2 w-3 shrink-0 rounded-sm ${g.kind === "motor" ? "border border-dashed border-ink/60" : "bg-magenta"}`} aria-hidden="true" />
              {text(g)}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-1 text-[12px] text-muted">{L.tdSailNote}</p>
    </div>
  );
}

/** Part of a line between two fractions of its length (0–1). */
function slice(coords: [number, number][], f0: number, f1: number): [number, number][] {
  if (coords.length < 2) return coords;
  const k = Math.cos((coords[0][1] * Math.PI) / 180);
  const seg = coords.slice(1).map((c, i) => Math.hypot((c[0] - coords[i][0]) * k, c[1] - coords[i][1]));
  const total = seg.reduce((a, b) => a + b, 0) || 1;
  const at = (f: number): [[number, number], number] => {
    let d = f * total;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i] || i === seg.length - 1) {
        const r = seg[i] ? Math.min(1, d / seg[i]) : 0;
        return [[coords[i][0] + (coords[i + 1][0] - coords[i][0]) * r, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * r], i];
      }
      d -= seg[i];
    }
    return [coords.at(-1)!, seg.length - 1];
  };
  const [a, ia] = at(f0);
  const [b, ib] = at(f1);
  return [a, ...coords.slice(ia + 1, ib + 1), b];
}

/** The 3 days as one line of route: tap a day to plan it. Not cards, so it does not look like a choice. */
function DayLine({ d, steps, k, onSelect, L }: { d: ThreeDays; steps: Step[]; k: number; onSelect: (i: number) => void; L: TdLabels }) {
  return (
    <div role="tablist" aria-label={L.tdDays} className="grid grid-cols-3">
      {steps.map((x, i) => {
        const on = i === k;
        const stay = x.c.id === "stay";
        return (
          <button key={d.days[i].date} type="button" role="tab" aria-selected={on} onClick={() => onSelect(i)} className="flex min-w-0 flex-col items-start py-2 text-left">
            <span className={`pl-0.5 text-[13px] ${on ? "font-bold text-magenta" : "text-muted"}`}>{d.days[i].short}</span>
            <span className="relative my-2 flex h-3 w-full items-center">
              {i === 0 && <span className="absolute left-0 h-3 w-3 rounded-full border-2 border-ink bg-white" aria-hidden="true" />}
              <span className={`mx-3 flex-1 ${stay ? "border-t-2 border-dotted border-[#7a93b0]" : on ? "h-[4px] rounded-full bg-magenta" : "h-[3px] rounded-full bg-ink/70"}`} aria-hidden="true" />
              <span className="absolute right-0 h-3 w-3 rounded-full border-2 border-white" style={{ background: on ? "#a3176b" : TONE_DOT[x.run?.tone ?? "rest"], boxShadow: "0 0 0 1px #d5dee8" }} aria-hidden="true" />
            </span>
            <span className={`w-full truncate font-serif text-[17px] italic ${on ? "" : "text-ink/80"}`}>{stay ? L.tdStay : x.c.dest}</span>
            <span className="text-[12px] text-muted tabular-nums">{x.run ? L.tdLeave.replace("{t}", x.run.dep) : L.tdIn.replace("{h}", x.c.dest)}</span>
          </button>
        );
      })}
    </div>
  );
}

function Check({ children, tone = "go" }: { children: React.ReactNode; tone?: "go" | "nogo" }) {
  return (
    <p className={`flex items-center gap-2 text-sm ${tone === "go" ? "text-go" : "text-nogo"}`} role="status">
      {tone === "go" && (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5 L10 17.5 L19 7.5" />
        </svg>
      )}
      {children}
    </p>
  );
}

export function Planner({ d, L, crew, startDay = 0 }: { d: ThreeDays; L: TdLabels; crew: boolean; startDay?: number }) {
  const p = usePlan(d);
  const [sel, setSel] = useState(startDay);
  const [failed, setFailed] = useState(false);
  const [, startSaving] = useTransition();
  const k = Math.min(sel, p.steps.length - 1);
  const st = p.steps[k];
  const day = d.days[k];
  const last = p.steps.length - 1;
  const lastDay = d.days[last];
  const end = p.steps[last].c.dest;
  const sailing = p.steps.some((x) => x.c.id !== "stay");

  // Save whenever the path changes, and once on opening when nothing is saved for these days yet.
  const path: PathPick[] = useMemo(() => p.steps.map((x) => ({ choice: x.c.id, t: x.run?.t ?? null })), [p.steps]);
  const sig = JSON.stringify(path);
  const savedSig = useRef(d.saved ? JSON.stringify(d.saved) : null);
  useEffect(() => {
    if (!crew || sig === savedSig.current) return;
    const t = setTimeout(() => {
      startSaving(async () => {
        const res = await saveDays(JSON.parse(sig) as PathPick[]).catch(() => ({ error: "network" }));
        setFailed("error" in res);
        if (!("error" in res)) savedSig.current = sig;
      });
    }, 400);
    return () => clearTimeout(t);
  }, [sig, crew]);

  const { routes, pins } = useMemo(() => {
    const routes: MapRoute[] = [];
    const pins: MapPin[] = [];
    p.steps.forEach((x, i) => {
      if (x.c.coords.length < 2) return;
      if (i === k && x.run?.plan.length) {
        // The selected passage as sailed: solid where we sail, dashed where we motor.
        x.run.plan.forEach((g, j) => routes.push({ id: `d${i}-s${j}`, color: g.kind === "motor" ? "#13294b" : "#a3176b", active: g.kind !== "motor", strong: g.kind !== "motor", coords: slice(x.c.coords, g.from, g.to), harbours: [] }));
      } else routes.push({ id: `d${i}-${x.c.id}`, color: i === k ? "#a3176b" : "#13294b", active: true, strong: i === k, coords: x.c.coords, harbours: [] });
      const [lon, lat] = x.c.coords.at(-1)!;
      pins.push({ lon, lat, label: d.days[i].short, text: `${d.days[i].heading}: ${x.c.dest}`, tone: i === k ? "magenta" : "plum" });
      if (i === k) for (const f of x.c.fallbacks) pins.push({ lon: f.lon, lat: f.lat, label: "⚓", text: f.name, tone: "plum" });
    });
    const c0 = p.steps[0].c.coords[0];
    if (c0) routes.push({ id: "start", color: "#13294b", active: true, coords: [c0, c0], harbours: [{ name: p.steps[0].node.from, lon: c0[0], lat: c0[1] }] });
    return { routes, pins };
  }, [p.steps, k, d.days]);

  const select = (i: number) => {
    setSel(i);
    document.getElementById("day-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const lc = (s: string) => (s === L.tdTomorrow || s === L.tdToday ? s.toLowerCase() : s);
  const readOnly = !crew;

  return (
    <div className="flex w-full flex-col">
      <div className="relative h-[38vh] min-h-[260px] overflow-hidden bg-mist">
        <VoyageMap compact track={[]} fit="routes" routes={routes} pins={pins} />
        <div className="pointer-events-none absolute top-5 left-5 [text-shadow:0_0_10px_#fff,0_0_4px_#fff,0_0_2px_#fff]">
          <p className="text-[13px] text-muted">{L.tdFrom.replace("{h}", p.steps[0].node.from)}</p>
          <h1 className="font-serif text-[38px] leading-none font-semibold">{L.tdTitle}</h1>
        </div>
      </div>

      <div className="mx-auto w-full max-w-2xl px-5">
        <p className="mt-4 font-serif text-[22px] leading-tight italic">{sailing ? L.tdBy.replace("{h}", end).replace("{d}", lc(lastDay.heading)) : L.tdStaying.replace("{h}", end)}</p>
        {readOnly && <p className="mt-1 text-sm text-muted">{L.tdFamilyNote}</p>}
        {d.changed && (
          <p className="mt-3 rounded-[14px] bg-caution-pale px-3.5 py-3 text-sm text-caution">
            {L.tdChangedBox.replace("{d}", lc(d.days[d.changed.day].heading)).replace("{x}", d.changed.text)}
          </p>
        )}

        <div className="mt-2">
          <DayLine d={d} steps={p.steps} k={k} onSelect={select} L={L} />
        </div>

        <section id="day-panel" role="tabpanel" aria-label={day.heading} className="mt-5 scroll-mt-4 border-t border-hair pt-5">
          <p className="text-[13px] text-muted">{L.tdDayOf.replace("{n}", String(k + 1)).replace("{d}", day.dateLabel)}</p>
          {readOnly ? (
            <h2 className="mt-0.5 font-serif text-[26px] leading-tight italic">{st.run ? `${st.node.from} – ${st.c.dest}` : L.tdStayIn.replace("{h}", st.c.dest)}</h2>
          ) : (
            <>
              <h2 className="mt-0.5 text-[22px] font-semibold">{L.tdWhereTo.replace("{h}", st.node.from)}</h2>
              <div role="radiogroup" aria-label={L.tdWhereTo.replace("{h}", st.node.from)} className="mt-3 flex flex-col gap-2">
                {st.node.choices.map((c, i) => {
                  const on = i === st.ci;
                  const r = on ? st.run : c.runs[c.runIdx];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => p.pick(k, i)}
                      className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-left transition-colors ${on ? "border-2 border-magenta bg-[#fdf5f9]" : "border border-rule bg-white"}`}
                    >
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-magenta" : "border-rule"}`} aria-hidden="true">
                        {on && <span className="h-2.5 w-2.5 rounded-full bg-magenta" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-serif text-[20px] italic">{c.id === "stay" ? L.tdStayIn.replace("{h}", c.dest) : c.id === "two" ? L.tdStraightOn.replace("{h}", c.dest) : c.id.startsWith("hop:") ? L.tdHopTo.replace("{h}", c.dest) : c.dest}</span>
                          {c.recommended && <span className="shrink-0 text-[12px] font-bold text-magenta">{L.tdRecommended}</span>}
                        </span>
                        <span className="flex items-center gap-1.5 text-[13px] text-muted">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_DOT[r?.tone ?? "rest"] }} aria-hidden="true" />
                          {c.unchecked && <span className="text-caution">{L.tdUnchecked}, </span>}
                          {r ? L.tdChoiceLine.replace("{v}", c.id === "one" && c.badge !== r.assess ? `${c.badge}, ${r.assess.toLowerCase()}` : r.assess).replace("{nm}", String(c.nm)).replace("{d}", r.dur) : c.badge}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {st.run ? (
            <div className="mt-6">
              <h3 className="text-[15px] font-bold">{L.tdWhenLeave}</h3>
              <div className={`mt-2 flex items-center gap-3 ${readOnly ? "justify-start" : "justify-between"}`}>
                {!readOnly && (
                  <button type="button" disabled={st.ri === 0} onClick={() => p.shift(k, -1)} className="flex h-11 min-w-11 items-center justify-center rounded-full border border-rule px-3.5 text-sm font-bold disabled:opacity-30">
                    {L.tdEarlier}
                  </button>
                )}
                <p className={`leading-tight ${readOnly ? "" : "text-center"}`}>
                  <span className="block text-[40px] leading-none font-bold tabular-nums">{st.run.dep}</span>
                  <span className="text-[13px] text-muted tabular-nums">
                    {L.tdInAt.replace("{t}", st.run.arr)}
                    {st.run.arrNextDay ? ` ${L.tdNextDay}` : ""}
                  </span>
                </p>
                {!readOnly && (
                  <button type="button" disabled={st.ri >= st.c.runs.length - 1} onClick={() => p.shift(k, 1)} className="flex h-11 min-w-11 items-center justify-center rounded-full border border-rule px-3.5 text-sm font-bold disabled:opacity-30">
                    {L.tdLater}
                  </button>
                )}
              </div>
              <div className="mt-4">
                <Strip bands={st.node.bands} run={st.run} />
              </div>
              <div className="mt-3">
                <Facts run={st.run} nm={st.c.nm} L={L} />
              </div>
              <SailPlan run={st.run} L={L} />
              {st.c.id === "two" && <p className="mt-2 text-sm text-muted">{st.c.why}</p>}
              <div className="mt-4">
                <h3 className="text-[15px] font-bold">{L.tdFallbacks}</h3>
                {st.c.fallbacks.length ? (
                  <ul className="mt-1 flex flex-col gap-1 text-sm">
                    {st.c.fallbacks.map((f) => (
                      <li key={f.name} className="flex items-baseline gap-2">
                        <span className="h-2 w-2 shrink-0 translate-y-[-1px] rounded-full bg-plum" aria-hidden="true" />
                        <span>
                          {L.tdFallbackLine.replace("{h}", f.name).replace("{along}", String(f.along)).replace("{off}", String(f.off))}
                          {!f.kept && <span className="text-muted"> ({L.tdUnchecked})</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-muted">{L.tdNoFallback}</p>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-[18px] bg-rest-pale px-4 py-4">
              <p className="font-serif text-2xl italic">{st.c.badge}</p>
              <p className="mt-1 text-sm">{st.c.why}</p>
              {st.c.again && <p className="mt-1 text-sm text-muted">{st.c.again}.</p>}
            </div>
          )}
          <div className="mt-2 flex flex-col">
            <div className="flex flex-wrap gap-x-5">
              {st.c.detailHref && (
                <Link href={`${st.c.detailHref}${st.run ? `&dep=${st.run.legs.at(-1)!.dep}` : ""}`} className="inline-flex min-h-11 items-center text-sm font-bold text-magenta">
                  {L.tdHourly}
                </Link>
              )}
              {st.c.ideasHref && (
                <Link href={st.c.ideasHref} className="inline-flex min-h-11 items-center text-sm font-bold text-magenta">
                  {L.tdIdeas}
                </Link>
              )}
            </div>
            {failed ? (
              <Check tone="nogo">{L.tdSaveFailed}</Check>
            ) : (
              p.touched === k && <Check>{k < last ? L.tdChosenNext.replace("{d}", d.days[k + 1].heading).replace("{h}", st.c.dest) : L.tdChosen}</Check>
            )}
          </div>

          {k < last ? (
            <button type="button" onClick={() => select(k + 1)} className="mt-4 min-h-12 w-full rounded-full bg-ink text-[15px] font-bold text-white">
              {readOnly ? d.days[k + 1].heading : L.tdPlanDay.replace("{d}", d.days[k + 1].heading)}
            </button>
          ) : (
            !readOnly && (
              <div className="mt-6 rounded-[20px] border border-go/25 bg-go-pale px-4 py-4 text-go">
                <p className="font-serif text-[22px] italic">{L.tdPlanned}</p>
                <ol className="mt-2 flex flex-col gap-1 text-[15px] text-ink">
                  {p.steps.map((x, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="w-24 shrink-0 font-bold">{d.days[i].short}</span>
                      <span>{x.run ? L.tdSailLine.replace("{a}", x.node.from).replace("{b}", x.c.dest).replace("{t}", x.run.dep) : L.tdStayIn.replace("{h}", x.c.dest)}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-sm text-ink/80">{L.tdPlannedNote}</p>
              </div>
            )
          )}
        </section>

        <section className="mt-9">
          <h2 className="text-[22px] font-semibold">{L.tdAfter}</h2>
          <p className="mt-0.5 text-sm text-muted">{L.tdAfterNote.replace("{d}", lc(lastDay.heading))}</p>
          <ol className="relative mt-4 flex flex-col gap-4 pl-6 opacity-70">
            <span className="absolute top-2 bottom-2 left-[5px] w-0.5 border-l-2 border-dashed border-rule" aria-hidden="true" />
            {p.later.map((l) => (
              <li key={l.date} className="relative">
                <span className="absolute top-1.5 -left-6 h-3 w-3 rounded-full border-2 border-white" style={{ background: TONE_DOT[l.tone] }} aria-hidden="true" />
                <p className="text-[13px] text-muted">{l.day}</p>
                <p className="text-[15px]">{l.text}</p>
              </li>
            ))}
            {!p.later.length && <li className="text-sm text-muted">{L.tdNoFar}</li>}
          </ol>
        </section>
      </div>
    </div>
  );
}
