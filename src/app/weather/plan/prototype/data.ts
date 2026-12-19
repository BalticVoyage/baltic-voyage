// PROTOTYPE (throwaway): data for the redesigned planning (3 days to decide, 2 more as an outlook), shown on /weather/plan?variant=B.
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
  /** Time under way, e.g. "6 h 05". */
  dur: string;
  /** The same 4 facts for every departure: assessment, why, wind, motoring. */
  assess: string;
  why: string;
  windDir: string;
  windKn: string;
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
  coords: [number, number][];
  /** Key of the situation the next day: a node for days 2 and 3, an outlook after day 3. */
  next: string;
};
/** One situation on one day: where we are and what we could do. */
export type ProtoNode = { from: string; bands: string[]; choices: ProtoChoice[]; restNote: string | null };
export type ProtoDay = { date: string; heading: string; short: string; dateLabel: string };
export type ProtoData = {
  /** The 3 days we decide. */
  days: ProtoDay[];
  root: string;
  nodes: Record<string, ProtoNode>;
  /** Days 4 and 5, less certain: follows from where day 3 ends. */
  later: Record<string, ProtoLine[]>;
  asOf: string;
  changed: string | null;
};

const TONE: Record<Run["verdict"], Tone> = { go: "go", caution: "caution", nogo: "nogo", unknown: "rest" };
const BADGE: Record<Tone, string> = { go: "Good to go", caution: "Possible", nogo: "Over your limits", rest: "Harbour day" };
const localH = (u: number, off: number) => ((((u + off) / 3600) % 24) + 24) % 24;
const localDate = (u: number, off: number) => new Date((u + off) * 1000).toISOString().slice(0, 10);

