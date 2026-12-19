// Five-day planner: turns the weather windows of the next stages into a day-by-day plan.
// Pure (no fetching), so it can be tested; the pages feed it with windowsFor().
import type { Stage, Waypoint } from "./plan";
import type { Run, Verdict } from "./weather";

export type PlanOption = "steady" | "miles" | "easy";
export const PLAN_OPTIONS: PlanOption[] = ["steady", "miles", "easy"];

/** What the planner needs from a stage's weather windows (StageWindows fits). */
export type StageWx = { stage: Stage; overnight: boolean; fromOffset: number; days: { day: { date: string }; runs: Run[] }[] };

/** Departure the option itself would not take (the crew chose it). */
export type PlanLeg = { stage: Stage; run: Run; forced?: boolean };
export type StayWhy = "weather" | "rest" | "planned" | "night" | "end" | "unknown" | "chosen";
/** `fixed`: the crew decided this day by hand. */
export type PlanDay = { date: string; legs: PlanLeg[]; fixed?: boolean; stay?: { at: Waypoint; why: StayWhy; best?: Run; stage?: Stage } };
/** A day decided by hand: stay in harbour, sail (best departure of the day), or sail leaving at this unix time. */
export type DayFix = "stay" | "sail" | number;

/** `2027-06-20~stay,2027-06-21~1750492800` <-> Map. Unknown items are dropped. */
export function parseFixes(raw: string | undefined | null): Map<string, DayFix> {
  const out = new Map<string, DayFix>();
  for (const item of (raw ?? "").split(",")) {
    const [d, v] = item.split("~");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d ?? "")) continue;
    if (v === "stay" || v === "sail") out.set(d, v);
    else if (/^\d{9,11}$/.test(v ?? "")) out.set(d, Number(v));
  }
  return out;
}
export const formatFixes = (m: Map<string, DayFix>) =>
  [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, v]) => `${d}~${v}`)
    .join(",");
export type PlannerSettings = { maxHoursPerDay: number; maxDaysInARow: number; maxWindKn: number; preferredDeparture: string };

export type Confidence = "high" | "medium" | "low" | "unknown";
/** How much the three weather models disagree (kn of sustained wind). */
export const confidenceOf = (spreadKn: number | null | undefined): Confidence =>
  spreadKn == null || !Number.isFinite(spreadKn) ? "unknown" : spreadKn < 4 ? "high" : spreadKn < 8 ? "medium" : "low";

const RANK: Record<Verdict, number> = { go: 0, caution: 1, nogo: 2, unknown: 3 };
const localHour = (unix: number, offset: number) => (((unix + offset) / 3600) % 24 + 24) % 24;

function earliestHour(opt: PlanOption, s: PlannerSettings) {
  const pref = Number(s.preferredDeparture.slice(0, 2)) || 8;
  return opt === "easy" ? Math.max(9, pref) : opt === "miles" ? 6 : Math.max(6, pref - 1);
}

/** Best departure of `date` for this option: safest first, then nearest the preferred time, then shortest. */
export function pickRun(w: StageWx, date: string, opt: PlanOption, s: PlannerSettings, notBefore = 0): Run | undefined {
  const d = w.days.find((x) => x.day.date === date);
  if (!d) return undefined;
  const minH = earliestHour(opt, s);
  const pref = Number(s.preferredDeparture.slice(0, 2)) + Number(s.preferredDeparture.slice(3, 5)) / 60;
  const runs = d.runs.filter((r) => r.departure >= notBefore && (w.overnight || notBefore > 0 || localHour(r.departure, w.fromOffset) >= minH - 1e-6));
  const cost = (r: Run) => RANK[r.verdict] * 1000 + 0.3 * Math.abs(localHour(r.departure, w.fromOffset) - Math.max(pref, minH)) + r.hours * 0.2 + r.motorHours * 0.2 + ((r.comfort?.heel ?? 0) + (r.comfort?.sea ?? 0)) * 0.4;
  return [...runs].sort((a, b) => cost(a) - cost(b))[0];
}

export function accepts(r: Run, opt: PlanOption, s: PlannerSettings) {
  if (opt === "miles") return r.verdict === "go" || r.verdict === "caution";
  if (opt === "easy") return r.verdict === "go" && r.maxWind <= 0.75 * s.maxWindKn && r.hours <= s.maxHoursPerDay;
  return r.verdict === "go";
}

/**
 * Day-by-day plan over `dates` (local dates at the boat), sailing `stages` in order.
 * Waits when the weather is not good enough for the option, rests after `maxDaysInARow`
 * sailing days, after a night passage and for the nights planned at a harbour.
 * "Make miles" also sails two stages in one day when both fit into the normal sailing day.
 */
