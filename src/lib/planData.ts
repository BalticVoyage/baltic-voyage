import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { progressAlongRoute, type PlanSettings, type Stage, type Waypoint } from "./plan";
import { weatherReach, type Reach } from "./reach";

export type FullSettings = PlanSettings & {
  nightSailing: boolean;
  maxDaysInARow: number;
  preferredDeparture: string;
  arriveBeforeSunsetH: number;
  maxWindKn: number;
  maxGustKn: number;
  maxWaveM: number;
  maxUpwindWindKn: number;
  motorBelowKn: number;
  polarFactor: number;
  draftM: number;
  airDraftM: number;
  /** Day trips around the boat that get a forecast. */
  weatherReachDays: number;
};

export type Plan = { id: string; name: string; description: string | null; color: string; isActive: boolean; waypoints: Waypoint[] };

/** DB column ↔ settings field. Shared with the settings form and its server action. */
export const SETTINGS_COLUMNS: Record<keyof FullSettings, string> = {
  startDate: "start_date",
  endDate: "end_date",
  maxHoursPerDay: "max_hours_per_day",
  hardMaxHoursPerDay: "hard_max_hours_per_day",
  maxStageNm: "max_stage_nm",
  nightSailing: "night_sailing",
  harbourDaysPerWeek: "harbour_days_per_week",
  maxDaysInARow: "max_days_in_a_row",
  preferredDeparture: "preferred_departure",
  arriveBeforeSunsetH: "arrive_before_sunset_h",
  maxWindKn: "max_wind_kn",
  maxGustKn: "max_gust_kn",
  maxWaveM: "max_wave_m",
  maxUpwindWindKn: "max_upwind_wind_kn",
  sailSpeedKn: "sail_speed_kn",
  motorSpeedKn: "motor_speed_kn",
  canalSpeedKn: "canal_speed_kn",
  motorBelowKn: "motor_below_kn",
  polarFactor: "polar_factor",
  draftM: "draft_m",
  airDraftM: "air_draft_m",
  routeFactor: "route_factor",
  weatherReachDays: "weather_reach_days",
};

export async function loadSettings(db: SupabaseClient): Promise<FullSettings | null> {
  const { data } = await db.from("voyage_settings").select("*").eq("id", 1).maybeSingle();
  if (!data) return null;
  const out = {} as Record<string, unknown>;
  for (const [field, col] of Object.entries(SETTINGS_COLUMNS)) out[field] = col === "preferred_departure" ? String(data[col]).slice(0, 5) : data[col];
  return out as FullSettings;
}

const WAYPOINT_COLS = "id, plan_id, seq, name, lat, lon, kind, mode, stay_nights, target_date, notes, source, leg_note";
const PAGE = 1000; // the API returns at most 1000 rows per request; routed plans have more waypoints than that

export async function loadPlans(db: SupabaseClient): Promise<Plan[]> {
  const { data: plans } = await db.from("route_plans").select("id, name, description, color, is_active, sort").order("sort");
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("waypoints").select(WAYPOINT_COLS).order("plan_id").order("seq").range(from, from + PAGE - 1);
    if (error || !data) break;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return (plans ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    color: p.color,
    isActive: p.is_active,
    waypoints: rows
      .filter((w) => w.plan_id === p.id)
      .map((w) => ({
        id: w.id as string,
        seq: w.seq as number,
        name: w.name as string,
        lat: w.lat as number,
        lon: w.lon as number,
        kind: w.kind as Waypoint["kind"],
        mode: w.mode as Waypoint["mode"],
        stayNights: w.stay_nights as number,
        targetDate: w.target_date as string | null,
        notes: w.notes as string | null,
        source: w.source as Waypoint["source"],
        legNote: w.leg_note as Waypoint["legNote"],
      }))
      .sort((a, b) => a.seq - b.seq),
  }));
}

export type BoatPosition = {
  /** The whole track in 30-minute steps, oldest first. */
  track: { t: string; lat: number; lon: number }[];
  progressNm: number;
  /** Index of the next stage to sail. */
  next: number;
  /** Stages close enough to the boat for a forecast. */
  reach: Reach;
};

/** Where the boat is along the plan, and which stages are within weather reach. */
export async function loadBoatPosition(db: SupabaseClient, stages: Stage[], wps: Waypoint[], s: FullSettings): Promise<BoatPosition> {
  const { data } = await db.rpc("track_points", { p_bucket_minutes: 30 });
  const track = (data ?? []).map((p: { recorded_at: string; lat: number; lon: number }) => ({ t: p.recorded_at, lat: p.lat, lon: p.lon }));
  const progress = progressAlongRoute(wps, track, s);
  const next = Math.max(0, stages.findIndex((st) => st.endNm > progress.nm + 0.5));
  const last = track.at(-1) ?? null;
  // On the route: limit by stage count too. Off the route (or never matched): by distance alone.
  const reach = weatherReach(stages, s, last, !last || progress.offRouteNm !== null ? next : null);
  return { track, progressNm: progress.nm, next, reach };
}