export function buildProto(ctx: WeatherContext, t: Messages, locale: string, now: number): ProtoData | null {
  const st0 = ctx.ahead[0];
  const w0 = st0 && ctx.windows.get(st0.index);
  if (!st0 || !w0) return null;
  const off = w0.fromOffset;
  const today = localDate(now, off);
  const morning = localH(now, off) < 10;
  const D0 = (morning && ctx.dates.includes(today) ? today : ctx.dates.find((d) => d > today)) ?? ctx.dates[0];
  const d0 = ctx.dates.indexOf(D0);
  const dates = ctx.dates.slice(d0, d0 + 3);
  const outlook = ctx.dates.slice(d0 + 3, d0 + 5);
  const fmt = (date: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  const s = ctx.settings;

  const runsOf = (stage: Stage, D: string, notBefore = 0) => {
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
      dur: `${Math.floor(r.hours)} h ${String(Math.round((r.hours % 1) * 60)).padStart(2, "0")}`,
      assess: BADGE[TONE[r.verdict]],
      why: reasons.length ? reasons.join(". ") : "Within your limits all the way",
      windDir: compass(r.avgDir, "en"),
      windKn: `${r.avgWind.toFixed(0)}–${r.maxWind.toFixed(0)}`,
      depH: localH(r.departure, sw.fromOffset),
      arrH: localH(r.arrival, sw.toOffset) + (localDate(r.arrival, sw.toOffset) > localDate(r.departure, sw.fromOffset) ? 24 : 0),
    };
  };
  const coordsOf = (stages: Stage[]) => {
    const a = stages[0].from.seq;
    const b = stages[stages.length - 1].to.seq;
    return ctx.plan.waypoints.filter((p) => p.seq >= a && p.seq <= b).sort((x, y) => x.seq - y.seq).map((p) => [p.lon, p.lat] as [number, number]);
  };
  const reasonsOf = (r: Run) => [...r.nogo, ...r.caution].slice(0, 2).map((x) => reasonText(x, t)).join(". ");
  const bandsOf = (stage: Stage, D: string) => {
    const sw = ctx.windows.get(stage.index);
    const start = Date.parse(`${D}T00:00:00Z`) / 1000 - (sw?.fromOffset ?? off);
    return Array.from({ length: 16 }, (_, k) => {
      const i = sw ? sw.hourly.times.indexOf(start + (6 + k) * 3600) : -1;
      return windBand(i >= 0 ? sw!.hourly.wind[i] : null);
    });
  };
  // A rough plan from a situation onwards, used for the outlook and for "when could we go on".
  const roughly = (done: number, on: string[], restFirst: boolean, max = 99): ProtoLine[] => {
    if (!on.length || done >= ctx.ahead.length) return [];
    const plan: PlanDay[] = planDays(ctx.ahead.slice(done), ctx.windows as never, on, "steady", s, restFirst ? new Map([[on[0], "stay" as const]]) : new Map());
    return plan.slice(0, max).map((d) => {
      const first = d.legs[0];
      const last = d.legs.at(-1);
      const sw = first && ctx.windows.get(first.stage.index);
      const text = first
        ? `Probably ${first.stage.from.name} to ${last!.stage.to.name}, leave ${clock(first.run.departure, sw!.fromOffset)}`
        : d.stay?.why === "weather"
          ? `Harbour day in ${d.stay.at.name}: ${(() => { const r = d.stay.best?.nogo[0] ?? d.stay.best?.caution[0]; return r ? reasonText(r, t).toLowerCase() : "waiting for better weather"; })()}`
          : d.stay?.why === "end"
            ? "End of the forecast"
            : `Rest day in ${d.stay?.at.name ?? ""}`;
      return { day: fmt(d.date, { weekday: "long" }), date: d.date, text, tone: first ? (first.run.verdict === "go" ? "go" : "caution") : "rest" };
    });
  };

  const nodes: Record<string, ProtoNode> = {};
  const later: Record<string, ProtoLine[]> = {};
  const keyOf = (k: number, done: number, rest: boolean) => (k < dates.length ? `${k}:${done}:${rest ? 1 : 0}` : `L:${done}:${rest ? 1 : 0}`);
  const visit = (k: number, done: number, rest: boolean): string => {
    const key = keyOf(k, done, rest);
    if (k >= dates.length) {
      if (!later[key]) later[key] = roughly(done, outlook, rest, 2);
      return key;
    }
    if (nodes[key]) return key;
    const D = dates[k];
    const st = ctx.ahead[done];
    const w = st && ctx.windows.get(st.index);
    const at = st?.from ?? ctx.ahead.at(-1)?.to;
    const node: ProtoNode = { from: at?.name ?? "", bands: st ? bandsOf(st, D) : [], choices: [], restNote: rest && at ? `${at.name} is a planned rest stop.` : null };
    nodes[key] = node;
    const choices: ProtoChoice[] = [];
    let ok1 = false;
    if (st && w) {
      const runs1 = runsOf(st, D);
      const pick1 = pickRun(w as never, D, "steady", s);
      const one = pick1 && runs1.length ? runs1.findIndex((r) => r.departure === pick1.departure) : -1;
      const night = !w.overnight || s.nightSailing;
      ok1 = one >= 0 && accepts(runs1[one], "steady", s) && night;
      if (one >= 0 && night) {
        const r = runs1[one];
        choices.push({
          id: "one",
          title: `${st.from.name} to ${st.to.name}${w.overnight ? ", overnight" : ""}`,
          dest: st.to.name,
          recommended: ok1 && !rest,
          tone: TONE[r.verdict],
          badge: w.overnight ? "Night passage" : BADGE[TONE[r.verdict]],
          nm: Math.round(st.nm),
          runs: runs1.map((x) => toRun(x, w)),
          runIdx: one,
          why: ok1 ? "Within your limits all the way." : `${reasonsOf(r)}.`,
          detailHref: `/weather/day?stage=${st.index + 1}&date=${D}`,
          ideasHref: null,
          again: null,
          coords: coordsOf([st]),
          next: visit(k + 1, done + 1, localDate(r.arrival, w.toOffset) > D || st.to.stayNights > 0),
        });
        // Straight on: the stage after it the same day (making miles; never recommended).
        const st2 = ctx.ahead[done + 1];
        const w2 = st2 && ctx.windows.get(st2.index);
        if (st2 && w2 && !w.overnight && !w2.overnight && r.verdict !== "nogo" && st.to.stayNights === 0) {
          const r2 = pickRun(w2 as never, D, "miles", s, r.arrival + 45 * 60);
          if (r2 && r2.verdict !== "nogo" && r2.verdict !== "unknown") {
            const both: Run = { ...r, arrival: r2.arrival, hours: r.hours + r2.hours + 0.75, motorHours: r.motorHours + r2.motorHours, maxGust: Math.max(r.maxGust, r2.maxGust), maxWind: Math.max(r.maxWind, r2.maxWind), nogo: [...r.nogo, ...r2.nogo], caution: [...r.caution, ...r2.caution], verdict: r.verdict === "go" && r2.verdict === "go" ? "go" : "caution" };
            const pr = toRun(both, { fromOffset: w.fromOffset, toOffset: w2.toOffset });
            const long = both.hours > s.maxHoursPerDay;
            if (long) Object.assign(pr, { tone: "caution", assess: "Long day", why: [`More than your ${s.maxHoursPerDay} h under way`, ...(pr.why.startsWith("Within") ? [] : [pr.why])].join(". ") });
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
              coords: coordsOf([st, st2]),
              next: visit(k + 1, done + 2, st2.to.stayNights > 0),
            });
          }
        }
      }
    }
    // Stay.
    const after = st ? roughly(done, ctx.dates.slice(d0 + k + 1, d0 + 5), false).find((l) => l.text.includes(` to ${st.to.name}`)) : undefined;
    const best = st && w ? pickRun(w as never, D, "steady", s) : undefined;
    choices.push({
      id: "stay",
      title: `Stay in ${node.from}`,
      dest: node.from,
      recommended: rest || !ok1,
      tone: "rest",
      badge: rest ? "Rest day" : "Harbour day",
      nm: 0,
      runs: [],
      runIdx: 0,
      why: !st ? "The end of the route." : !w ? "No forecast for this leg yet." : rest ? `${node.from} is a planned rest stop.` : best && !accepts(best, "steady", s) ? `${reasonsOf(best)}.` : "A quiet day: the weather would allow sailing.",
      detailHref: null,
      ideasHref: st ? `/weather/harbour?stage=${st.index + 1}&date=${D}` : null,
      again: st ? (after ? `${st.to.name} probably on ${after.day}` : `${st.to.name} not within the next days`) : null,
      coords: at ? [[at.lon, at.lat]] : [],
      next: visit(k + 1, done, false),
    });
    node.choices = choices;
    return key;
  };
  const root = visit(0, 0, false);

  // Has the newest forecast changed the saved choice? (the "Today" morning view)
  const sv = ctx.saved.get(st0.index);
  const first = nodes[root].choices.find((c) => c.id === "one");
  const r1 = first?.runs[first.runIdx];
  const changed = sv?.day === D0 && sv.gustKn != null && r1 && Math.abs(r1.gust - sv.gustKn) >= 2 ? `Gusts now ${r1.gust} kn instead of ${sv.gustKn}.` : null;

  return {
    days: dates.map((D, k) => ({
      date: D,
      heading: k === 0 ? (D === today ? "Today" : "Tomorrow") : fmt(D, { weekday: "long" }),
      short: k === 0 ? (D === today ? "Today" : "Tomorrow") : fmt(D, { weekday: "short" }),
      dateLabel: fmt(D, { weekday: "long", day: "numeric", month: "long" }),
    })),
    root,
    nodes,
    later,
    asOf: ctx.fetchedAt ? new Date(ctx.fetchedAt * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" }) : "",
    changed,
  };
}
