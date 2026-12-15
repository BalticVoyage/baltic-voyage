import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadWeather } from "@/lib/weatherData";
import { confidenceOf } from "@/lib/planner";
import { windBand } from "@/lib/windColour";
import { vapidPublicKey } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";
import { PushSettings } from "@/components/PushSettings";
import type { SavedStage } from "@/lib/stagePlans";
import type { StageWindows } from "@/lib/windows";
import { AsOf, ConfDots, VERDICT, WeatherTabs, clock, dayLabel } from "./ui";

const savedDeparture = (sv: SavedStage | undefined) => (sv?.departure ? Date.parse(sv.departure) / 1000 : null);
/** The run leaving at `dep` on `date` (as forecast now), else the best one of the day. */
function runOf(w: StageWindows | undefined, date: string, dep: number | null) {
  const d = w?.days.find((x) => x.day.date === date);
  return (dep != null ? d?.runs.find((r) => r.departure === dep) : undefined) ?? d?.best;
}

export default async function OurPlanPage() {
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  let ctx: Awaited<ReturnType<typeof loadWeather>> = null;
  try {
    ctx = await loadWeather(supabase, { userId: auth.user?.id });
  } catch (e) {
    console.error("weather page failed", e);
  }
  const publicKey = await vapidPublicKey(createAdminClient()).catch(() => null);

  const dates = ctx?.dates ?? [];
  const rows = ctx?.ahead ?? [];
  const planned = new Map<string, number[]>(); // date -> stage indexes
  for (const st of rows) {
    const day = ctx!.saved.get(st.index)?.day;
    if (day) planned.set(day, [...(planned.get(day) ?? []), st.index]);
  }
  const hasPlan = planned.size > 0;
  const lastPlanned = rows.filter((s) => ctx!.saved.get(s.index) && dates.includes(ctx!.saved.get(s.index)!.day)).at(-1);

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="weather" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 pt-5 pb-6">
        <WeatherTabs t={t} active="our" />
        <div className="pt-1">
          <h1 className="text-[32px] leading-tight font-semibold">{t.wTabOurPlan}</h1>
          <p className="mt-1 text-sm text-muted">{t.ourPlanIntro}</p>
        </div>

        {!ctx || dates.length === 0 ? (
          <p className="rounded-xl bg-red-50 p-4 text-red-800">{t.weatherError}</p>
        ) : (
          <>
            {!hasPlan && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <span>{t.noPlanYet}</span>
                <Link href="/weather/plan" className="rounded-[14px] bg-magenta px-3 py-2 font-bold whitespace-nowrap text-white">
                  {t.planTitle}
                </Link>
              </div>
            )}
            <div className="overflow-x-auto rounded-2xl bg-white p-2 border border-rule">
              <table className="w-full min-w-[22rem] border-separate border-spacing-1 text-xs">
                <thead>
                  <tr>
                    <th className="w-24 text-left align-bottom font-normal text-slate-500">
                      {t.windHours}
                    </th>
                    {dates.map((date) => {
                      const k = planned.get(date)?.[0] ?? rows[0].index;
                      const w = ctx!.windows.get(k);
                      const dayStart = Date.parse(`${date}T00:00:00Z`) / 1000 - (w?.fromOffset ?? 0);
                      const bars = Array.from({ length: 16 }, (_, i) => {
                        const j = w ? w.hourly.times.indexOf(dayStart + (6 + i) * 3600) : -1;
                        return j >= 0 ? w!.hourly.wind[j] : null;
                      });
                      const best = w?.days.find((d) => d.day.date === date)?.best;
                      return (
                        <th key={date} className="font-normal">
                          <div className="font-semibold text-slate-800">{dayLabel(date, locale)}</div>
                          <div className="mt-1 flex h-7 items-end" aria-hidden="true">
                            {bars.map((kn, i) => (
                              <span key={i} className="flex-1" style={{ height: `${Math.max(3, ((kn ?? 0) / 30) * 28)}px`, background: windBand(kn) }} />
                            ))}
                          </div>
                          <div className="mt-1 flex justify-center">
                            <ConfDots c={confidenceOf(best?.maxSpread)} t={t} />
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((st) => {
                    const w = ctx!.windows.get(st.index);
                    const savedDay = ctx!.saved.get(st.index)?.day;
                    const savedDep = savedDeparture(ctx!.saved.get(st.index));
                    return (
                      <tr key={st.index}>
                        <th className="text-left align-middle font-normal leading-tight">
                          <span className="block font-semibold text-slate-800">→ {st.to.name}</span>
                          <span className="text-slate-500">
                            {st.nm.toFixed(0)} nm · {st.hours.toFixed(1)} h
                          </span>
                        </th>
                        {dates.map((date) => {
                          const on = savedDay === date;
                          // Our plan's departure (as forecast now) where planned, else the best of the day.
                          const b = runOf(w, date, on ? savedDep : null);
                          const v = VERDICT[b?.verdict ?? "unknown"];
                          return (
                            <td key={date} className="p-0">
                              <Link
                                href={`/weather/day?stage=${st.index + 1}&date=${date}`}
                                aria-label={`${st.to.name}, ${dayLabel(date, locale)}: ${t[v.key]}`}
                                className="flex min-h-14 flex-col items-center justify-center rounded-lg text-center leading-tight"
                                style={{ background: on ? v.solid : v.pale, color: on ? "#fff" : v.ink, outline: on ? "2px solid #0f172a" : undefined, outlineOffset: "-2px" }}
                              >
                                {b && b.verdict !== "unknown" ? (
                                  <>
                                    <span className="font-semibold">{b.verdict === "nogo" ? "–" : clock(b.departure, w!.fromOffset)}</span>
                                    <span>{b.motorHours > b.hours * 0.6 ? "⚙️" : `${b.maxWind.toFixed(0)} kn`}</span>
                                  </>
                                ) : (
                                  <span>?</span>
                                )}
                              </Link>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="flex flex-wrap gap-3 px-1 pt-1 text-xs text-slate-600">
                {(["go", "caution", "nogo"] as const).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span className="h-3 w-3 rounded" style={{ background: VERDICT[k].pale }} />
                    {t[VERDICT[k].key]}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded" style={{ background: VERDICT.go.solid, outline: "2px solid #0f172a", outlineOffset: "-2px" }} />
                  {t.inOurPlan}
                </span>
              </p>
            </div>

            {hasPlan && (
              <section className="space-y-1 rounded-2xl bg-white p-3 border border-rule">
                {lastPlanned && (
                  <h2 className="font-semibold text-slate-900">
                    {t.arriveIn.replace("{h}", lastPlanned.to.name).replace("{d}", dayLabel(ctx.saved.get(lastPlanned.index)!.day, locale, { weekday: "long", day: "numeric", month: "short" }))}
                  </h2>
                )}
                <ul className="divide-y divide-slate-100 text-sm">
                  {dates.map((date) => {
                    const ks = planned.get(date) ?? [];
                    if (ks.length) {
                      const first = rows.find((s) => s.index === ks[0])!;
                      const lastSt = rows.find((s) => s.index === ks[ks.length - 1])!;
                      const w = ctx!.windows.get(first.index);
                      const b = runOf(w, date, savedDeparture(ctx!.saved.get(first.index)));
                      return (
                        <li key={date}>
                          <Link href={`/weather/day?stage=${first.index + 1}&date=${date}`} className="flex min-h-11 items-center gap-2 py-1.5">
                            <span className="w-14 shrink-0 font-semibold">{dayLabel(date, locale)}</span>
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: VERDICT[b?.verdict ?? "unknown"].solid }} />
                            <span className="min-w-0 flex-1">
                              {first.from.name} → {lastSt.to.name}
                              {b && b.verdict !== "nogo" && `, ${clock(b.departure, w!.fromOffset)}`}
                            </span>
                            <span className="text-sky-800">›</span>
                          </Link>
                        </li>
                      );
                    }
                    // A day without a planned stage: in harbour before the next planned (or unplanned) stage.
                    const nextStage = rows.find((s) => !ctx!.saved.get(s.index) || ctx!.saved.get(s.index)!.day > date) ?? rows[rows.length - 1];
                    return (
                      <li key={date}>
                        <Link href={`/weather/harbour?stage=${nextStage.index + 1}&date=${date}`} className="flex min-h-11 items-center gap-2 py-1.5">
                          <span className="w-14 shrink-0 font-semibold">{dayLabel(date, locale)}</span>
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: VERDICT.nogo.solid }} />
                          <span className="min-w-0 flex-1">{t.harbourDayIn.replace("{h}", nextStage.from.name)}</span>
                          <span className="text-sky-800">›</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <Link href="/weather/plan" className="inline-block pt-1 text-sm font-semibold text-sky-800 underline">
                  {t.planAgain}
                </Link>
              </section>
            )}
            <AsOf at={ctx.fetchedAt} stale={ctx.stale} t={t} locale={locale} />
          </>
        )}

        {publicKey && (
          <PushSettings
            publicKey={publicKey}
            labels={{
              title: t.pushTitle,
              enable: t.pushEnable,
              on: t.pushOn,
              off: t.pushOff,
              ios: t.pushIos,
              unsupported: t.pushUnsupported,
              denied: t.pushDenied,
              verdict: t.prefVerdict,
              wind: t.prefWind,
              morning: t.prefMorning,
              test: t.pushTest,
            }}
          />
        )}
        <p className="text-xs text-slate-500">{t.modelNote}</p>
      </div>
    </main>
  );
}
