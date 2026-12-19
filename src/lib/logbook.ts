import "server-only";
// Builds the automatic log days (table log_days) from the track, the harbours of our routes,
// the weather that was (Open-Meteo) and the saved plan. Run by the hourly job and by the crew.
import type { SupabaseClient } from "@supabase/supabase-js";
import { summariseDay, weatherOver, type LogFix, type Place, type WxHour, type DayKind } from "./logDay";
import { dayStart, localDate, offsetS, tzFor, clockAt } from "./tz";
import { getJson } from "./openMeteo";
import { getState, setState } from "./cronState";
import { sendPush, type PushSub } from "./push";
import { messagesFor, type Locale } from "./i18n";

type FixRow = { device_id: string; recorded_at: string; lat: number; lon: number; speed_kn: number | null; course_deg: number | null; motion: string[] | null };

async function fixesBetween(db: SupabaseClient, from: number, to: number): Promise<FixRow[]> {
  const out: FixRow[] = [];
  // PostgREST returns at most 1000 rows per call.
  for (let page = 0; page < 60; page++) {
    const { data, error } = await db.rpc("log_fixes", { p_from: new Date(from * 1000).toISOString(), p_to: new Date(to * 1000).toISOString() }).range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as FixRow[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Every harbour of every route (both return routes), for naming where we left and arrived. */
async function harbours(db: SupabaseClient): Promise<Place[]> {
  const { data } = await db.from("waypoints").select("name, lat, lon").eq("kind", "harbour").limit(2000);
  const seen = new Set<string>();
  return (data ?? []).filter((w) => (seen.has(w.name) ? false : (seen.add(w.name), true))) as Place[];
}

type WxResp = { hourly?: { time: number[]; wind_speed_10m?: (number | null)[]; wind_direction_10m?: (number | null)[]; wind_gusts_10m?: (number | null)[]; temperature_2m?: (number | null)[]; precipitation?: (number | null)[]; wave_height?: (number | null)[] } };

/** Hourly weather that was, at one place, for the local day (UTC hours). */
async function weatherThatWas(lat: number, lon: number, from: number, to: number): Promise<WxHour[]> {
  const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 13) + ":00";
  const old = Date.now() / 1000 - from > 80 * 86400;
  const base = old ? "https://historical-forecast-api.open-meteo.com/v1/forecast" : "https://api.open-meteo.com/v1/forecast";
  const span = `latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&start_hour=${iso(from)}&end_hour=${iso(to)}&timeformat=unixtime`;
  const done = Date.now() / 1000 > to + 6 * 3600;
  const maxAge = done ? 30 * 86400 : 3 * 3600;
  const [wx, sea] = await Promise.all([
    getJson(`${base}?${span}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation&wind_speed_unit=kn`, maxAge).then((r) => r.body as WxResp),
    getJson(`https://marine-api.open-meteo.com/v1/marine?${span}&hourly=wave_height`, maxAge)
      .then((r) => r.body as WxResp)
      .catch(() => null),
  ]);
  const h = wx.hourly;
  if (!h?.time) return [];
  const wave = new Map((sea?.hourly?.time ?? []).map((t, i) => [t, sea!.hourly!.wave_height?.[i] ?? null]));
  const r1 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10) / 10);
  return h.time.map((t, i) => ({
    t,
    wind: r1(h.wind_speed_10m?.[i]),
    dir: h.wind_direction_10m?.[i] ?? null,
    gust: r1(h.wind_gusts_10m?.[i]),
    temp: r1(h.temperature_2m?.[i]),
    rain: h.precipitation?.[i] ?? null,
    wave: r1(wave.get(t)),
  }));
}

/** The saved plan for this day, if any (what we meant to do). */
async function plannedFor(db: SupabaseClient, day: string) {
  const { data } = await db.from("stage_plans").select("departure, arrival, wind_kn, gust_kn, verdict, part, from:waypoints!stage_plans_from_wp_fkey(name), to:waypoints!stage_plans_to_wp_fkey(name), stop:fallback_harbours(name)").eq("day", day).order("departure");
  if (!data?.length) return null;
  const name = (x: unknown) => (x as { name?: string } | null)?.name ?? null;
  // A day to or from a fallback harbour: that harbour is the end (or the start).
  for (const r of data) {
    if (r.part === "to") r.to = r.stop;
    if (r.part === "from") r.from = r.stop;
  }
  return {
    departure: data[0].departure,
    arrival: data[data.length - 1].arrival,
    windKn: Math.max(...data.map((r) => r.wind_kn ?? 0)) || null,
    gustKn: Math.max(...data.map((r) => r.gust_kn ?? 0)) || null,
    from: name(data[0].from),
    to: name(data[data.length - 1].to),
  };
}

export type BuiltDay = { day: string; kind: DayKind; nm: number; fromName: string | null; toName: string | null; points: number };

