// "Where can we go?": every harbour within reach of a position, sailed on a direct line through the
// forecast with the polars and judged against the family limits. Pure (no fetching), so the phone can
// work it out again offline from its saved copy and its own GPS.
import { haversineNm } from "./track";
import type { Waypoint } from "./plan";
import type { LatLon, Way, WayResult } from "./water";
import { bearing, simulate, stageSteps, type DayInfo, type Limits, type PointSeries, type Run, type StageForecast, type Verdict } from "./weather";

export type NearHarbour = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** A harbour of our route, or a backup harbour from the map data. */
  kind: "route" | "backup";
  /** Route harbours still ahead of us. */
  ahead: boolean;
  /** Metres of water in the depth data near the harbour; null on lakes and canals (not checked). */
  depthM: number | null;
};

export type NearbyData = {
  harbours: NearHarbour[];
  /** Hourly forecast at the boat and around it (FORECAST_RING_NM). */
  forecast: StageForecast | null;
  /** Sunrise and sunset at the boat, for the arrive-before-dark limit. */
  days: (DayInfo & { start: number })[];
  limits: Limits;
  /** Last position from the boat's phone (Overland). */
  boat: { lat: number; lon: number; t: number } | null;
  /** The next harbour of our plan, to tell "back the way we came" apart. */
  next: { name: string; lat: number; lon: number } | null;
  /** When this was put together on the server (unix s). */
  builtAt: number;
};

/** Harbours further than this on a direct line are left out. */
export const REACH_NM = 30;
/** Ways by water are searched up to this long (around an island the way can be much longer than the line). */
export const WAY_MAX_NM = 45;
/** Forecast points: the boat and six around it at this distance. */
export const FORECAST_RING_NM = 15;
/** The forecast is used up to this far from the boat's position it was fetched for. */
const FORECAST_COVER_NM = 25;

export type Option = {
  h: NearHarbour;
  /** Direct distance and true bearing from the position. */
  nm: number;
  brg: number;
  /** null without a forecast for here and now (offline too long, or far from where it was fetched). */
  run: Run | null;
  back: boolean;
  onRoute: boolean;
  /** How we get there: by water through the depth data, or a straight line (outside the data, or not worked out yet). */
  way: Way | null;
  water: WayResult["kind"] | null;
  /** Distance sailed: by water when we know the way, else the direct line. */
  sailNm: number;
};

/** The points to fetch the forecast for around a position. */
export function forecastPoints(p: { lat: number; lon: number }) {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const out = [{ lat: p.lat, lon: p.lon }];
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 * Math.PI) / 180;
    out.push({ lat: p.lat + (Math.cos(a) * FORECAST_RING_NM) / 60, lon: p.lon + (Math.sin(a) * FORECAST_RING_NM) / 60 / k });
  }
  return out;
}

const nearestPoint = (f: StageForecast, lat: number, lon: number): PointSeries =>
  f.points.reduce((b, p) => (haversineNm(lat, lon, p.lat, p.lon) < haversineNm(lat, lon, b.lat, b.lon) ? p : b));

const RANK: Record<Verdict, number> = { go: 0, caution: 0, nogo: 1, unknown: 1 };

/** All harbours within REACH_NM of `pos`, quickest first (the ones over our limits after the rest). */
export function reachOptions(d: NearbyData, pos: LatLon, now: number, ways?: Map<string, WayResult>): Option[] {
  const f = d.forecast;
  const covered = f != null && f.points.length > 0 && haversineNm(pos.lat, pos.lon, f.points[0].lat, f.points[0].lon) <= FORECAST_COVER_NM;
  const day = d.days.find((x) => now >= x.start && now < x.start + 86400);
  const toNext = d.next ? bearing(pos.lat, pos.lon, d.next.lat, d.next.lon) : null;
  const out: Option[] = [];
  for (const h of d.harbours) {
    const nm = haversineNm(pos.lat, pos.lon, h.lat, h.lon);
    if (nm > REACH_NM || nm < 0.3) continue;
    const brg = bearing(pos.lat, pos.lon, h.lat, h.lon);
    const w = ways?.get(h.id);
    const way = w?.kind === "water" ? w.way : null;
    const pts = way ? way.pts : [pos, h];
    let run: Run | null = null;
    if (covered && f && w?.kind !== "blocked") {
      const wp = (p: LatLon, i: number) => ({ id: String(i), seq: i, name: "", lat: p.lat, lon: p.lon, kind: "harbour", mode: "sail", stayNights: 0, targetDate: null, notes: null }) as Waypoint;
      // A way by water already bends round the land; a straight line gets the usual allowance.
      const steps = stageSteps(pts.map(wp), way ? 1 : d.limits.routeFactor);
      const total = steps.reduce((a, s) => a + s.nm, 0);
      const mid = steps.reduce((b, s) => (Math.abs(s.along - total / 2) < Math.abs(b.along - total / 2) ? s : b), steps[0]);
      const fc: StageForecast = { times: f.times, points: [nearestPoint(f, pos.lat, pos.lon), nearestPoint(f, mid.lat, mid.lon), nearestPoint(f, h.lat, h.lon)] };
      const r = simulate(steps, [{ along: 0 }, { along: total / 2 }, { along: total }], fc, now, d.limits, day, { overnight: false, nominalHours: total / 4.5 });
      run = r.verdict === "unknown" ? null : r;
    }
    const diff = toNext == null ? 0 : Math.abs(((brg - toNext + 540) % 360) - 180);
    const isNext = d.next != null && haversineNm(h.lat, h.lon, d.next.lat, d.next.lon) < 0.3;
    out.push({ h, nm, brg, run, back: !isNext && diff > 110, onRoute: h.kind === "route" && h.ahead, way, water: w?.kind ?? null, sailNm: way?.nm ?? nm });
  }
  const group = (o: Option) => (o.water === "blocked" ? 1 : 0);
  return out.sort((a, b) => {
    if (group(a) !== group(b)) return group(a) - group(b);
    if (a.run && b.run) return RANK[a.run.verdict] - RANK[b.run.verdict] || a.run.hours - b.run.hours;
    if (a.run || b.run) return a.run ? -1 : 1;
    return a.sailNm - b.sailNm;
  });
}
