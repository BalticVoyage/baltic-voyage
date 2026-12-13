import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages, type Messages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadWeather } from "@/lib/weatherData";
import { compass } from "@/lib/weather";
import { WeatherTabs, clock, dayLabel } from "../ui";

type Place = { kind: string; group: "indoor" | "outdoor" | "shop" | "harbour"; name: string; m: number; lat: number; lon: number };
const KIND: Record<string, keyof Messages> = {
  playground: "kPlayground", indoor_play: "kIndoor_play", laundry: "kLaundry", grocery: "kGrocery", pharmacy: "kPharmacy", library: "kLibrary",
  museum: "kMuseum", aquarium: "kAquarium", swimming: "kSwimming", beach: "kBeach", park: "kPark", zoo: "kZoo",
};
const ICON: Record<string, string> = { playground: "🛝", indoor_play: "🧸", laundry: "🧺", grocery: "🛒", pharmacy: "💊", library: "📚", museum: "🏛️", aquarium: "🐠", swimming: "🏊", beach: "🏖️", park: "🌳", zoo: "🦒" };

export default async function HarbourPage({ searchParams }: { searchParams: Promise<{ stage?: string; date?: string }> }) {
  const sp = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  let ctx: Awaited<ReturnType<typeof loadWeather>> = null;
  try {
    ctx = await loadWeather(supabase, { userId: auth.user?.id });
  } catch (e) {
    console.error("harbour page failed", e);
  }
  const idx = (Number.parseInt(sp.stage ?? "", 10) || 1) - 1;
  const stage = ctx?.stages[idx];
  const date = sp.date ?? ctx?.dates[0] ?? "";
  const w = ctx?.windows.get(idx);
  const harbour = stage?.from;
  const { data: hp } = harbour ? await supabase.from("harbour_places").select("places").eq("harbour", harbour.name).maybeSingle() : { data: null };
  const places = ((hp?.places ?? []) as Place[]).filter((p) => KIND[p.kind]);

  // Weather in port that day: strongest daytime wind near the harbour and rain from the destination's day forecast.
  const dw = w?.days.find((d) => d.day.date === date);
  const dayStart = Date.parse(`${date}T00:00:00Z`) / 1000 - (w?.fromOffset ?? 0);
  let maxWind = 0, maxGust = 0, dir = 0;
  if (w) {
    for (let h = 8; h <= 20; h++) {
      const k = w.hourly.times.indexOf(dayStart + h * 3600);
      if (k >= 0 && (w.hourly.wind[k] ?? 0) > maxWind) {
        maxWind = w.hourly.wind[k] ?? 0;
        maxGust = w.hourly.gust[k] ?? 0;
        dir = w.hourly.dir[k] ?? 0;
      }
    }
  }
  const rain = dw?.day.rainMm ?? 0;
  const rainy = rain >= 2;
  const order = rainy ? ["harbour", "indoor", "shop", "outdoor"] : ["outdoor", "harbour", "shop", "indoor"];
  const sorted = [...places].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.m - b.m);
  const nextDate = ctx?.dates[ctx.dates.indexOf(date) + 1];
  const tomorrow = nextDate ? w?.days.find((d) => d.day.date === nextDate)?.best : undefined;
  const dist = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="weather" />
      <div className="mx-auto w-full max-w-3xl space-y-3 p-3 pb-16">
        <WeatherTabs t={t} active="day" day={`/weather/harbour?stage=${idx + 1}&date=${date}`} />
        {!harbour ? (
          <p className="rounded-xl bg-red-50 p-4 text-red-800">{t.weatherError}</p>
        ) : (
          <>
            <div className="space-y-1 rounded-xl bg-sky-900 p-4 text-white">
              <p className="text-sm text-sky-100">{dayLabel(date, locale, { weekday: "long", day: "numeric", month: "long" })}</p>
              <h1 className="text-2xl font-semibold">{t.harbourDayIn.replace("{h}", harbour.name)}</h1>
              {w && (
                <p className="text-sm text-sky-100">
                  {compass(dir, locale)} {maxWind.toFixed(0)} kn, {t.gustWord} {maxGust.toFixed(0)} kn
                  {rain >= 1 && ` · 🌧️ ${rain.toFixed(0)} mm`}
                  {dw?.day.tempMax != null && ` · 🌡️ ${dw.day.tempMin?.toFixed(0)}–${dw.day.tempMax.toFixed(0)} °C`}
                </p>
              )}
            </div>
            <p className="px-1 text-sm text-slate-700">{rainy ? t.harbourRainy : t.harbourDry}</p>
            {harbour.notes && (
              <section className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                <h2 className="font-semibold">{t.crewNotes}</h2>
                <p className="whitespace-pre-line">{harbour.notes}</p>
              </section>
            )}
            {sorted.length ? (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white shadow-sm">
                {sorted.map((p) => (
                  <li key={`${p.kind}-${p.name}`}>
                    <a href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`} className="flex min-h-14 items-center gap-3 px-3 py-2" target="_blank" rel="noreferrer">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-lg" aria-hidden="true">
                        {ICON[p.kind]}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-slate-900">{p.name}</span>
                        <span className="text-sm text-slate-500">
                          {t[KIND[p.kind]] as string} · {dist(p.m)}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl bg-white p-3 text-sm text-slate-600 shadow-sm">{t.noPlaces}</p>
            )}
            {nextDate && stage && (
              <Link href={`/weather/day?stage=${idx + 1}&date=${nextDate}`} className="block rounded-xl bg-slate-100 p-3 text-sm text-slate-800">
                <b>{t.tomorrow}</b> ({stage.from.name} → {stage.to.name}):{" "}
                {tomorrow && tomorrow.verdict !== "nogo" && tomorrow.verdict !== "unknown"
                  ? t.tomorrowLeave.replace("{time}", clock(tomorrow.departure, w!.fromOffset)).replace("{wind}", `${compass(tomorrow.avgDir, locale)} ${tomorrow.avgWind.toFixed(0)} (${tomorrow.maxGust.toFixed(0)}) kn`)
                  : t.tomorrowStay}{" "}
                ›
              </Link>
            )}
            <p className="text-xs text-slate-500">{t.placesNote}</p>
          </>
        )}
      </div>
    </main>
  );
}