/** Build (or rebuild) the log of one local day. Returns null when there is no track that day. */
export async function buildLogDay(db: SupabaseClient, day: string): Promise<BuiltDay | null> {
  // Fetch a generous window, then keep the points whose local date (at their own position) is `day`.
  const wide0 = dayStart(day, "Europe/Copenhagen") - 3 * 3600;
  const rows = await fixesBetween(db, wide0, wide0 + 30 * 3600);
  if (!rows.length) return null;
  const mid = rows[Math.floor(rows.length / 2)];
  const tz = tzFor(mid.lat, mid.lon);
  const inDay = rows.filter((r) => localDate(Date.parse(r.recorded_at) / 1000, tz) === day);
  if (!inDay.length) return null;
  // Two phones aboard: use the one that tracked most that day.
  const count = new Map<string, number>();
  for (const r of inDay) count.set(r.device_id, (count.get(r.device_id) ?? 0) + 1);
  const device = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const fixes: LogFix[] = inDay
    .filter((r) => r.device_id === device)
    .map((r) => ({ t: Date.parse(r.recorded_at) / 1000, lat: r.lat, lon: r.lon, sogKn: r.speed_kn, cog: r.course_deg, motion: r.motion }));

  const t0 = dayStart(day, tz);
  const places = await harbours(db);
  const centre = fixes[Math.floor(fixes.length / 2)];
  let wx: WxHour[] = [];
  try {
    wx = await weatherThatWas(centre.lat, centre.lon, t0, t0 + 23 * 3600);
  } catch (e) {
    console.warn("log weather failed", day, (e as Error).message);
  }
  const s = summariseDay(fixes, places, wx);
  const weather = s.departedAt && s.arrivedAt ? weatherOver(wx, s.departedAt, s.arrivedAt) : weatherOver(wx, t0 + 8 * 3600, t0 + 20 * 3600);
  const planned = await plannedFor(db, day).catch(() => null);

  const { data: existing } = await db.from("log_days").select("kind, kind_set_by").eq("day", day).maybeSingle();
  const ts = (x: number | null) => (x == null ? null : new Date(x * 1000).toISOString());
  const { error } = await db.from("log_days").upsert({
    day,
    tz,
    kind: existing?.kind_set_by ? existing.kind : s.kind,
    kind_auto: s.kind,
    kind_set_by: existing?.kind_set_by ?? null,
    device_id: device,
    points: s.points,
    from_name: s.fromName,
    to_name: s.toName,
    departed_at: ts(s.departedAt),
    arrived_at: ts(s.arrivedAt),
    nm: s.nm,
    underway_s: s.underwayS,
    avg_kn: s.avgKn,
    max_kn: s.maxKn,
    land_km: s.landKm,
    weather,
    hourly: s.hourly,
    track: s.track,
    planned,
    detection: s.detection,
    built_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return { day, kind: existing?.kind_set_by ? (existing.kind as DayKind) : s.kind, nm: s.nm, fromName: s.fromName, toName: s.toName, points: s.points };
}

/** Local "today" at the boat (from the last position). */
export async function boatToday(db: SupabaseClient): Promise<{ day: string; tz: string; hour: number } | null> {
  const { data } = await db.rpc("latest_position");
  const p = data?.[0];
  if (!p) return null;
  const tz = tzFor(p.lat, p.lon);
  const now = Date.now() / 1000;
  return { day: localDate(now, tz), tz, hour: Math.floor((((now + offsetS(now, tz)) % 86400) + 86400) % 86400 / 3600) };
}

/**
 * Hourly: rebuild today and yesterday, fill in up to three older days that have a track but no log,
 * and in the evening tell the crew that the day's log is ready.
 */
export async function runLogJob(db: SupabaseClient) {
  const today = await boatToday(db);
  if (!today) return { built: [] };
  const yesterday = localDate(dayStart(today.day, today.tz) - 3600, today.tz);
  const { data: have } = await db.from("log_days").select("day");
  const known = new Set((have ?? []).map((r) => r.day as string));
  const { data: tracked } = await db.rpc("position_days");
  const missing = ((tracked ?? []) as { day: string }[]).map((r) => r.day).filter((d) => !known.has(d) && d !== today.day && d !== yesterday).slice(-3);
  const built: (BuiltDay | null)[] = [];
  for (const d of [...missing, yesterday, today.day]) built.push(await buildLogDay(db, d).catch((e) => (console.error("log day failed", d, e), null)));

  // Evening note to the crew on sailing days, once.
  const todayLog = built.find((b) => b?.day === today.day);
  let pushed = 0;
  if (todayLog && (todayLog.kind === "sail" || todayLog.kind === "mixed") && today.hour >= 20) {
    const sent = await getState<{ day: string }>(db, "log_push");
    if (sent?.day !== today.day) {
      const { data: crew } = await db.from("profiles").select("id").eq("role", "crew");
      const ids = new Set((crew ?? []).map((c) => c.id));
      const { data: subs } = await db.from("push_subscriptions").select("*");
      pushed = await sendPush(db, ((subs ?? []) as PushSub[]).filter((s) => ids.has(s.user_id)), (s) => {
        const t = messagesFor(s.locale as Locale);
        return {
          title: t.logReadyTitle,
          body: t.logReadyBody.replace("{from}", todayLog.fromName ?? "?").replace("{to}", todayLog.toName ?? "?").replace("{nm}", todayLog.nm.toFixed(0)),
          url: `/log/${today.day}`,
          tag: `log-${today.day}`,
        };
      });
      await setState(db, "log_push", { day: today.day });
    }
  }
  // Points older than 3 days: one a minute is plenty for the log and the map, and keeps the database small.
  let thinned = 0;
  try {
    const mark = await getState<{ until: string }>(db, "thinned_until");
    const to = new Date(Date.now() - 3 * 86400 * 1000).toISOString();
    const { data, error } = await db.rpc("thin_positions", { p_from: mark?.until ?? "1970-01-01T00:00:00Z", p_to: to });
    if (error) throw new Error(error.message);
    thinned = (data as number) ?? 0;
    await setState(db, "thinned_until", { until: to });
  } catch (e) {
    console.error("thinning failed", e);
  }
  return { built: built.filter(Boolean).map((b) => `${b!.day}:${b!.kind}`), pushed, thinned };
}

export { clockAt };
