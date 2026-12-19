import "server-only";
// Everything the weather pages need: plan, stages ahead of the boat, their forecast windows, the saved plan.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildStages, type Stage } from "./plan";
import { unstable_cache } from "next/cache";
import { loadBoatPosition, loadPlans, loadSettings, trackFor, type FullSettings, type Plan } from "./planData";
import { windowsFor, type StageWindows } from "./windows";
import { loadHops, loadStagePlan, stagePlanRows, type SavedHop, type SavedStage } from "./stagePlans";
import { fallbackRows, loadFallbacks, type Fallback } from "./fallbacks";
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
  /** Saved days that end at a fallback harbour (the first part of a stage). */
  hops: SavedHop[];
  /** Fallback harbours of the active route, kept and proposed. */
  fallbacks: Fallback[];
  fetchedAt: number | null;
  /** The forecast shown is older than 4 h. */
  stale: boolean;
  isCrew: boolean;
};

export async function loadWeather(db: SupabaseClient, opts: { userId?: string } = {}): Promise<WeatherContext | null> {
  // Everything that does not depend on the route starts at once; the route itself comes from the cache.
  const track = trackFor(db);
  const [settings, plans, me] = await Promise.all([
    loadSettings(db),
    loadPlans(db),
    opts.userId ? db.from("profiles").select("role").eq("id", opts.userId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const plan = plans.find((p) => p.isActive) ?? plans[0];
  if (!settings || !plan) return null;
  const savedRows = stagePlanRows(db, plan.id);
  const fbRows = fallbackRows(db, plan.id);
  const stages = buildStages(plan.waypoints, settings);
  const pos = await loadBoatPosition(db, stages, plan.waypoints, settings, track);
  const ahead = pos.reach.stages.filter((i) => i >= pos.next).map((i) => stages[i]);
  const fallbacks = await loadFallbacks(db, plan.id, fbRows);
  const [res, saved, hops] = await Promise.all([cachedWindows(ahead, plan, settings, fallbacks), loadStagePlan(db, plan.id, stages, savedRows), loadHops(db, plan.id, stages, savedRows)]);
  const windows = new Map<number, StageWindows>();
  const failed: Stage[] = [];
  for (const w of res) {
    if ("failed" in w) failed.push(w.stage);
    else windows.set(w.stage.index, w);
  }
  const first = ahead.map((s) => windows.get(s.index)).find(Boolean);
  // The planner needs tomorrow plus 3 days to decide and 2 more as an outlook.
  const horizon = Math.min(7, Math.max(6, settings.weatherReachDays));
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
    hops,
    fallbacks,
    fetchedAt: times.length ? Math.min(...times) : null,
    stale: times.length > 0 && Date.now() / 1000 - Math.min(...times) > 4 * 3600,
    isCrew: (me.data as { role?: string } | null)?.role === "crew",
  };
}

export const asStageWx = (w: Map<number, StageWindows>) => w as unknown as Map<number, StageWx>;

/**
 * Forecast windows of the stages ahead, shared by all pages and people for 10 minutes: reading the
 * saved forecasts and simulating every departure is the slow part of the weather pages.
 * A stage that failed is never cached; the next visit tries again.
 */
async function cachedWindows(ahead: Stage[], plan: Plan, settings: FullSettings, fallbacks: Fallback[]) {
  const stops = fallbacks.map((f) => ({ id: f.id, name: f.name, lat: f.lat, lon: f.lon, alongNm: f.alongNm, kept: f.kept, fromWp: f.fromWp }));
  const key = ["windows-v2", plan.id, ahead.map((s) => s.index).join(","), JSON.stringify(settings), stops.map((x) => `${x.id}${x.kept ? "k" : ""}`).join(",")];
  try {
    return await unstable_cache(
      async () => {
        const res = await windowsFor(ahead, plan.waypoints, settings, stops);
        if (res.some((w) => "failed" in w)) throw new Error("not caching a failed forecast");
        return res;
      },
      key,
      { revalidate: 600, tags: ["forecast"] },
    )();
  } catch {
    return windowsFor(ahead, plan.waypoints, settings, stops);
  }
}
