import "server-only";
// Puts the forecast, the polars and the limits together for the weather page.
import type { Stage, Waypoint } from "./plan";
import type { FullSettings } from "./planData";
import { fetchHarbourDays, fetchStageForecast, type HarbourDays } from "./openMeteo";
import { bestRun, candidateDepartures, samplePoints, simulate, stageSteps, type DayInfo, type Limits, type Run } from "./weather";

export type DayWindow = { day: DayInfo; runs: Run[]; best: Run | undefined };
export type StageWindows = { stage: Stage; overnight: boolean; fromOffset: number; toOffset: number; hasWaves: boolean; days: DayWindow[] };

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
  return { stage, overnight, fromOffset: origin.offset, toOffset: dest.offset, hasWaves: fc.points.some((p) => p.waveM.some((w) => w != null)), days };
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
