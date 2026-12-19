import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPlans, loadSettings, trackFor } from "./planData";
import { loadFallbacks } from "./fallbacks";
import { fetchHarbourDays, fetchStageForecast } from "./openMeteo";
import { forecastPoints, type NearHarbour, type NearbyData } from "./nearby";
import { haversineNm } from "./track";
import { legFactor, progressAlongRoute } from "./plan";
import type { Limits } from "./weather";
import { nowS } from "./today";

const LIMIT_KEYS = [
  "maxWindKn", "maxGustKn", "maxWaveM", "maxUpwindWindKn", "maxHoursPerDay", "hardMaxHoursPerDay", "arriveBeforeSunsetH",
  "nightSailing", "preferredDeparture", "motorBelowKn", "motorSpeedKn", "canalSpeedKn", "polarFactor", "routeFactor",
] as const satisfies readonly (keyof Limits)[];

/**
 * Everything "Where can we go?" needs, as one copy the phone can keep: all harbours of the route and the
 * backup harbours, the forecast around `at` (default: the boat's last position), sunset, our limits.
 */
export async function buildNearby(db: SupabaseClient, at?: { lat: number; lon: number }): Promise<NearbyData | null> {
  const [plans, settings, track] = await Promise.all([loadPlans(db), loadSettings(db), trackFor(db)]);
  const active = plans.find((p) => p.isActive);
  if (!active || !settings) return null;

  const wps = [...active.waypoints].sort((a, b) => a.seq - b.seq);
  const fixes = ((track.data ?? []) as { recorded_at: string; lat: number; lon: number }[]).map((p) => ({ t: Date.parse(p.recorded_at) / 1000, lat: p.lat, lon: p.lon }));
  const last = fixes.at(-1) ?? null;
  // Before we have a track, plan from the first harbour.
  const centre = at ?? last ?? { lat: wps[0].lat, lon: wps[0].lon };

  // How far along the route we are, so route harbours behind us are not "on our route".
  const progress = last ? progressAlongRoute(wps, fixes.slice(-40), settings).nm : 0;
  let cum = 0;
  const along = new Map<string, number>();
  wps.forEach((w, i) => {
    if (i > 0) cum += haversineNm(wps[i - 1].lat, wps[i - 1].lon, w.lat, w.lon) * legFactor(w, settings.routeFactor);
    along.set(w.id, cum);
  });
  const routeHarbours = wps.filter((w) => w.kind === "harbour");
  const next = routeHarbours.find((w) => (along.get(w.id) ?? 0) > progress + 0.5) ?? null;

  const fallbacks = await loadFallbacks(db, active.id);
  const harbours: NearHarbour[] = [
    ...routeHarbours.map((w) => ({ id: w.id, name: w.name, lat: w.lat, lon: w.lon, kind: "route" as const, ahead: (along.get(w.id) ?? 0) > progress + 0.5, depthM: null })),
    ...fallbacks.map((f) => ({ id: f.id, name: f.name, lat: f.lat, lon: f.lon, kind: "backup" as const, ahead: false, depthM: f.depthM })),
  ];
  const [forecast, days] = await Promise.all([
    fetchStageForecast(forecastPoints(centre)).catch((e) => {
      console.error("nearby forecast failed", e);
      return null;
    }),
    fetchHarbourDays([centre]).then((d) => d[0]?.days ?? []).catch(() => []),
  ]);
  return {
    harbours,
    // Only what the phone needs: wind, gusts, direction, waves.
    forecast: forecast && {
      times: forecast.times,
      fetchedAt: forecast.fetchedAt,
      points: forecast.points.map((p) => ({ lat: p.lat, lon: p.lon, windKn: p.windKn, gustKn: p.gustKn, dirDeg: p.dirDeg, waveM: p.waveM, spreadKn: p.spreadKn })),
    },
    days,
    limits: Object.fromEntries(LIMIT_KEYS.map((k) => [k, settings[k]])) as unknown as Limits,
    boat: last,
    next: next && { name: next.name, lat: next.lat, lon: next.lon },
    builtAt: nowS(),
  };
}
