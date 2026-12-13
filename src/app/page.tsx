import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { VoyageMap, type TrackPoint } from "@/components/VoyageMap";
import { toMapRoute } from "@/lib/mapRoute";
import { warningSpots } from "@/lib/legNotes";
import { loadPlans } from "@/lib/planData";

export default async function Home() {
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("track_points", { p_bucket_minutes: 2 });
  const track: TrackPoint[] = (data ?? []).map((p: { recorded_at: string; lat: number; lon: number; speed_kn: number | null }) => ({
    t: p.recorded_at,
    lat: p.lat,
    lon: p.lon,
    kn: p.speed_kn,
  }));
  const active = (await loadPlans(supabase)).find((p) => p.isActive);
  const routes = active ? [toMapRoute(active, true, warningSpots(active.waypoints, t))] : [];
  const last = track.at(-1);

  return (
    <main className="relative flex h-dvh flex-col">
      <Header t={t} locale={locale} active="map" />
      <div className="relative flex-1">
        <VoyageMap track={track} routes={routes} fit={track.length > 1 ? "track" : "routes"} />
        <div className="absolute bottom-4 left-4 right-4 max-w-sm rounded-xl bg-white/95 p-3 text-sm shadow">
          {error && <p className="text-red-700">{error.message}</p>}
          {last ? (
            <>
              <p className="font-medium">{t.lastPosition}</p>
              <p className="text-slate-600">
                {formatLatLon(last.lat, last.lon)} · {t.speed} {last.kn ?? "–"} kn
              </p>
              <p className="text-xs text-slate-500">
                {t.updated} {new Date(last.t).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Copenhagen" })}
              </p>
            </>
          ) : (
            <p className="text-slate-600">{t.noTrackYet}</p>
          )}
        </div>
      </div>
    </main>
  );
}

function formatLatLon(lat: number, lon: number) {
  const f = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    return `${d}°${((a - d) * 60).toFixed(2)}′${v >= 0 ? pos : neg}`;
  };
  return `${f(lat, "N", "S")} ${f(lon, "E", "W")}`;
}
