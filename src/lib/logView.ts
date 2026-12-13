import "server-only";
// Reading the logbook for the pages: log days, the crew's log lines, and the merged list of lines.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DayKind, HourLine, WeatherSummary } from "./logDay";
import { engineSeconds } from "./logDay";

export type LogDayRow = {
  day: string;
  tz: string;
  kind: DayKind;
  kind_auto: DayKind;
  kind_set_by: string | null;
  points: number;
  from_name: string | null;
  to_name: string | null;
  departed_at: string | null;
  arrived_at: string | null;
  nm: number;
  underway_s: number;
  avg_kn: number | null;
  max_kn: number | null;
  land_km: number;
  weather: WeatherSummary | null;
  hourly: HourLine[];
  track: { sea: [number, number][][]; land: [number, number][][] } | null;
  planned: { departure: string | null; arrival: string | null; windKn: number | null; gustKn: number | null; from: string | null; to: string | null } | null;
  detection: { hasMotion: boolean; segments: { kind: "sea" | "land"; unsure: boolean; nm: number; medianKn: number }[] } | null;
  built_at: string;
};
export type LogEvent = { id: string; day: string; at: string; kind: string; body: string; lat: number | null; lon: number | null; visibility: "all" | "crew" };

export const LOG_COLS = "day, tz, kind, kind_auto, kind_set_by, points, from_name, to_name, departed_at, arrived_at, nm, underway_s, avg_kn, max_kn, land_km, weather, hourly, track, planned, detection, built_at";

export async function loadLogDays(db: SupabaseClient): Promise<LogDayRow[]> {
  const { data } = await db.from("log_days").select(LOG_COLS).order("day", { ascending: false });
  return (data ?? []) as LogDayRow[];
}

export async function loadEvents(db: SupabaseClient, days: string[]): Promise<Map<string, LogEvent[]>> {
  const out = new Map<string, LogEvent[]>();
  if (!days.length) return out;
  const { data } = await db.from("log_events").select("id, day, at, kind, body, lat, lon, visibility").in("day", days).order("at");
  for (const e of (data ?? []) as LogEvent[]) out.set(e.day, [...(out.get(e.day) ?? []), e]);
  return out;
}

/** Engine time from the taps (to the arrival, or now while still running). */
export function engineOf(row: LogDayRow | undefined, events: LogEvent[]): number | null {
  const until = row?.arrived_at ? Date.parse(row.arrived_at) / 1000 : Date.now() / 1000;
  return engineSeconds(events.map((e) => ({ at: Date.parse(e.at) / 1000, kind: e.kind })), until);
}

export type Line = { at: number; src: "auto" | "tap"; kind: string; body?: string; hour?: HourLine; id?: string; crewOnly?: boolean };

/** Automatic lines (left, each hour, arrived) and the crew's taps, in time order. */
export function logLines(row: LogDayRow | undefined, events: LogEvent[]): Line[] {
  const lines: Line[] = [];
  if (row?.departed_at) lines.push({ at: Date.parse(row.departed_at) / 1000, src: "auto", kind: "left" });
  for (const h of row?.hourly ?? []) lines.push({ at: h.t, src: "auto", kind: "hour", hour: h });
  if (row?.arrived_at) lines.push({ at: Date.parse(row.arrived_at) / 1000, src: "auto", kind: "arrived" });
  for (const e of events) lines.push({ at: Date.parse(e.at) / 1000, src: "tap", kind: e.kind, body: e.body, id: e.id, crewOnly: e.visibility === "crew" });
  return lines.sort((a, b) => a.at - b.at);
}

/** Day number of the voyage (day 1 = start date), or null before the start. */
export function voyageDay(day: string, startDate: string | null | undefined): number | null {
  if (!startDate) return null;
  const n = Math.round((Date.parse(day) - Date.parse(startDate)) / 86400000) + 1;
  return n >= 1 ? n : null;
}

export const latLon = (lat: number, lon: number) => {
  const f = (v: number, p: string, n: string) => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    return `${d}°${String(Math.round((a - d) * 60)).padStart(2, "0")}′ ${v >= 0 ? p : n}`;
  };
  return `${f(lat, "N", "S")} ${f(lon, "E", "W")}`;
};

export const hm = (s: number) => `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")}`;
