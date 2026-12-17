// PROTOTYPE (throwaway): data for the redesigned "Tomorrow" planning, shown on /weather/plan?variant=A|B|C.
// Built from the real forecast; nothing here is saved. English only on purpose.
import "server-only";
import type { WeatherContext } from "@/lib/weatherData";
import { accepts, pickRun, planDays, type PlanDay } from "@/lib/planner";
import { compass, type Run } from "@/lib/weather";
import { windBand } from "@/lib/windColour";
import type { Stage } from "@/lib/plan";
import { reasonText, clock } from "../../ui";
import type { Messages } from "@/lib/i18n";

export type Tone = "go" | "caution" | "nogo" | "rest";
export type ProtoRun = {
  dep: string;
  arr: string;
  arrNextDay: boolean;
  tone: Tone;
  verdict: string;
  gust: number;
  wind: string;
  motorMin: number;
  /** One line: what this departure means (reasons, or the good news). */
  note: string;
  depH: number;
  arrH: number;
};
export type ProtoLine = { day: string; date: string; text: string; tone: Tone; pinned?: boolean };
export type ProtoChoice = {
  id: "one" | "two" | "stay";
  title: string;
  dest: string;
  recommended: boolean;
  tone: Tone;
  badge: string;
  nm: number;
  runs: ProtoRun[];
  runIdx: number;
  why: string;
  detailHref: string | null;
  ideasHref: string | null;
  again: string | null;
  next: ProtoLine[];
  coords: [number, number][];
};
export type ProtoData = {
  heading: "Today" | "Tomorrow";
  dateLabel: string;
  from: string;
  /** Wind 06–21 local at the start of tomorrow's stage, as colours. */
  bands: string[];
  choices: ProtoChoice[];
  asOf: string;
  changed: string | null;
};

const TONE: Record<Run["verdict"], Tone> = { go: "go", caution: "caution", nogo: "nogo", unknown: "rest" };
const BADGE: Record<Tone, string> = { go: "Good to go", caution: "Possible", nogo: "Over your limits", rest: "Harbour day" };
const localH = (u: number, off: number) => ((((u + off) / 3600) % 24) + 24) % 24;
const localDate = (u: number, off: number) => new Date((u + off) * 1000).toISOString().slice(0, 10);

