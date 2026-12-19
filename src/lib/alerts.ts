import "server-only";
// Forecast alerts: compare the newest forecast with the saved plan and tell the phones that asked,
// only when a planned day gets worse, and never at night (a change found then waits for the morning).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Stage } from "./plan";
import type { Plan, FullSettings } from "./planData";
import type { StageWindows } from "./windows";
import type { Run, Verdict } from "./weather";
import { messagesFor, type Locale } from "./i18n";
import { loadHops, loadStagePlan, stagePlanRows } from "./stagePlans";
import { getState, setState } from "./cronState";
import { sendPush, type PushSub } from "./push";

const RANK: Record<Verdict, number> = { go: 0, caution: 1, nogo: 2, unknown: 3 };
const VKEY = { go: "verdictGo", caution: "verdictCaution", nogo: "verdictNogo", unknown: "verdictUnknown" } as const;
const WIND_STEP = 5;

type Baseline = { verdict: Verdict; wind: number; gust: number };
type Change = { stage: Stage; toName: string; date: string; was: Baseline; now: Baseline; verdictChanged: boolean; windChanged: boolean };

const dayLabel = (date: string, locale: Locale) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

/** The run of that day closest to the saved departure (else the day's best). */
function runFor(w: StageWindows, date: string, departure: string | null): Run | undefined {
  const d = w.days.find((x) => x.day.date === date);
  if (!d) return undefined;
  if (departure) {
    const t = Date.parse(departure) / 1000;
    const near = [...d.runs].sort((a, b) => Math.abs(a.departure - t) - Math.abs(b.departure - t))[0];
    if (near && Math.abs(near.departure - t) <= 3600) return near;
  }
  return d.best;
}

export async function sendForecastAlerts(db: SupabaseClient, plan: Plan, stages: Stage[], windows: (StageWindows | { stage: Stage; failed: true })[], s: FullSettings) {
  const ok = windows.filter((w): w is StageWindows => !("failed" in w));
  const { data: subRows } = await db.from("push_subscriptions").select("*");
  const subs = (subRows ?? []) as PushSub[];
  if (!subs.length || !ok.length) return { subs: subs.length, changes: 0, sent: 0 };

  const rows = stagePlanRows(db, plan.id);
  const [saved0, hops] = await Promise.all([loadStagePlan(db, plan.id, stages, rows), loadHops(db, plan.id, stages, rows)]);
  // Every saved day: whole stages (or their rest after a fallback harbour), and days that end at a fallback harbour.
  const planned = [
    ...[...saved0].map(([index, row]) => ({ index, row, key: `${row.fromWp}|${row.day}`, stopId: null as string | null, toName: null as string | null })),
    ...hops.map((h) => ({ index: h.stage, row: h, key: `${h.fromWp}|${h.day}|${h.stopId}`, stopId: h.stopId, toName: h.stopName })),
  ];
  const offset = ok[0].fromOffset;
  const today = new Date((Date.now() / 1000 + offset) * 1000).toISOString().slice(0, 10);
  const sent0 = (await getState<Record<string, Baseline>>(db, "alert_baseline")) ?? {};
  const baseline: Record<string, Baseline> = {};
  const changes: Change[] = [];
  const hour = new Date((Date.now() / 1000 + offset) * 1000).getUTCHours();
  const quiet = hour >= 22 || hour < 7;
  for (const { index, row, key, stopId, toName } of planned) {
    if (row.day < today) continue;
    const w0 = ok.find((x) => x.stage.index === index);
    const sp = stopId ? w0?.stops?.find((x) => x.id === stopId) : undefined;
    if (stopId && !sp) continue;
    const w = sp && w0 ? ({ ...w0, days: sp.to } as StageWindows) : w0;
    const r = w && runFor(w, row.day, row.departure);
    if (!w || !r || r.verdict === "unknown") continue;
    const was: Baseline = sent0[key] ?? { verdict: (row.verdict as Verdict) ?? "go", wind: row.windKn ?? r.maxWind, gust: row.gustKn ?? r.maxGust };
    const now: Baseline = { verdict: r.verdict, wind: Math.round(r.maxWind), gust: Math.round(r.maxGust) };
    const verdictChanged = RANK[now.verdict] > RANK[was.verdict];
    const windChanged = now.wind - was.wind >= WIND_STEP || now.gust - was.gust >= WIND_STEP;
    const better = RANK[now.verdict] < RANK[was.verdict] || was.wind - now.wind >= WIND_STEP || was.gust - now.gust >= WIND_STEP;
    // Worse: tell (unless at night, then keep the old baseline so it is told in the morning).
    // Better: quietly move the baseline, so a later worsening is measured from the better forecast.
    if ((verdictChanged || windChanged) && !quiet) {
      baseline[key] = now;
      changes.push({ stage: w.stage, toName: toName ?? w.stage.to.name, date: row.day, was, now, verdictChanged, windChanged });
    } else baseline[key] = better && !(verdictChanged || windChanged) ? now : was;
  }
  await setState(db, "alert_baseline", baseline);

  let sent = 0;
  for (const c of changes) {
    sent += await sendPush(db, subs, (sub) => {
      const wantVerdict = sub.prefs.verdict !== false && c.verdictChanged;
      const wantWind = sub.prefs.wind !== false && c.windChanged;
      if (!wantVerdict && !wantWind) return null;
      const t = messagesFor(sub.locale as Locale);
      const parts = [`${c.stage.from.name} → ${c.toName}`];
      if (c.verdictChanged) parts.push(`${t[VKEY[c.was.verdict]]} → ${t[VKEY[c.now.verdict]]}`);
      if (Math.abs(c.now.wind - c.was.wind) >= WIND_STEP) parts.push(t.alertWind.replace("{v}", String(c.now.wind)).replace("{w}", String(Math.round(c.was.wind))));
      if (Math.abs(c.now.gust - c.was.gust) >= WIND_STEP) parts.push(t.alertGust.replace("{v}", String(c.now.gust)).replace("{w}", String(Math.round(c.was.gust))));
      return { title: t.alertChanged.replace("{day}", dayLabel(c.date, sub.locale as Locale)), body: parts.join(" · "), url: `/weather/plan?day=${c.date}`, tag: `wx-${c.stage.index}-${c.date}` };
    });
  }

  return { subs: subs.length, changes: changes.length, sent, quiet, settings: s.weatherReachDays };
}
