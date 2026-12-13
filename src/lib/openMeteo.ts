import "server-only";
// Open-Meteo (free, open data): wind from DMI HARMONIE → DWD ICON → ECMWF, waves from the marine API.
import type { DayInfo, PointSeries, StageForecast } from "./weather";

const DAYS = 8;
const MODELS = ["dmi_seamless", "icon_seamless", "ecmwf_ifs025"] as const;
const REVALIDATE = 1800; // forecasts update a few times a day; 30 min cache keeps us far below the free quota

type Loc = { lat: number; lon: number };
const coords = (pts: Loc[]) => `latitude=${pts.map((p) => p.lat.toFixed(3)).join(",")}&longitude=${pts.map((p) => p.lon.toFixed(3)).join(",")}`;

async function getJson(url: string, attempt = 0, revalidate = REVALIDATE): Promise<unknown> {
  try {
    const res = await fetch(url, { next: { revalidate }, signal: AbortSignal.timeout(6000) });
    // 429: the free quota is counted per internet address, and cloud servers share addresses with others.
    // A retry often leaves from another address. Once a forecast is cached, Next.js keeps serving it while it refreshes.
    if (res.status === 429) throw new Error("Open-Meteo rate limit");
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    return await res.json();
  } catch (e) {
    if (attempt >= 1) throw e;
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    return getJson(url, attempt + 1, revalidate); // one retry: mobile networks, cold starts and shared quotas drop the odd request
  }
}
const asList = <T,>(x: unknown): T[] => (Array.isArray(x) ? x : [x]) as T[];

type HourlyResp = { hourly: Record<string, (number | null)[]> & { time: number[] } };

/** Hourly wind (three models merged, best first) and waves at the given points. */
export async function fetchStageForecast(pts: Loc[]): Promise<StageForecast> {
  const vars = "wind_speed_10m,wind_gusts_10m,wind_direction_10m";
  const [wind, marine] = await Promise.all([
    getJson(`https://api.open-meteo.com/v1/forecast?${coords(pts)}&hourly=${vars}&models=${MODELS.join(",")}&wind_speed_unit=kn&timeformat=unixtime&timezone=GMT&forecast_days=${DAYS}`),
    getJson(`https://marine-api.open-meteo.com/v1/marine?${coords(pts)}&hourly=wave_height&timeformat=unixtime&timezone=GMT&forecast_days=${DAYS}`).catch(() => null),
  ]);
  const windL = asList<HourlyResp>(wind);
  const marineL = marine ? asList<HourlyResp>(marine) : [];
  const times = windL[0].hourly.time;
  const points: PointSeries[] = pts.map((p, i) => {
    const h = windL[i].hourly;
    const pick = (v: string, k: number) => {
      for (const m of MODELS) {
        const x = h[`${v}_${m}`]?.[k];
        if (x != null) return { x, m };
      }
      return null;
    };
    const waveByTime = new Map<number, number | null>();
    const mh = marineL[i]?.hourly;
    if (mh) mh.time.forEach((t, k) => waveByTime.set(t, mh.wave_height[k]));
    const s: PointSeries = { lat: p.lat, lon: p.lon, windKn: [], gustKn: [], dirDeg: [], waveM: [], spreadKn: [] };
    times.forEach((t, k) => {
      const w = pick("wind_speed_10m", k);
      // Take direction and gusts from the same model as the wind when it has them.
      const sameDir = w ? h[`wind_direction_10m_${w.m}`]?.[k] : null;
      const sameGust = w ? h[`wind_gusts_10m_${w.m}`]?.[k] : null;
      const all = MODELS.map((m) => h[`wind_speed_10m_${m}`]?.[k]).filter((x): x is number => x != null);
      s.windKn.push(w?.x ?? null);
      s.dirDeg.push(sameDir ?? pick("wind_direction_10m", k)?.x ?? null);
      s.gustKn.push(sameGust ?? pick("wind_gusts_10m", k)?.x ?? null);
      s.waveM.push(waveByTime.get(t) ?? null);
      s.spreadKn.push(all.length > 1 ? Math.max(...all) - Math.min(...all) : null);
    });
    return s;
  });
  return { times, points };
}

