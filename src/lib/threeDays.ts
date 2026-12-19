import "server-only";
// The next 3 days to decide, and 2 more as an outlook. Built from the newest forecast as a small tree:
// each day's choice (sail on, sail two stages, stay) decides where the next day starts.
import type { WeatherContext } from "./weatherData";
import { accepts, pickRun, planDays, type PlanDay } from "./planner";
import { compass, type Comfort, type Run, type SailSeg, type Verdict } from "./weather";
import { windBand } from "./windColour";
import type { Stage } from "./plan";
import type { StopWindows } from "./windows";
import { haversineNm } from "./track";
import type { Locale, Messages } from "./i18n";
import { reasonText, clock } from "@/app/weather/ui";

/** The planner lists backup harbours this close to the line; the rest show on "Where can we go?". */
const NEAR_WAY_NM = 6;
/** ... and part-way along the leg, not next to where we leave or arrive. */
const NEAR_END_NM = 4;

export type Tone = "go" | "caution" | "nogo" | "rest";
/** One stage of a departure, as saved in our plan. */
export type Leg = { stage: number; dep: number; arr: number; verdict: Verdict; wind: number; gust: number; stop?: string; part?: "to" | "from" };
export type DayRun = {
  /** Departure, unix seconds: the id of this run. */
  t: number;
  dep: string;
  arr: string;
  arrNextDay: boolean;
  tone: Tone;
  /** The same facts for every departure: assessment, why, time under way, wind, motoring. */
  assess: string;
  why: string;
  dur: string;
  /** Minutes under way. */
  mins: number;
  windDir: string;
  windKn: string;
  gust: number;
  motorMin: number;
  depH: number;
  arrH: number;
  legs: Leg[];
  comfort: Comfort | null;
  /** How the passage is sailed, stretch by stretch, with local clock times. */
  /** Stretches sailed the same way, with local clock times and minutes. */
  plan: (Omit<SailSeg, "start" | "end"> & { start: string; end: string; min: number })[];
};
/** "one": the next stage; "two": two stages; `hop:<id>`: part-way to a fallback harbour; "stay". */
export type ChoiceId = "one" | "two" | "stay" | `hop:${string}`;
export type DayChoice = {
  id: ChoiceId;
  dest: string;
  recommended: boolean;
  tone: Tone;
  badge: string;
  nm: number;
  runs: DayRun[];
  runIdx: number;
  why: string;
  detailHref: string | null;
  ideasHref: string | null;
  again: string | null;
  coords: [number, number][];
  /** Backup harbours close to the way (within NEAR_WAY_NM): name, nm after leaving, nm off the route. */
  fallbacks: { name: string; along: number; off: number; lat: number; lon: number }[];
  /** Key of the next day's situation (a node), or of the outlook after day 3. */
  next: string;
};
export type DayNode = { from: string; bands: string[]; choices: DayChoice[] };
export type PlanDayInfo = { date: string; heading: string; short: string; dateLabel: string };
export type OutlookLine = { day: string; date: string; text: string; tone: Tone };
/** The choice per day as saved (choice id and departure), or null where nothing is saved yet. */
export type PathPick = { choice: ChoiceId; t: number | null };
export type ThreeDays = {
  days: PlanDayInfo[];
  root: string;
  nodes: Record<string, DayNode>;
  later: Record<string, OutlookLine[]>;
  saved: PathPick[] | null;
  changed: { day: number; text: string } | null;
};

const TONE: Record<Verdict, Tone> = { go: "go", caution: "caution", nogo: "nogo", unknown: "rest" };
const localH = (u: number, off: number) => ((((u + off) / 3600) % 24) + 24) % 24;
const localDate = (u: number, off: number) => new Date((u + off) * 1000).toISOString().slice(0, 10);
type StageWindowsLike = { fromOffset: number; toOffset: number; stops: StopWindows[] };
const RANK: Record<Verdict, number> = { go: 0, caution: 1, nogo: 2, unknown: 3 };

/** The decision day: today until 10:00 at the boat (the morning check), else tomorrow. */
export function firstDay(ctx: WeatherContext, now: number) {
  const off = ctx.windows.get(ctx.ahead[0]?.index ?? -1)?.fromOffset ?? 0;
  const today = localDate(now, off);
  const morning = localH(now, off) < 10;
  const D0 = (morning && ctx.dates.includes(today) ? today : ctx.dates.find((d) => d > today)) ?? ctx.dates[0];
  return { today, D0 };
}

