import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { CrewTabs } from "@/components/CrewTabs";
import { TrackSvg } from "@/components/log/TrackSvg";
import { LogLines } from "@/components/log/LogLines";
import { LOG_COLS, engineOf, hm, loadEvents, logLines, voyageDay, type LogDayRow } from "@/lib/logView";
import { boatToday } from "@/lib/logbook";
import { loadSettings } from "@/lib/planData";
import { compass } from "@/lib/weather";
import { clockAt } from "@/lib/tz";
import { createAdminClient } from "@/lib/supabase/admin";
import { KIND_KEY, dayTitle } from "@/components/log/labels";
import { addEvent, deleteEvent, rebuildDay, setKind } from "../actions";

export default async function LogDayPage({ params }: { params: Promise<{ day: string }> }) {
  const { day } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) notFound();
  const { locale, t } = await getMessages();
  const db = await createClient();
  const [{ data }, events, settings, today] = await Promise.all([
    db.from("log_days").select(LOG_COLS).eq("day", day).maybeSingle(),
    loadEvents(db, [day]),
    loadSettings(db),
    boatToday(createAdminClient()),
  ]);
  const row = (data ?? undefined) as LogDayRow | undefined;
  const ev = events.get(day) ?? [];
  const tz = row?.tz ?? today?.tz ?? "Europe/Copenhagen";
  const isToday = today?.day === day;
  const n = voyageDay(day, settings?.startDate as string | undefined);
  const engine = engineOf(row, ev);
  const engineOn = [...ev].reverse().find((e) => e.kind === "engine_on" || e.kind === "engine_off")?.kind === "engine_on";
  const lines = logLines(row, ev);
  const w = row?.weather;
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const seg = row?.detection?.segments ?? [];
  const unsure = seg.some((s) => s.unsure);
  const detected =
    row?.kind_auto === "sail" || row?.kind_auto === "mixed"
      ? t.detSail.replace("{nm}", row.nm.toFixed(1)).replace("{kn}", (row.avg_kn ?? 0).toFixed(1))
      : row?.kind_auto === "ashore"
        ? t.detAshore.replace("{km}", row.land_km.toFixed(0))
        : t.detHarbour;
  const stat = (l: string, v: string, unit?: string) => (
    <div>
      <p className="text-[13px] text-muted">{l}</p>
      <p className="mt-0.5 text-2xl font-bold">
        {v}
        {unit && <span className="text-sm font-medium"> {unit}</span>}
      </p>
    </div>
  );
  const quick: [string, string][] = [
    [engineOn ? "engine_off" : "engine_on", engineOn ? t.evEngineOff : t.evEngineOn],
    ["sails_up", t.evSailsUp],
    ["sails_down", t.evSailsDown],
    ["reef", t.evReef],
  ];
  const planned = row?.planned;

  const field = "min-h-11 w-full rounded-xl border border-rule bg-white px-3";

  return (
    <main className="with-tabs flex min-h-dvh flex-col bg-white">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-5 pt-4 pb-6">
        <CrewTabs t={t} active="log" />
        <div className="mt-2 flex items-center justify-between">
          <Link href="/log" className="inline-flex min-h-11 items-center text-sm font-bold">
            {t.logAllDays}
          </Link>
          <span className="text-[13px] text-muted">{t.crewOnlyNote}</span>
        </div>
        <p className="text-[13px] text-muted">
          {n ? `${t.dayN.replace("{n}", String(n))}, ` : ""}
          {date}
        </p>
        <h1 className="mt-0.5 text-[30px] leading-tight font-medium italic">{dayTitle(row, t)}</h1>
        {row && (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t.kindOfDay}>
              {(["sail", "harbour", "ashore", "mixed"] as const).map((k) => (
                <form key={k} action={setKind}>
                  <input type="hidden" name="day" value={day} />
                  <input type="hidden" name="kind" value={k} />
                  <button aria-pressed={row.kind === k} className={`min-h-9 rounded-full px-3 text-sm ${row.kind === k ? "bg-ink font-bold text-white" : "border border-rule"}`}>
                    {t[KIND_KEY[k]]}
                  </button>
                </form>
              ))}
            </div>
            <p className="mt-2 text-[13px] text-muted">
              {row.kind_set_by ? t.kindCorrected.replace("{k}", t[KIND_KEY[row.kind_auto]]) : `${t.detected}: ${detected}`}
              {unsure && !row.kind_set_by && ` ${t.detUnsure}`}
              {` ${t.logUpdated.replace("{time}", clockAt(Date.parse(row.built_at) / 1000, tz))}`}
            </p>
          </>
        )}

        {/* Quick taps, sized for a wet thumb */}
        {isToday && (
          <section aria-label={t.quickLog} className="mt-4 grid grid-cols-2 gap-2">
            {quick.map(([kind, label], i) => (
              <form key={kind} action={addEvent}>
                <input type="hidden" name="day" value={day} />
                <input type="hidden" name="kind" value={kind} />
                <button className={`min-h-16 w-full rounded-2xl text-base font-bold ${i === 0 ? "bg-ink text-white" : "border-2 border-ink bg-white text-ink"}`}>{label}</button>
              </form>
            ))}
          </section>
        )}

        {/* The day in numbers */}
        {row && row.nm >= 1 && (
          <section className="mt-6 grid grid-cols-3 gap-x-2.5 gap-y-3.5">
            {stat(t.leftAt, row.departed_at ? clockAt(Date.parse(row.departed_at) / 1000, tz) : "–")}
            {stat(t.sailedWord, row.nm.toFixed(1), "nm")}
            {stat(t.underway, hm(row.underway_s))}
            {stat(t.averageWord, row.avg_kn != null ? row.avg_kn.toFixed(1) : "–", "kn")}
            {stat(t.topWord, row.max_kn != null ? row.max_kn.toFixed(1) : "–", "kn")}
            {stat(t.engine, engine != null ? hm(engine) : "–")}
          </section>
        )}

        {/* Track and weather */}
        {(row || w) && (
          <section className="mt-5 rounded-2xl bg-mist p-3.5">
            {row && (
              <div className="overflow-hidden rounded-xl">
                <TrackSvg track={row.track} height={170} label={dayTitle(row, t)} />
              </div>
            )}
            {row && row.land_km >= 2 && <p className="mt-2 text-sm">{t.onLandKm.replace("{km}", row.land_km.toFixed(0))}</p>}
            {w && (
              <p className="mt-2 text-[13px] text-muted">
                {[
                  w.windMax != null ? `${t.windWord} ${w.dir != null ? compass(w.dir, locale) + " " : ""}${Math.round(w.windMin ?? w.windMax)}–${Math.round(w.windMax)} kn` : null,
                  w.gust != null ? `${t.gustsWord} ${Math.round(w.gust)} kn` : null,
                  w.wave != null ? `${t.wavesWord} ${w.wave.toFixed(1)} m` : null,
                  w.tempMax != null ? `${Math.round(w.tempMin ?? w.tempMax)}–${Math.round(w.tempMax)} °C${w.rainMm != null && w.rainMm >= 1 ? `, ${w.rainMm.toFixed(0)} mm` : ""}` : null,
                ]
                  .filter(Boolean)
                  .join(". ")}
              </p>
            )}
            {planned?.departure && (
              <p className="mt-2 text-[13px]">
                {t.planSaid.replace("{time}", clockAt(Date.parse(planned.departure) / 1000, tz)).replace("{wind}", planned.windKn != null ? `${planned.windKn} (${planned.gustKn ?? "?"}) kn` : "?")}
                {row?.departed_at && ` ${t.weLeft.replace("{time}", clockAt(Date.parse(row.departed_at) / 1000, tz))}`}
              </p>
            )}
          </section>
        )}

        {/* The log itself */}
        <section className="mt-6">
          <h2 className="mb-1 text-[22px] font-semibold">{t.logTitle}</h2>
          <LogLines
            lines={lines}
            tz={tz}
            from={row?.from_name ?? null}
            to={row?.to_name ?? null}
            t={t}
            locale={locale}
            remove={(id) => (
              <form action={deleteEvent}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="day" value={day} />
                <button className="min-h-8 min-w-8 text-muted hover:text-nogo" aria-label={t.remove}>
                  ×
                </button>
              </form>
            )}
          />
          <p className="pt-2 text-xs text-muted">
            <b>A</b> {t.logAuto}. <b>T</b> {t.logTap}.
          </p>
        </section>

        <section className="mt-6 flex flex-col gap-2">
          <h2 className="text-[22px] font-semibold">{t.addLine}</h2>
          <form action={addEvent} className="flex flex-col gap-2">
            <input type="hidden" name="day" value={day} />
            <div className="flex gap-2">
              <label className="flex-1">
                <span className="sr-only">{t.lineKind}</span>
                <select name="kind" className={field}>
                  <option value="note">{t.evNote}</option>
                  <option value="sighting">{t.evSighting}</option>
                  <option value="crew">{t.evCrew}</option>
                  {!isToday && (
                    <>
                      <option value="engine_on">{t.evEngineOn}</option>
                      <option value="engine_off">{t.evEngineOff}</option>
                      <option value="sails_up">{t.evSailsUp}</option>
                      <option value="sails_down">{t.evSailsDown}</option>
                      <option value="reef">{t.evReef}</option>
                    </>
                  )}
                </select>
              </label>
              <label className="w-28">
                <span className="sr-only">{t.timeWord}</span>
                <input type="time" name="time" required={!isToday} className={field} aria-label={t.timeWord} />
              </label>
            </div>
            <label className="block">
              <span className="sr-only">{t.evNote}</span>
              <textarea name="body" rows={2} placeholder={t.notePlaceholder} className="w-full rounded-xl border border-rule p-3" />
            </label>
            <div className="flex items-center justify-between gap-2">
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" name="crewOnly" className="h-5 w-5 accent-ink" /> {t.crewOnly}
              </label>
              <button className="min-h-12 rounded-[14px] bg-ink px-5 font-bold text-white">{t.addLine}</button>
            </div>
          </form>
          <p className="text-xs text-muted">{isToday ? t.quickLogNote : t.pastDayNote}</p>
        </section>

        <section className="mt-6 flex flex-col gap-2 rounded-2xl bg-magenta-pale p-4 text-magenta-dark">
          <h2 className="text-[22px] font-semibold">{t.forFamily}</h2>
          <p className="text-sm">{t.forFamilyNote}</p>
          <Link href={`/journal/new?day=${day}`} className="flex min-h-12 items-center justify-center rounded-[14px] bg-magenta font-bold text-white">
            {t.makeStep}
          </Link>
        </section>

        <form action={rebuildDay} className="mt-4 text-center">
          <input type="hidden" name="day" value={day} />
          <button className="min-h-11 text-sm font-bold text-muted underline">{row ? t.rebuildLog : t.buildLog}</button>
        </form>
      </div>
      <Header t={t} locale={locale} active="log" />
    </main>
  );
}
