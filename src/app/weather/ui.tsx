import Link from "next/link";
import type { Locale, Messages } from "@/lib/i18n";
import { compass, type Reason, type Run, type Verdict } from "@/lib/weather";
import type { Confidence } from "@/lib/planner";
import type { WindMapLabels } from "@/components/WindMap";

export const VERDICT: Record<Verdict, { cls: string; solid: string; pale: string; ink: string; key: "verdictGo" | "verdictCaution" | "verdictNogo" | "verdictUnknown" }> = {
  go: { cls: "bg-go-pale text-go", solid: "#1f7a63", pale: "#e3f1ec", ink: "#155c4c", key: "verdictGo" },
  caution: { cls: "bg-caution-pale text-caution", solid: "#a86d0a", pale: "#fbf0d9", ink: "#7a4e00", key: "verdictCaution" },
  nogo: { cls: "bg-nogo-pale text-nogo", solid: "#b23a2a", pale: "#fbe4e1", ink: "#8e1b12", key: "verdictNogo" },
  unknown: { cls: "bg-rest-pale text-muted", solid: "#4a5d78", pale: "#eef1f5", ink: "#4a5d78", key: "verdictUnknown" },
};

export const CONF: Record<Confidence, { n: number; colour: string; key: "confHigh" | "confMedium" | "confLow" | "confUnknown" }> = {
  high: { n: 3, colour: "#1f7a63", key: "confHigh" },
  medium: { n: 2, colour: "#a86d0a", key: "confMedium" },
  low: { n: 1, colour: "#b23a2a", key: "confLow" },
  unknown: { n: 0, colour: "#94a3b8", key: "confUnknown" },
};

export function ConfDots({ c, t, label = false }: { c: Confidence; t: Messages; label?: boolean }) {
  const x = CONF[c];
  return (
    <span className="inline-flex items-center gap-1.5" title={t[x.key]}>
      <span className="inline-flex gap-0.5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-2 w-2 rounded-full" style={{ background: i < x.n ? x.colour : "#cbd5e1" }} />
        ))}
      </span>
      {label ? <span>{t[x.key]}</span> : <span className="sr-only">{t[x.key]}</span>}
    </span>
  );
}

export const clock = (unix: number, offset: number) => new Date((unix + offset) * 1000).toISOString().slice(11, 16);
/** "09:00–14:20", with "+1" when the arrival is on a later (local) day. */
export function span(r: Run, from: number, to: number) {
  const days = Math.floor((r.arrival + to) / 86400) - Math.floor((r.departure + from) / 86400);
  return `${clock(r.departure, from)}–${clock(r.arrival, to)}${days > 0 ? ` +${days}` : ""}`;
}
export const dayLabel = (date: string, locale: Locale, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric" }) =>
  new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

export function reasonText(r: Reason, t: Messages): string {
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

export function windText(r: Run, t: Messages, locale: Locale) {
  if (r.motorHours > r.hours * 0.6) return `${compass(r.avgDir, locale)} ${r.avgWind.toFixed(0)} (${r.maxGust.toFixed(0)}) kn · ⚙️ ${t.motoring}`;
  return `${compass(r.avgDir, locale)} ${r.avgWind.toFixed(0)} (${r.maxGust.toFixed(0)}) kn · ${t[r.pointOfSail]}${r.maxWave != null ? ` · ${r.maxWave.toFixed(1)} m` : ""}`;
}

export function WeatherTabs({ t, active, day }: { t: Messages; active: "plan" | "our" | "day"; day?: string }) {
  const tabs = [
    { id: "plan", href: "/weather/plan", label: t.wTabPlan },
    { id: "our", href: "/weather", label: t.wTabOurPlan },
    { id: "day", href: day ?? null, label: t.wTabDay },
  ] as const;
  return (
    <nav className="flex self-start rounded-full border border-rule p-[3px] text-sm" aria-label={t.weatherTitle}>
      {tabs.map((x) =>
        x.href ? (
          <Link
            key={x.id}
            href={x.href}
            aria-current={active === x.id ? "page" : undefined}
            className={`flex min-h-9 items-center rounded-full px-4 ${active === x.id ? "bg-ink font-bold text-white" : "text-ink"}`}
          >
            {x.label}
          </Link>
        ) : (
          <span key={x.id} className="flex min-h-9 items-center px-4 text-muted/60">
            {x.label}
          </span>
        ),
      )}
    </nav>
  );
}

/** "Forecast from …"; amber when the saved forecast is older than 4 h (Open-Meteo refused meanwhile). */
export function AsOf({ at, stale, t, locale }: { at: number | null; stale?: boolean; t: Messages; locale: Locale }) {
  if (!at) return null;
  const time = new Date(at * 1000).toLocaleString(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });
  return <p className={`text-[13px] ${stale ? "text-caution" : "text-muted"}`}>{t.forecastAsOf.replace("{time}", time)}</p>;
}

/** Small rounded verdict label, as on the chart boards. */
export function Pill({ tone, children }: { tone: "go" | "caution" | "nogo" | "rest" | "plum"; children: React.ReactNode }) {
  const cls = { go: "bg-go-pale text-go", caution: "bg-caution-pale text-caution", nogo: "bg-nogo-pale text-nogo", rest: "bg-rest-pale text-ink", plum: "bg-plum text-white" }[tone];
  return <span className={`rounded-full px-2.5 py-1 text-[13px] font-bold whitespace-nowrap ${cls}`}>{children}</span>;
}

/** Texts for the wind map and its hour-by-hour rows. */
export const windMapLabels = (t: Messages): WindMapLabels => ({
  play: t.playPassage,
  pause: t.pause,
  boat: t.boat,
  wind: t.windWord,
  angle: t.angle,
  gust: t.gustWord,
  sailing: t.sailing,
  motoring: t.motoring,
  inHarbour: t.inHarbour,
  arrived: t.arrived,
  legend: t.windLegend,
  hourly: t.hourlyTitle,
  hourlyHint: t.hourlyHint,
  time: t.timeWord,
  course: t.courseWord,
  boatSpeed: t.boatSpeed,
  from: t.windFrom,
  motor: t.motorWord,
  starboard: t.starboardTack,
  port: t.portTack,
  points: { beat: t.posBeat, closeHauled: t.posCloseHauled, beamReach: t.posBeamReach, broadReach: t.posBroadReach, run: t.posRun },
  courseDeg: t.courseDeg,
  portSide: t.portSide,
  starboardSide: t.starboardSide,
  gybeAround: t.gybeAround,
  tackAround: t.tackAround,
  steadySide: t.steadySide,
});