export function buildThreeDays(ctx: WeatherContext, t: Messages, locale: Locale, now: number): ThreeDays | null {
  const st0 = ctx.ahead[0];
  const w0 = st0 && ctx.windows.get(st0.index);
  if (!st0 || !w0 || !ctx.dates.length) return null;
  const off = w0.fromOffset;
  const { today, D0 } = firstDay(ctx, now);
  const d0 = ctx.dates.indexOf(D0);
  const dates = ctx.dates.slice(d0, d0 + 3);
  const outlook = ctx.dates.slice(d0 + 3, d0 + 5);
  const fmt = (date: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  const s = ctx.settings;
  const BADGE: Record<Tone, string> = { go: t.tdGood, caution: t.tdPossible, nogo: t.tdOver, rest: t.tdHarbourDay };

  const runsOf = (stage: Stage, D: string) => {
    const sw = ctx.windows.get(stage.index);
    const all = sw?.days.find((x) => x.day.date === D)?.runs ?? [];
    return all.filter((r) => r.verdict !== "unknown" && (sw!.overnight || (localH(r.departure, sw!.fromOffset) >= 5 && localH(r.departure, sw!.fromOffset) <= 15)));
  };
  const leg = (stage: Stage, r: Run): Leg => ({ stage: stage.index, dep: r.departure, arr: r.arrival, verdict: r.verdict, wind: Math.round(r.maxWind), gust: Math.round(r.maxGust) });
  const reasonsOf = (r: Run) => [...r.nogo, ...r.caution].slice(0, 2).map((x) => reasonText(x, t));
  const toRun = (r: Run, sw: { fromOffset: number; toOffset: number }, legs: Leg[], segs: SailSeg[] = r.sailPlan ?? []): DayRun => {
    const reasons = reasonsOf(r);
    const nextDay = localDate(r.arrival, sw.toOffset) > localDate(r.departure, sw.fromOffset);
    return {
      t: r.departure,
      dep: clock(r.departure, sw.fromOffset),
      arr: clock(r.arrival, sw.toOffset),
      arrNextDay: nextDay,
      tone: TONE[r.verdict],
      assess: BADGE[TONE[r.verdict]],
      why: reasons.length ? reasons.join(". ") : t.tdWithin,
      mins: Math.round(r.hours * 60),
      dur: `${Math.floor(r.hours)} h ${String(Math.round((r.hours % 1) * 60) % 60).padStart(2, "0")}`.replace(" h 00", " h"),
      windDir: compass(r.avgDir, locale),
      windKn: `${r.avgWind.toFixed(0)}–${r.maxWind.toFixed(0)}`,
      gust: Math.round(r.maxGust),
      motorMin: Math.round((r.motorHours * 60) / 10) * 10,
      depH: localH(r.departure, sw.fromOffset),
      arrH: localH(r.arrival, sw.toOffset) + (nextDay ? 24 : 0),
      legs,
      comfort: r.comfort ?? null,
      plan: segs.map((g) => ({ ...g, start: clock(g.start, sw.fromOffset), end: clock(g.end, sw.fromOffset), min: Math.round((g.end - g.start) / 60) })),
    };
  };
  /** Two stages in one day: the sail plans one after the other, and the rougher comfort of the two. */
  const joinPlans = (a: Run, b: Run, nmA: number, nmB: number): SailSeg[] => {
    const tot = nmA + nmB || 1;
    return [
      ...(a.sailPlan ?? []).map((g) => ({ ...g, from: (g.from * nmA) / tot, to: (g.to * nmA) / tot })),
      ...(b.sailPlan ?? []).map((g) => ({ ...g, from: (nmA + g.from * nmB) / tot, to: (nmA + g.to * nmB) / tot })),
    ];
  };
  const worse = (a?: Comfort, b?: Comfort): Comfort | undefined =>
    a && b ? { heel: Math.max(a.heel, b.heel) as Comfort["heel"], sea: a.sea == null || b.sea == null ? (a.sea ?? b.sea) : (Math.max(a.sea, b.sea) as Comfort["sea"]), seaFrom: (b.sea ?? 0) > (a.sea ?? 0) ? b.seaFrom : a.seaFrom, waveM: Math.max(a.waveM ?? 0, b.waveM ?? 0) || null } : (a ?? b);
  const coordsOf = (stages: Stage[]) => {
    const a = stages[0].from.seq;
    const b = stages[stages.length - 1].to.seq;
    return ctx.plan.waypoints.filter((p) => p.seq >= a && p.seq <= b).sort((x, y) => x.seq - y.seq).map((p) => [p.lon, p.lat] as [number, number]);
  };
  const bandsOf = (stage: Stage, D: string) => {
    const sw = ctx.windows.get(stage.index);
    const start = Date.parse(`${D}T00:00:00Z`) / 1000 - (sw?.fromOffset ?? off);
    return Array.from({ length: 16 }, (_, k) => {
      const i = sw ? sw.hourly.times.indexOf(start + (6 + k) * 3600) : -1;
      return windBand(i >= 0 ? sw!.hourly.wind[i] : null);
    });
  };
  // A rough plan from a situation onwards: the outlook, and "when could we go on".
  const roughly = (done: number, on: string[], restFirst: boolean, max = 99): OutlookLine[] => {
    if (!on.length || done >= ctx.ahead.length) return [];
    const plan: PlanDay[] = planDays(ctx.ahead.slice(done), ctx.windows as never, on, "steady", s, restFirst ? new Map([[on[0], "stay" as const]]) : new Map());
    return plan.slice(0, max).map((d) => {
      const first = d.legs[0];
      const last = d.legs.at(-1);
      const sw = first && ctx.windows.get(first.stage.index);
      const why = () => {
        const r = d.stay?.best?.nogo[0] ?? d.stay?.best?.caution[0];
        if (!r) return t.tdWaiting;
        const x = reasonText(r, t);
        return locale === "de" ? x : x.charAt(0).toLowerCase() + x.slice(1);
      };
      const text = first
        ? t.tdProbably.replace("{a}", first.stage.from.name).replace("{b}", last!.stage.to.name).replace("{t}", clock(first.run.departure, sw!.fromOffset))
        : d.stay?.why === "weather"
          ? t.tdHarbourIn.replace("{h}", d.stay.at.name).replace("{why}", why())
          : d.stay?.why === "end"
            ? t.tdEndForecast
            : t.tdRestIn.replace("{h}", d.stay?.at.name ?? "");
      return { day: fmt(d.date, { weekday: "long" }), date: d.date, text, tone: first ? (first.run.verdict === "go" ? "go" : "caution") : "rest" };
    });
  };

  const fallbacksOf = (stages: Stage[]) => {
    let before = 0;
    return stages.flatMap((st) => {
      const out = ctx.fallbacks
        .filter((f) => f.fromWp === st.from.id && f.offNm <= NEAR_WAY_NM && f.alongNm >= NEAR_END_NM && f.alongNm <= st.nm - NEAR_END_NM)
        .map((f) => ({ name: f.name, along: Math.round(before + f.alongNm), off: Math.round(f.offNm * 10) / 10, lat: f.lat, lon: f.lon }));
      before += st.nm;
      return out;
    });
  };

  const nodes: Record<string, DayNode> = {};
  const later: Record<string, OutlookLine[]> = {};
  const keyOf = (k: number, done: number, rest: boolean, stop: string) => (k < dates.length ? `${k}:${done}:${rest ? 1 : 0}:${stop}` : `L:${done}:${rest ? 1 : 0}:${stop}`);
  // The route of a stage cut where a fallback harbour lies abeam: [before + harbour, harbour + after].
  const cutAt = (coords: [number, number][], alongNm: number, at: [number, number]): [[number, number][], [number, number][]] => {
    let run = 0;
    for (let i = 1; i < coords.length; i++) {
      const d = haversineNm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
      if (run + d >= alongNm) {
        const r = d ? (alongNm - run) / d : 0;
        const p: [number, number] = [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * r, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * r];
        return [[...coords.slice(0, i), p, at], [at, p, ...coords.slice(i)]];
      }
      run += d;
    }
    return [[...coords, at], [at, ...coords.slice(-1)]];
  };
  const stopRuns = (days: StopWindows["to"], D: string) => (days.find((x) => x.day.date === D)?.runs ?? []).filter((r) => r.verdict !== "unknown" && localH(r.departure, off) >= 5 && localH(r.departure, off) <= 15);
  const visit = (k: number, done: number, rest: boolean, stopAt = ""): string => {
    const key = keyOf(k, done, rest, stopAt);
    if (k >= dates.length) {
      if (!later[key]) later[key] = roughly(stopAt ? done + 1 : done, outlook, rest, 2);
      return key;
    }
    if (nodes[key]) return key;
    const D = dates[k];
    const st = ctx.ahead[done];
    const w = st && ctx.windows.get(st.index);
    const stop = stopAt ? w?.stops.find((x) => x.id === stopAt) : undefined;
    if (stopAt && st && w && stop) return visitStop(k, done, key, st, w, stop);
    const at = st?.from ?? ctx.ahead.at(-1)?.to;
    const node: DayNode = { from: at?.name ?? "", bands: st ? bandsOf(st, D) : [], choices: [] };
    nodes[key] = node;
    const choices: DayChoice[] = [];
    let ok1 = false;
    let hopRec = false;
    if (st && w) {
      const runs1 = runsOf(st, D);
      const pick1 = pickRun(w as never, D, "steady", s);
      const one = pick1 && runs1.length ? runs1.findIndex((r) => r.departure === pick1.departure) : -1;
      // Night passages only when night sailing is on, and never recommended.
      const night = !w.overnight || s.nightSailing;
      ok1 = one >= 0 && accepts(runs1[one], "steady", s) && !w.overnight;
      if (one >= 0 && night) {
        const r = runs1[one];
        choices.push({
          id: "one",
          dest: st.to.name,
          recommended: ok1 && !rest,
          tone: TONE[r.verdict],
          badge: w.overnight ? t.tdNight : BADGE[TONE[r.verdict]],
          nm: Math.round(st.nm),
          runs: runs1.map((x) => toRun(x, w, [leg(st, x)])),
          runIdx: one,
          why: "",
          detailHref: `/weather/day?stage=${st.index + 1}&date=${D}`,
          ideasHref: null,
          again: null,
          coords: coordsOf([st]),
          fallbacks: fallbacksOf([st]),
          next: visit(k + 1, done + 1, localDate(r.arrival, w.toOffset) > D || st.to.stayNights > 0),
        });
        // Straight on: the stage after it the same day (making miles; never recommended).
        const st2 = ctx.ahead[done + 1];
        const w2 = st2 && ctx.windows.get(st2.index);
        if (st2 && w2 && !w.overnight && !w2.overnight && r.verdict !== "nogo" && st.to.stayNights === 0) {
          const r2 = pickRun(w2 as never, D, "miles", s, r.arrival + 45 * 60);
          if (r2 && r2.verdict !== "nogo" && r2.verdict !== "unknown") {
            const both: Run = { ...r, comfort: worse(r.comfort, r2.comfort), arrival: r2.arrival, hours: r.hours + r2.hours + 0.75, motorHours: r.motorHours + r2.motorHours, maxGust: Math.max(r.maxGust, r2.maxGust), maxWind: Math.max(r.maxWind, r2.maxWind), nogo: [...r.nogo, ...r2.nogo], caution: [...r.caution, ...r2.caution], verdict: r.verdict === "go" && r2.verdict === "go" ? "go" : "caution" };
            const pr = toRun(both, { fromOffset: w.fromOffset, toOffset: w2.toOffset }, [leg(st, r), leg(st2, r2)], joinPlans(r, r2, st.nm, st2.nm));
            if (both.hours > s.maxHoursPerDay) Object.assign(pr, { tone: "caution", assess: t.tdLongDay, why: [t.tdOverHours.replace("{h}", String(s.maxHoursPerDay)), ...(pr.why === t.tdWithin ? [] : [pr.why])].join(". ") });
            choices.push({
              id: "two",
              dest: st2.to.name,
              recommended: false,
              tone: pr.tone,
              badge: pr.assess,
              nm: Math.round(st.nm + st2.nm),
              runs: [pr],
              runIdx: 0,
              why: t.tdSkips.replace("{h}", st.to.name),
              detailHref: `/weather/day?stage=${st2.index + 1}&date=${D}`,
              ideasHref: null,
              again: null,
              coords: coordsOf([st, st2]),
              fallbacks: fallbacksOf([st, st2]),
              next: visit(k + 1, done + 2, st2.to.stayNights > 0),
            });
          }
        }
      }
      // A short day: part-way to a fallback harbour, on to the stage's end another day.
      // Recommended only when the full stage is not good and the hop is.
      if (!w.overnight && !rest) {
        for (const sp of w.stops) {
          const runs = stopRuns(sp.to, D);
          const pick = pickRun({ days: sp.to, overnight: false, fromOffset: w.fromOffset } as never, D, "steady", s);
          const i = pick ? runs.findIndex((r) => r.departure === pick.departure) : -1;
          if (i < 0) continue;
          const good = accepts(runs[i], "steady", s);
          const rec: boolean = !ok1 && good && !hopRec;
          hopRec ||= rec;
          choices.push({
            id: `hop:${sp.id}`,
            dest: sp.name,
            recommended: rec,
            tone: TONE[runs[i].verdict],
            badge: BADGE[TONE[runs[i].verdict]],
            nm: Math.round(sp.toNm),
            runs: runs.map((x) => toRun(x, w, [{ ...leg(st, x), stop: sp.id, part: "to" }])),
            runIdx: i,
            why: "",
            detailHref: null,
            ideasHref: null,
            again: null,
            coords: cutAt(coordsOf([st]), sp.alongNm, [sp.lon, sp.lat])[0],
            fallbacks: [],
            next: visit(k + 1, done, false, sp.id),
          });
        }
      }
    }
    const after = st ? roughly(done, ctx.dates.slice(d0 + k + 1, d0 + 5), false).find((l) => l.text.includes(st.to.name) && l.tone !== "rest") : undefined;
    const best = st && w ? pickRun(w as never, D, "steady", s) : undefined;
    choices.push({
      id: "stay",
      dest: node.from,
      recommended: rest || (!ok1 && !hopRec),
      tone: "rest",
      badge: rest ? t.tdRestDay : t.tdHarbourDay,
      nm: 0,
      runs: [],
      runIdx: 0,
      why: !st ? t.tdRouteEnd : !w ? t.tdNoForecast : rest ? t.tdPlannedRest.replace("{h}", node.from) : best && !accepts(best, "steady", s) ? `${reasonsOf(best).join(". ")}.` : t.tdQuiet,
      detailHref: null,
      ideasHref: st ? `/weather/harbour?stage=${st.index + 1}&date=${D}` : null,
      again: st ? (after ? t.tdAgainOn.replace("{h}", st.to.name).replace("{d}", after.day) : t.tdAgainNot.replace("{h}", st.to.name)) : null,
      coords: at ? [[at.lon, at.lat]] : [],
      fallbacks: [],
      next: visit(k + 1, done, false),
    });
    node.choices = choices;
    return key;
  };
  /** A night at a fallback harbour: on to the end of the stage, or stay. */
  function visitStop(k: number, done: number, key: string, st: Stage, w: StageWindowsLike, sp: StopWindows): string {
    const D = dates[k];
    const node: DayNode = { from: sp.name, bands: bandsOf(st, D), choices: [] };
    nodes[key] = node;
    const runs = stopRuns(sp.from, D);
    const pick = pickRun({ days: sp.from, overnight: false, fromOffset: w.fromOffset } as never, D, "steady", s);
    const i = pick ? runs.findIndex((r) => r.departure === pick.departure) : -1;
    const ok = i >= 0 && accepts(runs[i], "steady", s);
    if (i >= 0) {
      const r = runs[i];
      node.choices.push({
        id: "one",
        dest: st.to.name,
        recommended: ok,
        tone: TONE[r.verdict],
        badge: BADGE[TONE[r.verdict]],
        nm: Math.round(sp.fromNm),
        runs: runs.map((x) => toRun(x, w, [{ ...leg(st, x), stop: sp.id, part: "from" }])),
        runIdx: i,
        why: "",
        detailHref: null,
        ideasHref: null,
        again: null,
        coords: cutAt(coordsOf([st]), sp.alongNm, [sp.lon, sp.lat])[1],
        fallbacks: [],
        next: visit(k + 1, done + 1, localDate(r.arrival, w.toOffset) > D || st.to.stayNights > 0),
      });
    }
    node.choices.push({
      id: "stay",
      dest: sp.name,
      recommended: !ok,
      tone: "rest",
      badge: t.tdHarbourDay,
      nm: 0,
      runs: [],
      runIdx: 0,
      why: pick && !accepts(pick, "steady", s) ? `${reasonsOf(pick).join(". ")}.` : t.tdQuiet,
      detailHref: null,
      ideasHref: null,
      again: null,
      coords: [[sp.lon, sp.lat]],
      fallbacks: [],
      next: visit(k + 1, done, false, sp.id),
    });
    return key;
  }

  const root = visit(0, 0, false);

  // Our saved plan, read as a path through the tree. A day without a saved stage is a harbour day.
  const savedDays = new Set([...ctx.saved.values(), ...ctx.hops].map((v) => v.day));
  const anySaved = dates.some((D) => savedDays.has(D));
  let saved: PathPick[] | null = null;
  let changed: ThreeDays["changed"] = null;
  if (anySaved) {
    saved = [];
    let done = 0;
    let stopAt = "";
    let key = root;
    for (let k = 0; k < dates.length; k++) {
      const node = nodes[key];
      if (!node) break;
      const st = ctx.ahead[done];
      const hop = !stopAt && st ? ctx.hops.find((h) => h.stage === st.index && h.day === dates[k]) : undefined;
      const sv = hop ?? (st && ctx.saved.get(st.index));
      const sv2 = ctx.ahead[done + 1] && ctx.saved.get(ctx.ahead[done + 1].index);
      const id: ChoiceId = hop?.stopId ? `hop:${hop.stopId}` : sv?.day === dates[k] ? (!stopAt && sv2?.day === dates[k] && node.choices.some((c) => c.id === "two") ? "two" : "one") : "stay";
      const c = node.choices.find((x) => x.id === id) ?? node.choices.find((x) => x.id === "stay")!;
      const dep = sv?.departure ? Date.parse(sv.departure) / 1000 : null;
      // The forecast's departure closest to the saved one.
      const run = c.runs.length && dep != null ? [...c.runs].sort((a, b) => Math.abs(a.t - dep) - Math.abs(b.t - dep))[0] : undefined;
      saved.push({ choice: c.id, t: run?.t ?? null });
      // Has the newest forecast made a saved day worse?
      if (!changed && run && sv && (k === 0 || dates[k] === today)) {
        const was = (sv.verdict as Verdict | null) ?? "go";
        const bits: string[] = [];
        if (RANK[run.legs[0].verdict] > RANK[was]) bits.push(t.tdChangedVerdict.replace("{v}", run.assess));
        if (sv.gustKn != null && run.gust - sv.gustKn >= 2) bits.push(t.tdChanged.replace("{v}", String(run.gust)).replace("{w}", String(sv.gustKn)));
        if (bits.length) changed = { day: k, text: bits.join(" ") };
      }
      if (c.id.startsWith("hop:")) stopAt = c.id.slice(4);
      else if (c.id !== "stay") {
        done += c.id === "two" ? 2 : 1;
        stopAt = "";
      }
      key = c.next;
    }
  }

  return {
    days: dates.map((D, k) => {
      const rel = D === today ? t.tdToday : k === 0 ? t.tdTomorrow : null;
      return { date: D, heading: rel ?? fmt(D, { weekday: "long" }), short: rel ?? fmt(D, { weekday: "short" }), dateLabel: fmt(D, { weekday: "long", day: "numeric", month: "long" }) };
    }),
    root,
    nodes,
    later,
    saved,
    changed,
  };
}

/** Walk the tree along the chosen path: the stage plan rows to save. Unknown choices or times are refused. */
export function legsOfPath(d: ThreeDays, path: PathPick[]): Leg[] | null {
  const out: Leg[] = [];
  let key = d.root;
  for (let k = 0; k < Math.min(path.length, d.days.length); k++) {
    const node = d.nodes[key];
    const c = node?.choices.find((x) => x.id === path[k].choice);
    if (!c) return null;
    if (c.runs.length) {
      const r = c.runs.find((x) => x.t === path[k].t);
      if (!r) return null;
      out.push(...r.legs);
    }
    key = c.next;
  }
  return out;
}
