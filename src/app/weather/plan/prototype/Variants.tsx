"use client";
// PROTOTYPE (throwaway): plan the next 3 days, with 2 more as an outlook, on /weather/plan?variant=B. Nothing is saved.
import Link from "next/link";
import { useMemo, useState } from "react";
import { VoyageMap, type MapPin, type MapRoute } from "@/components/VoyageMap";
import type { ProtoChoice, ProtoData, ProtoNode, ProtoRun, Tone } from "./data";

const TONE_CLS: Record<Tone, string> = { go: "bg-go-pale text-go", caution: "bg-caution-pale text-caution", nogo: "bg-nogo-pale text-nogo", rest: "bg-rest-pale text-ink" };
const TONE_DOT: Record<Tone, string> = { go: "#1f7a63", caution: "#c98a12", nogo: "#b23a2a", rest: "#7a93b0" };

type Step = { key: string; node: ProtoNode; ci: number; c: ProtoChoice; ri: number; run: ProtoRun | undefined };

/** The chosen path through the 3 days. A day not touched yet follows its recommendation. */
function usePlan(d: ProtoData) {
  const [picks, setPicks] = useState<(number | null)[]>([null, null, null]);
  const [times, setTimes] = useState<Record<string, number>>({});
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

function Chosen({ show, text = "Chosen. If the forecast gets worse, your phone will tell you." }: { show: boolean; text?: string }) {
  if (!show) return null;
  return (
    <p className="flex items-center gap-2 text-sm text-go" role="status">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12.5 L10 17.5 L19 7.5" />
      </svg>
      {text}
    </p>
  );
}

/** Wind 06–21 with the passage framed in magenta. */
function Strip({ bands, run }: { bands: string[]; run?: ProtoRun }) {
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

function Links({ c }: { c: ProtoChoice }) {
  return (
    <div className="flex flex-wrap gap-x-5">
      {c.detailHref && (
        <Link href={c.detailHref} className="inline-flex min-h-11 items-center text-sm font-bold text-magenta">
          The passage hour by hour
        </Link>
      )}
      {c.ideasHref && (
        <Link href={c.ideasHref} className="inline-flex min-h-11 items-center text-sm font-bold text-magenta">
          Ideas for a harbour day
        </Link>
      )}
    </div>
  );
}

const hm = (dur: string) => dur.replace(" h 00", " h");

/** The same four facts for every departure, always in the same place, so times are easy to compare. */
function Facts({ run, nm }: { run: ProtoRun; nm: number }) {
  const cell = "flex flex-col gap-0.5 rounded-[14px] bg-mist px-3 py-2.5";
  const label = "text-[12px] text-muted";
  const value = "text-[17px] font-bold tabular-nums leading-tight";
  return (
    <div className="flex flex-col gap-1.5" aria-live="polite">
      <div className={`flex items-baseline gap-3 rounded-[14px] px-3.5 py-3 transition-colors ${TONE_CLS[run.tone]}`}>
        <span className="h-2.5 w-2.5 shrink-0 translate-y-[-1px] self-center rounded-full" style={{ background: TONE_DOT[run.tone] }} aria-hidden="true" />
        <p className="text-[15px] leading-snug">
          <strong>{run.assess}.</strong> {run.why}.
        </p>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <div className={cell}>
          <span className={label}>Under way</span>
          <span className={value}>{hm(run.dur)}</span>
          <span className="text-[12px] text-muted">{nm} nm</span>
        </div>
        <div className={cell}>
          <span className={label}>Wind</span>
          <span className={value}>{run.windKn} kn</span>
          <span className="text-[12px] text-muted">
            {run.windDir}, gusts {run.gust}
          </span>
        </div>
        <div className={cell}>
          <span className={label}>Motoring</span>
          <span className={value}>{run.motorMin ? `${run.motorMin} min` : "None"}</span>
          <span className="text-[12px] text-muted">{run.motorMin ? "light wind" : "sailing all the way"}</span>
        </div>
      </div>
    </div>
  );
}

/** The 3 days as one line of route: tap a day to plan it. Deliberately not cards, so it does not look like a choice. */
function DayLine({ d, steps, k, onSelect }: { d: ProtoData; steps: Step[]; k: number; onSelect: (i: number) => void }) {
  return (
    <div role="tablist" aria-label="Days" className="grid grid-cols-3">
      {steps.map((x, i) => {
        const on = i === k;
        const stay = x.c.id === "stay";
        const tone = x.run?.tone ?? "rest";
        return (
          <button key={d.days[i].date} type="button" role="tab" aria-selected={on} onClick={() => onSelect(i)} className="group flex min-w-0 flex-col items-start pt-2 pb-2 text-left">
            <span className={`pl-0.5 text-[13px] ${on ? "font-bold text-magenta" : "text-muted"}`}>{d.days[i].short}</span>
            <span className="relative my-2 flex h-3 w-full items-center">
              {i === 0 && <span className="absolute left-0 h-3 w-3 rounded-full border-2 border-ink bg-white" aria-hidden="true" />}
              <span
                className={`ml-3 mr-3 flex-1 ${stay ? "border-t-2 border-dotted border-[#7a93b0]" : on ? "h-[4px] rounded-full bg-magenta" : "h-[3px] rounded-full bg-ink/70"}`}
                aria-hidden="true"
              />
              <span className="absolute right-0 h-3 w-3 rounded-full border-2 border-white" style={{ background: on ? "#a3176b" : TONE_DOT[tone], boxShadow: "0 0 0 1px #d5dee8" }} aria-hidden="true" />
            </span>
            <span className={`w-full truncate font-serif text-[17px] italic ${on ? "" : "text-ink/80"}`}>{stay ? `Stay` : x.c.dest}</span>
            <span className="text-[12px] text-muted tabular-nums">{x.run ? `Leave ${x.run.dep}` : `in ${x.c.dest}`}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Planner({ d }: { d: ProtoData }) {
  const p = usePlan(d);
  const [sel, setSel] = useState(0);
  const k = Math.min(sel, p.steps.length - 1);
  const st = p.steps[k];
  const day = d.days[k];
  const last = p.steps.length - 1;
  const lastDay = d.days[last];
  const end = p.steps[last].c.dest;
  const sailing = p.steps.some((x) => x.c.id !== "stay");

  const { routes, pins } = useMemo(() => {
    const routes: MapRoute[] = [];
    const pins: MapPin[] = [];
    p.steps.forEach((x, i) => {
      if (x.c.coords.length < 2) return;
      routes.push({ id: `d${i}-${x.c.id}`, color: i === k ? "#a3176b" : "#13294b", active: true, strong: i === k, coords: x.c.coords, harbours: [] });
      const [lon, lat] = x.c.coords.at(-1)!;
      pins.push({ lon, lat, label: d.days[i].short, text: `${d.days[i].heading}: ${x.c.dest}`, tone: i === k ? "magenta" : "plum" });
    });
    const c0 = p.steps[0].c.coords[0];
    if (c0) routes.push({ id: "start", color: "#13294b", active: true, coords: [c0, c0], harbours: [{ name: p.steps[0].node.from, lon: c0[0], lat: c0[1] }] });
    return { routes, pins };
  }, [p.steps, k, d.days]);

  const select = (i: number) => {
    setSel(i);
    document.getElementById("day-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex w-full flex-col pb-28">
      <div className="relative h-[38vh] min-h-[260px] overflow-hidden bg-mist">
        <VoyageMap compact track={[]} fit="routes" routes={routes} pins={pins} />
        <div className="pointer-events-none absolute top-5 left-5 [text-shadow:0_0_10px_#fff,0_0_4px_#fff,0_0_2px_#fff]">
          <p className="text-[13px] text-muted">From {p.steps[0].node.from}</p>
          <h1 className="font-serif text-[38px] leading-none font-semibold">Next 3 days</h1>
        </div>
      </div>

      <div className="mx-auto w-full max-w-2xl px-5">
        <p className="mt-4 font-serif text-[22px] leading-tight italic">{sailing ? `${end} by ${lastDay.heading.toLowerCase() === "tomorrow" ? "tomorrow" : lastDay.heading}` : `Staying in ${end}`}</p>
        {d.changed && <p className="mt-3 rounded-[14px] bg-caution-pale px-3.5 py-3 text-sm text-caution">The newest forecast changed tomorrow: {d.changed}</p>}

        <div className="mt-2">
          <DayLine d={d} steps={p.steps} k={k} onSelect={select} />
        </div>

        <section id="day-panel" role="tabpanel" aria-label={day.heading} className="mt-5 scroll-mt-4 border-t border-hair pt-5">
          <p className="text-[13px] text-muted">
            Day {k + 1} of 3, {day.dateLabel}
          </p>
          <h2 className="mt-0.5 text-[22px] font-semibold">Where to from {st.node.from}?</h2>

          <div role="radiogroup" aria-label={`Where to on ${day.heading}`} className="mt-3 flex flex-col gap-2">
            {st.node.choices.map((c, i) => {
              const on = i === st.ci;
              const r = c.runs[c.runIdx];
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
                      <span className="truncate font-serif text-[20px] italic">{c.id === "stay" ? `Stay in ${c.dest}` : c.id === "two" ? `Straight on to ${c.dest}` : c.dest}</span>
                      {c.recommended && <span className="shrink-0 text-[12px] font-bold text-magenta">Recommended</span>}
                    </span>
                    <span className="flex items-center gap-1.5 text-[13px] text-muted">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_DOT[r?.tone ?? "rest"] }} aria-hidden="true" />
                      {r ? `${r.assess}, ${c.nm} nm, about ${hm(r.dur)}` : c.badge}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {st.run ? (
            <div className="mt-6">
              <h3 className="text-[15px] font-bold">When we leave</h3>
              <div className="mt-2 flex items-center justify-between gap-3">
                <button type="button" disabled={st.ri === 0} onClick={() => p.shift(k, -1)} className="flex h-11 min-w-11 items-center justify-center rounded-full border border-rule px-3.5 text-sm font-bold disabled:opacity-30">
                  Earlier
                </button>
                <p className="text-center leading-tight">
                  <span className="block text-[40px] leading-none font-bold tabular-nums">{st.run.dep}</span>
                  <span className="text-[13px] text-muted tabular-nums">
                    in at {st.run.arr}
                    {st.run.arrNextDay ? " next day" : ""}
                  </span>
                </p>
                <button type="button" disabled={st.ri >= st.c.runs.length - 1} onClick={() => p.shift(k, 1)} className="flex h-11 min-w-11 items-center justify-center rounded-full border border-rule px-3.5 text-sm font-bold disabled:opacity-30">
                  Later
                </button>
              </div>
              <div className="mt-4">
                <Strip bands={st.node.bands} run={st.run} />
              </div>
              <div className="mt-3">
                <Facts run={st.run} nm={st.c.nm} />
              </div>
              {st.c.id === "two" && <p className="mt-2 text-sm text-muted">{st.c.why}</p>}
            </div>
          ) : (
            <div className="mt-5 rounded-[18px] bg-rest-pale px-4 py-4">
              <p className="font-serif text-2xl italic">{st.c.badge}</p>
              <p className="mt-1 text-sm">{st.c.why}</p>
              {st.c.again && <p className="mt-1 text-sm text-muted">{st.c.again}.</p>}
            </div>
          )}
          <div className="mt-2">
            <Links c={st.c} />
            <Chosen show={p.touched === k} text={k < last ? `Chosen. ${d.days[k + 1].heading} now starts from ${st.c.dest}.` : undefined} />
          </div>

          {k < last ? (
            <button type="button" onClick={() => select(k + 1)} className="mt-4 min-h-12 w-full rounded-full bg-ink text-[15px] font-bold text-white">
              Plan {d.days[k + 1].heading}
            </button>
          ) : (
            <div className="mt-6 rounded-[20px] border border-go/25 bg-go-pale px-4 py-4 text-go">
              <p className="font-serif text-[22px] italic">The next 3 days are planned</p>
              <ol className="mt-2 flex flex-col gap-1 text-[15px] text-ink">
                {p.steps.map((x, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-20 shrink-0 font-bold">{d.days[i].short}</span>
                    <span>{x.run ? `${x.node.from} to ${x.c.dest}, leave ${x.run.dep}` : `Stay in ${x.c.dest}`}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-sm text-ink/80">Your choices count right away; there is nothing to save. If a new forecast makes one of them worse, your phone tells you. Each evening the next day moves into the 3 days, and you plan it here.</p>
            </div>
          )}
        </section>

        <section className="mt-9">
          <h2 className="text-[22px] font-semibold">After that, less certain</h2>
          <p className="mt-0.5 text-sm text-muted">Starts where {lastDay.heading} ends. Only an outlook: you plan these days once they are within the 3 days.</p>
          <ol className="relative mt-4 flex flex-col gap-4 pl-6 opacity-70">
            <span className="absolute top-2 bottom-2 left-[5px] w-0.5 border-l-2 border-dashed border-rule" aria-hidden="true" />
            {p.later.map((l) => (
              <li key={l.date} className="relative">
                <span className="absolute top-1.5 -left-6 h-3 w-3 rounded-full border-2 border-white" style={{ background: TONE_DOT[l.tone] }} aria-hidden="true" />
                <p className="text-[13px] text-muted">{l.day}</p>
                <p className="text-[15px]">{l.text}</p>
              </li>
            ))}
            {!p.later.length && <li className="text-sm text-muted">No forecast that far yet.</li>}
          </ol>
        </section>
        <p className="mt-6 text-xs text-muted">Forecast from {d.asOf}</p>
      </div>
    </div>
  );
}
