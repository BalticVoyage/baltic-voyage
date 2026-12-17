"use client";
// PROTOTYPE (throwaway): three ways to decide tomorrow, on /weather/plan?variant=A|B|C. Nothing is saved.
import Link from "next/link";
import { useMemo, useState } from "react";
import { VoyageMap, type MapRoute } from "@/components/VoyageMap";
import type { ProtoChoice, ProtoData, ProtoLine, ProtoRun, Tone } from "./data";

const TONE_CLS: Record<Tone, string> = { go: "bg-go-pale text-go", caution: "bg-caution-pale text-caution", nogo: "bg-nogo-pale text-nogo", rest: "bg-rest-pale text-ink" };
const TONE_DOT: Record<Tone, string> = { go: "#1f7a63", caution: "#c98a12", nogo: "#b23a2a", rest: "#7a93b0" };

function useChoice(d: ProtoData) {
  const start = Math.max(0, d.choices.findIndex((c) => c.recommended));
  const [ci, setCi] = useState(start);
  const [runIdx, setRunIdx] = useState<Record<string, number>>({});
  const [chosen, setChosen] = useState(false);
  const c = d.choices[ci];
  const ri = runIdx[c.id] ?? c.runIdx;
  const run: ProtoRun | undefined = c.runs[ri];
  return {
    c,
    ci,
    run,
    ri,
    chosen,
    pick: (i: number) => {
      setCi(i);
      setChosen(true);
    },
    shift: (by: number) => {
      const n = Math.max(0, Math.min(c.runs.length - 1, ri + by));
      setRunIdx((m) => ({ ...m, [c.id]: n }));
      setChosen(true);
    },
  };
}

