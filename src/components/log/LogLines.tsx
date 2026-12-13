import type { Locale, Messages } from "@/lib/i18n";
import { compass } from "@/lib/weather";
import { clockAt } from "@/lib/tz";
import { latLon, type Line } from "@/lib/logView";

export const EVENT_KEY = {
  engine_on: "evEngineOn",
  engine_off: "evEngineOff",
  sails_up: "evSailsUp",
  sails_down: "evSailsDown",
  reef: "evReef",
  sighting: "evSighting",
  crew: "evCrew",
  note: "evNote",
} as const;

/** The log as lines: time, automatic (A) or tapped (T), what happened. */
export function LogLines({ lines, tz, from, to, t, locale, remove }: { lines: Line[]; tz: string; from: string | null; to: string | null; t: Messages; locale: Locale; remove?: (id: string) => React.ReactNode }) {
  if (!lines.length) return <p className="text-sm text-slate-500">{t.logNoLines}</p>;
  return (
    <ol className="text-sm">
      {lines.map((l, i) => {
        let text = "";
        let sub = "";
        if (l.kind === "left") text = t.logLeft.replace("{h}", from ?? "?");
        else if (l.kind === "arrived") text = t.logArrived.replace("{h}", to ?? "?");
        else if (l.kind === "hour" && l.hour) {
          const h = l.hour;
          text = [latLon(h.lat, h.lon), h.cog != null ? `${String(Math.round(h.cog)).padStart(3, "0")}°` : null, h.sog != null ? `${h.sog.toFixed(1)} kn` : null].filter(Boolean).join(" · ");
          sub = [h.wind != null ? `${t.windWord} ${h.dir != null ? compass(h.dir, locale) + " " : ""}${Math.round(h.wind)} kn` : null, h.wave != null ? `${t.wavesWord} ${h.wave.toFixed(1)} m` : null].filter(Boolean).join(", ");
        } else {
          text = t[EVENT_KEY[l.kind as keyof typeof EVENT_KEY] ?? "evNote"];
          sub = l.body ?? "";
        }
        return (
          <li key={`${l.at}-${i}`} className="grid grid-cols-[3rem_1.25rem_minmax(0,1fr)_auto] items-start gap-1 border-t border-slate-100 py-1.5">
            <span className="font-semibold tabular-nums">{clockAt(l.at, tz)}</span>
            <span className={`pt-0.5 text-xs font-bold ${l.src === "auto" ? "text-sky-800" : "text-amber-700"}`} title={l.src === "auto" ? t.logAuto : t.logTap}>
              {l.src === "auto" ? "A" : "T"}
            </span>
            <span>
              {text}
              {l.crewOnly && <span className="ml-1 rounded bg-slate-100 px-1 text-xs text-slate-600">{t.crewOnly}</span>}
              {sub && <span className="block text-xs text-slate-500">{sub}</span>}
            </span>
            {remove && l.id ? remove(l.id) : <span />}
          </li>
        );
      })}
    </ol>
  );
}
