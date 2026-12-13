import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages, type Locale, type Messages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadBoatPosition, loadPlans, loadSettings } from "@/lib/planData";
import { buildStages } from "@/lib/plan";
import { windowsFor, type DayWindow, type StageWindows } from "@/lib/windows";
import { compass, type Reason, type Run, type Verdict } from "@/lib/weather";
import { mergeNotes, noteText } from "@/lib/legNotes";
import { REACH_DAYS } from "@/lib/reach";

const SHOW = 4;
const MODE_ICON = { sail: "⛵", motor: "⚙️", canal: "🔒" };
const VERDICT: Record<Verdict, { icon: string; cls: string; key: "verdictGo" | "verdictCaution" | "verdictNogo" | "verdictUnknown" }> = {
  go: { icon: "✅", cls: "bg-emerald-100 text-emerald-900", key: "verdictGo" },
  caution: { icon: "⚠️", cls: "bg-amber-100 text-amber-900", key: "verdictCaution" },
  nogo: { icon: "⛔", cls: "bg-red-100 text-red-900", key: "verdictNogo" },
  unknown: { icon: "❔", cls: "bg-slate-100 text-slate-600", key: "verdictUnknown" },
};

export default async function WeatherPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from: fromParam } = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const [settings, plans] = await Promise.all([loadSettings(supabase), loadPlans(supabase)]);
  const plan = plans.find((p) => p.isActive) ?? plans[0];
  if (!settings || !plan) {
    return (
      <main className="flex min-h-dvh flex-col">
        <Header t={t} locale={locale} active="weather" />
        <p className="p-6 text-slate-600">No plan yet.</p>
      </main>
    );
  }

  const stages = buildStages(plan.waypoints, settings);
  const { track, next, reach } = await loadBoatPosition(supabase, stages, plan.waypoints, settings);
  const last = track.at(-1);
  const inReach = reach.stages;
  const requested = Number.parseInt(fromParam ?? "", 10) - 1;
  const outOfReach = Number.isFinite(requested) && !inReach.includes(requested) ? requested : null;
  const target = Number.isFinite(requested) && outOfReach === null ? requested : next;
  // Position in the reachable list: the requested/next stage, else the nearest reachable one.
  let pos = inReach.findIndex((i) => i >= target);
  if (pos < 0) pos = inReach.length - 1;
  const shown = inReach.slice(Math.max(0, pos), Math.max(0, pos) + SHOW).map((i) => stages[i]);
  const from = shown[0]?.index ?? 0;
  const prevFrom = pos > 0 ? inReach[Math.max(0, pos - SHOW)] : null;
  const nextFrom = pos + SHOW < inReach.length ? inReach[pos + SHOW] : null;
  const radius = Math.round(reach.radiusNm);
  const where = reach.centre.fromGps && last
    ? t.reachGps.replace("{time}", new Date(last.t).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" }))
    : t.reachStart;

  let windows: Awaited<ReturnType<typeof windowsFor>> | null = null;
  if (shown.length) try {
    windows = await windowsFor(shown, plan.waypoints, settings);
  } catch (e) {
    console.error("weather windows failed", e, (e as { cause?: unknown })?.cause);
    windows = null;
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="weather" />
      <div className="mx-auto w-full max-w-3xl space-y-4 p-3 pb-16">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">{t.weatherTitle}</h1>
          <p className="text-sm text-slate-600">{t.weatherIntro}</p>
          <p className="mt-1 text-xs text-slate-500">
            <span style={{ color: plan.color }}>{plan.name}</span> · {t.rWind.replace("{v}", String(settings.maxWindKn))} · {t.rGust.replace("{v}", String(settings.maxGustKn))} ·{" "}
            {t.rWave.replace("{v}", String(settings.maxWaveM))} · max {settings.maxHoursPerDay}–{settings.hardMaxHoursPerDay} {t.hours} ·{" "}
            <Link href="/plan" className="underline">
              {t.limitsLink}
            </Link>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            📍 {t.reachNote.replace("{nm}", String(radius)).replace("{days}", String(REACH_DAYS)).replace("{where}", where)}
          </p>
        </div>
        {outOfReach !== null && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t.outOfReach.replace("{n}", String(outOfReach + 1))}</p>}

        <form className="flex items-center gap-2 text-sm" action="/weather">
          <label htmlFor="from" className="text-slate-600">
            {t.fromStage}
          </label>
          <select id="from" name="from" defaultValue={from + 1} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1">
            {inReach.map((i) => stages[i]).map((s) => (
              <option key={s.index} value={s.index + 1}>
                {s.index + 1}. {s.from.name} → {s.to.name}
              </option>
            ))}
          </select>
          <button className="rounded-md bg-sky-800 px-3 py-1 text-white">{t.show}</button>
        </form>

        {shown.length === 0 ? (
          <p className="rounded-xl bg-slate-100 p-4 text-slate-700">{t.noneInReach.replace("{nm}", String(radius))}</p>
        ) : windows === null ? (
          <p className="rounded-xl bg-red-50 p-4 text-red-800">{t.weatherError}</p>
        ) : (
          windows.map((w) =>
            "failed" in w ? (
              <p key={w.stage.index} className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
                {w.stage.index + 1}. {w.stage.from.name} → {w.stage.to.name}: {t.weatherError}
              </p>
            ) : (
              <StageCard key={w.stage.index} w={w} t={t} locale={locale} />
            ),
          )
        )}

        <div className="flex justify-between text-sm">
          {prevFrom !== null ? (
            <Link href={`/weather?from=${prevFrom + 1}`} className="text-sky-800 underline">
              ← {t.earlier}
            </Link>
          ) : (
            <span />
          )}
          {nextFrom !== null && (
            <Link href={`/weather?from=${nextFrom + 1}`} className="text-sky-800 underline">
              {t.later} →
            </Link>
          )}
        </div>
        <p className="text-xs text-slate-500">{t.modelNote}</p>
      </div>
    </main>
  );
}