export function planDays(stages: Stage[], wx: Map<number, StageWx>, dates: string[], opt: PlanOption, s: PlannerSettings, fixes: Map<string, DayFix> = new Map()): PlanDay[] {
  const out: PlanDay[] = [];
  let k = 0;
  let streak = 0;
  let restUntil = -1;
  let restWhy: StayWhy = "planned";
  let at: Waypoint | undefined = stages[0]?.from;
  dates.forEach((date, i) => {
    const st = stages[k];
    if (!st) return out.push({ date, legs: [], stay: { at: at!, why: "end" } });
    const fix = fixes.get(date);
    if (fix === "stay") {
      streak = 0;
      const w = wx.get(st.index);
      // A day we would rest anyway keeps its reason (night passage, planned nights); else it is our choice.
      return out.push({ date, legs: [], fixed: true, stay: { at: st.from, why: i <= restUntil ? restWhy : "chosen", best: w && pickRun(w, date, opt, s), stage: st } });
    }
    if (fix !== undefined) {
      // Sail by hand: the chosen departure, else the best of the day, whatever the option thinks of it.
      const w = wx.get(st.index);
      const runs = w?.days.find((x) => x.day.date === date)?.runs ?? [];
      const r = (typeof fix === "number" ? runs.find((x) => x.departure === fix) : undefined) ?? (w && pickRun(w, date, opt, s));
      if (w && r && r.verdict !== "unknown") {
        k++;
        out.push({ date, legs: [{ stage: st, run: r, forced: !accepts(r, opt, s) }], fixed: true });
        streak = i <= restUntil ? 1 : streak + 1;
        restUntil = Math.min(restUntil, i);
        afterSail(st, r, w, i);
        return;
      }
    }
    if (i <= restUntil) {
      streak = 0;
      return out.push({ date, legs: [], stay: { at: st.from, why: restWhy } });
    }
    if (streak >= s.maxDaysInARow) {
      streak = 0;
      return out.push({ date, legs: [], stay: { at: st.from, why: "rest" } });
    }
    const w = wx.get(st.index);
    const r = w && pickRun(w, date, opt, s);
    if (!w || !r || r.verdict === "unknown") return out.push({ date, legs: [], stay: { at: st.from, why: "unknown", best: r, stage: st } });
    if (!accepts(r, opt, s)) {
      streak = 0;
      return out.push({ date, legs: [], stay: { at: st.from, why: "weather", best: r, stage: st } });
    }
    const legs: PlanLeg[] = [{ stage: st, run: r }];
    k++;
    const next = stages[k];
    const w2 = next && wx.get(next.index);
    if (opt === "miles" && w2 && !w!.overnight && !w2.overnight && st.to.stayNights === 0) {
      const r2 = pickRun(w2, date, opt, s, r.arrival + 45 * 60);
      if (r2 && accepts(r2, opt, s) && r.hours + r2.hours <= s.maxHoursPerDay + 0.01) {
        legs.push({ stage: next, run: r2 });
        k++;
      }
    }
    out.push({ date, legs });
    streak++;
    const last = legs[legs.length - 1];
    afterSail(last.stage, last.run, w!, i, legs[0].run.departure);
  });
  return out;

  /** Planned nights in the harbour reached, and a rest day after a night passage. */
  function afterSail(st: Stage, r: Run, w: StageWx, i: number, departure = r.departure) {
    at = st.to;
    if (st.to.stayNights > 0) {
      restUntil = i + st.to.stayNights;
      restWhy = "planned";
    }
    const arrDay = Math.floor((r.arrival + w.fromOffset) / 86400);
    const depDay = Math.floor((departure + w.fromOffset) / 86400);
    if (arrDay > depDay && restUntil < i + 1) {
      restUntil = i + 1;
      restWhy = "night";
    }
  }
}

export type PlanSummary = { sailingDays: number; harbourDays: number; nm: number; maxWind: number; stages: number };
export function summarisePlan(days: PlanDay[]): PlanSummary {
  const legs = days.flatMap((d) => d.legs);
  return {
    sailingDays: days.filter((d) => d.legs.length).length,
    harbourDays: days.filter((d) => !d.legs.length).length,
    nm: legs.reduce((a, l) => a + l.stage.nm, 0),
    maxWind: legs.reduce((a, l) => Math.max(a, l.run.maxWind), 0),
    stages: legs.length,
  };
}

/** Confidence of a planned day: from the passage(s) sailed, or from the best departure when waiting. */
export function dayConfidence(d: PlanDay): Confidence {
  const spreads = d.legs.length ? d.legs.map((l) => l.run.maxSpread) : d.stay?.best ? [d.stay.best.maxSpread] : [];
  return spreads.length ? confidenceOf(Math.max(...spreads)) : "unknown";
}

/**
 * The saved plan after moving one stage to another day: stages before it keep their days,
 * later stages keep theirs while still after it, else move to the next good day; when there is
 * none, they (and all after them) are left unplanned.
 */
export function rechain(order: number[], saved: Map<number, string>, moved: number, date: string, dates: string[], good: (stage: number, date: string) => boolean): Map<number, string> {
  const out = new Map<number, string>();
  let prev = "";
  for (const k of order) {
    let d = k === moved ? date : saved.get(k);
    const pos = order.indexOf(k) > order.indexOf(moved);
    if (pos && (!d || d <= prev)) d = dates.find((x) => x > prev && good(k, x));
    if (!d) {
      if (pos) break; // no good day left in the forecast: the rest stays unplanned
      continue;
    }
    out.set(k, d);
    prev = d;
  }
  return out;
}
