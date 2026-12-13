// Route plan arithmetic: daily stages, limits, and progress against the plan.
import { haversineNm } from "./track";

export type Mode = "sail" | "motor" | "canal";

export type Waypoint = {
  id: string;
  seq: number;
  name: string;
  lat: number;
  lon: number;
  kind: "harbour" | "turn";
  mode: Mode;
  stayNights: number;
  targetDate: string | null;
  notes: string | null;
  /** auto = turn point placed by the router on the depth grid; manual = by hand (straight line) */
  source?: "manual" | "auto";
  /** What to watch on the leg INTO this waypoint (set by the router). */
  legNote?: LegNote[] | null;
};

export type LegNote =
  | { kind: "canal" }
  | { kind: "canal_osm" } // canal or river traced on OpenStreetMap
  | { kind: "lake_osm" } // lake traced on OpenStreetMap shorelines, no depths
  | { kind: "coast_osm" } // harbour approach traced on the OpenStreetMap coastline
  | { kind: "no_water"; near: [number, number] } // harbour/leg outside sea depth data: lake, river, canal
  | { kind: "no_connection" }
  | { kind: "shallow"; depth: number }
  | { kind: "narrow"; spots: { at: [number, number]; m: number }[] }
  | { kind: "detour"; routed: number; straight: number }
  | { kind: "approach"; m: number }
  | { kind: "error"; msg: string };

/** Routed legs follow the water already; a small factor covers steering and harbour approaches. */
export const AUTO_ROUTE_FACTOR = 1.05;
/** Distance factor for the leg into `w`. */
export const legFactor = (w: Pick<Waypoint, "source">, routeFactor: number) => (w.source === "auto" ? AUTO_ROUTE_FACTOR : routeFactor);

export type PlanSettings = {
  startDate: string; // YYYY-MM-DD
  endDate: string;
  maxHoursPerDay: number;
  hardMaxHoursPerDay: number;
  maxStageNm: number;
  harbourDaysPerWeek: number;
  sailSpeedKn: number;
  motorSpeedKn: number;
  canalSpeedKn: number;
  routeFactor: number;
};

export type Stage = {
  index: number;
  from: Waypoint;
  to: Waypoint;
  nm: number;
  hours: number;
  mode: Mode; // mode covering most of the distance
  startNm: number; // cumulative distance at departure
  endNm: number;
  /** 'ok' | 'long' (over the normal day or the stage limit) | 'too_long' (over the hard maximum: split the day or sail overnight) */
  status: "ok" | "long" | "too_long";
  /** Router warnings for the legs of this stage; `manual` when part of it could not be routed. */
  notes: LegNote[];
  manual: boolean;
};

const speedFor = (mode: Mode, s: PlanSettings) => (mode === "canal" ? s.canalSpeedKn : mode === "motor" ? s.motorSpeedKn : s.sailSpeedKn);

/** Split the route into harbour-to-harbour stages (one sailing day each). */
export function buildStages(wps: Waypoint[], s: PlanSettings): Stage[] {
  const pts = [...wps].sort((a, b) => a.seq - b.seq);
  const stages: Stage[] = [];
  let from = pts[0];
  let nm = 0;
  let hours = 0;
  let cum = 0;
  let notes: LegNote[] = [];
  let manual = false;
  const byMode: Record<Mode, number> = { sail: 0, motor: 0, canal: 0 };
  for (let i = 1; i < pts.length; i++) {
    const leg = haversineNm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon) * legFactor(pts[i], s.routeFactor);
    nm += leg;
    hours += leg / speedFor(pts[i].mode, s);
    byMode[pts[i].mode] += leg;
    if (pts[i].legNote) notes = notes.concat(pts[i].legNote!);
    if (pts[i].source === "manual" && pts[i].legNote?.length) manual = true;
    if (pts[i].kind === "harbour" || i === pts.length - 1) {
      const mode = (Object.entries(byMode).sort((a, b) => b[1] - a[1])[0][0] as Mode) ?? "sail";
      const status = hours > s.hardMaxHoursPerDay ? "too_long" : hours > s.maxHoursPerDay || nm > s.maxStageNm ? "long" : "ok";
      stages.push({ index: stages.length, from, to: pts[i], nm, hours, mode, startNm: cum, endNm: cum + nm, status, notes, manual });
      cum += nm;
      from = pts[i];
      nm = 0;
      hours = 0;
      notes = [];
      manual = false;
      byMode.sail = byMode.motor = byMode.canal = 0;
    }
  }
  return stages;
}

type LatLon = { lat: number; lon: number };