function StageCard({ w, t, locale }: { w: StageWindows; t: Messages; locale: Locale }) {
  const s = w.stage;
  return (
    <section className="overflow-hidden rounded-xl bg-white shadow-sm">
      <div className="border-b border-slate-100 px-3 py-2">
        <p className="font-medium text-slate-900">
          <span className="mr-1 text-xs text-slate-400">{s.index + 1}</span> {MODE_ICON[s.mode]} {s.from.name} → {s.to.name}
        </p>
        <p className="text-xs text-slate-500">
          {s.nm.toFixed(0)} nm · ~{s.hours.toFixed(1)} {t.hours}
          {!w.hasWaves && ` · ${t.noWaveData}`}
        </p>
        {w.overnight && <p className="mt-1 text-xs text-indigo-700">🌙 {t.overnightNote}</p>}
        {mergeNotes(s.notes).map((n) => noteText(n, t)).map((n) => (
          <p key={n} className="mt-1 text-xs text-orange-800">
            ⚠️ {n}
          </p>
        ))}
      </div>
      <ul className="divide-y divide-slate-100">
        {w.days.map((d) => (
          <DayRow key={d.day.date} d={d} from={w.fromOffset} to={w.toOffset} t={t} locale={locale} stage={s.index + 1} />
        ))}
      </ul>
    </section>
  );
}

const clock = (unix: number, offset: number) => new Date((unix + offset) * 1000).toISOString().slice(11, 16);
/** "09:00–14:20", with "+1" when the arrival is on a later (local) day. */
function span(r: Run, from: number, to: number) {
  const days = Math.floor((r.arrival + to) / 86400) - Math.floor((r.departure + from) / 86400);
  return `${clock(r.departure, from)}–${clock(r.arrival, to)}${days > 0 ? ` +${days}` : ""}`;
}

function reasonText(r: Reason, t: Messages): string {
  const f = (tpl: string, v: number, digits = 0) => tpl.replace("{v}", v.toFixed(digits));
  switch (r.k) {
    case "wind":
      return f(t.rWind, r.v);
    case "gust":
      return f(t.rGust, r.v);
    case "wave":
      return f(t.rWave, r.v, 1);
    case "upwind":
      return f(t.rUpwind, r.v);
    case "hours":
      return f(t.rHours, r.v, 1);
    case "sunset":
      return f(t.rSunset, r.v, 1);
    case "spread":
      return f(t.rSpread, r.v);
    case "beyond":
      return t.rBeyond;
  }
}

