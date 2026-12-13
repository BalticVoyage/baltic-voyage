import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadBoatPosition, loadPlans, loadSettings } from "@/lib/planData";
import { buildStages } from "@/lib/plan";
import { windowsFor } from "@/lib/windows";
import { getState, setState } from "@/lib/cronState";
import { sendForecastAlerts } from "@/lib/alerts";

export const maxDuration = 60;

const MIN_GAP_S = 50 * 60; // public URL: refuse to run more than about once an hour

/** Hourly job (see netlify/functions/weather-cron.mjs): keep the forecasts around the boat fresh, then send alerts. */
export async function POST() {
  const db = createAdminClient();
  const now = Date.now() / 1000;
  const last = await getState<{ at: number }>(db, "cron");
  if (last && now - last.at < MIN_GAP_S) return NextResponse.json({ skipped: "ran recently" }, { status: 429 });
  await setState(db, "cron", { at: now });

  const [settings, plans] = await Promise.all([loadSettings(db), loadPlans(db)]);
  const plan = plans.find((p) => p.isActive) ?? plans[0];
  if (!settings || !plan) return NextResponse.json({ ok: false, why: "no plan" });
  const stages = buildStages(plan.waypoints, settings);
  const pos = await loadBoatPosition(db, stages, plan.waypoints, settings);
  const inReach = pos.reach.stages.map((i) => stages[i]);
  // Refreshes every saved forecast older than 3 h (so every third run asks Open-Meteo).
  const windows = await windowsFor(inReach, plan.waypoints, settings);
  const failed = windows.filter((w) => "failed" in w).length;
  const alerts = await sendForecastAlerts(db, plan, stages, windows, settings).catch((e) => {
    console.error("alerts failed", e);
    return { error: String(e) };
  });
  await db.from("forecast_cache").delete().lt("fetched_at", new Date((now - 2 * 86400) * 1000).toISOString());
  await setState(db, "cron", { at: now, stages: inReach.length, failed, alerts });
  return NextResponse.json({ ok: true, stages: inReach.length, failed, alerts });
}

