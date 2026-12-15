import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadWeather } from "@/lib/weatherData";
import { confidenceOf } from "@/lib/planner";
import { windBand } from "@/lib/windColour";
import { passageFor } from "@/lib/windows";
import type { Stage } from "@/lib/plan";
import type { FullSettings, Plan } from "@/lib/planData";
import type { Locale, Messages } from "@/lib/i18n";
import { WindMap } from "@/components/WindMap";
import { AsOf, CONF, Pill, VERDICT, clock, dayLabel, reasonText, windMapLabels } from "../ui";
import { moveStage } from "../actions";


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

  if (!ctx || !stage || !w || !dw) {
    return (
      <main className="with-tabs flex min-h-dvh flex-col">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-3.5">
          <Link href="/weather/plan" className="inline-flex min-h-11 items-center self-start text-sm font-bold">
            {t.nextDaysTitle.replace("{n}", String(ctx?.dates.length || 5))}
          </Link>
          <p className="rounded-2xl bg-caution-pale p-4 text-caution">{stage && ctx && !ctx.ahead.some((s) => s.index === idx) ? t.mapOutOfReach : t.weatherError}</p>
        </div>
      </main>
    );
  }

  const saved = ctx.saved.get(idx);
  const inPlan = saved?.day === date;
  const savedDep = inPlan && saved?.departure ? Date.parse(saved.departure) / 1000 : null;
  // Planned day: our departure as forecast now; otherwise the best departure of the day.
  const b = (savedDep != null ? dw.runs.find((r) => r.departure === savedDep) : undefined) ?? dw.best;
  const v = b?.verdict ?? "unknown";
  const conf = confidenceOf(b?.maxSpread);
  const dayStart = Date.parse(`${date}T00:00:00Z`) / 1000 - w.fromOffset;
  const windAt = (u: number) => {
    const k = w.hourly.times.indexOf(Math.floor(u / 3600) * 3600);
    return k >= 0 ? w.hourly.wind[k] : null;
  };
  const midT = b && b.verdict !== "nogo" ? (b.departure + b.arrival) / 2 : dayStart + 12 * 3600;
  const mk = w.hourly.times.reduce((best, x, i) => (Math.abs(x - midT) < Math.abs(w.hourly.times[best] - midT) ? i : best), 0);
  const models = Object.entries(w.hourly.byModel).map(([name, s]) => ({ name, kn: s[mk] }));
  const vals = models.map((m) => m.kn).filter((x): x is number => x != null);
  const spread = vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : null;
  const day = dw.day;
  const sailable = !!b && b.verdict !== "nogo" && b.verdict !== "unknown";
  const lim = ctx.settings;

  // Gantt of the day's departures, 06–22 local (or the whole day for night passages).
  const g0 = dayStart + (w.overnight ? 0 : 6) * 3600;
  const gSpan = (w.overnight ? 36 : 15) * 3600;
  const runs = dw.runs.filter((r) => r.verdict !== "unknown");
  const ticks = w.overnight ? ["00", "06", "12", "18", "24", "06", "12"] : ["06", "09", "12", "15", "18", "21"];
  // Why the best departure is best, and from when it gets worse.
  const motorMin = b ? Math.round((b.motorHours * 60) / 10) * 10 : 0;
  const worse = b ? runs.find((r) => r.departure > b.departure && r.verdict !== "go" && [...r.nogo, ...r.caution].length > 0) : undefined;

  const limitRow = (name: string, val: number, max: number, unit: string, digits = 0) => (
    <div key={name} className="border-t border-hair py-2.5">
      <div className="flex justify-between text-[15px]">
        <span className="font-bold">{name}</span>
        <span>{t.ofLimit.replace("{v}", val.toFixed(digits)).replace("{max}", max.toFixed(digits)).replace("{u}", unit)}</span>
      </div>
      <div className="relative mt-1.5 h-2 rounded bg-rest-pale">
        <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${Math.min(100, (val / max) * 100)}%`, background: val > max ? "#b23a2a" : val / max > 0.85 ? "#c98a12" : "#2f6f9f" }} />
      </div>
    </div>
  );

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-3.5 pb-6">
        <Link href="/weather/plan" className="inline-flex min-h-11 items-center self-start text-sm font-bold">
          {t.nextDaysTitle.replace("{n}", String(ctx.dates.length || 5))}
        </Link>
        <p className="text-[13px] text-muted">{dayLabel(date, locale, { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1 className="mt-0.5 text-[32px] leading-[1.1] font-medium italic">{t.stageLine.replace("{from}", stage.from.name).replace("{to}", stage.to.name)}</h1>
        <p className="mt-2 text-[17px]">
          {sailable
            ? `${t.leaveInAt.replace("{dep}", clock(b!.departure, w.fromOffset)).replace("{arr}", clock(b!.arrival, w.toOffset)).replace("{nm}", stage.nm.toFixed(0))}, ${t[b!.pointOfSail]}.`
            : t.stageFacts.replace("{nm}", stage.nm.toFixed(0)).replace("{h}", stage.hours.toFixed(1))}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Pill tone={v === "go" ? "go" : v === "caution" ? "caution" : v === "nogo" ? "nogo" : "rest"}>{t[VERDICT[v].key]}</Pill>
          <Pill tone="rest">{t[CONF[conf].key]}</Pill>
          {inPlan && <Pill tone="plum">{t.inOurPlan}</Pill>}
        </div>
        {b && b.verdict !== "go" && [...b.nogo, ...b.caution].length > 0 && (
          <p className="mt-3 rounded-xl bg-caution-pale px-3 py-2.5 text-sm leading-snug text-caution">{[...b.nogo, ...b.caution].map((r) => reasonText(r, t)).join(". ")}</p>
        )}

        {/* 1. When to leave */}
        <section className="mt-6">
          <h2 className="text-[22px] font-semibold">{t.whenToLeave}</h2>
          <p className="mt-1 text-sm text-muted">{t.whenToLeaveNote}</p>
          <div className="mt-3 grid grid-cols-[46px_minmax(0,1fr)_50px] items-center gap-x-2 gap-y-2">
            <span />
            <span className="flex justify-between text-[11px] text-muted">
              {ticks.map((x, i) => (
                <span key={i}>{x}</span>
              ))}
            </span>
            <span className="text-right text-[11px] text-muted">{t.inAtWord}</span>
            {runs.map((r) => {
              const best = b && r.departure === b.departure;
              const cells: number[] = [];
              for (let u = Math.floor(r.departure / 3600) * 3600; u < r.arrival; u += 3600) cells.push(u);
              return (
                <Link key={r.departure} href={`/weather/map?stage=${idx + 1}&dep=${r.departure}`} className="contents" aria-label={`${clock(r.departure, w.fromOffset)}, ${t[VERDICT[r.verdict].key]}`}>
                  <span className="text-sm font-bold" style={{ color: VERDICT[r.verdict].ink }}>
                    {clock(r.departure, w.fromOffset)}
                  </span>
                  <span className="relative h-[30px] rounded-md bg-[#f5f8fb]">
                    <span
                      className="absolute inset-y-[3px] flex overflow-hidden rounded-[5px]"
                      style={{
                        left: `${Math.max(0, ((r.departure - g0) / gSpan) * 100)}%`,
                        width: `${Math.min(100, ((r.arrival - r.departure) / gSpan) * 100)}%`,
                        outline: best ? "3px solid #a3176b" : undefined,
                        outlineOffset: 1,
                        opacity: r.verdict === "nogo" ? 0.55 : 1,
                      }}
                    >
                      {cells.map((u, i) => (
                        <span key={u} className="flex-1" style={{ background: windBand(windAt(u)), borderLeft: i ? "1px solid #fff" : undefined }} />
                      ))}
                    </span>
                  </span>
                  <span className={`text-right text-sm ${best ? "font-bold text-magenta" : ""}`}>{clock(r.arrival, w.toOffset)}</span>
                </Link>
              );
            })}
          </div>
          {sailable && (
            <div className="mt-3 flex flex-col gap-1.5 text-sm">
              <p>
                <strong>{t.bestDepWhy.replace("{t}", clock(b!.departure, w.fromOffset))}</strong>{" "}
                {motorMin > 0 ? t.motorMin.replace("{m}", String(motorMin)) : t.noMotor}, {t.gustsUpTo.replace("{g}", b!.maxGust.toFixed(0))}.
              </p>
              {worse && (
                <p className="text-muted">
                  {t.laterWorse.replace("{t}", clock(worse.departure, w.fromOffset)).replace("{r}", [...worse.nogo, ...worse.caution].slice(0, 2).map((r) => reasonText(r, t)).join(", "))}
                </p>
              )}
            </div>
          )}
        </section>

        {/* 2. Against the limits */}
        {b && b.verdict !== "unknown" && (
          <section className="mt-7">
            <h2 className="text-[22px] font-semibold">{t.againstLimits}</h2>
            <div className="mt-2.5 flex flex-col">
              {limitRow(t.windWordCap, b.maxWind, lim.maxWindKn, "kn")}
              {limitRow(t.gustsWord, b.maxGust, lim.maxGustKn, "kn")}
              {b.maxWave != null && limitRow(t.wavesWord, b.maxWave, lim.maxWaveM, "m", 1)}
              {b.maxUpwindWind > 0 ? (
                limitRow(t.upwindWord, b.maxUpwindWind, lim.maxUpwindWindKn, "kn")
              ) : (
                <div className="flex justify-between border-t border-hair py-2.5 text-[15px]">
                  <span className="font-bold">{t.upwindWord}</span>
                  <span>{t.upwindNone}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-hair py-2.5 text-[15px]">
                <span className="font-bold">{t.daylightWord}</span>
                <span>{t.daylightLine.replace("{arr}", clock(b.arrival, w.toOffset)).replace("{sunset}", clock(day.sunset, w.toOffset))}</span>
              </div>
              <div className="border-t border-hair py-2.5 text-[15px]">
                <div className="flex justify-between">
                  <span className="font-bold">{t.modelsWord}</span>
                  <span>{spread != null ? t.withinKn.replace("{v}", spread.toFixed(0)) : "–"}</span>
                </div>
                <p className="mt-1 text-[13px] text-muted">
                  {t.modelsAt.replace("{time}", clock(w.hourly.times[mk], w.fromOffset))}: {models.map((m) => `${m.name} ${m.kn != null ? m.kn.toFixed(0) : "–"} kn`).join(", ")}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* 3. Wind on the way, 4. hour by hour */}
        {sailable && (
          <Suspense
            fallback={
              <section className="mt-7">
                <h2 className="text-[22px] font-semibold">{t.windOnTheWay}</h2>
                <div className="mt-2.5 h-[230px] animate-pulse rounded-2xl bg-mist" />
              </section>
            }
          >
            <WindOnTheWay stage={stage} plan={ctx.plan} settings={ctx.settings} departure={b!.departure} t={t} locale={locale} />
          </Suspense>
        )}
        {!sailable && <p className="mt-6 text-[13px] text-muted">{[day.tempMin != null && day.tempMax != null ? `${day.tempMin.toFixed(0)}–${day.tempMax.toFixed(0)} °C` : null, day.rainMm != null && day.rainMm >= 1 ? `${day.rainMm.toFixed(0)} mm` : null].filter(Boolean).join(", ")}</p>}

        {/* Decide */}
        <div className="mt-7 flex flex-col gap-2">
          {ctx.isCrew && !inPlan && sailable && (
            <form action={moveStage}>
              <input type="hidden" name="stage" value={idx} />
              <input type="hidden" name="date" value={date} />
              <button className="min-h-[52px] w-full rounded-[14px] bg-magenta px-4 font-bold text-white">{t.sailThisDay.replace("{d}", dayLabel(date, locale, { weekday: "long" }))}</button>
            </form>
          )}
          {!sailable && (
            <Link href={`/weather/harbour?stage=${idx + 1}&date=${date}`} className="flex min-h-12 items-center justify-center rounded-[14px] border border-rule font-bold">
              {t.harbourDayIn.replace("{h}", stage.from.name)}
            </Link>
          )}
          {ctx.isCrew && ctx.dates.includes(date) && (
            <Link href={`/weather/plan?change=${date}`} className="flex min-h-12 items-center justify-center rounded-[14px] border border-rule font-bold">
              {t.changeDay}
            </Link>
          )}
        </div>
        <div className="mt-4">
          <AsOf at={w.fetchedAt} stale={ctx.stale} t={t} locale={locale} />
        </div>
      </div>
      <Header t={t} locale={locale} active="weather" />
    </main>
  );
}

/** The animated wind map and the passage hour by hour, loaded after the rest of the page. */
async function WindOnTheWay({ stage, plan, settings, departure, t, locale }: { stage: Stage; plan: Plan; settings: FullSettings; departure: number; t: Messages; locale: Locale }) {
  let p: Awaited<ReturnType<typeof passageFor>> | null = null;
  try {
    p = await passageFor(stage, plan.waypoints, settings, departure);
  } catch (e) {
    console.error("day wind map failed", e);
  }
  return (
    <section className="mt-7">
      <h2 className="text-[22px] font-semibold">{t.windOnTheWay}</h2>
      <div className="mt-2.5">
        {p ? (
          <WindMap compact grid={p.grid} line={p.line} trace={p.run.trace ?? []} departure={p.run.departure} arrival={p.run.arrival} offset={p.fromOffset} locale={locale} labels={windMapLabels(t)} />
        ) : (
          <p className="rounded-2xl bg-nogo-pale p-4 text-nogo">{t.weatherError}</p>
        )}
      </div>
      <Link href={`/weather/map?stage=${stage.index + 1}&dep=${departure}`} className="mt-4 inline-flex min-h-11 items-center text-sm font-bold">
        {t.hourByHourMap}
      </Link>
    </section>
  );
}
