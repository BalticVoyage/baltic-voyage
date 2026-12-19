import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** A harbour to go in on a longer leg if the weather turns (see supabase/seed/fallbacks.py). */
export type Fallback = { id: string; fromWp: string; toWp: string; name: string; lat: number; lon: number; offNm: number; alongNm: number; depthM: number | null; approachM: number | null; kept: boolean };

export const fallbackRows = (db: SupabaseClient, planId: string) =>
  db.from("fallback_harbours").select("id, from_wp, to_wp, name, lat, lon, off_nm, along_nm, depth_m, approach_m, status").eq("plan_id", planId).order("along_nm").then((r) => r);

export async function loadFallbacks(db: SupabaseClient, planId: string, rows0?: ReturnType<typeof fallbackRows>): Promise<Fallback[]> {
  const { data } = await (rows0 ?? fallbackRows(db, planId));
  return (data ?? []).map((r) => ({ id: r.id, fromWp: r.from_wp, toWp: r.to_wp, name: r.name, lat: r.lat, lon: r.lon, offNm: r.off_nm, alongNm: r.along_nm, depthM: r.depth_m, approachM: r.approach_m, kept: r.status === "kept" }));
}
