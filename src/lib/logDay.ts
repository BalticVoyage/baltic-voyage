// Turns one local day of track points into a log day: what kind of day it was, the passage,
// automatic hourly log lines and a simplified track. Pure (no fetching), so it can be tested.
import { haversineNm } from "./track";
import { bearing } from "./weather";

export type DayKind = "sail" | "harbour" | "ashore" | "mixed";
export type LogFix = { t: number; lat: number; lon: number; sogKn: number | null; cog: number | null; motion: string[] | null };
export type Place = { name: string; lat: number; lon: number };
export type WxHour = { t: number; wind: number | null; dir: number | null; gust: number | null; wave: number | null; temp: number | null; rain: number | null };
export type LogEventLite = { at: number; kind: string };

export type Segment = {
  kind: "sea" | "land";
  /** No motion data and slow: could be a walk or a slow boat. */
  unsure: boolean;
  start: number;
  end: number;
  nm: number;
  medianKn: number;
  p90Kn: number;
  maxKn: number;
  walkShare: number;
  cycleShare: number;
  pts: [number, number][];
  fixes: LogFix[];
};

export type HourLine = { t: number; lat: number; lon: number; sog: number | null; cog: number | null; wind: number | null; dir: number | null; gust: number | null; wave: number | null };
export type WeatherSummary = { windMin: number | null; windMax: number | null; dir: number | null; gust: number | null; wave: number | null; tempMin: number | null; tempMax: number | null; rainMm: number | null };

export type LogDaySummary = {
  kind: DayKind;
  points: number;
  fromName: string | null;
  toName: string | null;
  departedAt: number | null;
  arrivedAt: number | null;
  nm: number;
  underwayS: number;
  avgKn: number | null;
  maxKn: number | null;
  landKm: number;
  hourly: HourLine[];
  track: { sea: [number, number][][]; land: [number, number][][] };
  detection: { segments: Omit<Segment, "pts" | "fixes">[]; hasMotion: boolean };
};

/** A boat that is moving: anything slower is drifting at the pontoon or GPS noise. */
const MOVING_KN = 1.2;
/** Faster than the Vega can go (with a margin for current and surfing): a car, a train or a ferry. */
const VEHICLE_KN = 9;
const PAUSE_S = 10 * 60;
const HARBOUR_NM = 2;

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))];
};

export function nearest(places: Place[], lat: number, lon: number, maxNm = HARBOUR_NM): Place | null {
  let best: Place | null = null;
  let d = maxNm;
  for (const p of places) {
    const x = haversineNm(lat, lon, p.lat, p.lon);
    if (x <= d) {
      d = x;
      best = p;
    }
  }
  return best;
}

/** Split the day into moving segments and say whether each was on the water or on land. */
export function segments(fixes: LogFix[], harbours: Place[]): Segment[] {
  const f = [...fixes].sort((a, b) => a.t - b.t);
  type Leg = { a: LogFix; b: LogFix; nm: number; kn: number };
  const legs: Leg[] = [];
  for (let i = 1; i < f.length; i++) {
    const dt = f[i].t - f[i - 1].t;
    if (dt <= 0) continue;
    const nm = haversineNm(f[i - 1].lat, f[i - 1].lon, f[i].lat, f[i].lon);
    legs.push({ a: f[i - 1], b: f[i], nm, kn: nm / (dt / 3600) });
  }
  // Runs of moving legs, joined across short stops.
  const runs: Leg[][] = [];
  let cur: Leg[] = [];
  let lastMove = -Infinity;
  for (const l of legs) {
    const moving = l.kn >= MOVING_KN && l.nm >= 0.01;
    if (moving) {
      if (cur.length && l.a.t - lastMove > PAUSE_S) {
        runs.push(cur);
        cur = [];
      }
      cur.push(l);
      lastMove = l.b.t;
    }
  }
  if (cur.length) runs.push(cur);

  const out: Segment[] = [];
  for (const run of runs) {
    const nm = run.reduce((s, l) => s + l.nm, 0);
    if (nm < 0.3) continue; // moving about the harbour
    // Time-weighted speeds: one point per minute of each leg.
    const speeds: number[] = [];
    for (const l of run) for (let k = 0; k < Math.max(1, Math.round((l.b.t - l.a.t) / 60)); k++) speeds.push(l.kn);
    const fx = [run[0].a, ...run.map((l) => l.b)];
    const withMotion = fx.filter((x) => x.motion && x.motion.length);
    const share = (m: string[]) => (withMotion.length ? withMotion.filter((x) => x.motion!.some((v) => m.includes(v))).length / withMotion.length : 0);
    const walkShare = share(["walking", "running"]);
    const cycleShare = share(["cycling"]);
    const medianKn = quantile(speeds, 0.5);
    const p90Kn = quantile(speeds, 0.9);
    const sogs = fx.map((x) => x.sogKn).filter((x): x is number => x != null);
    const maxKn = Math.max(quantile(speeds, 0.95), sogs.length ? quantile(sogs, 0.98) : 0);
    const start = fx[0];
    const end = fx[fx.length - 1];
    let kind: "sea" | "land";
    let unsure = false;
    if (p90Kn > VEHICLE_KN) kind = "land";
    else if (walkShare >= 0.3 || cycleShare >= 0.3) kind = "land";
    else if (withMotion.length >= fx.length * 0.3) kind = "sea";
    else if (medianKn < 3.3 && nm < 4) {
      kind = "land"; // slow, short and nothing else to go by: most likely a walk
      unsure = true;
    } else {
      kind = "sea";
      unsure = !nearest(harbours, start.lat, start.lon) && !nearest(harbours, end.lat, end.lon);
    }
    out.push({ kind, unsure, start: start.t, end: end.t, nm, medianKn, p90Kn, maxKn, walkShare, cycleShare, pts: fx.map((x) => [x.lon, x.lat]), fixes: fx });
  }
  return out;
}

