import Link from "next/link";
import { createClient, currentUserId } from "@/lib/supabase/server";
import { getMessages, type Locale, type Messages } from "@/lib/i18n";
import { VoyageMap, type MapRoute, type MapPin } from "@/components/VoyageMap";
import { loadWeather } from "@/lib/weatherData";
import { accepts, dayConfidence, formatFixes, parseFixes, planDays, summarisePlan, PLAN_OPTIONS, type DayFix, type PlanDay, type PlanOption } from "@/lib/planner";
import { windBand } from "@/lib/windColour";
import { compass, type Run } from "@/lib/weather";
import { nowS } from "@/lib/today";
import { AsOf, CONF, Pill, VERDICT, clock, dayLabel, reasonText } from "../ui";
import { savePlan } from "../actions";
// PROTOTYPE (throwaway): the redesigned "Tomorrow" planning, behind ?variant=A|B|C for the crew.
import { buildProto } from "./prototype/data";
import { VariantA, VariantB, VariantC } from "./prototype/Variants";
import { Switcher } from "./prototype/Switcher";

type Ctx = NonNullable<Awaited<ReturnType<typeof loadWeather>>>;
const STAY_KEY = { weather: "stayWeather", rest: "stayRest", planned: "stayPlanned", night: "stayNight", end: "stayEnd", unknown: "stayUnknown", chosen: "stayChosen" } as const;
const WIND_REASONS = ["wind", "gust", "wave", "upwind"];

