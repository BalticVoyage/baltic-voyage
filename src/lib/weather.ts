// Weather windows: sail a stage through the forecast with the boat's polars and judge it against the family limits.
// Pure functions (no fetching) so they can be unit-tested; see openMeteo.ts for the data.
import { haversineNm } from "./track";
import { speedTowards } from "./polar";
import { legFactor, type Mode, type Waypoint } from "./plan";

/** Forecast along a stage: one series per sample point, all on the same hourly time axis (unix seconds, UTC). */
export type PointSeries = {
  lat: number;
  lon: number;
  windKn: (number | null)[];
  gustKn: (number | null)[];
  dirDeg: (number | null)[]; // direction the wind comes FROM
  waveM: (number | null)[];
  spreadKn: (number | null)[]; // disagreement between models (max − min sustained wind)
  /** Lowest and highest sustained wind of the models, and each model's own series (for the day chart). */
  lowKn?: (number | null)[];
  highKn?: (number | null)[];
  byModel?: Record<string, (number | null)[]>;
};

export type StageForecast = {
  times: number[]; // unix seconds, hourly
  points: PointSeries[];
  /** When the forecast was fetched from Open-Meteo (unix); older when it came from the saved store. */
  fetchedAt?: number;
};

/** Per destination harbour and local calendar day. */
export type DayInfo = {
  date: string; // local YYYY-MM-DD
  sunrise: number; // unix
  sunset: number; // unix
  tempMax: number | null;
  tempMin: number | null;
  uvMax: number | null;
  rainMm: number | null;
};

export type Limits = {
  maxWindKn: number;
  maxGustKn: number;
  maxWaveM: number;
  maxUpwindWindKn: number;
  maxHoursPerDay: number;
  hardMaxHoursPerDay: number;
  arriveBeforeSunsetH: number;
  nightSailing: boolean;
  preferredDeparture: string; // HH:MM local
  motorBelowKn: number;
  motorSpeedKn: number;
  canalSpeedKn: number;
  polarFactor: number;
  routeFactor: number;
};

export type Step = { lat: number; lon: number; nm: number; course: number; mode: Mode; along: number };

export type Reason =
  | { k: "wind"; v: number }
  | { k: "gust"; v: number }
  | { k: "wave"; v: number }
  | { k: "upwind"; v: number }
  | { k: "hours"; v: number }
  | { k: "sunset"; v: number } // hours after the latest wanted arrival
  | { k: "spread"; v: number }
  | { k: "beyond" };

export type Verdict = "go" | "caution" | "nogo" | "unknown";

/** Where the boat is during a simulated passage (one point per step, at its middle). */
/** One step of a simulated passage. `course`: course over ground to sail (°); `twd`: where the wind comes from (°). */
export type TracePoint = { t: number; lat: number; lon: number; kn: number; tws: number; twa: number; gust: number; motoring: boolean; course: number; twd: number };

export type Run = {
  /** Only when simulate() is asked for it (map view). */
  trace?: TracePoint[];
  departure: number; // unix
  arrival: number; // unix
  hours: number;
  motorHours: number;
  maxWind: number;
  maxGust: number;
  maxWave: number | null;
  maxUpwindWind: number; // strongest wind while beating (true wind angle < 55°)
  maxSpread: number;
  avgWind: number;
  avgDir: number; // wind from, averaged by distance
  pointOfSail: "upwind" | "reach" | "downwind";
  verdict: Verdict;
  nogo: Reason[];
  caution: Reason[];
};

const R = Math.PI / 180;
const BEAT_TWA = 55;

export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin((lon2 - lon1) * R) * Math.cos(lat2 * R);
  const x = Math.cos(lat1 * R) * Math.sin(lat2 * R) - Math.sin(lat1 * R) * Math.cos(lat2 * R) * Math.cos((lon2 - lon1) * R);
  return (Math.atan2(y, x) / R + 360) % 360;
}

/** The waypoints of one stage (departure harbour … arrival harbour), cut into steps of at most `maxStepNm`. */
export function stageSteps(pts: Waypoint[], routeFactor: number, maxStepNm = 2): Step[] {
  const steps: Step[] = [];
  let along = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const legNm = haversineNm(a.lat, a.lon, b.lat, b.lon);
    const n = Math.max(1, Math.ceil(legNm / maxStepNm));
    const course = bearing(a.lat, a.lon, b.lat, b.lon);
    for (let j = 0; j < n; j++) {
      const f = (j + 0.5) / n;
      const nm = (legNm / n) * legFactor(b, routeFactor);
      steps.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, nm, course, mode: b.mode, along: along + nm / 2 });
      along += nm;
    }
  }
  return steps;
}

