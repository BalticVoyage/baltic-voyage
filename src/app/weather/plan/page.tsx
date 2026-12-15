import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages, type Locale, type Messages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadWeather } from "@/lib/weatherData";
import { dayConfidence, formatFixes, parseFixes, planDays, summarisePlan, PLAN_OPTIONS, type DayFix, type PlanDay, type PlanOption } from "@/lib/planner";
import { windBand } from "@/lib/windColour";
import { compass } from "@/lib/weather";
import { AsOf, CONF, Pill, VERDICT, WeatherTabs, clock, dayLabel, reasonText } from "../ui";
import { savePlan } from "../actions";

const OPT_LABEL: Record<PlanOption, ["optSteady" | "optMiles" | "optEasy", "optSteadySub" | "optMilesSub" | "optEasySub"]> = {
  steady: ["optSteady", "optSteadySub"],
  miles: ["optMiles", "optMilesSub"],
  easy: ["optEasy", "optEasySub"],
};
const STAY_KEY = { weather: "stayWeather", rest: "stayRest", planned: "stayPlanned", night: "stayNight", end: "stayEnd", unknown: "stayUnknown", chosen: "stayChosen" } as const;

/** Address of this page with one day's choice changed (null: back to automatic). */
function hrefWith(opt: PlanOption, fixes: Map<string, DayFix>, date?: string, v?: DayFix | null) {
  const m = new Map(fixes);
  if (date) {
    if (v == null) m.delete(date);
    else m.set(date, v);
  }
  const f = formatFixes(m);
  return `/weather/plan?opt=${opt}${f ? `&fix=${encodeURIComponent(f)}` : ""}`;
}

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ opt?: string; fix?: string }> }) {
  const { opt: optParam, fix } = await searchParams;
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
  const fixes = parseFixes(fix);
  for (const d of fixes.keys()) if (!ctx?.dates.includes(d)) fixes.delete(d);
  const days = ctx ? planDays(ctx.ahead, ctx.windows, ctx.dates, opt, ctx.settings, fixes) : [];
  const sum = summarisePlan(days);

  const lastLeg = days.flatMap((d) => d.legs.map((l) => ({ l, date: d.date }))).at(-1);

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-5 pb-6">
        <WeatherTabs t={t} active="plan" />
        <header className="flex flex-col gap-1">
          {ctx && <AsOf at={ctx.fetchedAt} stale={ctx.stale} t={t} locale={locale} />}
          <h1 className="text-[32px] leading-tight font-semibold">{t.nextDaysTitle.replace("{n}", String(ctx?.dates.length || 5))}</h1>
          <p className="text-[15px] text-muted">{t.planIntro.replace("{n}", String(ctx?.dates.length ?? 0))}</p>
        </header>
        <div role="radiogroup" aria-label={t.planTitle} className="grid grid-cols-3 gap-1.5">
          {PLAN_OPTIONS.map((o) => (
            <Link
              key={o}
              href={hrefWith(o, fixes)}
              role="radio"
              aria-checked={o === opt}
              className={`flex min-h-14 flex-col items-center justify-center rounded-xl px-1 text-center text-sm leading-tight ${o === opt ? "border-2 border-ink bg-ink font-bold text-white" : "border border-rule bg-white"}`}
            >
              {t[OPT_LABEL[o][0]]}
              <span className="text-xs font-normal opacity-80">{t[OPT_LABEL[o][1]]}</span>
            </Link>
          ))}
        </div>

        {!ctx || ctx.dates.length === 0 ? (
          <p className="rounded-2xl bg-nogo-pale p-4 text-nogo">{t.weatherError}</p>
        ) : (
          <>
            {lastLeg && (
              <p className="text-[17px] leading-snug">
                {t.planSummary
                  .replace("{h}", lastLeg.l.stage.to.name)
                  .replace("{day}", dayLabel(lastLeg.date, locale, { weekday: "long" }))
                  .replace("{n}", String(sum.stages))
                  .replace("{nm}", String(Math.round(sum.nm)))
                  .replace("{k}", String(sum.harbourDays))}
              </p>
            )}
            <div className="flex items-center gap-2 text-xs text-muted" aria-hidden="true">
              <span>06–21 h</span>
              <span className="h-2 flex-1 rounded bg-[linear-gradient(to_right,#eaf2f7,#8db7cf,#2f6f9f,#13294b)]" />
              <span>5</span>
              <span>10</span>
              <span>15</span>
              <span>20 kn</span>
            </div>
            <ol className="flex flex-col gap-2.5">
              {days.map((d) => (
                <DayItem key={d.date} d={d} t={t} locale={locale} ctx={ctx!} opt={opt} fixes={fixes} />
              ))}
            </ol>
            {fixes.size > 0 && (
              <Link href={hrefWith(opt, new Map())} className="block text-center text-sm font-bold">
                {t.resetChoices.replace("{n}", String(fixes.size))}
              </Link>
            )}
            {ctx.isCrew ? (
              <form action={savePlan} className="flex flex-col gap-2">
                <input type="hidden" name="opt" value={opt} />
                <input type="hidden" name="fix" value={formatFixes(fixes)} />
                <button className="min-h-[52px] w-full rounded-[14px] bg-magenta font-bold text-white">{t.savePlan}</button>
                <p className="text-center text-[13px] text-muted">{t.keepPlanNote}</p>
              </form>
            ) : (
              <p className="text-sm text-muted">{t.crewOnlySave}</p>
            )}
          </>
        )}
        <p className="text-xs text-muted">{t.modelNote}</p>
      </div>
      <Header t={t} locale={locale} active="weather" />
    </main>
  );
}