/** Address of this page with some days chosen by hand, plus extra parameters (the change sheet). */
function planHref(opt: PlanOption, fixes: Map<string, DayFix>, extra: Record<string, string> = {}) {
  const f = formatFixes(fixes);
  const q = new URLSearchParams({ opt, ...(f ? { fix: f } : {}), ...extra });
  return `/weather/plan?${q.toString()}`;
}
const withFix = (fixes: Map<string, DayFix>, date: string, v: DayFix) => new Map(fixes).set(date, v);
const localDate = (unix: number, offset: number) => new Date((unix + offset) * 1000).toISOString().slice(0, 10);

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ opt?: string; fix?: string; change?: string; pick?: string; variant?: string }> }) {
  const sp = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const auth = { user: await currentUserId().then((id) => (id ? { id } : null)) };
  let ctx: Ctx | null = null;
  try {
    ctx = await loadWeather(supabase, { userId: auth.user?.id });
  } catch (e) {
    console.error("plan page failed", e);
  }

  if (!ctx || ctx.dates.length === 0) {
    return (
      <main className="with-tabs flex min-h-dvh flex-col">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-[22px] pb-6">
          <h1 className="text-[32px] leading-[1.1] font-semibold">{t.nextDaysTitle.replace("{n}", "5")}</h1>
          <p className="rounded-2xl bg-nogo-pale p-4 text-nogo">{t.weatherError}</p>
        </div>
      </main>
    );
  }

  if (sp.variant && ctx.isCrew) {
    const v = ["A", "B", "C"].includes(sp.variant) ? sp.variant : "A";
    const d = buildProto(ctx, t, locale, nowS());
    return (
      <main className="with-tabs flex min-h-dvh flex-col">
        {!d ? <p className="m-5 rounded-2xl bg-nogo-pale p-4 text-nogo">{t.weatherError}</p> : v === "A" ? <VariantA d={d} /> : v === "B" ? <VariantB d={d} /> : <VariantC d={d} />}
        <Switcher current={v} />
      </main>
    );
  }

  // The saved plan for the stages ahead: its option, and each of its days as a choice by hand.
  const aheadIdx = new Set(ctx.ahead.map((s) => s.index));
  const savedAhead = [...ctx.saved.entries()].filter(([k, v]) => aheadIdx.has(k) && ctx.dates.includes(v.day)).sort((a, b) => a[0] - b[0]);
  const lastSavedDay = savedAhead.reduce((m, [, v]) => (v.day > m ? v.day : m), "");
  const fromSaved = new Map<string, DayFix>();
  for (const date of ctx.dates) {
    if (date > lastSavedDay) break;
    const first = savedAhead.find(([, v]) => v.day === date)?.[1];
    fromSaved.set(date, first ? (first.departure ? Date.parse(first.departure) / 1000 : "sail") : "stay");
  }
  const savedOpt = savedAhead[0]?.[1].option as PlanOption | undefined;
  const opt: PlanOption = PLAN_OPTIONS.includes(sp.opt as PlanOption) ? (sp.opt as PlanOption) : savedOpt && PLAN_OPTIONS.includes(savedOpt) ? savedOpt : "steady";
  const fixes = sp.fix != null ? parseFixes(sp.fix) : new Map(fromSaved);
  for (const d of fixes.keys()) if (!ctx.dates.includes(d)) fixes.delete(d);
  const days = planDays(ctx.ahead, ctx.windows, ctx.dates, opt, ctx.settings, fixes);
  const hasSaved = savedAhead.length > 0;
  const changed = hasSaved ? formatFixes(fixes) !== formatFixes(fromSaved) || opt !== savedOpt : sp.fix != null && fixes.size > 0;

  const offset = ctx.windows.get(ctx.ahead[0]?.index)?.fromOffset ?? 0;
  const at = ctx.ahead[0]?.from.name ?? days[0]?.stay?.at.name ?? "";
  const savedAt = savedAhead.map(([, v]) => (v.savedAt ? Date.parse(v.savedAt) / 1000 : 0)).reduce((a, b) => Math.max(a, b), 0);
  const now = nowS();
  const relDay = (unix: number) => {
    const d = localDate(unix, offset);
    if (d === localDate(now, offset)) return t.todayLower;
    if (d === localDate(now - 86400, offset)) return t.yesterdayLower;
    return dayLabel(d, locale, { weekday: "long" });
  };

  const sum = summarisePlan(days);
  const legsAll = days.flatMap((d) => d.legs.map((l) => ({ ...l, date: d.date })));
  const lastLeg = legsAll.at(-1);
  const lastW = lastLeg && ctx.windows.get(lastLeg.stage.index);
  const change = ctx.isCrew && sp.change && ctx.dates.includes(sp.change) ? sp.change : null;

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-[22px] pb-6">
        <header>
          <p className="text-[13px] text-muted">{hasSaved && savedAt ? t.plannedFrom.replace("{h}", at).replace("{when}", t.dayAtTime.replace("{day}", relDay(savedAt)).replace("{time}", clock(savedAt, offset))) : t.fromHarbour.replace("{h}", at)}</p>
          <h1 className="mt-0.5 text-[32px] leading-[1.1] font-semibold">{t.nextDaysTitle.replace("{n}", String(ctx.dates.length))}</h1>
        </header>

        <MorningCheck ctx={ctx} days={days} hasSaved={hasSaved} changed={changed} t={t} relDay={relDay} />

        {lastLeg && lastW && (
          <section className="mt-[18px]">
            <p className="text-[17px] leading-[1.4]">
              <PlanBy
                tpl={t.planByWhen.replace("{h}", lastLeg.stage.to.name)}
                when={`${dayLabel(localDate(lastLeg.run.arrival, lastW.toOffset), locale, { weekday: "long" })} ${clock(lastLeg.run.arrival, lastW.toOffset)}`}
              />{" "}
              {t.planLegs.replace("{n}", String(sum.stages)).replace("{nm}", String(Math.round(sum.nm)))},{" "}
              {sum.harbourDays === 0 ? t.harbourDays0 : sum.harbourDays === 1 ? t.harbourDays1 : t.harbourDaysN.replace("{k}", String(sum.harbourDays))}.
            </p>
            <div className="relative mt-3 h-[170px] overflow-hidden rounded-2xl bg-mist">
              <VoyageMap compact track={[]} fit="routes" routes={planRoute(ctx, legsAll)} pins={planPins(legsAll, locale)} />
            </div>
          </section>
        )}

        <ol className="mt-[18px] flex flex-col gap-2.5">
          {days.map((d) => (
            <DayCard key={d.date} d={d} t={t} locale={locale} ctx={ctx} opt={opt} fixes={fixes} now={now} />
          ))}
        </ol>

        <div className="mt-4 flex flex-col gap-2">
          {ctx.isCrew ? (
            <form action={savePlan} className="flex flex-col gap-2">
              <input type="hidden" name="opt" value={opt} />
              <input type="hidden" name="fix" value={formatFixes(fixes)} />
              <button className="min-h-[52px] w-full rounded-[14px] bg-magenta text-base font-bold text-white">{t.keepThisPlan}</button>
              <p className="text-center text-[13px] text-muted">{t.keepPlanCaption}</p>
            </form>
          ) : (
            <p className="text-center text-[13px] text-muted">{t.crewOnlySave}</p>
          )}
        </div>
        <div className="mt-6 flex flex-col gap-1">
          <AsOf at={ctx.fetchedAt} stale={ctx.stale} t={t} locale={locale} />
          <p className="text-xs text-muted">{t.modelNote}</p>
        </div>
      </div>
      {change && <ChangeSheet date={change} pick={sp.pick} days={days} ctx={ctx} opt={opt} fixes={fixes} t={t} locale={locale} />}
    </main>
  );
}

