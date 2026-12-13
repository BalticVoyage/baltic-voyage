// Which stages are close enough to the boat to be worth a forecast. Everything further away is
// skipped, so Open-Meteo is only asked about the area of the next few days.
import { haversineNm } from "./track";
import type { PlanSettings, Stage } from "./plan";

/** Default day trips around the current position that get weather (ahead and behind); a setting on the Plan page. */
export const REACH_DAYS = 5;

export type Reach = {
  /** Where the area is centred: last GPS position, or the start harbour before the first fix. */
  centre: { lat: number; lon: number; fromGps: boolean };
  radiusNm: number;
  days: number;
  /** Indexes of stages inside the area, in route order. */
  stages: number[];
};

/**
 * A stage is within reach when both harbours lie inside `days` × the daily stage limit
 * (straight line) of the boat and, while the boat is on the route, it is no more than
 * `days` stages away from the next one. The second rule keeps a route that ends near
 * where it started from showing its last days at the start.
 */
export function weatherReach(
  stages: Stage[],
  s: Pick<PlanSettings, "maxStageNm"> & { weatherReachDays?: number },
  position: { lat: number; lon: number } | null,
  next: number | null,
): Reach {
  const start = stages[0]?.from;
  const centre = position ? { ...position, fromGps: true } : { lat: start?.lat ?? 0, lon: start?.lon ?? 0, fromGps: false };
  const days = s.weatherReachDays ?? REACH_DAYS;
  const radiusNm = days * s.maxStageNm;
  const near = (p: { lat: number; lon: number }) => haversineNm(centre.lat, centre.lon, p.lat, p.lon) <= radiusNm;
  const around = next ?? (position ? null : 0);
  const out = stages
    .filter((st) => near(st.from) && near(st.to) && (around === null || Math.abs(st.index - around) <= days))
    .map((st) => st.index);
  return { centre, radiusNm, days, stages: out };
}