function windText(r: Run, t: Messages, locale: Locale) {
  return `${compass(r.avgDir, locale)} ${r.avgWind.toFixed(0)} (${r.maxGust.toFixed(0)}) kn · ${t[r.pointOfSail]}${r.maxWave != null ? ` · ${r.maxWave.toFixed(1)} m` : ""}`;
}

function DayRow({ d, from, to, t, locale, stage }: { d: DayWindow; from: number; to: number; t: Messages; locale: Locale; stage: number }) {
  const date = new Date(`${d.day.date}T12:00:00Z`);
  const label = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone: "UTC" }).format(date);
  const b = d.best;
  const v = VERDICT[b?.verdict ?? "unknown"];
  const baby: string[] = [];
  if (d.day.uvMax != null && d.day.uvMax >= 6) baby.push(`☀️ UV ${d.day.uvMax.toFixed(0)}: ${t.uvHigh}`);
  if (d.day.tempMax != null && d.day.tempMax < 15) baby.push(`🧣 ${t.cold}`);
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm">
          <span className="w-14 shrink-0 whitespace-nowrap text-slate-700">{label}</span>
          <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${v.cls}`}>
            {v.icon} {t[v.key]}
          </span>
          {b ? (
            <span className="min-w-0 flex-1 text-xs text-slate-600">
              {b.verdict !== "unknown" && (
                <>
                  <span className="block whitespace-nowrap">
                    <b className="text-slate-800">
                      {span(b, from, to)}
                    </b>{" "}
                    · {b.hours.toFixed(1)} {t.hours}
                    {b.motorHours > 0.2 && ` · ⚙️ ${b.motorHours.toFixed(1)}`}
                  </span>
                  <span className="block truncate">{windText(b, t, locale)}</span>
                </>
              )}
            </span>
          ) : (
            <span className="flex-1 text-xs text-slate-400">–</span>
          )}
          <span className="text-slate-400 transition group-open:rotate-90">›</span>
        </summary>
        <div className="space-y-2 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {b && [...b.nogo, ...b.caution].length > 0 && (
            <ul className="flex flex-wrap gap-1">
              {b.nogo.map((r, i) => (
                <li key={`n${i}`} className="rounded bg-red-100 px-1.5 py-0.5 text-red-900">
                  {reasonText(r, t)}
                </li>
              ))}
              {b.caution.map((r, i) => (
                <li key={`c${i}`} className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">
                  {reasonText(r, t)}
                </li>
              ))}
            </ul>
          )}
          <p>
            🌅 {t.sunset} {clock(d.day.sunset, to)}
            {d.day.tempMin != null && d.day.tempMax != null && ` · 🌡️ ${d.day.tempMin.toFixed(0)}° / ${d.day.tempMax.toFixed(0)} °C`}
            {d.day.rainMm != null && d.day.rainMm >= 1 && ` · 🌧️ ${t.rain} ${d.day.rainMm.toFixed(0)} mm`}
          </p>
          {baby.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {d.runs.length > 0 && (
            <div>
              <p className="pb-1 font-medium text-slate-600">{t.allDepartures}</p>
              <ul className="space-y-1">
                {d.runs.map((r) => (
                  <li key={r.departure} className={r === b ? "font-semibold" : ""}>
                    {VERDICT[r.verdict].icon} {r.verdict === "unknown" ? clock(r.departure, from) : span(r, from, to)}
                    {r.verdict !== "unknown" && (
                      <>
                        {" "}· {r.hours.toFixed(1)} {t.hours}
                        {r.motorHours > 0.2 && ` · ⚙️ ${r.motorHours.toFixed(1)}`} · <span className="font-normal text-slate-500">{windText(r, t, locale)}</span>{" "}
                        <Link href={`/weather/map?stage=${stage}&dep=${r.departure}`} className="font-normal whitespace-nowrap text-sky-800 underline">
                          🗺️ {t.showOnMap}
                        </Link>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}