function PlanBy({ tpl, when }: { tpl: string; when: string }) {
  const [a, b = ""] = tpl.split("{when}");
  return (
    <>
      {a}
      <strong>{when}</strong>
      {b}
    </>
  );
}

/** Only the legs of these days, on the chart. */
function planRoute(ctx: Ctx, legs: { stage: PlanDay["legs"][number]["stage"] }[]): MapRoute[] {
  if (!legs.length) return [];
  const a = legs[0].stage.from.seq;
  const b = legs[legs.length - 1].stage.to.seq;
  const pts = ctx.plan.waypoints.filter((w) => w.seq >= a && w.seq <= b).sort((x, y) => x.seq - y.seq);
  const ends = [legs[0].stage.from, ...legs.map((l) => l.stage.to)];
  return [{ id: "plan", color: "#a3176b", active: true, strong: true, coords: pts.map((w) => [w.lon, w.lat]), harbours: ends.map((h) => ({ name: h.name, lat: h.lat, lon: h.lon })) }];
}
function planPins(legs: { stage: PlanDay["legs"][number]["stage"]; date: string }[], locale: Locale): MapPin[] {
  const byDay = new Map<string, (typeof legs)[number]>();
  for (const l of legs) byDay.set(l.date, l);
  return [...byDay.values()].map((l) => ({ lat: l.stage.to.lat, lon: l.stage.to.lon, label: dayLabel(l.date, locale, { weekday: "short" }), text: l.stage.to.name, tone: "magenta" }));
}

/** Does the newest forecast still fit the saved plan? Compared leg by leg with what we saved. */
function MorningCheck({ ctx, days, hasSaved, changed, t, relDay }: { ctx: Ctx; days: PlanDay[]; hasSaved: boolean; changed: boolean; t: Messages; relDay: (u: number) => string }) {
  const box = (tone: "go" | "caution" | "nogo" | "mist", title: string, rest: string) => {
    const cls = { go: "bg-go-pale text-go", caution: "bg-caution-pale text-caution", nogo: "bg-nogo-pale text-nogo", mist: "bg-mist text-ink" }[tone];
    return (
      <div className={`mt-2.5 flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 ${cls}`}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-px shrink-0">
          {tone === "go" ? (
            <>
              <circle cx="12" cy="12" r="9" />
              <path d="M8 12.5 L11 15.5 L16 9.5" />
            </>
          ) : (
            <>
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5 V13 M12 16.5 V16.6" />
            </>
          )}
        </svg>
        <p className="text-sm leading-[1.45]">
          <strong>{title}</strong>
          {rest && ` ${rest}`}
        </p>
      </div>
    );
  };
  if (!hasSaved) return box("mist", t.planProposal, "");
  if (changed) return box("caution", t.planChanged, "");
  const legs = days.flatMap((d) => d.legs.map((l) => ({ ...l, date: d.date, sv: ctx.saved.get(l.stage.index) })));
  if (!legs.length) return null;
  const dayName = (date: string) => {
    const w = ctx.windows.get(legs[0].stage.index);
    return relDay(Date.parse(`${date}T12:00:00Z`) / 1000 - (w?.fromOffset ?? 0));
  };
  const broken = legs.find((l) => l.run.verdict === "nogo");
  const harder = legs.find((l) => l.run.verdict === "caution" && l.sv?.verdict === "go");
  const first = legs[0];
  const gustNow = Math.round(first.run.maxGust);
  const gustWas = first.sv?.gustKn;
  const detail = gustWas != null && gustNow !== gustWas ? t.checkGusts.replace("{day}", dayName(first.date)).replace("{now}", String(gustNow)).replace("{was}", String(gustWas)) : t.checkSame;
  const look = ctx.isCrew ? t.checkLook : "";
  if (broken) return box("nogo", t.checkBreaks.replace("{day}", dayName(broken.date)), look);
  if (harder) return box("caution", t.checkCaution.replace("{day}", dayName(harder.date)), `${detail} ${look}`.trim());
  return box("go", t.checkKeeps, `${detail} ${t.checkLeave}`);
}

function overnight(r: Run, from: number, to: number) {
  return localDate(r.arrival, to) > localDate(r.departure, from);
}

