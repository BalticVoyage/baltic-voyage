import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Stage } from "./plan";

export type SavedStage = { day: string; departure: string | null; arrival: string | null; verdict: string | null; windKn: number | null; gustKn: number | null; option: string | null; fromWp: string; toWp: string; savedAt: string | null };

/** The saved day-by-day plan, by stage index of the current route plan. */
export const stagePlanRows = (db: SupabaseClient, planId: string) =>
  db.from("stage_plans").select("from_wp, to_wp, day, departure, arrival, verdict, wind_kn, gust_kn, option, saved_at").eq("plan_id", planId).then((r) => r);

export async function loadStagePlan(db: SupabaseClient, planId: string, stages: Stage[], rows0?: ReturnType<typeof stagePlanRows>): Promise<Map<number, SavedStage>> {
  const { data } = await (rows0 ?? stagePlanRows(db, planId));
  const out = new Map<number, SavedStage>();
  for (const r of data ?? []) {
    const st = stages.find((s) => s.from.id === r.from_wp && s.to.id === r.to_wp);
    if (st) out.set(st.index, { day: r.day, departure: r.departure, arrival: r.arrival, verdict: r.verdict, windKn: r.wind_kn, gustKn: r.gust_kn, option: r.option, fromWp: r.from_wp, toWp: r.to_wp, savedAt: r.saved_at });
  }
  return out;
}