/** Closest point on segment a-b to p, in a local flat projection (fine for distances of a few dozen nm). */
function projectOnSegment(a: LatLon, b: LatLon, p: LatLon): { t: number; distNm: number } {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const ax = a.lon * k, ay = a.lat, bx = b.lon * k, by = b.lat, px = p.lon * k, py = p.lat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const cx = ax + t * dx, cy = ay + t * dy;
  return { t, distNm: Math.hypot(px - cx, py - cy) * 60 };
}

/**
 * Distance made good along the planned route (nm, with route factor), following the track in
 * time order. Only looks a little back and a limited way ahead along the route, so a route that
 * passes the same place twice (start = finish) is not confused.
 */
export function progressAlongRoute(wps: Waypoint[], track: LatLon[], s: Pick<PlanSettings, "routeFactor">, maxOffRouteNm = 20): { nm: number; offRouteNm: number | null } {
  const pts = [...wps].sort((a, b) => a.seq - b.seq);
  if (pts.length < 2 || track.length === 0) return { nm: 0, offRouteNm: null };
  const segLen = pts.slice(1).map((p, i) => haversineNm(pts[i].lat, pts[i].lon, p.lat, p.lon) * legFactor(p, s.routeFactor));
  const segStart: number[] = [];
  segLen.reduce((acc, l, i) => ((segStart[i] = acc), acc + l), 0);

  let seg = 0;
  let along = 0;
  let off: number | null = null;
  for (const p of track) {
    let best: { seg: number; t: number; d: number } | null = null;
    // Look from a few nm back to 40 nm ahead along the route (routed legs have many short segments).
    let i0 = seg;
    while (i0 > 0 && segStart[seg] - segStart[i0 - 1] < 3) i0--;
    for (let i = i0; i < segLen.length && segStart[i] - segStart[seg] <= 40; i++) {
      const { t, distNm } = projectOnSegment(pts[i], pts[i + 1], p);
      if (!best || distNm < best.d - 0.01) best = { seg: i, t, d: distNm };
    }
    if (best && best.d <= maxOffRouteNm) {
      seg = best.seg;
      along = Math.max(along - 2, segStart[best.seg] + best.t * segLen[best.seg]);
      off = best.d;
    }
  }
  return { nm: along, offRouteNm: off };
}

const DAY = 86_400_000;
const parseDay = (d: string) => Date.parse(`${d}T00:00:00Z`);

export type PlanSummary = {
  totalNm: number;
  stages: number;
  longStages: number;
  tooLongStages: number;
  tripDays: number;
  elapsedDays: number;
  remainingDays: number;
  progressNm: number;
  remainingNm: number;
  remainingStages: number;
  plannedStayNights: number;
  sailingDaysAvailable: number; // remaining days minus harbour days per week
  slackDays: number; // available sailing days minus stages still to sail
  aheadDays: number; // vs. an even pace from start to end
  nmPerSailingDay: number; // needed from now on
  status: "good" | "tight" | "behind";
};

export function summarise(stages: Stage[], wps: Waypoint[], s: PlanSettings, progressNm: number, today: Date): PlanSummary {
  const totalNm = stages.at(-1)?.endNm ?? 0;
  const tripDays = Math.round((parseDay(s.endDate) - parseDay(s.startDate)) / DAY) + 1;
  const todayDay = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const elapsedDays = Math.min(tripDays, Math.max(0, Math.round((todayDay - parseDay(s.startDate)) / DAY)));
  const remainingDays = tripDays - elapsedDays;
  const remainingNm = Math.max(0, totalNm - progressNm);
  const remainingStages = stages.filter((st) => st.endNm > progressNm + 1).length;
  const sailingDaysAvailable = (remainingDays * (7 - s.harbourDaysPerWeek)) / 7;
  const slackDays = sailingDaysAvailable - remainingStages;
  const expectedNm = totalNm * (elapsedDays / tripDays);
  const aheadDays = totalNm > 0 ? (progressNm - expectedNm) / (totalNm / tripDays) : 0;
  return {
    totalNm,
    stages: stages.length,
    longStages: stages.filter((st) => st.status === "long").length,
    tooLongStages: stages.filter((st) => st.status === "too_long").length,
    tripDays,
    elapsedDays,
    remainingDays,
    progressNm,
    remainingNm,
    remainingStages,
    plannedStayNights: wps.reduce((a, w) => a + w.stayNights, 0),
    sailingDaysAvailable,
    slackDays,
    aheadDays,
    nmPerSailingDay: sailingDaysAvailable > 0 ? remainingNm / sailingDaysAvailable : Infinity,
    status: slackDays >= 7 ? "good" : slackDays >= 0 ? "tight" : "behind",
  };
}