function DayCard({ d, t, locale, ctx, opt, fixes, now }: { d: PlanDay; t: Messages; locale: Locale; ctx: Ctx; opt: PlanOption; fixes: Map<string, DayFix>; now: number }) {
  const conf = dayConfidence(d);
  const first = d.legs[0];
  const last = d.legs.at(-1);
  const w = first ? ctx.windows.get(first.stage.index) : d.stay?.stage ? ctx.windows.get(d.stay.stage.index) : undefined;
  const lastW = last ? ctx.windows.get(last.stage.index) : undefined;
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
  const night = !!(first && w && lastW && overnight(last!.run, w.fromOffset, lastW.toOffset));
  // A day we stay by choice although the weather would not let us go reads as a weather day.
  const why = d.stay?.why === "chosen" && d.stay.best && !accepts(d.stay.best, opt, ctx.settings) ? "weather" : d.stay?.why;
  const worst = d.legs.some((l) => l.run.verdict === "nogo") ? "nogo" : d.legs.some((l) => l.run.verdict === "caution") ? "caution" : "go";
  const pill = first ? (
    night && worst !== "nogo" ? (
      <Pill tone="caution">{t.nightPassage}</Pill>
    ) : (
      <Pill tone={worst}>{worst === "nogo" && d.legs.some((l) => l.run.nogo.some((r) => WIND_REASONS.includes(r.k))) ? t.tooMuchWind : t[VERDICT[worst].key]}</Pill>
    )
  ) : why === "weather" ? (
    <Pill tone="nogo">{d.stay?.best?.nogo.some((r) => WIND_REASONS.includes(r.k)) ? t.tooMuchWind : t.verdictNogo}</Pill>
  ) : why === "planned" ? (
    <Pill tone="plum">{t.stayPlanned}</Pill>
  ) : why === "rest" || why === "night" ? (
    <Pill tone="rest">{t.stayRest}</Pill>
  ) : (
    <Pill tone="rest">{why === "unknown" ? t.verdictUnknown : t.harbourDayWord}</Pill>
  );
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
      ].filter((x): x is string => !!x)
    : [];
  const nm = Math.round(d.legs.reduce((a, l) => a + l.stage.nm, 0));
  const title = first
    ? (night ? t.overnightTitle : t.stageLine).replace("{from}", first.stage.from.name).replace("{to}", last!.stage.to.name)
    : (why === "rest" || why === "night" || why === "planned" ? t.restIn : t.stayIn).replace("{h}", d.stay!.at.name);
  const times =
    first && w && lastW
      ? night
        ? t.leaveInDay
            .replace("{dep}", clock(first.run.departure, w.fromOffset))
            .replace("{day}", dayLabel(localDate(last!.run.arrival, lastW.toOffset), locale, { weekday: "long" }))
            .replace("{arr}", clock(last!.run.arrival, lastW.toOffset))
            .replace("{nm}", String(nm))
        : t.leaveInAt.replace("{dep}", clock(first.run.departure, w.fromOffset)).replace("{arr}", clock(last!.run.arrival, lastW.toOffset)).replace("{nm}", String(nm))
      : why
        ? t[STAY_KEY[why]]
        : "";
  // One tip at most: why we wait, a choice outside the option's limits, or what to watch on a harder day.
  const tip =
    !first && why === "weather" && d.stay?.best
      ? { cls: "bg-caution-pale text-caution", text: [...d.stay.best.nogo, ...d.stay.best.caution].slice(0, 3).map((r) => reasonText(r, t)).join(". ") + "." }
      : first?.forced
        ? { cls: "bg-caution-pale text-caution", text: t.forcedNote }
        : first && worst === "caution"
          ? { cls: "bg-caution-pale text-caution", text: d.legs.flatMap((l) => l.run.caution).slice(0, 2).map((r) => reasonText(r, t)).join(". ") + "." }
          : null;
  const today = localDate(now, w?.fromOffset ?? 0) === d.date;
  const href = first
    ? `/weather/day?stage=${first.stage.index + 1}&date=${d.date}`
    : ctx.isCrew && d.stay?.stage
      ? planHref(opt, fixes, { change: d.date })
      : d.stay?.stage
        ? `/weather/harbour?stage=${d.stay.stage.index + 1}&date=${d.date}`
        : null;
  const body = (
    <>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-bold">
          {dayLabel(d.date, locale, { weekday: "long", day: "numeric", month: "long" })}
          {today && `, ${t.todayLower}`}
        </span>
        {pill}
      </span>
      <span className="mt-1 block font-serif text-[22px] leading-[1.2] font-medium italic">{title}</span>
      {times && <span className="mt-0.5 block text-[15px]">{times}</span>}
      {strip.length > 0 && (
        <>
          <span className="mt-2.5 flex gap-0.5" aria-hidden="true">
            {strip.map((x, i) => (
              <span key={i} className="h-6 flex-1 rounded-[3px]" style={{ background: x.c, boxShadow: x.on ? "inset 0 -4px 0 #a3176b" : undefined }} />
            ))}
          </span>
          <span className="mt-[3px] flex justify-between text-[11px] text-muted" aria-hidden="true">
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
      {tip && <span className={`mt-2.5 block rounded-xl px-3 py-2.5 text-sm leading-[1.4] ${tip.cls}`}>{tip.text}</span>}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} scroll={!href.includes("change=")} className="block rounded-2xl border border-rule bg-white p-3.5">
          {body}
        </Link>
      ) : (
        <div className="block rounded-2xl border border-rule bg-white p-3.5">{body}</div>
      )}
    </li>
  );
}