type Ctx = NonNullable<Awaited<ReturnType<typeof loadWeather>>>;
function DayItem({ d, t, locale, ctx, opt, fixes }: { d: PlanDay; t: Messages; locale: Locale; ctx: Ctx; opt: PlanOption; fixes: Map<string, DayFix> }) {
  const conf = dayConfidence(d);
  const first = d.legs[0];
  const w = first ? ctx.windows.get(first.stage.index) : d.stay?.stage ? ctx.windows.get(d.stay.stage.index) : undefined;
  // Wind 06–21 local for the stage sailed (or waited for) that day; the hours under way are underlined.
  const strip: { c: string; on: boolean }[] = [];
  if (w) {
    const dayStart = Date.parse(`${d.date}T00:00:00Z`) / 1000 - w.fromOffset;
    for (let h = 6; h < 22; h++) {
      const k = w.hourly.times.indexOf(dayStart + h * 3600);
      const on = d.legs.some((l) => dayStart + (h + 1) * 3600 > l.run.departure && dayStart + h * 3600 < l.run.arrival);
      strip.push({ c: windBand(k >= 0 ? w.hourly.wind[k] : null), on });
    }
  }
  const href = first ? `/weather/day?stage=${first.stage.index + 1}&date=${d.date}` : d.stay?.stage ? `/weather/harbour?stage=${d.stay.stage.index + 1}&date=${d.date}` : null;
  const worst = d.legs.some((l) => l.run.verdict === "nogo") ? "nogo" : d.legs.some((l) => l.run.verdict === "caution") ? "caution" : "go";
  const why = d.stay?.why;
  const pill = first ? (
    <Pill tone={worst}>{t[VERDICT[worst].key]}</Pill>
  ) : why === "weather" ? (
    <Pill tone="nogo">{d.stay?.best?.nogo.some((r) => ["wind", "gust", "wave", "upwind"].includes(r.k)) ? t.tooMuchWind : t.verdictNogo}</Pill>
  ) : why === "planned" ? (
    <Pill tone="plum">{t[STAY_KEY.planned]}</Pill>
  ) : (
    <Pill tone="rest">{t[STAY_KEY[why ?? "unknown"]]}</Pill>
  );
  const last = d.legs.at(-1);
  const run = first?.run ?? d.stay?.best;
  const facts = run
    ? [
        t.windRange
          .replace("{dir}", compass(run.avgDir, locale))
          .replace("{a}", run.avgWind.toFixed(0))
          .replace("{b}", run.maxWind.toFixed(0))
          .replace("{g}", run.maxGust.toFixed(0)),
        run.maxWave != null ? t.wavesM.replace("{v}", run.maxWave.toFixed(1)) : null,
        t[CONF[conf].key],
      ].filter(Boolean)
    : [];
  return (
    <li className="rounded-2xl border border-rule bg-white">
      <Link href={href ?? "#"} className={`block p-3.5 ${href ? "" : "pointer-events-none"}`}>
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-bold">{dayLabel(d.date, locale, { weekday: "long", day: "numeric", month: "long" })}</span>
          {pill}
        </span>
        <span className="mt-1 block font-serif text-[22px] leading-tight font-medium italic">
          {first ? t.stageLine.replace("{from}", first.stage.from.name).replace("{to}", last!.stage.to.name) : t.harbourDayIn.replace("{h}", d.stay!.at.name)}
        </span>
        {first && w && (
          <span className="mt-0.5 block text-[15px]">
            {t.leaveInAt
              .replace("{dep}", clock(first.run.departure, w.fromOffset))
              .replace("{arr}", clock(last!.run.arrival, ctx.windows.get(last!.stage.index)?.toOffset ?? w.toOffset))
              .replace("{nm}", String(Math.round(d.legs.reduce((a, l) => a + l.stage.nm, 0))))}
          </span>
        )}
        {!first && why && <span className="mt-0.5 block text-[15px]">{t[STAY_KEY[why]]}</span>}
        {strip.length > 0 && (
          <>
            <span className="mt-2.5 flex gap-0.5" aria-hidden="true">
              {strip.map((x, i) => (
                <span key={i} className="h-6 flex-1 rounded-[3px]" style={{ background: x.c, boxShadow: x.on ? "inset 0 -4px 0 #a3176b" : undefined }} />
              ))}
            </span>
            <span className="mt-0.5 flex justify-between text-[11px] text-muted" aria-hidden="true">
              <span>06</span>
              <span>12</span>
              <span>18</span>
              <span>21</span>
            </span>
          </>
        )}
        {facts.length > 0 && (
          <span className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted">
            {facts.map((f) => (
              <span key={f}>{f}</span>
            ))}
          </span>
        )}
        {!first && d.stay?.best && why === "weather" && (
          <span className="mt-2.5 block rounded-xl bg-caution-pale px-3 py-2.5 text-sm leading-snug text-caution">
            {[...d.stay.best.nogo, ...d.stay.best.caution]
              .slice(0, 3)
              .map((r) => reasonText(r, t))
              .join(". ")}
          </span>
        )}
        {first?.forced && <span className="mt-2.5 block rounded-xl bg-caution-pale px-3 py-2.5 text-sm text-caution">{t.forcedNote}</span>}
      </Link>
      {ctx.isCrew && <DayChoice d={d} t={t} ctx={ctx} opt={opt} fixes={fixes} />}
    </li>
  );
}