/** Points to fetch the forecast for: start, end and every `spacingNm` in between (at most `max`). */
export function samplePoints(steps: Step[], spacingNm = 12, max = 8): { lat: number; lon: number; along: number }[] {
  if (steps.length === 0) return [];
  const total = steps[steps.length - 1].along + steps[steps.length - 1].nm / 2;
  const n = Math.min(max, Math.max(2, Math.round(total / spacingNm) + 1));
  const out: { lat: number; lon: number; along: number }[] = [];
  for (let i = 0; i < n; i++) {
    const target = (total * i) / (n - 1);
    let best = steps[0];
    for (const s of steps) if (Math.abs(s.along - target) < Math.abs(best.along - target)) best = s;
    out.push({ lat: best.lat, lon: best.lon, along: target });
  }
  return out;
}

type Wx = { wind: number; gust: number; dir: number; wave: number | null; spread: number };

/** Weather at a time for one point: linear in time, wind direction via u/v components. null when outside the forecast. */
export function weatherAt(f: StageForecast, p: PointSeries, t: number): Wx | null {
  const { times } = f;
  if (times.length < 2 || t < times[0] || t > times[times.length - 1]) return null;
  const step = times[1] - times[0];
  const i = Math.min(times.length - 2, Math.floor((t - times[0]) / step));
  const fr = (t - times[i]) / step;
  const lin = (arr: (number | null)[]) => {
    const a = arr[i];
    const b = arr[i + 1];
    if (a == null && b == null) return null;
    if (a == null) return b;
    if (b == null) return a;
    return a + (b - a) * fr;
  };
  const w0 = p.windKn[i];
  const w1 = p.windKn[i + 1];
  const d0 = p.dirDeg[i];
  const d1 = p.dirDeg[i + 1];
  if (w0 == null || w1 == null || d0 == null || d1 == null) return null;
  const u = w0 * Math.sin(d0 * R) * (1 - fr) + w1 * Math.sin(d1 * R) * fr;
  const v = w0 * Math.cos(d0 * R) * (1 - fr) + w1 * Math.cos(d1 * R) * fr;
  const wind = w0 + (w1 - w0) * fr;
  return {
    wind,
    dir: (Math.atan2(u, v) / R + 360) % 360,
    gust: lin(p.gustKn) ?? wind * 1.4,
    wave: lin(p.waveM),
    spread: lin(p.spreadKn) ?? 0,
  };
}

/** Angle between the course and where the wind comes from: 0 = dead upwind, 180 = dead downwind. */
export const trueWindAngle = (course: number, windFrom: number) => Math.abs(((windFrom - course + 540) % 360) - 180);

/** Sail the stage from `departure`. `samples[i].along` must match the forecast points order. */
export function simulate(
  steps: Step[],
  samples: { along: number }[],
  f: StageForecast,
  departure: number,
  lim: Limits,
  day: DayInfo | undefined, // the departure date at the destination harbour (its sunset is the deadline)
  opts: JudgeOpts,
): Run {
  let t = departure;
  let motorH = 0;
  let maxWind = 0;
  let maxGust = 0;
  let maxWave: number | null = null;
  let maxUp = 0;
  let maxSpread = 0;
  let windNm = 0;
  let u = 0;
  let v = 0;
  const sail = { upwind: 0, reach: 0, downwind: 0 };
  let beyond = false;
  const trace: TracePoint[] | undefined = opts.trace ? [] : undefined;
  for (const s of steps) {
    let k = 0;
    for (let i = 1; i < samples.length; i++) if (Math.abs(samples[i].along - s.along) < Math.abs(samples[k].along - s.along)) k = i;
    const wx = weatherAt(f, f.points[k], t);
    if (!wx) {
      beyond = true;
      break;
    }
    const twa = trueWindAngle(s.course, wx.dir);
    let kn: number;
    let motoring = false;
    if (s.mode === "canal") {
      kn = lim.canalSpeedKn;
      motoring = true;
    } else {
      const sailKn = s.mode === "sail" ? speedTowards(twa, wx.wind, lim.polarFactor) : 0;
      if (sailKn >= lim.motorBelowKn) kn = sailKn;
      else {
        // Motoring: headwind and chop slow a 27-footer down.
        const head = Math.max(0, wx.wind * Math.cos(twa * R));
        kn = Math.max(2.5, lim.motorSpeedKn - 0.06 * head);
        motoring = true;
      }
      maxWind = Math.max(maxWind, wx.wind);
      maxGust = Math.max(maxGust, wx.gust);
      if (wx.wave != null) maxWave = Math.max(maxWave ?? 0, wx.wave);
      maxSpread = Math.max(maxSpread, wx.spread);
      if (twa < BEAT_TWA) maxUp = Math.max(maxUp, wx.wind);
      sail[twa < 60 ? "upwind" : twa > 120 ? "downwind" : "reach"] += s.nm;
      windNm += wx.wind * s.nm;
      u += Math.sin(wx.dir * R) * s.nm;
      v += Math.cos(wx.dir * R) * s.nm;
    }
    const h = s.nm / kn;
    trace?.push({ t: t + (h * 3600) / 2, lat: s.lat, lon: s.lon, kn, tws: wx.wind, twa, gust: wx.gust, motoring, course: s.course, twd: wx.dir });
    if (motoring) motorH += h;
    t += h * 3600;
  }
  const hours = (t - departure) / 3600;
  const totalNm = steps.reduce((a, s) => a + s.nm, 0) || 1;
  const run: Run = {
    departure,
    arrival: t,
    hours,
    motorHours: motorH,
    maxWind,
    maxGust,
    maxWave,
    maxUpwindWind: maxUp,
    maxSpread,
    avgWind: windNm / totalNm,
    avgDir: (Math.atan2(u, v) / R + 360) % 360,
    pointOfSail: (Object.entries(sail).sort((a, b) => b[1] - a[1])[0][0] as Run["pointOfSail"]) ?? "reach",
    verdict: "go",
    nogo: [],
    caution: [],
    trace,
  };
  if (beyond) {
    run.verdict = "unknown";
    run.nogo.push({ k: "beyond" });
    return run;
  }
  judge(run, lim, day, opts);
  return run;
}

