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

export function Planner({ d }: { d: ProtoData }) {
  const p = usePlan(d);
  const [sel, setSel] = useState(0);
  const k = Math.min(sel, p.steps.length - 1);
  const st = p.steps[k];
  const day = d.days[k];
  const sailing = p.steps.filter((x) => x.c.id !== "stay");
  const end = p.steps.at(-1)!.c.dest;

  const { routes, pins } = useMemo(() => {
    const routes: MapRoute[] = [];
    const pins: MapPin[] = [];
    p.steps.forEach((x, i) => {
      if (x.c.coords.length < 2) return;
      routes.push({ id: `d${i}-${x.c.id}`, color: i === k ? "#a3176b" : "#13294b", active: true, strong: i === k, coords: x.c.coords, harbours: [] });
      const [lon, lat] = x.c.coords.at(-1)!;
      pins.push({ lon, lat, label: d.days[i].short, text: `${d.days[i].heading}: ${x.c.dest}`, tone: i === k ? "magenta" : "plum" });
    });
    // Always show where we start, also on 3 harbour days.
    const c0 = p.steps[0].c.coords[0];
    if (c0) routes.push({ id: "start", color: "#13294b", active: true, coords: [c0, c0], harbours: [{ name: p.steps[0].node.from, lon: c0[0], lat: c0[1] }] });
    return { routes, pins };
  }, [p.steps, k, d.days]);

  const lastDay = d.days[p.steps.length - 1];
  return (
    <div className="flex w-full flex-col pb-28">
      <div className="relative h-[42vh] min-h-[280px] overflow-hidden bg-mist">
        <VoyageMap compact track={[]} fit="routes" routes={routes} pins={pins} />
        <div className="pointer-events-none absolute top-5 left-5 [text-shadow:0_0_8px_#fff,0_0_3px_#fff]">
          <p className="text-[13px] text-muted">From {p.steps[0].node.from}</p>
          <h1 className="font-serif text-[40px] leading-none font-semibold">Next 3 days</h1>
        </div>
        <p className="pointer-events-none absolute right-24 bottom-5 left-5 font-serif text-[24px] leading-tight font-medium italic [text-shadow:0_0_8px_#fff,0_0_3px_#fff]">
          {sailing.length ? `${end} by ${lastDay.heading === "Tomorrow" ? "tomorrow" : lastDay.heading}` : `Staying in ${end}`}
        </p>
      </div>

      <div className="mx-auto w-full max-w-2xl px-5">
        {d.changed && <p className="mt-4 rounded-[14px] bg-caution-pale px-3.5 py-3 text-sm text-caution">The newest forecast changed tomorrow: {d.changed}</p>}

        <div role="tablist" aria-label="Days" className="mt-4 grid grid-cols-3 gap-1.5">
          {p.steps.map((x, i) => {
            const on = i === k;
            return (
              <button
                key={d.days[i].date}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setSel(i)}
                className={`flex min-w-0 flex-col items-start rounded-2xl px-3 py-2.5 text-left transition-colors ${on ? "bg-ink text-white" : "bg-mist"}`}
              >
                <span className="flex items-center gap-1.5 text-[12px] font-bold">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_DOT[x.run?.tone ?? x.c.tone] }} aria-hidden="true" />
                  {d.days[i].short}
                </span>
                <span className="w-full truncate font-serif text-[17px] italic">{x.c.id === "stay" ? "Stay" : x.c.dest}</span>
                <span className={`text-[12px] tabular-nums ${on ? "text-white/75" : "text-muted"}`}>{x.run ? `Leave ${x.run.dep}` : "Harbour day"}</span>
              </button>
            );
          })}
        </div>

        <section role="tabpanel" aria-label={day.heading} className="mt-6">
          <p className="text-[13px] text-muted">{day.dateLabel}</p>
          <h2 className="font-serif text-[28px] leading-tight font-medium italic">{st.c.id === "stay" ? `Stay in ${st.node.from}` : `${st.node.from} to ${st.c.dest}`}</h2>

          <div role="radiogroup" aria-label={`What we do on ${day.heading}`} className="-mx-5 flex snap-x gap-2 overflow-x-auto px-5 pt-3 pb-1">
            {st.node.choices.map((c, i) => {
              const on = i === st.ci;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => p.pick(k, i)}
                  className={`flex shrink-0 snap-start flex-col items-start gap-1 rounded-2xl px-4 py-3 text-left ${on ? "border-2 border-magenta bg-[#fdf5f9]" : "border border-rule bg-white"}`}
                >
                  <span className="flex items-center gap-2 text-[12px] font-bold">
                    <span className="h-2 w-2 rounded-full" style={{ background: TONE_DOT[c.tone] }} aria-hidden="true" />
                    {c.recommended ? "Recommended" : c.badge}
                  </span>
                  <span className="font-serif text-xl italic">{c.id === "stay" ? "Stay" : c.dest}</span>
                </button>
              );
            })}
          </div>

          {st.run ? (
            <div className="mt-5">
              <div className="flex items-end justify-between">
                <p className="text-[44px] leading-none font-bold tabular-nums">{st.run.dep}</p>
                <p className="pb-1 text-right text-[15px]">
                  <span className="text-muted">in at </span>
                  <strong>{st.run.arr}</strong>
                  {st.run.arrNextDay && <span className="text-muted"> next day</span>}
                  <span className="block text-[13px] text-muted">
                    {st.c.nm} nm, {st.run.wind}
                  </span>
                </p>
              </div>
              <div className="mt-3">
                <Strip bands={st.node.bands} run={st.run} />
              </div>
              {st.c.runs.length > 1 && (
                <div className="mt-2 flex justify-between">
                  <button type="button" disabled={st.ri === 0} onClick={() => p.shift(k, -1)} className="min-h-11 text-sm font-bold disabled:opacity-30">
                    Leave earlier
                  </button>
                  <button type="button" disabled={st.ri >= st.c.runs.length - 1} onClick={() => p.shift(k, 1)} className="min-h-11 text-sm font-bold disabled:opacity-30">
                    Leave later
                  </button>
                </div>
              )}
              <p className={`mt-2 rounded-[14px] px-3.5 py-3 text-sm ${TONE_CLS[st.run.tone]}`}>{st.run.note}</p>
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
            <Chosen show={p.touched === k} text={k < p.steps.length - 1 ? `Chosen. The days after now start from ${st.c.dest}.` : undefined} />
          </div>
          {k < p.steps.length - 1 && (
            <button type="button" onClick={() => setSel(k + 1)} className="mt-3 min-h-11 w-full rounded-full border border-rule text-sm font-bold">
              Next: {d.days[k + 1].heading}
            </button>
          )}
        </section>

        <section className="mt-9">
          <h2 className="text-[22px] font-semibold">Then, less certain</h2>
          <p className="mt-0.5 text-sm text-muted">Follows from where {lastDay.heading === "Tomorrow" ? "tomorrow" : lastDay.heading} ends. You decide these days when they are closer.</p>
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
