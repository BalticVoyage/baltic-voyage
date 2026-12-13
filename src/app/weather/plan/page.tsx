import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages, type Locale, type Messages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadWeather } from "@/lib/weatherData";
import { dayConfidence, planDays, summarisePlan, PLAN_OPTIONS, type PlanDay, type PlanOption } from "@/lib/planner";
import { windCss } from "@/lib/windColour";
import { compass } from "@/lib/weather";
import { AsOf, ConfDots, WeatherTabs, dayLabel, reasonText, span, windText } from "../ui";
import { savePlan } from "../actions";

const OPT_LABEL: Record<PlanOption, ["optSteady" | "optMiles" | "optEasy", "optSteadySub" | "optMilesSub" | "optEasySub"]> = {
  steady: ["optSteady", "optSteadySub"],
  miles: ["optMiles", "optMilesSub"],
  easy: ["optEasy", "optEasySub"],
};
const STAY_KEY = { weather: "stayWeather", rest: "stayRest", planned: "stayPlanned", night: "stayNight", end: "stayEnd", unknown: "stayUnknown" } as const;

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ opt?: string }> }) {
  const { opt: optParam } = await searchParams;
  const opt: PlanOption = PLAN_OPTIONS.includes(optParam as PlanOption) ? (optParam as PlanOption) : "steady";
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  let ctx: Awaited<ReturnType<typeof loadWeather>> = null;
  try {
    ctx = await loadWeather(supabase, { userId: auth.user?.id });
  } catch (e) {
    console.error("plan page failed", e);
  }
  const days = ctx ? planDays(ctx.ahead, ctx.windows, ctx.dates, opt, ctx.settings) : [];
  const sum = summarisePlan(days);

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="weather" />
      <div className="mx-auto w-full max-w-3xl space-y-3 p-3 pb-16">
        <WeatherTabs t={t} active="plan" />
        <div className="rounded-xl bg-sky-900 p-4 text-white">
          <h1 className="text-2xl font-semibold">{t.planTitle}</h1>
          <p className="mt-1 text-sm text-sky-100">{t.planIntro.replace("{n}", String(ctx?.dates.length ?? 0))}</p>
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {PLAN_OPTIONS.map((o) => (
              <Link
                key={o}
                href={`/weather/plan?opt=${o}`}
                aria-current={o === opt ? "true" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center rounded-lg border border-sky-400/60 px-1 py-1.5 text-center text-sm leading-tight font-semibold ${o === opt ? "bg-white text-sky-950" : "text-white"}`}
              >
                {t[OPT_LABEL[o][0]]}
                <span className="text-xs font-normal">{t[OPT_LABEL[o][1]]}</span>
              </Link>
            ))}
          </div>
        </div>

        {!ctx || ctx.dates.length === 0 ? (
          <p className="rounded-xl bg-red-50 p-4 text-red-800">{t.weatherError}</p>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-2 rounded-xl bg-white p-3 text-center shadow-sm">
              {[
                [sum.sailingDays, t.sailingDays],
                [sum.harbourDays, t.harbourDaysWord],
                [Math.round(sum.nm), "nm"],
                [Math.round(sum.maxWind), t.maxKn],
              ].map(([v, l]) => (
                <div key={String(l)}>
                  <div className="text-2xl font-bold text-slate-900">{v}</div>
                  <div className="text-xs text-slate-500">{l}</div>
                </div>
              ))}
            </div>
            <ol className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white shadow-sm">
              {days.map((d) => (
                <DayItem key={d.date} d={d} t={t} locale={locale} ctx={ctx!} />
              ))}
            </ol>
            {ctx.isCrew ? (
              <form action={savePlan}>
                <input type="hidden" name="opt" value={opt} />
                <button className="min-h-12 w-full rounded-xl bg-sky-900 font-semibold text-white">{t.savePlan}</button>
              </form>
            ) : (
              <p className="text-sm text-slate-600">{t.crewOnlySave}</p>
            )}
            <AsOf at={ctx.fetchedAt} stale={ctx.stale} t={t} locale={locale} />
          </>
        )}
        <p className="text-xs text-slate-500">{t.modelNote}</p>
      </div>
    </main>
  );
}

function DayItem({ d, t, locale, ctx }: { d: PlanDay; t: Messages; locale: Locale; ctx: NonNullable<Awaited<ReturnType<typeof loadWeather>>> }) {
  const conf = dayConfidence(d);
  const [dow, dom] = [dayLabel(d.date, locale, { weekday: "short" }), dayLabel(d.date, locale, { day: "numeric" })];
  const first = d.legs[0];
  const w = first ? ctx.windows.get(first.stage.index) : d.stay?.stage ? ctx.windows.get(d.stay.stage.index) : undefined;
  // Wind strip 06–21 local for the stage sailed (or waited for) that day.
  const strip: { c: string; on: boolean }[] = [];
  if (w) {
    const dayStart = Date.parse(`${d.date}T00:00:00Z`) / 1000 - w.fromOffset;
    for (let h = 6; h < 22; h++) {
      const k = w.hourly.times.indexOf(dayStart + h * 3600);
      const on = d.legs.some((l) => dayStart + (h + 1) * 3600 > l.run.departure && dayStart + h * 3600 < l.run.arrival);
      strip.push({ c: windCss(k >= 0 ? w.hourly.wind[k] : null), on });
    }
  }
  const href = first ? `/weather/day?stage=${first.stage.index + 1}&date=${d.date}` : d.stay?.stage ? `/weather/harbour?stage=${d.stay.stage.index + 1}&date=${d.date}` : null;
  const body = (
    <div className="flex gap-3 px-3 py-3">
      <div className="w-11 shrink-0 text-center">
        <div className="text-xs text-slate-500">{dow}</div>
        <div className="text-xl leading-none font-bold text-slate-900">{dom}</div>
        <div className="mx-auto mt-1.5 h-3 w-3 rounded-full" style={{ background: first ? "#1f8a4c" : "#c2412d" }} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        {first ? (
          <>
            <p className="font-semibold text-slate-900">{[first.stage.from.name, ...d.legs.map((l) => l.stage.to.name)].join(" → ")}</p>
            {d.legs.map((l) => (
              <p key={l.stage.index} className="text-sm text-slate-700">
                {span(l.run, w?.fromOffset ?? 0, ctx.windows.get(l.stage.index)?.toOffset ?? 0)} · {windText(l.run, t, locale)}
              </p>
            ))}
          </>
        ) : (
          <>
            <p className="font-semibold text-slate-900">{t.harbourDayIn.replace("{h}", d.stay!.at.name)}</p>
            <p className="text-sm text-slate-700">
              {t[STAY_KEY[d.stay!.why]]}
              {d.stay?.best && d.stay.why === "weather" && ` · ${compass(d.stay.best.avgDir, locale)} ${d.stay.best.avgWind.toFixed(0)} (${d.stay.best.maxGust.toFixed(0)}) kn`}
            </p>
            {d.stay?.best && d.stay.why === "weather" && (
              <p className="flex flex-wrap gap-1 text-xs">
                {[...d.stay.best.nogo, ...d.stay.best.caution].slice(0, 3).map((r, i) => (
                  <span key={i} className="rounded bg-red-50 px-1.5 py-0.5 text-red-900">
                    {reasonText(r, t)}
                  </span>
                ))}
              </p>
            )}
          </>
        )}
        {strip.length > 0 && (
          <div className="flex h-3 gap-px" aria-hidden="true">
            {strip.map((x, i) => (
              <span key={i} className="flex-1 rounded-[1px]" style={{ background: x.c, opacity: x.on || !first ? 1 : 0.3 }} />
            ))}
          </div>
        )}
        <p className="text-xs text-slate-500">
          <ConfDots c={conf} t={t} label />
        </p>
      </div>
      {href && <span className="self-center text-slate-400">›</span>}
    </div>
  );
  return <li>{href ? <Link href={href} className="block hover:bg-slate-50">{body}</Link> : body}</li>;
}