export function buildProto(ctx: WeatherContext, t: Messages, locale: string, now: number): ProtoData | null {
  const st = ctx.ahead[0];
  const w = st && ctx.windows.get(st.index);
  if (!st || !w) return null;
  const off = w.fromOffset;
  const today = localDate(now, off);
  const morning = localH(now, off) < 10;
  const D = (morning && ctx.dates.includes(today) ? today : ctx.dates.find((d) => d > today)) ?? ctx.dates[0];
  const di = ctx.dates.indexOf(D);
  const day = (date: string, o: Intl.DateTimeFormatOptions = { weekday: "long" }) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  const s = ctx.settings;

  const runsOf = (stage: Stage, notBefore = 0) => {
    const sw = ctx.windows.get(stage.index);
    const all = sw?.days.find((x) => x.day.date === D)?.runs ?? [];
    return all.filter((r) => r.verdict !== "unknown" && r.departure >= notBefore && (sw!.overnight || (localH(r.departure, sw!.fromOffset) >= 5 && localH(r.departure, sw!.fromOffset) <= 15)));
  };
  const toRun = (r: Run, sw: { fromOffset: number; toOffset: number }): ProtoRun => {
    const reasons = [...r.nogo, ...r.caution].slice(0, 2).map((x) => reasonText(x, t));
    const motorMin = Math.round((r.motorHours * 60) / 10) * 10;
    return {
      dep: clock(r.departure, sw.fromOffset),
      arr: clock(r.arrival, sw.toOffset),
      arrNextDay: localDate(r.arrival, sw.toOffset) > localDate(r.departure, sw.fromOffset),
      tone: TONE[r.verdict],
      verdict: BADGE[TONE[r.verdict]],
      gust: Math.round(r.maxGust),
      wind: `${compass(r.avgDir, "en")} ${r.avgWind.toFixed(0)}–${r.maxWind.toFixed(0)} kn`,
      motorMin,
      note: reasons.length ? `${reasons.join(". ")}.` : `Gusts stay under ${Math.round(r.maxGust) + 1} kn${motorMin ? `, ${motorMin} min of motoring` : ", no motoring"}.`,
      depH: localH(r.departure, sw.fromOffset),
      arrH: localH(r.arrival, sw.toOffset) + (localDate(r.arrival, sw.toOffset) > localDate(r.departure, sw.fromOffset) ? 24 : 0),
    };
  };
  const coordsOf = (stages: Stage[]) => {
    const a = stages[0].from.seq;
    const b = stages[stages.length - 1].to.seq;
    return ctx.plan.waypoints.filter((p) => p.seq >= a && p.seq <= b).sort((x, y) => x.seq - y.seq).map((p) => [p.lon, p.lat] as [number, number]);
  };
  // The days after the choice: the stages left, planned on the dates after tomorrow.
  const lines = (done: number, restAfter = false): ProtoLine[] => {
    const rest = ctx.dates.slice(di + 1);
    const plan: PlanDay[] = planDays(ctx.ahead.slice(done), ctx.windows as never, rest, "steady", s, restAfter && rest[0] ? new Map([[rest[0], "stay" as const]]) : new Map());
    return plan.map((d, i) => {
      const first = d.legs[0];
      const last = d.legs.at(-1);
      const sw = first && ctx.windows.get(first.stage.index);
      const text = first
        ? `${i === 0 ? "" : "Probably "}${first.stage.from.name} to ${last!.stage.to.name}, leave ${clock(first.run.departure, sw!.fromOffset)}`
        : d.stay?.why === "weather"
          ? `Harbour day in ${d.stay.at.name}: ${(() => { const r = d.stay.best?.nogo[0] ?? d.stay.best?.caution[0]; return r ? reasonText(r, t).toLowerCase() : "waiting for better weather"; })()}`
          : d.stay?.why === "end"
            ? "End of the forecast"
            : `Rest day in ${d.stay?.at.name ?? ""}`;
      return { day: day(d.date), date: d.date, text, tone: first ? (first.run.verdict === "go" ? "go" : "caution") : "rest" };
    });
  };

  const choices: ProtoChoice[] = [];
  // 1. The next stage.
  const runs1 = runsOf(st);
  const pick1 = pickRun(w as never, D, "steady", s);
  const one = pick1 && runs1.length ? runs1.findIndex((r) => r.departure === pick1.departure) : -1;
  const ok1 = one >= 0 && accepts(runs1[one], "steady", s) && (!w.overnight || s.nightSailing);
  if (one >= 0 && (!w.overnight || s.nightSailing)) {
    const r = runs1[one];
    choices.push({
      id: "one",
      title: `${st.from.name} to ${st.to.name}${w.overnight ? ", overnight" : ""}`,
      dest: st.to.name,
      recommended: ok1,
      tone: TONE[r.verdict],
      badge: w.overnight ? "Night passage" : BADGE[TONE[r.verdict]],
      nm: Math.round(st.nm),
      runs: runs1.map((x) => toRun(x, w)),
      runIdx: one,
      why: ok1 ? "Within your limits all the way." : [...r.nogo, ...r.caution].slice(0, 2).map((x) => reasonText(x, t)).join(". ") + ".",
      detailHref: `/weather/day?stage=${st.index + 1}&date=${D}`,
      ideasHref: null,
      again: null,
      next: lines(1, localDate(r.arrival, w.toOffset) > D || st.to.stayNights > 0),
      coords: coordsOf([st]),
    });
  }
  // 2. Straight on: the stage after it the same day (making miles; never recommended).
  const st2 = ctx.ahead[1];
  const w2 = st2 && ctx.windows.get(st2.index);
  if (one >= 0 && st2 && w2 && !w.overnight && !w2.overnight && runs1[one].verdict !== "nogo" && st.to.stayNights === 0) {
    const r1 = runs1[one];
    const r2 = pickRun(w2 as never, D, "miles", s, r1.arrival + 45 * 60);
    if (r2 && r2.verdict !== "nogo" && r2.verdict !== "unknown") {
      const both: Run = { ...r1, arrival: r2.arrival, hours: r1.hours + r2.hours + 0.75, motorHours: r1.motorHours + r2.motorHours, maxGust: Math.max(r1.maxGust, r2.maxGust), maxWind: Math.max(r1.maxWind, r2.maxWind), nogo: [...r1.nogo, ...r2.nogo], caution: [...r1.caution, ...r2.caution], verdict: r1.verdict === "go" && r2.verdict === "go" ? "go" : "caution" };
      const pr = toRun(both, { fromOffset: w.fromOffset, toOffset: w2.toOffset });
      const long = both.hours > s.maxHoursPerDay;
      choices.push({
        id: "two",
        title: `Straight on to ${st2.to.name}`,
        dest: st2.to.name,
        recommended: false,
        tone: long ? "caution" : pr.tone,
        badge: long ? "Long day" : pr.verdict,
        nm: Math.round(st.nm + st2.nm),
        runs: [pr],
        runIdx: 0,
        why: `Skips ${st.to.name} and saves a day. ${both.hours.toFixed(1)} h under way${long ? `, more than your ${s.maxHoursPerDay} h` : ""}.`,
        detailHref: `/weather/day?stage=${st2.index + 1}&date=${D}`,
        ideasHref: null,
        again: null,
        next: lines(2),
        coords: coordsOf([st, st2]),
      });
    }
  }
  // 3. Stay.
  const stayNext = lines(0);
  const again = stayNext.find((l) => l.text.includes(` to ${st.to.name}`));
  const best = pickRun(w as never, D, "steady", s);
  choices.push({
    id: "stay",
    title: `Stay in ${st.from.name}`,
    dest: st.from.name,
    recommended: !ok1,
    tone: "rest",
    badge: "Harbour day",
    nm: 0,
    runs: [],
    runIdx: 0,
    why: best && !accepts(best, "steady", s) ? `${[...best.nogo, ...best.caution].slice(0, 2).map((x) => reasonText(x, t)).join(". ")}.` : "A quiet day: the weather would allow sailing.",
    detailHref: null,
    ideasHref: `/weather/harbour?stage=${st.index + 1}&date=${D}`,
    again: again ? `${st.to.name} probably on ${again.day}` : `${st.to.name} not within the next days`,
    next: stayNext,
    coords: coordsOf([st]).slice(0, 1),
  });

  const dayStart = Date.parse(`${D}T00:00:00Z`) / 1000 - off;
  const bands = Array.from({ length: 16 }, (_, k) => {
    const i = w.hourly.times.indexOf(dayStart + (6 + k) * 3600);
    return windBand(i >= 0 ? w.hourly.wind[i] : null);
  });
  // Has the newest forecast changed the saved choice? (the "Today" morning view)
  const sv = ctx.saved.get(st.index);
  let changed: string | null = null;
  if (sv?.day === D && sv.gustKn != null && one >= 0 && Math.abs(Math.round(runs1[one].maxGust) - sv.gustKn) >= 2) changed = `Gusts now ${Math.round(runs1[one].maxGust)} kn instead of ${sv.gustKn}.`;

  return {
    heading: D === today ? "Today" : "Tomorrow",
    dateLabel: day(D, { weekday: "long", day: "numeric", month: "long" }),
    from: st.from.name,
    bands,
    choices,
    asOf: ctx.fetchedAt ? new Date(ctx.fetchedAt * 1000).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" }) : "",
    changed,
  };
}