/** Change one day: stay in harbour, or another departure (coloured by its verdict, with the arrival). */
function DayChoice({ d, t, ctx, opt, fixes }: { d: PlanDay; t: Messages; ctx: Ctx; opt: PlanOption; fixes: Map<string, DayFix> }) {
  const stage = d.legs[0]?.stage ?? d.stay?.stage;
  const w = stage && ctx.windows.get(stage.index);
  if (!stage || !w) return null;
  const local = (u: number) => (((u + w.fromOffset) / 3600) % 24 + 24) % 24;
  const runs = (w.days.find((x) => x.day.date === d.date)?.runs ?? []).filter((r) => r.verdict !== "unknown" && (w.overnight || (local(r.departure) >= 4 && local(r.departure) <= 16)));
  if (!runs.length) return null;
  const chosen = d.legs[0]?.run.departure;
  const staying = !d.legs.length;
  return (
    <details className="group border-t border-hair px-3.5">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-bold">
        {t.changeDay}
        <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-180">
          ⌄
        </span>
      </summary>
      <div className="flex flex-col gap-3 pb-3.5">
        <Link
          href={hrefWith(opt, fixes, d.date, "stay")}
          aria-current={staying ? "true" : undefined}
          className={`flex min-h-12 items-center rounded-[14px] px-3.5 font-serif text-lg italic ${staying ? "border-2 border-magenta bg-[#fdf5f9]" : "border border-rule"}`}
        >
          {t.stayInHarbourOpt}
        </Link>
        <div>
          <p className="mb-2 text-[15px] font-bold">{t.leaveAtWord}</p>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {runs.map((r) => {
              const on = r.departure === chosen;
              const v = VERDICT[r.verdict];
              return (
                <Link
                  key={r.departure}
                  href={hrefWith(opt, fixes, d.date, r.departure)}
                  aria-current={on ? "true" : undefined}
                  aria-label={`${clock(r.departure, w.fromOffset)}, ${t[v.key]}`}
                  className="flex min-h-14 flex-col items-center justify-center rounded-xl leading-tight"
                  style={{ background: on ? "#13294b" : v.pale, color: on ? "#fff" : v.ink, border: on ? "2px solid #13294b" : "1px solid transparent" }}
                >
                  <span className="text-base font-bold">{clock(r.departure, w.fromOffset)}</span>
                  <span className="text-[11px]">{t.arrIn.replace("{t}", clock(r.arrival, w.toOffset))}</span>
                </Link>
              );
            })}
          </div>
        </div>
        {d.fixed && (
          <Link href={hrefWith(opt, fixes, d.date, null)} className="text-sm font-bold">
            {t.autoDay}
          </Link>
        )}
      </div>
    </details>
  );
}