export function dayKind(segs: Segment[]): DayKind {
  const seaNm = segs.filter((s) => s.kind === "sea").reduce((a, s) => a + s.nm, 0);
  const landKm = segs.filter((s) => s.kind === "land").reduce((a, s) => a + s.nm, 0) * 1.852;
  if (seaNm >= 1 && landKm >= 2) return "mixed";
  if (seaNm >= 1) return "sail";
  if (landKm >= 2) return "ashore";
  return "harbour";
}

/** Douglas–Peucker in plain degrees (lon scaled by cos(lat)); keeps small tracks small. */
export function simplify(pts: [number, number][], tolDeg = 0.0004): [number, number][] {
  if (pts.length < 3) return pts;
  const k = Math.cos(((pts[0][1] ?? 55) * Math.PI) / 180);
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [x1, y1] = [pts[i][0] * k, pts[i][1]];
    const [x2, y2] = [pts[j][0] * k, pts[j][1]];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1e-12;
    let worst = -1;
    let at = -1;
    for (let m = i + 1; m < j; m++) {
      const d = Math.abs((x2 - x1) * (y1 - pts[m][1]) - (x1 - pts[m][0] * k) * (y2 - y1)) / len;
      if (d > worst) {
        worst = d;
        at = m;
      }
    }
    if (worst > tolDeg) {
      keep[at] = true;
      stack.push([i, at], [at, j]);
    }
  }
  return pts.filter((_, i) => keep[i]).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
}

const at = <T extends { t: number }>(xs: T[], t: number, within: number) => {
  let best: T | null = null;
  for (const x of xs) if (Math.abs(x.t - t) <= within && (!best || Math.abs(x.t - t) < Math.abs(best.t - t))) best = x;
  return best;
};

