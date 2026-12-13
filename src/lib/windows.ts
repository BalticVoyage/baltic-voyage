import "server-only";
// Puts the forecast, the polars and the limits together for the weather page.
import type { Stage, Waypoint } from "./plan";
import type { FullSettings } from "./planData";
import { fetchHarbourDays, fetchStageForecast, fetchWindGrid, type HarbourDays, type WindGrid } from "./openMeteo";
import { bestRun, candidateDepartures, samplePoints, simulate, stageSteps, type DayInfo, type Limits, type Run, type StageForecast } from "./weather";

export type DayWindow = { day: DayInfo; runs: Run[]; best: Run | undefined };
/** Wind along the stage per hour, averaged over its sample points; low/high = range of the three models. */
export type Hourly = { times: number[]; wind: (number | null)[]; low: (number | null)[]; high: (number | null)[]; gust: (number | null)[]; dir: (number | null)[]; byModel: Record<string, (number | null)[]> };
export type StageWindows = {
  stage: Stage;
  overnight: boolean;
  fromOffset: number;
  toOffset: number;
  hasWaves: boolean;
  days: DayWindow[];
  hourly: Hourly;
  /** When the forecast was fetched (unix). */
  fetchedAt: number | null;
};

const mean = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
export function hourlyOf(fc: StageForecast): Hourly {
  const pts = fc.points;
  const mid = pts[Math.floor(pts.length / 2)];
  const names = Object.keys(pts[0]?.byModel ?? {});
  return {
    times: fc.times,
    wind: fc.times.map((_, k) => mean(pts.map((p) => p.windKn[k]))),
    low: fc.times.map((_, k) => {
      const v = pts.map((p) => p.lowKn?.[k]).filter((x): x is number => x != null);
      return v.length ? Math.min(...v) : null;
    }),
    high: fc.times.map((_, k) => {
      const v = pts.map((p) => p.highKn?.[k]).filter((x): x is number => x != null);
      return v.length ? Math.max(...v) : null;
    }),
    gust: fc.times.map((_, k) => {
      const v = pts.map((p) => p.gustKn[k]).filter((x): x is number => x != null);
      return v.length ? Math.max(...v) : null;
    }),
    dir: mid ? mid.dirDeg : [],
    byModel: Object.fromEntries(names.map((n) => [n, fc.times.map((_, k) => mean(pts.map((p) => p.byModel?.[n]?.[k])))])),
  };
}

const OVERNIGHT_H = 14; // longer than a long summer day: plan it as a night passage

export async function stageWindows(stage: Stage, wps: Waypoint[], s: FullSettings, origin: HarbourDays, dest: HarbourDays, now = Date.now() / 1000): Promise<StageWindows> {
  const pts = wps.filter((w) => w.seq >= stage.from.seq && w.seq <= stage.to.seq);
  const steps = stageSteps(pts, s.routeFactor);
  const samples = samplePoints(steps);
  const fc = await fetchStageForecast(samples);
  const overnight = stage.hours > OVERNIGHT_H;
  const lim: Limits = s;
  const opts = { overnight, nominalHours: stage.hours };
  const [ph, pm] = s.preferredDeparture.split(":").map(Number);
  // Departure times are local at the departure harbour; sunset, sun and temperature are those at the destination.
  const days = origin.days.slice(0, 7).map((o) => {
    const day = dest.days.find((d) => d.date === o.date) ?? o;
    const runs = candidateDepartures(o.start, { overnight })
      .filter((dep) => dep > now - 1800)
      .map((dep) => simulate(steps, samples, fc, dep, lim, day, opts));
    return { day, runs, best: bestRun(runs, o.start + (ph * 60 + pm) * 60) };
  });
  return {
    stage,
    overnight,
    fromOffset: origin.offset,
    toOffset: dest.offset,
    hasWaves: fc.points.some((p) => p.waveM.some((w) => w != null)),
    days,
    hourly: hourlyOf(fc),
    fetchedAt: fc.fetchedAt ?? null,
  };
}

/** One entry per stage; a stage whose forecast could not be fetched comes back as `{ stage, failed: true }`. */
export async function windowsFor(stages: Stage[], wps: Waypoint[], s: FullSettings): Promise<(StageWindows | { stage: Stage; failed: true })[]> {
  const harbours = await fetchHarbourDays(stages.flatMap((st) => [st.from, st.to]));
  const res = await Promise.allSettled(stages.map((st, i) => stageWindows(st, wps, s, harbours[2 * i], harbours[2 * i + 1])));
  return res.map((r, i) => {
    if (r.status === "fulfilled") return r.value;
    console.error("weather window failed for stage", stages[i].index + 1, r.reason, (r.reason as { cause?: unknown })?.cause);
    return { stage: stages[i], failed: true as const };
  });
}

export type Passage = {
  stage: Stage;
  run: Run;
  fromOffset: number;
  toOffset: number;
  /** Route of the stage as [lon, lat] (for the map). */
  line: [number, number][];
  grid: WindGrid;
};

/** One passage with its track through time, plus the wind around it, for the map. */
export async function passageFor(stage: Stage, wps: Waypoint[], s: FullSettings, departure?: number): Promise<Passage> {
  const [origin, dest] = await fetchHarbourDays([stage.from, stage.to]);
  const pts = wps.filter((w) => w.seq >= stage.from.seq && w.seq <= stage.to.seq);
  const steps = stageSteps(pts, s.routeFactor);
  const samples = samplePoints(steps);
  const overnight = stage.hours > OVERNIGHT_H;
  let dep = departure;
  if (dep == null) {
    // Best departure of the first day that has a good or possible window.
    const w = await stageWindows(stage, wps, s, origin, dest);
    const pick = w.days.map((d) => d.best).find((b) => b && (b.verdict === "go" || b.verdict === "caution")) ?? w.days.find((d) => d.best)?.best;
    dep = pick?.departure ?? Math.ceil(Date.now() / 3_600_000 + 1) * 3600;
  }
  const fc = await fetchStageForecast(samples);
  const day = dest.days.find((d) => dep >= d.start && dep < d.start + 86400) ?? dest.days[0];
  const run = simulate(steps, samples, fc, dep, s, day, { overnight, nominalHours: stage.hours, trace: true });
  const lats = pts.map((p) => p.lat);
  const lons = pts.map((p) => p.lon);
  const k = Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180);
  const pad = Math.max(0.25, 0.25 * Math.max(Math.max(...lats) - Math.min(...lats), (Math.max(...lons) - Math.min(...lons)) * k));
  const grid = await fetchWindGrid(
    { s: Math.min(...lats) - pad, n: Math.max(...lats) + pad, w: Math.min(...lons) - pad / k, e: Math.max(...lons) + pad / k },
    Math.max(dep - 3 * 3600, Math.floor(Date.now() / 86_400_000) * 86400), // the forecast starts today 00:00 UTC
    Math.max(run.arrival, dep + 6 * 3600) + 3 * 3600,
  );
  return { stage, run, fromOffset: origin.offset, toOffset: dest.offset, line: pts.map((p) => [p.lon, p.lat]), grid };
}
