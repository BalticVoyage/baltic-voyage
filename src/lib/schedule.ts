// Indicative day-by-day schedule from the planning assumptions (one stage per sailing day,
// harbour days per week, max days in a row, planned nights, fixed dates). No weather: it shows
// roughly where the boat will be on a given date, e.g. for a wedding.
import type { Stage } from "./plan";

export type TripEvent = { id: string; title: string; starts: string; ends: string; kind: "away" | "harbour"; destination: string | null };
export type Place = { name: string; lat: number; lon: number };
export type SchedDay = { date: string; kind: "sail" | "rest" | "stay" | "event"; at: Place; stage?: number; event?: string };
export type Schedule = {
  days: SchedDay[];
  /** Arrival date per stage index (null when it does not fit before the end of the list). */
  arrivals: (string | null)[];
  home: string | null;
  /** Where the boat is on the first day of each event. */
  events: { event: TripEvent; at: Place; dayOfTrip: number; stagesDone: number }[];
};
type Settings = { startDate: string; endDate: string; harbourDaysPerWeek: number; maxDaysInARow: number };

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const place = (w: Place): Place => ({ name: w.name, lat: w.lat, lon: w.lon });

/**
 * From `from` (default the start date) and stage `first` on. Harbour days come every time
 * `harbourDaysPerWeek / 7` adds up to a whole day or after `maxDaysInARow` sailing days in a row;
 * days of a fixed event count as harbour days too.
 */
export function indicativeSchedule(stages: Stage[], s: Settings, events: TripEvent[], from = s.startDate, first = 0): Schedule {
  const days: SchedDay[] = [];
  const arrivals: (string | null)[] = stages.map(() => null);
  const rate = Math.max(0, Math.min(6, s.harbourDaysPerWeek)) / 7;
  const maxRow = Math.max(1, s.maxDaysInARow);
  let k = first;
  let at = place(stages[Math.max(0, first - 1)]?.[first > 0 ? "to" : "from"] ?? { name: "", lat: 0, lon: 0 });
  let owed = 0;
  let row = 0;
  let stay = 0;
  const limit = addDays(s.endDate, 90);
  for (let date = from; k < stages.length && date <= limit; date = addDays(date, 1)) {
    owed += rate;
    const ev = events.find((e) => e.starts <= date && date <= e.ends);
    if (ev) {
      days.push({ date, kind: "event", at, event: ev.id });
      owed = Math.max(0, owed - 1);
      row = 0;
    } else if (stay > 0) {
      days.push({ date, kind: "stay", at });
      stay--;
      owed = Math.max(0, owed - 1);
      row = 0;
    } else if (row >= maxRow || owed >= 1) {
      days.push({ date, kind: "rest", at });
      owed = Math.max(0, owed - 1);
      row = 0;
    } else {
      const st = stages[k];
      at = place(st.to);
      days.push({ date, kind: "sail", at, stage: k });
      arrivals[k] = date;
      stay = st.to.stayNights ?? 0;
      row++;
      k++;
    }
  }
  const home = k >= stages.length ? (days.findLast((d) => d.kind === "sail")?.date ?? null) : null;
  const start = Date.parse(`${s.startDate}T00:00:00Z`);
  const placed = events
    .map((event) => {
      const d = days.find((x) => x.date === event.starts);
      if (!d) return null;
      const stagesDone = days.filter((x) => x.kind === "sail" && x.date < event.starts).length + first;
      return { event, at: d.at, dayOfTrip: Math.round((Date.parse(`${event.starts}T00:00:00Z`) - start) / 86_400_000) + 1, stagesDone };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return { days, arrivals, home, events: placed };
}