/** Bottom sheet over the plan: stay, or sail this day's stage at another time. */
function ChangeSheet({ date, pick, days, ctx, opt, fixes, t, locale }: { date: string; pick?: string; days: PlanDay[]; ctx: Ctx; opt: PlanOption; fixes: Map<string, DayFix>; t: Messages; locale: Locale }) {
  const d = days.find((x) => x.date === date);
  const stage = d?.legs[0]?.stage ?? d?.stay?.stage;
  const w = stage && ctx.windows.get(stage.index);
  if (!d || !stage || !w) return null;
  const local = (u: number) => (((u + w.fromOffset) / 3600) % 24 + 24) % 24;
  const wd = w.days.find((x) => x.day.date === date);
  const runs = (wd?.runs ?? []).filter((r) => r.verdict !== "unknown" && (w.overnight || (local(r.departure) >= 4 && local(r.departure) <= 16)));
  const current: DayFix = d.legs.length ? d.legs[0].run.departure : "stay";
  const picked: DayFix = pick === "stay" ? "stay" : pick && Number.isFinite(Number(pick)) ? Number(pick) : current;
  const sailRun = (typeof picked === "number" ? runs.find((r) => r.departure === picked) : undefined) ?? d.legs[0]?.run ?? wd?.best ?? runs[0];
  const staying = picked === "stay" || !sailRun;
  const day = dayLabel(date, locale, { weekday: "long" });
  const back = planHref(opt, fixes);

  // What staying costs: the next day this stage would be sailed.
  const ifStay = planDays(ctx.ahead, ctx.windows, ctx.dates, opt, ctx.settings, withFix(fixes, date, "stay"));
  const sailedLater = ifStay.find((x) => x.legs.some((l) => l.stage.index === stage.index));
  // What the chosen option leads to.
  const choice: DayFix = staying ? "stay" : sailRun.departure;
  const after = planDays(ctx.ahead, ctx.windows, ctx.dates, opt, ctx.settings, withFix(fixes, date, choice));
  const afterLast = after.flatMap((x) => x.legs.map((l) => ({ l, date: x.date }))).at(-1);

  const card = (on: boolean) => `block w-full rounded-[14px] px-3.5 py-3 text-left ${on ? "border-2 border-magenta bg-[#fdf5f9]" : "border border-rule bg-white"}`;
  const sv = sailRun ? VERDICT[sailRun.verdict] : null;
  const reasons = sailRun ? [...sailRun.nogo, ...sailRun.caution] : [];

  return (
    <>
      <Link href={back} scroll={false} aria-label={t.cancelWord} tabIndex={-1} className="fixed inset-0 z-40 bg-[#13294b]/55" />
      <section role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-2xl flex-col rounded-t-[22px] bg-white pt-2.5 pb-[calc(20px+env(safe-area-inset-bottom))]">
        <span className="mb-3 h-[5px] w-10 shrink-0 self-center rounded-[3px] bg-rule" aria-hidden="true" />
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-3">
        <div>
          <p className="text-[13px] text-muted">{t.fromHarbour.replace("{h}", stage.from.name)}</p>
          <h2 id="sheet-title" className="mt-0.5 text-[26px] font-semibold">
            {dayLabel(date, locale, { weekday: "long", day: "numeric", month: "long" })}
          </h2>
        </div>

        <div role="radiogroup" aria-label={t.whatOnDay.replace("{day}", day)} className="flex flex-col gap-2">
          {sailRun && sv && (
            <Link role="radio" aria-checked={!staying} href={planHref(opt, fixes, { change: date, pick: String(sailRun.departure) })} scroll={false} replace className={card(!staying)}>
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-serif text-xl font-medium italic">{t.stageLine.replace("{from}", stage.from.name).replace("{to}", stage.to.name)}</span>
                <Pill tone={sailRun.verdict === "unknown" ? "rest" : sailRun.verdict}>{t[sv.key]}</Pill>
              </span>
              <span className="mt-1 block text-sm">
                {t.sailTimes.replace("{nm}", stage.nm.toFixed(0)).replace("{dep}", clock(sailRun.departure, w.fromOffset)).replace("{arr}", clock(sailRun.arrival, w.toOffset))}
              </span>
              <span className="mt-1 block text-[13px] leading-[1.4] text-muted">
                {reasons.length ? `${reasons.slice(0, 3).map((r) => reasonText(r, t)).join(". ")}.` : t.withinLimits}{" "}
                {t.windRange.replace("{dir}", compass(sailRun.avgDir, locale)).replace("{a}", sailRun.avgWind.toFixed(0)).replace("{b}", sailRun.maxWind.toFixed(0)).replace("{g}", sailRun.maxGust.toFixed(0))}.
              </span>
            </Link>
          )}
          <Link role="radio" aria-checked={staying} href={planHref(opt, fixes, { change: date, pick: "stay" })} scroll={false} replace className={card(staying)}>
            <span className="flex items-baseline justify-between gap-2">
              <span className="font-serif text-xl font-medium italic">{t.stayIn.replace("{h}", stage.from.name)}</span>
              <Pill tone="rest">{t.stayRest}</Pill>
            </span>
            <span className="mt-1 block text-sm">{t.harbourDayWord}</span>
            <span className="mt-1 block text-[13px] leading-[1.4] text-muted">
              {sailedLater
                ? t.stayWhyLater.replace("{h}", stage.to.name).replace("{day}", dayLabel(sailedLater.date, locale, { weekday: "long" }))
                : t.stayWhyNone.replace("{h}", stage.to.name)}
            </span>
          </Link>
        </div>

        {!staying && runs.length > 1 && (
          <div>
            <p className="mt-1.5 mb-2 text-[15px] font-bold">{t.leaveAtWord}</p>
            <div className="grid grid-cols-5 gap-1.5">
              {runs.map((r) => {
                const on = r.departure === sailRun.departure;
                const v = VERDICT[r.verdict];
                return (
                  <Link
                    key={r.departure}
                    href={planHref(opt, fixes, { change: date, pick: String(r.departure) })}
                    scroll={false}
                    replace
                    aria-pressed={on}
                    aria-label={`${clock(r.departure, w.fromOffset)}, ${t[v.key]}`}
                    className="flex min-h-14 flex-col items-center justify-center rounded-xl py-1 leading-tight"
                    style={{ background: on ? "#13294b" : v.pale, color: on ? "#fff" : v.ink, border: on ? "2px solid #13294b" : "1px solid transparent" }}
                  >
                    <span className="text-base font-bold">{clock(r.departure, w.fromOffset)}</span>
                    <span className="text-[11px]">{t.arrIn.replace("{t}", clock(r.arrival, w.toOffset))}</span>
                  </Link>
                );
              })}
            </div>
            <p className="mt-2 text-[13px] text-muted">{t.depLegend}</p>
          </div>
        )}

        <p className="rounded-xl bg-mist px-3 py-2.5 text-sm leading-[1.4]">
          {afterLast ? t.afterChange.replace("{h}", afterLast.l.stage.to.name).replace("{day}", dayLabel(afterLast.date, locale, { weekday: "long" })) : t.afterChangeNone}
        </p>

        </div>
        <div className="flex shrink-0 gap-2 border-t border-hair px-5 pt-3">
          <Link href={back} scroll={false} className="flex min-h-[52px] flex-1 items-center justify-center rounded-[14px] border border-rule text-base">
            {t.cancelWord}
          </Link>
          <Link href={planHref(opt, withFix(fixes, date, choice))} scroll={false} className="flex min-h-[52px] flex-[2] items-center justify-center rounded-[14px] bg-magenta text-base font-bold text-white">
            {t.useForDay.replace("{day}", day)}
          </Link>
        </div>
      </section>
    </>
  );
}
