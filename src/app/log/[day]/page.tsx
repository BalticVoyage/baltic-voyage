import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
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
  const stat = (v: string, l: string) => (
    <div className="bg-white px-2 py-2.5 text-center">
      <div className="text-xl font-bold text-slate-900">{v}</div>
      <div className="text-xs text-slate-600">{l}</div>
    </div>
  );
  const quick: [string, string][] = [
    [engineOn ? "engine_off" : "engine_on", engineOn ? t.evEngineOff : t.evEngineOn],
    ["sails_up", t.evSailsUp],
    ["sails_down", t.evSailsDown],
    ["reef", t.evReef],
  ];
  const planned = row?.planned;

  return (
    <main className="flex min-h-dvh flex-col bg-slate-100">
      <Header t={t} locale={locale} active="log" />
      <div className="mx-auto w-full max-w-2xl">
        <div className="space-y-2.5 bg-sky-900 px-4 pt-4 pb-4 text-white">
          <div className="flex justify-between text-xs text-sky-100">
            <Link href="/log" className="underline">
              ‹ {t.logAllDays}
            </Link>
            <span>{n ? t.dayN.replace("{n}", String(n)) : t.crewOnlyLog}</span>
          </div>
          <h1 className="text-3xl leading-tight font-semibold">{dayTitle(row, t)}</h1>
          <p className="text-sm text-sky-50">
            {date}
            {row && ` · ${t.logUpdated.replace("{time}", clockAt(Date.parse(row.built_at) / 1000, tz))}`}
          </p>
          {row && (
            <>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.kindOfDay}>
                {(["sail", "harbour", "ashore", "mixed"] as const).map((k) => (
                  <form key={k} action={setKind}>
                    <input type="hidden" name="day" value={day} />
                    <input type="hidden" name="kind" value={k} />
                    <button aria-pressed={row.kind === k} className={`min-h-9 rounded-full border border-sky-300 px-3 text-sm font-semibold ${row.kind === k ? "bg-white text-sky-900" : "text-white"}`}>
                      {t[KIND_KEY[k]]}
                    </button>
                  </form>
                ))}
              </div>
              <p className="text-sm text-sky-100">
                {row.kind_set_by ? t.kindCorrected.replace("{k}", t[KIND_KEY[row.kind_auto]]) : `${t.detected}: ${detected}`}
                {unsure && !row.kind_set_by && ` ${t.detUnsure}`}
              </p>
            </>
          )}
        </div>

        <div className="space-y-3 p-3 pb-16">
          {row && (
            <section className="overflow-hidden rounded-xl bg-white shadow-sm">
              <TrackSvg track={row.track} height={170} label={dayTitle(row, t)} />
              {row.nm >= 1 && (
                <div className="grid grid-cols-3 gap-px border-t border-slate-200 bg-slate-200">
                  {stat(row.nm.toFixed(1), t.nmOverGround)}
                  {stat(hm(row.underway_s), t.underway)}
                  {stat(row.avg_kn != null ? row.avg_kn.toFixed(1) : "–", t.knAverage)}
                  {stat(row.max_kn != null ? row.max_kn.toFixed(1) : "–", t.knTop)}
                  {stat(engine != null ? hm(Math.max(0, row.underway_s - engine)) : "–", t.underSail)}
                  {stat(engine != null ? hm(engine) : "–", t.engine)}
                </div>
              )}
              {row.land_km >= 2 && <p className="border-t border-slate-200 px-4 py-2 text-sm text-slate-700">{t.onLandKm.replace("{km}", row.land_km.toFixed(0))}</p>}
            </section>
          )}

          {w && (
            <section className="space-y-1.5 rounded-xl bg-white p-4 shadow-sm">
              <h2 className="font-semibold text-slate-900">{row?.nm && row.nm >= 1 ? t.weatherOnTheWay : t.weatherOfTheDay}</h2>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                {w.windMax != null && (
                  <div>
                    {t.windWord}{" "}
                    <b>
                      {w.dir != null ? `${compass(w.dir, locale)} ` : ""}
                      {Math.round(w.windMin ?? w.windMax)}–{Math.round(w.windMax)} kn
                    </b>
                  </div>
                )}
                {w.gust != null && (
                  <div>
                    {t.gustsWord} <b>{Math.round(w.gust)} kn</b>
                  </div>
                )}
                {w.wave != null && (
                  <div>
                    {t.wavesWord} <b>{w.wave.toFixed(1)} m</b>
                  </div>
                )}
                {w.tempMax != null && (
                  <div>
                    {t.airWord}{" "}
                    <b>
                      {Math.round(w.tempMin ?? w.tempMax)}–{Math.round(w.tempMax)} °C
                    </b>
                    {w.rainMm != null && w.rainMm >= 1 ? `, ${w.rainMm.toFixed(0)} mm` : ""}
                  </div>
                )}
              </div>
              {planned?.departure && (
                <p className="rounded-lg bg-sky-50 px-2 py-1.5 text-sm text-slate-700">
                  {t.planSaid.replace("{time}", clockAt(Date.parse(planned.departure) / 1000, tz)).replace("{wind}", planned.windKn != null ? `${planned.windKn} (${planned.gustKn ?? "?"}) kn` : "?")}
                  {row?.departed_at && ` ${t.weLeft.replace("{time}", clockAt(Date.parse(row.departed_at) / 1000, tz))}`}
                </p>
              )}
            </section>
          )}

          <section className="rounded-xl bg-white p-4 shadow-sm">
            <h2 className="pb-1 font-semibold text-slate-900">{t.logTitle}</h2>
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
                  <button className="min-h-8 min-w-8 text-slate-400 hover:text-red-700" aria-label={t.remove}>
                    ×
                  </button>
                </form>
              )}
            />
            <p className="pt-2 text-xs text-slate-500">
              <b className="text-sky-800">A</b> {t.logAuto} · <b className="text-amber-700">T</b> {t.logTap}
            </p>
          </section>

          <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
            <h2 className="font-semibold text-slate-900">{t.quickLog}</h2>
            {isToday && (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {quick.map(([kind, label]) => (
                  <form key={kind} action={addEvent}>
                    <input type="hidden" name="day" value={day} />
                    <input type="hidden" name="kind" value={kind} />
                    <button className={`min-h-14 w-full rounded-lg border font-semibold ${kind === "engine_off" ? "border-sky-900 bg-sky-900 text-white" : "border-slate-300 bg-white text-slate-900"}`}>{label}</button>
                  </form>
                ))}
              </div>
            )}
            <form action={addEvent} className="space-y-2">
              <input type="hidden" name="day" value={day} />
              <div className="flex flex-wrap gap-2">
                <label className="flex-1">
                  <span className="sr-only">{t.lineKind}</span>
                  <select name="kind" className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2">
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
                  <input type="time" name="time" required={!isToday} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" aria-label={t.timeWord} />
                </label>
              </div>
              <label className="block">
                <span className="sr-only">{t.evNote}</span>
                <textarea name="body" rows={2} placeholder={t.notePlaceholder} className="w-full rounded-lg border border-slate-300 p-2" />
              </label>
              <div className="flex items-center justify-between gap-2">
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" name="crewOnly" className="h-5 w-5" /> {t.crewOnly}
                </label>
                <button className="min-h-11 rounded-lg bg-sky-900 px-4 font-semibold text-white">{t.addLine}</button>
              </div>
            </form>
            <p className="text-xs text-slate-500">{isToday ? t.quickLogNote : t.pastDayNote}</p>
          </section>

          <section className="space-y-2 rounded-xl border border-orange-200 bg-orange-50 p-4">
            <h2 className="font-semibold text-slate-900">{t.forFamily}</h2>
            <p className="text-sm text-slate-700">{t.forFamilyNote}</p>
            <Link href={`/journal/new?day=${day}`} className="flex min-h-12 items-center justify-center rounded-lg bg-sky-900 font-semibold text-white">
              {t.makeStep}
            </Link>
          </section>

          <form action={rebuildDay} className="text-center">
            <input type="hidden" name="day" value={day} />
            <button className="min-h-11 text-sm font-semibold text-sky-800 underline">{row ? t.rebuildLog : t.buildLog}</button>
          </form>
        </div>
      </div>
    </main>
  );
}
