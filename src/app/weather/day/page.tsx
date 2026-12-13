import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadWeather } from "@/lib/weatherData";
import { confidenceOf } from "@/lib/planner";
import { windCss } from "@/lib/windColour";
import { AsOf, ConfDots, VERDICT, WeatherTabs, clock, dayLabel, reasonText, span, windText } from "../ui";
import { moveStage } from "../actions";

const SCALE_KN = 32;
const CHART_PX = 116;

export default async function DayPage({ searchParams }: { searchParams: Promise<{ stage?: string; date?: string }> }) {
  const sp = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  let ctx: Awaited<ReturnType<typeof loadWeather>> = null;
  try {
    ctx = await loadWeather(supabase, { userId: auth.user?.id });
  } catch (e) {
    console.error("day page failed", e);
  }
  const idx = (Number.parseInt(sp.stage ?? "", 10) || 1) - 1;
  const date = sp.date ?? ctx?.dates[0] ?? "";
  const stage = ctx?.stages[idx];
  const w = ctx?.windows.get(idx);
  const dw = w?.days.find((d) => d.day.date === date);
  const self = `/weather/day?stage=${idx + 1}&date=${date}`;

  if (!ctx || !stage || !w || !dw) {
    return (
      <main className="flex min-h-dvh flex-col">
        <Header t={t} locale={locale} active="weather" />
        <div className="mx-auto w-full max-w-3xl space-y-3 p-3">
          <WeatherTabs t={t} active="day" day={self} />
          <p className="rounded-xl bg-amber-50 p-4 text-amber-900">{stage && ctx && !ctx.ahead.some((s) => s.index === idx) ? t.mapOutOfReach : t.weatherError}</p>
        </div>
      </main>
    );
  }

  const saved = ctx.saved.get(idx);
  const inPlan = saved?.day === date;
  const savedDep = inPlan && saved?.departure ? Date.parse(saved.departure) / 1000 : null;
  // Planned day: our departure as forecast now; otherwise the best departure of the day.
  const b = (savedDep != null ? dw.runs.find((r) => r.departure === savedDep) : undefined) ?? dw.best;
  const v = VERDICT[b?.verdict ?? "unknown"];
  const conf = confidenceOf(b?.maxSpread);
  const dayStart = Date.parse(`${date}T00:00:00Z`) / 1000 - w.fromOffset;
  const hours = Array.from({ length: 24 }, (_, h) => {
    const k = w.hourly.times.indexOf(dayStart + h * 3600);
    const kn = k >= 0 ? w.hourly.wind[k] : null;
    const lo = k >= 0 ? w.hourly.low[k] : null;
    const hi = k >= 0 ? w.hourly.high[k] : null;
    const t0 = dayStart + h * 3600;
    return { kn, lo, hi, sailing: !!b && b.verdict !== "nogo" && t0 + 3600 > b.departure && t0 < b.arrival, night: t0 < dw.day.sunrise - 1800 || t0 > dw.day.sunset };
  });
  const midT = b && b.verdict !== "nogo" ? (b.departure + b.arrival) / 2 : dayStart + 12 * 3600;
  const mk = w.hourly.times.reduce((best, x, i) => (Math.abs(x - midT) < Math.abs(w.hourly.times[best] - midT) ? i : best), 0);
  const models = Object.entries(w.hourly.byModel).map(([name, s]) => ({ name, kn: s[mk] }));
  const vals = models.map((m) => m.kn).filter((x): x is number => x != null);
  const spread = vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : null;
  const day = dw.day;
  const px = (kn: number | null) => Math.max(2, Math.round(((kn ?? 0) / SCALE_KN) * CHART_PX));

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="weather" />
      <div className="mx-auto w-full max-w-3xl space-y-3 p-3 pb-16">
        <WeatherTabs t={t} active="day" day={self} />
        <div className="space-y-2 rounded-xl bg-sky-900 p-4 text-white">
          <p className="text-sm text-sky-100">{dayLabel(date, locale, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="text-2xl leading-tight font-semibold">
            {stage.from.name} → {stage.to.name}
          </h1>
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="rounded-full px-2.5 py-0.5 font-semibold" style={{ background: v.solid }}>
              {t[v.key]}
            </span>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-slate-900">
              <ConfDots c={conf} t={t} label />
            </span>
            {inPlan && <span className="rounded-full border border-sky-200 px-2.5 py-0.5">{t.inOurPlan}</span>}
          </div>
        </div>

        <section className="space-y-1 rounded-xl bg-white p-4 shadow-sm">
          <p className="text-3xl font-bold text-slate-900">{b && b.verdict !== "unknown" && b.verdict !== "nogo" ? span(b, w.fromOffset, w.toOffset) : t.verdictNogo}</p>
          {b && b.verdict !== "unknown" && <p className="text-slate-800">{windText(b, t, locale)} · {b.hours.toFixed(1)} {t.hours}</p>}
          {b && [...b.nogo, ...b.caution].length > 0 && (
            <p className="flex flex-wrap gap-1 pt-1 text-xs">
              {b.nogo.map((r, i) => (
                <span key={`n${i}`} className="rounded bg-red-100 px-1.5 py-0.5 text-red-900">
                  {reasonText(r, t)}
                </span>
              ))}
              {b.caution.map((r, i) => (
                <span key={`c${i}`} className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">
                  {reasonText(r, t)}
                </span>
              ))}
            </p>
          )}
          <p className="pt-1 text-sm text-slate-600">
            🌅 {t.sunset} {clock(day.sunset, w.toOffset)}
            {day.tempMin != null && day.tempMax != null && ` · 🌡️ ${day.tempMin.toFixed(0)}–${day.tempMax.toFixed(0)} °C`}
            {day.uvMax != null && day.uvMax >= 6 && ` · ☀️ UV ${day.uvMax.toFixed(0)}: ${t.uvHigh}`}
            {day.rainMm != null && day.rainMm >= 1 && ` · 🌧️ ${day.rainMm.toFixed(0)} mm`}
          </p>
        </section>

        <section className="rounded-xl bg-white p-3 shadow-sm">
          <div className="relative flex h-[120px] items-end gap-px rounded-md bg-slate-100 px-0.5" role="img" aria-label={t.chartNote}>
            {hours.map((h, i) => (
              <div key={i} className="relative h-full flex-1" style={{ background: h.sailing ? "#d7e9f0" : undefined }}>
                <div className="absolute inset-x-0 bottom-0" style={{ height: px(h.kn), background: windCss(h.kn), opacity: h.night ? 0.45 : 1 }} />
                {h.lo != null && h.hi != null && (
                  <div className="absolute left-1/2 w-0.5 -translate-x-1/2 bg-slate-900" style={{ bottom: px(h.lo), height: Math.max(2, px(h.hi) - px(h.lo)) }} />
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-between px-0.5 pt-0.5 text-xs text-slate-500">
            {["00", "06", "12", "18", "24"].map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
          <p className="pt-1 text-xs text-slate-500">{t.chartNote}</p>
        </section>

        <section className="space-y-1.5 rounded-xl bg-white p-3 shadow-sm">
          <h2 className="font-semibold text-slate-900">{t.modelsAt.replace("{time}", clock(w.hourly.times[mk], w.fromOffset))}</h2>
          {models.map((m) => (
            <div key={m.name} className="flex items-center gap-2 text-sm">
              <span className="w-28 shrink-0">{m.name}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                <span className="block h-full" style={{ width: `${Math.min(100, ((m.kn ?? 0) / 30) * 100)}%`, background: windCss(m.kn) }} />
              </span>
              <span className="w-14 text-right font-semibold">{m.kn != null ? `${m.kn.toFixed(0)} kn` : "–"}</span>
            </div>
          ))}
          <p className="text-sm text-slate-700">
            <ConfDots c={confidenceOf(spread)} t={t} label />
            {spread != null && ` · ${t.spreadNote.replace("{v}", spread.toFixed(0))}`}
          </p>
        </section>

        <div className="flex flex-wrap gap-2">
          {ctx.isCrew && !inPlan && b && b.verdict !== "nogo" && b.verdict !== "unknown" && (
            <form action={moveStage} className="flex-1">
              <input type="hidden" name="stage" value={idx} />
              <input type="hidden" name="date" value={date} />
              <button className="min-h-12 w-full rounded-xl bg-sky-900 px-4 font-semibold text-white">{t.sailThisDay.replace("{d}", dayLabel(date, locale, { weekday: "long" }))}</button>
            </form>
          )}
          {b && b.verdict !== "nogo" && b.verdict !== "unknown" && (
            <Link href={`/weather/map?stage=${idx + 1}&dep=${b.departure}`} className="flex min-h-12 items-center rounded-xl border border-sky-900 px-4 font-semibold text-sky-900">
              🗺️ {t.windMap}
            </Link>
          )}
          {(!b || b.verdict === "nogo") && (
            <Link href={`/weather/harbour?stage=${idx + 1}&date=${date}`} className="flex min-h-12 items-center rounded-xl border border-sky-900 px-4 font-semibold text-sky-900">
              ⚓ {t.harbourDayIn.replace("{h}", stage.from.name)}
            </Link>
          )}
        </div>

        <section className="rounded-xl bg-white p-3 shadow-sm">
          <h2 className="pb-1 font-semibold text-slate-900">{t.allDepartures}</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {dw.runs.map((r) => (
              <li key={r.departure} className={`flex flex-wrap items-center gap-x-2 py-2 ${r.departure === savedDep ? "-mx-3 bg-sky-50 px-3" : ""}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: VERDICT[r.verdict].solid }} />
                <span className="w-28 font-semibold">{r.verdict === "unknown" ? clock(r.departure, w.fromOffset) : span(r, w.fromOffset, w.toOffset)}</span>
                {r.verdict !== "unknown" && <span className="min-w-0 flex-1 text-slate-600">{windText(r, t, locale)}</span>}
                {r.verdict !== "unknown" && (
                  <Link href={`/weather/map?stage=${idx + 1}&dep=${r.departure}`} className="text-sky-800 underline" aria-label={t.windMap}>
                    🗺️
                  </Link>
                )}
                {r.departure === savedDep ? (
                  <span className="w-full pl-4 text-xs font-semibold text-sky-900">✓ {t.inOurPlan}</span>
                ) : (
                  ctx.isCrew &&
                  r.verdict !== "unknown" && (
                    <form action={moveStage} className="w-full pl-4">
                      <input type="hidden" name="stage" value={idx} />
                      <input type="hidden" name="date" value={date} />
                      <input type="hidden" name="dep" value={r.departure} />
                      <button className="min-h-9 text-xs font-semibold text-sky-800 underline">{t.takeDeparture.replace("{t}", clock(r.departure, w.fromOffset))}</button>
                    </form>
                  )
                )}
              </li>
            ))}
          </ul>
        </section>
        <AsOf at={w.fetchedAt} stale={ctx.stale} t={t} locale={locale} />
      </div>
    </main>
  );
}
