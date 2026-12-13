import "server-only";
// Open-Meteo (free, open data): wind from DMI HARMONIE → DWD ICON → ECMWF, waves from the marine API.
import { createAdminClient } from "./supabase/admin";
import type { DayInfo, PointSeries, StageForecast } from "./weather";

const DAYS = 8;
export const MODELS = ["dmi_seamless", "icon_seamless", "ecmwf_ifs025"] as const;
export const MODEL_NAMES: Record<(typeof MODELS)[number], string> = { dmi_seamless: "DMI HARMONIE", icon_seamless: "DWD ICON", ecmwf_ifs025: "ECMWF" };
/** The hourly job refreshes every 3 h; anything younger than this is used as it is. */
export const FRESH_S = 3 * 3600 - 10 * 60;
/** When Open-Meteo refuses, an older saved forecast is still better than none. */
const STALE_OK_S = 36 * 3600;

type Loc = { lat: number; lon: number };
const coords = (pts: Loc[]) => `latitude=${pts.map((p) => p.lat.toFixed(3)).join(",")}&longitude=${pts.map((p) => p.lon.toFixed(3)).join(",")}`;

export type Fetched<T> = { body: T; fetchedAt: number };

async function live(url: string, attempt = 0): Promise<unknown> {
  if (process.env.OPEN_METEO_FAKE === "1" && process.env.NODE_ENV !== "production") return (await import("./openMeteoFake")).fakeOpenMeteo(url);
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    // 429: the free quota is counted per internet address, and cloud servers share addresses with others.
    if (res.status === 429) throw new Error("Open-Meteo rate limit");
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    return await res.json();
  } catch (e) {
    if (attempt >= 1) throw e;
    await new Promise((r) => setTimeout(r, 500));
    return live(url, attempt + 1); // one retry: cold starts and shared quotas drop the odd request
  }
}

/**
 * Open-Meteo through the forecast store in Supabase: a saved answer younger than `maxAgeS` is used
 * as it is; otherwise ask Open-Meteo and save the answer; if that fails, fall back to an older one.
 */
export async function getJson(url: string, maxAgeS = FRESH_S): Promise<Fetched<unknown>> {
  const db = createAdminClient();
  if (process.env.OPEN_METEO_FAKE === "1" && process.env.NODE_ENV !== "production") return { body: await live(url), fetchedAt: Date.now() / 1000 };
  const { data: saved } = await db.from("forecast_cache").select("body, fetched_at").eq("key", url).maybeSingle();
  const savedAt = saved ? Date.parse(saved.fetched_at) / 1000 : 0;
  const now = Date.now() / 1000;
  if (saved && now - savedAt < maxAgeS) return { body: saved.body, fetchedAt: savedAt };
  try {
    const body = await live(url);
    await db.from("forecast_cache").upsert({ key: url, body, fetched_at: new Date().toISOString() });
    return { body, fetchedAt: now };
  } catch (e) {
    if (saved && now - savedAt < STALE_OK_S) {
      console.warn("Open-Meteo failed, using saved forecast from", saved.fetched_at, (e as Error).message);
      return { body: saved.body, fetchedAt: savedAt };
    }
    throw e;
  }
}
const asList = <T,>(x: unknown): T[] => (Array.isArray(x) ? x : [x]) as T[];

type HourlyResp = { hourly: Record<string, (number | null)[]> & { time: number[] } };

/** Hourly wind (three models merged, best first) and waves at the given points. */
export async function fetchStageForecast(pts: Loc[], maxAgeS = FRESH_S): Promise<StageForecast> {
  const vars = "wind_speed_10m,wind_gusts_10m,wind_direction_10m";
  const [wind, marine] = await Promise.all([
    getJson(`https://api.open-meteo.com/v1/forecast?${coords(pts)}&hourly=${vars}&models=${MODELS.join(",")}&wind_speed_unit=kn&timeformat=unixtime&timezone=GMT&forecast_days=${DAYS}`, maxAgeS),
    getJson(`https://marine-api.open-meteo.com/v1/marine?${coords(pts)}&hourly=wave_height&timeformat=unixtime&timezone=GMT&forecast_days=${DAYS}`, maxAgeS).catch(() => null),
  ]);
  const windL = asList<HourlyResp>(wind.body);
  const marineL = marine ? asList<HourlyResp>(marine.body) : [];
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
    const s: PointSeries = { lat: p.lat, lon: p.lon, windKn: [], gustKn: [], dirDeg: [], waveM: [], spreadKn: [], lowKn: [], highKn: [], byModel: Object.fromEntries(MODELS.map((m) => [MODEL_NAMES[m], h[`wind_speed_10m_${m}`] ?? []])) };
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
      s.lowKn!.push(all.length ? Math.min(...all) : null);
      s.highKn!.push(all.length ? Math.max(...all) : null);
    });
    return s;
  });
  return { times, points, fetchedAt: Math.min(wind.fetchedAt, marine?.fetchedAt ?? Infinity) };
}

type DailyResp = {
  utc_offset_seconds: number;
  timezone: string;
  daily: { time: number[]; sunrise: number[]; sunset: number[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; uv_index_max: (number | null)[]; precipitation_sum: (number | null)[] };
};

export type HarbourDays = { timezone: string; offset: number; days: (DayInfo & { start: number })[] };

/** Sunrise/sunset, temperature, UV and rain per local day at each harbour. */
export async function fetchHarbourDays(pts: Loc[], maxAgeS = FRESH_S): Promise<HarbourDays[]> {
  // One request per harbour (not one for the list), so each harbour is saved once and shared by every page.
  const list = await Promise.all(
    pts.map(async (p) => asList<DailyResp>((await getJson(`https://api.open-meteo.com/v1/forecast?${coords([p])}&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_sum&timezone=auto&timeformat=unixtime&forecast_days=${DAYS}`, maxAgeS)).body)[0]),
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

const GRID_MAX_POINTS = 56; // each point counts against the free quota; saved like the other forecasts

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
  const list = asList<HourlyResp>((await getJson(url)).body);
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
