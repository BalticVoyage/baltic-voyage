// Time zone at the boat. The voyage stays in two zones: CET/CEST (Denmark, Sweden, Germany, Poland)
// and EET/EEST (Finland incl. Åland, the Baltic states). Good enough for log days; not a general lookup.
export function tzFor(lat: number, lon: number): string {
  return lon > 20.5 || (lat > 59.6 && lon > 19.2) ? "Europe/Helsinki" : "Europe/Copenhagen";
}

const fmt = new Map<string, Intl.DateTimeFormat>();
function parts(unixS: number, tz: string) {
  let f = fmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fmt.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(unixS * 1000)).map((x) => [x.type, x.value]));
  return p as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
}

/** Local date (YYYY-MM-DD) of a moment. */
export function localDate(unixS: number, tz: string): string {
  const p = parts(unixS, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Seconds to add to UTC to get local time at that moment. */
export function offsetS(unixS: number, tz: string): number {
  const p = parts(unixS, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000;
  return Math.round((asUtc - Math.floor(unixS)) / 60) * 60;
}

/** Unix time of local midnight starting `day`. */
export function dayStart(day: string, tz: string): number {
  const guess = Date.parse(`${day}T00:00:00Z`) / 1000;
  return guess - offsetS(guess - offsetS(guess, tz), tz);
}

/** HH:MM local. */
export const clockAt = (unixS: number, tz: string) => {
  const p = parts(unixS, tz);
  return `${p.hour}:${p.minute}`;
};
