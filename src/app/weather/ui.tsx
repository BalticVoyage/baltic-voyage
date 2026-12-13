import Link from "next/link";
import type { Locale, Messages } from "@/lib/i18n";
import { compass, type Reason, type Run, type Verdict } from "@/lib/weather";
import type { Confidence } from "@/lib/planner";

export const VERDICT: Record<Verdict, { cls: string; solid: string; pale: string; ink: string; key: "verdictGo" | "verdictCaution" | "verdictNogo" | "verdictUnknown" }> = {
  go: { cls: "bg-emerald-100 text-emerald-900", solid: "#1f8a4c", pale: "#dcefe3", ink: "#14512e", key: "verdictGo" },
  caution: { cls: "bg-amber-100 text-amber-900", solid: "#b86e00", pale: "#f8e7c2", ink: "#6b4500", key: "verdictCaution" },
  nogo: { cls: "bg-red-100 text-red-900", solid: "#c2412d", pale: "#f6d6cf", ink: "#7d2617", key: "verdictNogo" },
  unknown: { cls: "bg-slate-100 text-slate-600", solid: "#64748b", pale: "#f1f5f9", ink: "#475569", key: "verdictUnknown" },
};

export const CONF: Record<Confidence, { n: number; colour: string; key: "confHigh" | "confMedium" | "confLow" | "confUnknown" }> = {
  high: { n: 3, colour: "#1f8a4c", key: "confHigh" },
  medium: { n: 2, colour: "#b86e00", key: "confMedium" },
  low: { n: 1, colour: "#c2412d", key: "confLow" },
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
    { id: "plan", href: "/weather/plan", label: `1 · ${t.wTabPlan}` },
    { id: "our", href: "/weather", label: `2 · ${t.wTabOurPlan}` },
    { id: "day", href: day ?? null, label: `3 · ${t.wTabDay}` },
  ] as const;
  return (
    <nav className="flex gap-1 rounded-xl bg-sky-950 p-1 text-sm" aria-label={t.weatherTitle}>
      {tabs.map((x) =>
        x.href ? (
          <Link
            key={x.id}
            href={x.href}
            aria-current={active === x.id ? "page" : undefined}
            className={`flex min-h-11 flex-1 items-center justify-center rounded-lg font-medium ${active === x.id ? "bg-white text-sky-950" : "text-sky-100"}`}
          >
            {x.label}
          </Link>
        ) : (
          <span key={x.id} className="flex min-h-11 flex-1 items-center justify-center rounded-lg text-sky-100/50">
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
  return <p className={`text-xs ${stale ? "text-amber-800" : "text-slate-500"}`}>{t.forecastAsOf.replace("{time}", time)}</p>;
}