function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`rounded-full px-2.5 py-1 text-[12px] font-bold whitespace-nowrap ${TONE_CLS[tone]}`}>{children}</span>;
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
function Strip({ bands, run, tall = false }: { bands: string[]; run?: ProtoRun; tall?: boolean }) {
  const left = run ? (Math.max(0, run.depH - 6) / 16) * 100 : 0;
  const width = run ? (Math.min(16, Math.max(0.5, run.arrH - Math.max(6, run.depH))) / 16) * 100 : 0;
  return (
    <div aria-hidden="true">
      <div className={`relative flex gap-0.5 ${tall ? "h-11" : "h-6"}`}>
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

function Stepper({ c, run, ri, shift }: { c: ProtoChoice; run: ProtoRun; ri: number; shift: (n: number) => void }) {
  const btn = "flex h-11 min-w-11 items-center justify-center rounded-full border border-rule px-3 text-sm font-bold disabled:opacity-30";
  return (
    <div className="flex items-center justify-between gap-3">
      <button type="button" className={btn} disabled={ri === 0} onClick={() => shift(-1)}>
        Earlier
      </button>
      <p className="text-center leading-tight">
        <span className="block text-[26px] font-bold tabular-nums">{run.dep}</span>
        <span className="text-[13px] text-muted">
          in at {run.arr}
          {run.arrNextDay ? " next day" : ""}
        </span>
      </p>
      <button type="button" className={btn} disabled={ri >= c.runs.length - 1} onClick={() => shift(1)}>
        Later
      </button>
    </div>
  );
}

function NextLines({ lines, serif = false }: { lines: ProtoLine[]; serif?: boolean }) {
  const [more, setMore] = useState(false);
  const shown = more ? lines : lines.slice(0, 2);
  return (
    <div>
      <ol className="flex flex-col">
        {shown.map((l, i) => (
          <li key={l.date} className="flex items-baseline gap-3 border-t border-hair py-3">
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_DOT[l.tone] }} aria-hidden="true" />
            <span className={`w-24 shrink-0 ${serif ? "font-serif text-lg italic" : "text-sm font-bold"}`}>{l.day}</span>
            <span className={`text-[15px] ${i >= 2 ? "text-muted" : ""}`}>{l.text}</span>
          </li>
        ))}
      </ol>
      {lines.length > 2 && (
        <button type="button" onClick={() => setMore((m) => !m)} className="min-h-11 text-sm font-bold">
          {more ? "Fewer days" : `${lines.length - 2} more days, less certain`}
        </button>
      )}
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

// ─────────────────────────────────────────────────────────── A: decision card
export function VariantA({ d }: { d: ProtoData }) {
  const s = useChoice(d);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-[22px] pb-28">
      <p className="text-[13px] text-muted">From {d.from}</p>
      <h1 className="mt-0.5 text-[40px] leading-none font-semibold">{d.heading}</h1>
      <p className="mt-1.5 text-[15px] text-muted">{d.dateLabel}</p>
      {d.changed && <p className="mt-3 rounded-[14px] bg-caution-pale px-3.5 py-3 text-sm text-caution">The newest forecast changed: {d.changed}</p>}

      <div role="radiogroup" aria-label={`What we do ${d.heading.toLowerCase()}`} className="mt-5 flex flex-col gap-2.5">
        {d.choices.map((c, i) => {
          const on = i === s.ci;
          const r = c.runs[on ? s.ri : c.runIdx];
          return (
            <div key={c.id} className={`rounded-[18px] transition-colors ${on ? "border-2 border-magenta bg-[#fdf5f9]" : "border border-rule bg-white"}`}>
              <button type="button" role="radio" aria-checked={on} onClick={() => s.pick(i)} className="block w-full px-4 pt-3.5 pb-3 text-left">
                {c.recommended && <span className="mb-1 block text-[13px] font-bold text-magenta">Recommended</span>}
                <span className="flex items-start justify-between gap-3">
                  <span className="font-serif text-[23px] leading-tight font-medium italic">{c.title}</span>
                  <Badge tone={c.tone}>{c.badge}</Badge>
                </span>
                <span className="mt-1 block text-[15px] text-ink/80">{r ? `Leave ${r.dep}, in at ${r.arr}${r.arrNextDay ? " next day" : ""}. ${c.nm} nm` : "Harbour day"}</span>
              </button>
              {on && (
                <div className="flex flex-col gap-3.5 border-t border-magenta/15 px-4 pt-3.5 pb-4">
                  {r && c.runs.length > 1 && <Stepper c={c} run={r} ri={s.ri} shift={s.shift} />}
                  {r && <Strip bands={d.bands} run={r} />}
                  <p className="text-sm leading-snug text-ink/85">{r ? r.note : c.why}</p>
                  {!r && c.again && <p className="text-sm text-muted">{c.again}.</p>}
                  <Links c={c} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3">
        <Chosen show={s.chosen} />
      </div>

      <section className="mt-8">
        <h2 className="text-[22px] font-semibold">Then</h2>
        <p className="mt-0.5 mb-2 text-sm text-muted">Follows from {d.heading.toLowerCase()}&apos;s choice and updates with every forecast.</p>
        <NextLines lines={s.c.next} />
      </section>
      <p className="mt-6 text-xs text-muted">Forecast from {d.asOf}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────── B: chart first
export function VariantB({ d }: { d: ProtoData }) {
  const s = useChoice(d);
  const routes = useMemo<MapRoute[]>(
    () => [
      {
        id: `p-${s.c.id}`,
        color: "#a3176b",
        active: true,
        strong: true,
        coords: s.c.coords.length > 1 ? s.c.coords : [s.c.coords[0], s.c.coords[0]],
        harbours: [s.c.coords[0], s.c.coords.at(-1)!].map((c, i) => ({ name: i ? s.c.dest : d.from, lon: c[0], lat: c[1] })),
      },
    ],
    [s.c, d.from],
  );
  return (
    <div className="flex w-full flex-col pb-28">
      <div className="relative h-[46vh] min-h-[300px] overflow-hidden bg-mist">
        <VoyageMap compact track={[]} fit="routes" routes={routes} />
        <div className="pointer-events-none absolute top-5 left-5 [text-shadow:0_0_8px_#fff,0_0_3px_#fff]">
          <p className="text-[13px] text-muted">{d.dateLabel}</p>
          <h1 className="font-serif text-[40px] leading-none font-semibold">{d.heading}</h1>
        </div>
        <p className="pointer-events-none absolute right-24 bottom-5 left-5 font-serif text-[26px] leading-tight font-medium italic [text-shadow:0_0_8px_#fff,0_0_3px_#fff]">
          {s.c.id === "stay" ? `Staying in ${d.from}` : `To ${s.c.dest}`}
        </p>
      </div>

      <div className="mx-auto w-full max-w-2xl px-5">
        <div role="radiogroup" aria-label="Choices" className="-mx-5 flex snap-x gap-2 overflow-x-auto px-5 pt-4 pb-1">
          {d.choices.map((c, i) => {
            const on = i === s.ci;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => s.pick(i)}
                className={`flex shrink-0 snap-start flex-col items-start gap-1 rounded-2xl px-4 py-3 text-left ${on ? "bg-ink text-white" : "border border-rule bg-white"}`}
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

        {s.run ? (
          <section className="mt-5">
            <div className="flex items-end justify-between">
              <p className="text-[44px] leading-none font-bold tabular-nums">{s.run.dep}</p>
              <p className="pb-1 text-right text-[15px]">
                <span className="text-muted">in at </span>
                <strong>{s.run.arr}</strong>
                <span className="block text-[13px] text-muted">{s.c.nm} nm</span>
              </p>
            </div>
            <div className="mt-3">
              <Strip bands={d.bands} run={s.run} tall />
            </div>
            {s.c.runs.length > 1 && (
              <div className="mt-2 flex justify-between">
                <button type="button" disabled={s.ri === 0} onClick={() => s.shift(-1)} className="min-h-11 text-sm font-bold disabled:opacity-30">
                  Leave earlier
                </button>
                <button type="button" disabled={s.ri >= s.c.runs.length - 1} onClick={() => s.shift(1)} className="min-h-11 text-sm font-bold disabled:opacity-30">
                  Leave later
                </button>
              </div>
            )}
            <p className={`mt-2 rounded-[14px] px-3.5 py-3 text-sm ${TONE_CLS[s.run.tone]}`}>{s.run.note}</p>
          </section>
        ) : (
          <section className="mt-5 rounded-[18px] bg-rest-pale px-4 py-4">
            <p className="font-serif text-2xl italic">Harbour day</p>
            <p className="mt-1 text-sm">{s.c.why}</p>
            <p className="mt-1 text-sm text-muted">{s.c.again}.</p>
          </section>
        )}
        <div className="mt-2">
          <Links c={s.c} />
          <Chosen show={s.chosen} />
        </div>

        <section className="mt-7">
          <h2 className="text-[22px] font-semibold">The days after</h2>
          <ol className="relative mt-3 flex flex-col gap-4 pl-6">
            <span className="absolute top-2 bottom-2 left-[5px] w-0.5 bg-rule" aria-hidden="true" />
            {s.c.next.slice(0, 4).map((l, i) => (
              <li key={l.date} className={`relative ${i >= 2 ? "opacity-60" : ""}`}>
                <span className="absolute top-1.5 -left-6 h-3 w-3 rounded-full border-2 border-white" style={{ background: TONE_DOT[l.tone] }} aria-hidden="true" />
                <p className="text-[13px] text-muted">{l.day}</p>
                <p className="text-[15px]">{l.text}</p>
              </li>
            ))}
          </ol>
        </section>
        <p className="mt-6 text-xs text-muted">Forecast from {d.asOf}</p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────── C: the sentence
export function VariantC({ d }: { d: ProtoData }) {
  const s = useChoice(d);
  const [open, setOpen] = useState<"where" | "when" | null>(null);
  const token = "cursor-pointer rounded-sm underline decoration-magenta decoration-dotted decoration-2 underline-offset-[6px] focus-visible:outline-2";
  const stay = s.c.id === "stay";
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-[22px] pb-28">
      <p className="text-[13px] text-muted">
        {d.dateLabel}, from {d.from}
      </p>
      {d.changed && <p className="mt-3 rounded-[14px] bg-caution-pale px-3.5 py-3 text-sm text-caution">The newest forecast changed: {d.changed}</p>}

      <p className="mt-6 font-serif text-[34px] leading-[1.25] font-medium">
        {d.heading} we{" "}
        <button type="button" className={`${token} italic`} aria-expanded={open === "where"} onClick={() => setOpen(open === "where" ? null : "where")}>
          {stay ? `stay in ${d.from}` : s.c.id === "two" ? `sail straight on to ${s.c.dest}` : `sail to ${s.c.dest}`}
        </button>
        {s.run ? (
          <>
            , leaving at{" "}
            <button type="button" className={`${token} tabular-nums`} aria-expanded={open === "when"} onClick={() => setOpen(open === "when" ? null : "when")}>
              {s.run.dep}
            </button>
            , in by {s.run.arr}
            {s.run.arrNextDay ? " the next morning" : ""}.
          </>
        ) : (
          "."
        )}
      </p>

      {open === "where" && (
        <div role="radiogroup" aria-label="Where" className="mt-4 flex flex-col overflow-hidden rounded-[18px] border border-rule">
          {d.choices.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={i === s.ci}
              onClick={() => {
                s.pick(i);
                setOpen(null);
              }}
              className={`flex items-center justify-between gap-3 border-b border-hair px-4 py-3.5 text-left last:border-0 ${i === s.ci ? "bg-[#fdf5f9]" : "bg-white"}`}
            >
              <span>
                <span className="block font-serif text-xl italic">{c.title}</span>
                <span className="text-[13px] text-muted">{c.recommended ? "Recommended" : c.nm ? `${c.nm} nm` : "Harbour day"}</span>
              </span>
              <Badge tone={c.tone}>{c.badge}</Badge>
            </button>
          ))}
        </div>
      )}
      {open === "when" && s.run && (
        <div className="mt-4 rounded-[18px] border border-rule px-4 py-3.5">
          <Stepper c={s.c} run={s.run} ri={s.ri} shift={s.shift} />
          <div className="mt-3">
            <Strip bands={d.bands} run={s.run} />
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Badge tone={s.run?.tone ?? "rest"}>{s.c.badge}</Badge>
        {s.c.recommended && <span className="text-[13px] font-bold text-magenta">Recommended</span>}
      </div>
      <p className="mt-2 text-[17px] leading-snug">{s.run ? s.run.note : s.c.why}</p>
      {stay && <p className="mt-1 text-[17px] text-muted">{s.c.again}.</p>}
      <Links c={s.c} />
      <Chosen show={s.chosen} />

      <section className="mt-8">
        <p className="font-serif text-[22px] italic">And then</p>
        <NextLines lines={s.c.next} serif />
      </section>
      <p className="mt-6 text-xs text-muted">Forecast from {d.asOf}</p>
    </div>
  );
}