type DailyResp = {
  utc_offset_seconds: number;
  timezone: string;
  daily: { time: number[]; sunrise: number[]; sunset: number[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; uv_index_max: (number | null)[]; precipitation_sum: (number | null)[] };
};

export type HarbourDays = { timezone: string; offset: number; days: (DayInfo & { start: number })[] };

/** Sunrise/sunset, temperature, UV and rain per local day at each harbour. */
export async function fetchHarbourDays(pts: Loc[]): Promise<HarbourDays[]> {
  const list = asList<DailyResp>(
    await getJson(`https://api.open-meteo.com/v1/forecast?${coords(pts)}&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_sum&timezone=auto&timeformat=unixtime&forecast_days=${DAYS}`),
  );
  return list.map((r) => ({
    timezone: r.timezone,
    offset: r.utc_offset_seconds,
    days: r.daily.time.map((start, i) => ({
      start,
      date: new Date((start + r.utc_offset_seconds) * 1000).toISOString().slice(0, 10),
      sunrise: r.daily.sunrise[i],
      sunset: r.daily.sunset[i],
      tempMax: r.daily.temperature_2m_max[i],
      tempMin: r.daily.temperature_2m_min[i],
      uvMax: r.daily.uv_index_max[i],
      rainMm: r.daily.precipitation_sum[i],
    })),
  }));
}

/** Wind on a regular grid for the map (flattened [time][row][col]; rows north→south). */
export type WindGrid = { lats: number[]; lons: number[]; times: number[]; speed: number[]; dir: number[] };

const GRID_MAX_POINTS = 56; // each point counts against the free quota; cached for an hour

export async function fetchWindGrid(bbox: { s: number; w: number; n: number; e: number }, from: number, to: number): Promise<WindGrid> {
  const k = Math.cos((((bbox.s + bbox.n) / 2) * Math.PI) / 180);
  const hKm = (bbox.n - bbox.s) * 111;
  const wKm = (bbox.e - bbox.w) * 111 * k;
  let nx = Math.max(3, Math.round(Math.sqrt((GRID_MAX_POINTS * wKm) / hKm)));
  const ny = Math.max(3, Math.floor(GRID_MAX_POINTS / nx));
  nx = Math.min(nx, Math.floor(GRID_MAX_POINTS / ny));
  const lats = Array.from({ length: ny }, (_, j) => bbox.n - ((bbox.n - bbox.s) * j) / (ny - 1));
  const lons = Array.from({ length: nx }, (_, i) => bbox.w + ((bbox.e - bbox.w) * i) / (nx - 1));
  const pts = lats.flatMap((lat) => lons.map((lon) => ({ lat, lon })));
  const hour = (t: number) => new Date(t * 1000).toISOString().slice(0, 13) + ":00";
  // Whole UTC days, so every departure on the same days shares one cached request (same URL).
  const dayStart = Math.floor(from / 86400) * 86400;
  const dayEnd = Math.ceil((to + 3600) / 86400) * 86400 - 3600;
  const url =
    `https://api.open-meteo.com/v1/forecast?${coords(pts)}&hourly=wind_speed_10m,wind_direction_10m&models=dmi_seamless` +
    `&wind_speed_unit=kn&timeformat=unixtime&timezone=GMT&start_hour=${hour(dayStart)}&end_hour=${hour(dayEnd)}`;
  const list = asList<HourlyResp>(await getJson(url, 0, 3600));
  const times = list[0].hourly.time;
  const speed: number[] = [];
  const dir: number[] = [];
  times.forEach((_, ti) => {
    for (const r of list) {
      speed.push(Math.round((r.hourly.wind_speed_10m[ti] ?? 0) * 10) / 10);
      dir.push(r.hourly.wind_direction_10m[ti] ?? 0);
    }
  });
  return { lats, lons, times, speed, dir };
}