const NEAR = 0.85; // within 15 % of a limit counts as "watch out"

export type JudgeOpts = { overnight: boolean; nominalHours: number; trace?: boolean };

function judge(run: Run, lim: Limits, day: DayInfo | undefined, opts: JudgeOpts) {
  const check = (k: "wind" | "gust" | "wave" | "upwind", v: number | null, max: number) => {
    if (v == null) return;
    if (v > max) run.nogo.push({ k, v });
    else if (v > max * NEAR) run.caution.push({ k, v });
  };
  check("wind", run.maxWind, lim.maxWindKn);
  check("gust", run.maxGust, lim.maxGustKn);
  check("wave", run.maxWave, lim.maxWaveM);
  check("upwind", run.maxUpwindWind, lim.maxUpwindWindKn);
  if (!opts.overnight) {
    // A stage planned longer than the hard maximum (no closer harbour) is allowed up to 25 % over its planned time.
    const hardest = Math.max(lim.hardMaxHoursPerDay, opts.nominalHours * 1.25);
    if (run.hours > hardest) run.nogo.push({ k: "hours", v: run.hours });
    else if (run.hours > lim.maxHoursPerDay) run.caution.push({ k: "hours", v: run.hours });
    if (day && !lim.nightSailing) {
      const latest = day.sunset - lim.arriveBeforeSunsetH * 3600;
      const late = (run.arrival - latest) / 3600;
      if (run.arrival > day.sunset) run.nogo.push({ k: "sunset", v: late });
      else if (late > 0) run.caution.push({ k: "sunset", v: late });
    }
  }
  if (run.maxSpread > 8) run.caution.push({ k: "spread", v: run.maxSpread });
  run.verdict = run.nogo.length ? "nogo" : run.caution.length ? "caution" : "go";
}

const RANK: Record<Verdict, number> = { go: 0, caution: 1, nogo: 2, unknown: 3 };

/** Departure times to try on one local day: hourly 06–15 h, or round the clock for an overnight passage. */
export function candidateDepartures(dayStartUtc: number, opts: { overnight: boolean }): number[] {
  const hours = opts.overnight ? [0, 3, 6, 9, 12, 15, 18, 21] : [6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  return hours.map((h) => dayStartUtc + h * 3600);
}

/** Best departure of a day: safest verdict first, then shortest passage, then closest to the preferred time. */
export function bestRun(runs: Run[], preferredUtc: number): Run | undefined {
  const cost = (r: Run) => RANK[r.verdict] * 1000 + r.hours + 0.25 * Math.abs(r.departure - preferredUtc) / 3600 + 0.3 * r.motorHours;
  return [...runs].sort((a, b) => cost(a) - cost(b))[0];
}

const POINTS = {
  en: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"],
  de: ["N", "NO", "O", "SO", "S", "SW", "W", "NW"],
  fr: ["N", "NE", "E", "SE", "S", "SO", "O", "NO"],
};
/** Compass label for a "from" direction. */
export function compass(deg: number, locale: keyof typeof POINTS = "en"): string {
  return POINTS[locale][Math.round(deg / 45) % 8];
}
