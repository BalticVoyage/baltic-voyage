import "server-only";
// Everything the weather pages need: plan, stages ahead of the boat, their forecast windows, the saved plan.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildStages, type Stage } from "./plan";
import { loadBoatPosition, loadPlans, loadSettings, type FullSettings, type Plan } from "./planData";
import { windowsFor, type StageWindows } from "./windows";
import { loadStagePlan, type SavedStage } from "./stagePlans";
import type { StageWx } from "./planner";

export type WeatherContext = {
  settings: FullSettings;
  plan: Plan;
  stages: Stage[];
  /** Stages within weather reach, from the next one on, in route order. */
  ahead: Stage[];
  next: number;
  windows: Map<number, StageWindows>;
  failed: Stage[];
  /** Local dates (at the boat) that the plan and the matrix cover. */
  dates: string[];
  saved: Map<number, SavedStage>;
  fetchedAt: number | null;
  /** The forecast shown is older than 4 h. */
  stale: boolean;
  isCrew: boolean;
};

export async function loadWeather(db: SupabaseClient, opts: { userId?: string } = {}): Promise<WeatherContext | null> {
  const [settings, plans, me] = await Promise.all([
    loadSettings(db),
    loadPlans(db),
    opts.userId ? db.from("profiles").select("role").eq("id", opts.userId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const plan = plans.find((p) => p.isActive) ?? plans[0];
  if (!settings || !plan) return null;
  const stages = buildStages(plan.waypoints, settings);
  const pos = await loadBoatPosition(db, stages, plan.waypoints, settings);
  const ahead = pos.reach.stages.filter((i) => i >= pos.next).map((i) => stages[i]);
  const [res, saved] = await Promise.all([windowsFor(ahead, plan.waypoints, settings), loadStagePlan(db, plan.id, stages)]);
  const windows = new Map<number, StageWindows>();
  const failed: Stage[] = [];
  for (const w of res) {
    if ("failed" in w) failed.push(w.stage);
    else windows.set(w.stage.index, w);
  }
  const first = ahead.map((s) => windows.get(s.index)).find(Boolean);
  const horizon = Math.min(7, Math.max(1, settings.weatherReachDays));
  const dates = (first?.days ?? []).filter((d) => d.runs.length > 0).map((d) => d.day.date).slice(0, horizon);
  const times = [...windows.values()].map((w) => w.fetchedAt).filter((x): x is number => x != null);
  return {
    settings,
    plan,
    stages,
    ahead,
    next: pos.next,
    windows,
    failed,
    dates,
    saved,
    fetchedAt: times.length ? Math.min(...times) : null,
    stale: times.length > 0 && Date.now() / 1000 - Math.min(...times) > 4 * 3600,
    isCrew: (me.data as { role?: string } | null)?.role === "crew",
  };
}

export const asStageWx = (w: Map<number, StageWindows>) => w as unknown as Map<number, StageWx>;