/** Everything about the day that comes from the track (weather is added by `weatherOver`). */
export function summariseDay(fixes: LogFix[], harbours: Place[], wx: WxHour[] = []): LogDaySummary {
  const f = [...fixes].sort((a, b) => a.t - b.t);
  const segs = segments(f, harbours);
  const sea = segs.filter((s) => s.kind === "sea");
  const land = segs.filter((s) => s.kind === "land");
  const nm = sea.reduce((a, s) => a + s.nm, 0);
  const underwayS = sea.reduce((a, s) => a + (s.end - s.start), 0);
  const first = sea[0];
  const last = sea[sea.length - 1];
  let fromName: string | null = null;
  let toName: string | null = null;
  if (first && nm >= 1) {
    fromName = nearest(harbours, first.fixes[0].lat, first.fixes[0].lon)?.name ?? null;
    const e = last.fixes[last.fixes.length - 1];
    toName = nearest(harbours, e.lat, e.lon)?.name ?? null;
  } else if (f.length) {
    // Where the boat spent the day: the place nearest to the middle of the day's points.
    const mid = f[Math.floor(f.length / 2)];
    fromName = toName = nearest(harbours, mid.lat, mid.lon, 3)?.name ?? null;
  }

  // Automatic log lines: each full hour while underway.
  const hourly: HourLine[] = [];
  for (const s of sea) {
    for (let h = Math.ceil(s.start / 3600) * 3600; h <= s.end; h += 3600) {
      const i = s.fixes.reduce((b, x, k) => (Math.abs(x.t - h) < Math.abs(s.fixes[b].t - h) ? k : b), 0);
      const x = s.fixes[i];
      if (Math.abs(x.t - h) > 15 * 60) continue;
      const prev = s.fixes[Math.max(0, i - 3)];
      const next = s.fixes[Math.min(s.fixes.length - 1, i + 3)];
      const dt = next.t - prev.t;
      const legKn = dt > 0 ? haversineNm(prev.lat, prev.lon, next.lat, next.lon) / (dt / 3600) : null;
      const cog = x.cog ?? (prev !== next ? Math.round((bearing(prev.lat, prev.lon, next.lat, next.lon) + 360) % 360) : null);
      const w = at(wx, h, 45 * 60);
      hourly.push({ t: h, lat: x.lat, lon: x.lon, sog: x.sogKn ?? (legKn != null ? Math.round(legKn * 10) / 10 : null), cog, wind: w?.wind ?? null, dir: w?.dir ?? null, gust: w?.gust ?? null, wave: w?.wave ?? null });
    }
  }

  const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
  return {
    kind: dayKind(segs),
    points: f.length,
    fromName,
    toName,
    departedAt: nm >= 1 ? first.start : null,
    arrivedAt: nm >= 1 ? last.end : null,
    nm: round(nm),
    underwayS,
    avgKn: underwayS > 600 ? round(nm / (underwayS / 3600)) : null,
    maxKn: sea.length ? round(Math.min(12, Math.max(...sea.map((s) => s.maxKn)))) : null,
    landKm: round(land.reduce((a, s) => a + s.nm, 0) * 1.852),
    hourly,
    track: { sea: sea.map((s) => simplify(s.pts)), land: land.map((s) => simplify(s.pts, 0.001)) },
    detection: {
      hasMotion: f.some((x) => x.motion && x.motion.length),
      segments: segs.map((x) => ({ kind: x.kind, unsure: x.unsure, start: x.start, end: x.end, walkShare: round(x.walkShare, 2), cycleShare: round(x.cycleShare, 2), nm: round(x.nm, 2), medianKn: round(x.medianKn), p90Kn: round(x.p90Kn), maxKn: round(x.maxKn) })),
    },
  };
}

/** Engine running time from the crew's engine on/off taps; null when there are none. */
export function engineSeconds(events: LogEventLite[], until: number): number | null {
  const ev = events.filter((e) => e.kind === "engine_on" || e.kind === "engine_off").sort((a, b) => a.at - b.at);
  if (!ev.length) return null;
  let total = 0;
  let on: number | null = null;
  for (const e of ev) {
    if (e.kind === "engine_on" && on == null) on = e.at;
    if (e.kind === "engine_off" && on != null) {
      total += e.at - on;
      on = null;
    }
  }
  if (on != null && until > on) total += until - on;
  return total;
}

/** Weather over the passage (or over the daytime when the boat stayed). */
export function weatherOver(wx: WxHour[], from: number, to: number): WeatherSummary | null {
  const hs = wx.filter((h) => h.t >= from - 1800 && h.t <= to + 1800);
  if (!hs.length) return null;
  const nums = (k: keyof WxHour) => hs.map((h) => h[k]).filter((x): x is number => x != null);
  const mm = (xs: number[], f: (...a: number[]) => number) => (xs.length ? Math.round(f(...xs) * 10) / 10 : null);
  const dirs = hs.filter((h) => h.dir != null && h.wind != null);
  const vx = dirs.reduce((a, h) => a + h.wind! * Math.sin((h.dir! * Math.PI) / 180), 0);
  const vy = dirs.reduce((a, h) => a + h.wind! * Math.cos((h.dir! * Math.PI) / 180), 0);
  const rain = nums("rain");
  return {
    windMin: mm(nums("wind"), Math.min),
    windMax: mm(nums("wind"), Math.max),
    dir: dirs.length ? Math.round(((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360) : null,
    gust: mm(nums("gust"), Math.max),
    wave: mm(nums("wave"), Math.max),
    tempMin: mm(nums("temp"), Math.min),
    tempMax: mm(nums("temp"), Math.max),
    rainMm: rain.length ? Math.round(rain.reduce((a, b) => a + b, 0) * 10) / 10 : null,
  };
}
