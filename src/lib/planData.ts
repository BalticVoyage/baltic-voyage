import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlanSettings, Waypoint } from "./plan";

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
};

export async function loadSettings(db: SupabaseClient): Promise<FullSettings | null> {
  const { data } = await db.from("voyage_settings").select("*").eq("id", 1).maybeSingle();
  if (!data) return null;
  const out = {} as Record<string, unknown>;
  for (const [field, col] of Object.entries(SETTINGS_COLUMNS)) out[field] = col === "preferred_departure" ? String(data[col]).slice(0, 5) : data[col];
  return out as FullSettings;
}

export async function loadPlans(db: SupabaseClient): Promise<Plan[]> {
  const { data } = await db
    .from("route_plans")
    .select("id, name, description, color, is_active, sort, waypoints(id, seq, name, lat, lon, kind, mode, stay_nights, target_date, notes, source, leg_note)")
    .order("sort");
  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    color: p.color,
    isActive: p.is_active,
    waypoints: [...p.waypoints]
      .sort((a, b) => a.seq - b.seq)
      .map((w) => ({
        id: w.id,
        seq: w.seq,
        name: w.name,
        lat: w.lat,
        lon: w.lon,
        kind: w.kind,
        mode: w.mode,
        stayNights: w.stay_nights,
        targetDate: w.target_date,
        notes: w.notes,
        source: w.source,
        legNote: w.leg_note,
      })),
  }));
}
