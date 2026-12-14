import type { Messages } from "@/lib/i18n";
import type { Schedule, TripEvent } from "@/lib/schedule";
import { nearestAirport } from "@/lib/airports";
import { addTripEvent, deleteTripEvent } from "@/app/plan/actions";

const EVENT = "#6d28d9";
const REST = "#cbd5e1";
const DAY = 86_400_000;

/**
 * Fixed dates on an indicative timeline of the trip: one cell per day (sailing, harbour day, fixed
 * date), numbered badges for the events, and a card per event with the harbour and the nearest airport.
 */
export function FixedDates({
  schedule,
  events,
  start,
  end,
  color,
  stagesTotal,
  settings,
  isCrew,
  locale,
  t,
}: {
  schedule: Schedule;
  events: TripEvent[];
  start: string;
  end: string;
  color: string;
  stagesTotal: number;
  settings: { harbourDaysPerWeek: number; maxDaysInARow: number };
  isCrew: boolean;
  locale: string;
  t: Messages;
}) {
  const last = [end, schedule.home ?? end, ...events.map((e) => e.ends)].sort().at(-1)!;
  const n = Math.round((Date.parse(last) - Date.parse(start)) / DAY) + 1;
  const byDate = new Map(schedule.days.map((d) => [d.date, d]));
  const dates = Array.from({ length: n }, (_, i) => new Date(Date.parse(start) + i * DAY).toISOString().slice(0, 10));
  const x = (d: string) => ((Date.parse(d) - Date.parse(start)) / DAY / n) * 100;
  const fmt = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { ...o, timeZone: "UTC" });
  const months = dates.filter((d) => d.endsWith("-01"));
  const sorted = [...events].sort((a, b) => a.starts.localeCompare(b.starts));
  const num = new Map(sorted.map((e, i) => [e.id, i + 1]));
  const lateBy = schedule.home ? Math.round((Date.parse(schedule.home) - Date.parse(end)) / DAY) : null;

  return (
    <section className="space-y-3 rounded-xl bg-white p-3 shadow-sm" aria-labelledby="fixed-dates">
      <div>
        <h2 id="fixed-dates" className="text-lg font-semibold text-sky-950">
          {t.fixedDatesTitle}
        </h2>
        <p className="text-xs text-slate-600">{t.fixedDatesHint.replace("{h}", String(settings.harbourDaysPerWeek)).replace("{n}", String(settings.maxDaysInARow))}</p>
      </div>

      <div className="pt-5">
        <div className="relative">
          {sorted.map((e) => (
            <span
              key={e.id}
              className="absolute -top-5 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full text-[10px] font-bold text-white"
              style={{ left: `${x(e.starts) + 50 / n}%`, background: EVENT }}
              aria-hidden
            >
              {num.get(e.id)}
            </span>
          ))}
          <div className="flex h-5 overflow-hidden rounded" role="img" aria-label={t.fixedDatesTitle}>
            {dates.map((d) => {
              const k = byDate.get(d)?.kind;
              const bg = k === "sail" ? color : k === "event" ? EVENT : k ? REST : "transparent";
              return <span key={d} className="h-full flex-1" style={{ background: bg, borderRight: n < 160 ? "1px solid #fff" : undefined }} title={`${fmt(d)}${byDate.get(d) ? ` · ${byDate.get(d)!.at.name}` : ""}`} />;
            })}
          </div>
          {/* end of the planned trip */}
          <span className="absolute -top-1 -bottom-1 w-0.5 bg-slate-900" style={{ left: `${x(end) + 100 / n}%` }} aria-hidden />
        </div>
        <div className="relative mt-1 h-4 text-[10px] text-slate-500">
          {months.map((m) => (
            <span key={m} className="absolute -translate-x-1/2" style={{ left: `${x(m)}%` }}>
              {fmt(m, { month: "short" })}
            </span>
          ))}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700">
          <Key c={color} label={t.keySail} />
          <Key c={REST} label={t.keyHarbour} />
          <Key c={EVENT} label={t.keyFixed} />
          <span className="flex items-center gap-1">
            <span className="h-3 w-0.5 bg-slate-900" />
            {t.keyEnd.replace("{d}", fmt(end))}
          </span>
        </div>
        <p className="mt-2 text-sm text-slate-800">
          {schedule.home ? (
            <>
              {t.homeBy.replace("{d}", fmt(schedule.home, { weekday: "short", day: "numeric", month: "short" }))}{" "}
              <span className={lateBy! > 0 ? "font-semibold text-orange-900" : "text-slate-600"}>
                ({lateBy! > 0 ? t.daysLate.replace("{n}", String(lateBy)) : t.daysSpare.replace("{n}", String(-lateBy!))})
              </span>
            </>
          ) : (
            t.homeNotFit
          )}
        </p>
      </div>

      <ol className="space-y-2">
        {sorted.map((e) => {
          const p = schedule.events.find((x) => x.event.id === e.id);
          const air = p ? nearestAirport(p.at) : null;
          return (
            <li key={e.id} className="flex gap-2 rounded-lg border border-violet-200 bg-violet-50 p-2 text-sm">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: EVENT }}>
                {num.get(e.id)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">{e.title}</p>
                <p className="text-xs text-slate-700">
                  {fmt(e.starts, { weekday: "short", day: "numeric", month: "short" })} – {fmt(e.ends, { weekday: "short", day: "numeric", month: "short" })} ·{" "}
                  {e.kind === "away" ? t.eventAway : t.eventAboard}
                  {e.destination ? ` · → ${e.destination}` : ""}
                </p>
                {p ? (
                  <>
                    <p className="mt-1 text-slate-900">
                      📍 <span className="font-semibold">{p.at.name}</span>{" "}
                      <span className="text-xs text-slate-600">{t.eventWhere.replace("{day}", String(p.dayOfTrip)).replace("{done}", String(p.stagesDone)).replace("{total}", String(stagesTotal))}</span>
                    </p>
                    {air && (
                      <p className="text-xs text-slate-700">
                        ✈️ {t.nearestAirport.replace("{name}", `${air.name} (${air.code})`).replace("{km}", String(Math.round(air.km / 5) * 5 || Math.round(air.km)))}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-xs text-slate-600">{t.eventOutside}</p>
                )}
              </div>
              {isCrew && (
                <form action={deleteTripEvent}>
                  <input type="hidden" name="id" value={e.id} />
                  <button className="min-h-9 min-w-9 text-slate-500 hover:text-red-700" aria-label={t.remove}>
                    ×
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ol>

      {isCrew && (
        <details className="text-sm">
          <summary className="min-h-8 cursor-pointer font-semibold text-sky-900">{t.addFixedDate}</summary>
          <form action={addTripEvent} className="mt-2 grid grid-cols-2 gap-2">
            <label className="col-span-2">
              <span className="block text-xs text-slate-600">{t.eventTitle}</span>
              <input name="title" required maxLength={80} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
            </label>
            <label>
              <span className="block text-xs text-slate-600">{t.fromWord}</span>
              <input type="date" name="starts" required min={start} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
            </label>
            <label>
              <span className="block text-xs text-slate-600">{t.toWord}</span>
              <input type="date" name="ends" min={start} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
            </label>
            <label>
              <span className="block text-xs text-slate-600">{t.eventKind}</span>
              <select name="kind" className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2">
                <option value="away">{t.eventAway}</option>
                <option value="harbour">{t.eventAboard}</option>
              </select>
            </label>
            <label>
              <span className="block text-xs text-slate-600">{t.eventDestination}</span>
              <input name="destination" maxLength={80} className="min-h-11 w-full rounded-lg border border-slate-300 px-2" />
            </label>
            <button className="col-span-2 min-h-11 rounded-lg bg-sky-900 font-semibold text-white">{t.save}</button>
          </form>
        </details>
      )}
    </section>
  );
}

function Key({ c, label }: { c: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="h-3 w-3 rounded-sm" style={{ background: c }} />
      {label}
    </span>
  );
}
