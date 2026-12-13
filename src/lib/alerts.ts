import "server-only";
// Forecast alerts: compare the newest forecast with the saved plan and tell the phones that asked.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Stage } from "./plan";
import type { Plan, FullSettings } from "./planData";
import type { StageWindows } from "./windows";
import type { Run, Verdict } from "./weather";
import { compass } from "./weather";
import { messagesFor, type Locale } from "./i18n";
import { loadStagePlan } from "./stagePlans";
import { getState, setState } from "./cronState";
import { sendPush, type PushSub } from "./push";

const RANK: Record<Verdict, number> = { go: 0, caution: 1, nogo: 2, unknown: 3 };
const VKEY = { go: "verdictGo", caution: "verdictCaution", nogo: "verdictNogo", unknown: "verdictUnknown" } as const;
const WIND_STEP = 5;

type Baseline = { verdict: Verdict; wind: number; gust: number };
type Change = { stage: Stage; date: string; was: Baseline; now: Baseline; verdictChanged: boolean; windChanged: boolean };

const clock = (unix: number, offset: number) => new Date((unix + offset) * 1000).toISOString().slice(11, 16);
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

  const saved = await loadStagePlan(db, plan.id, stages);
  const offset = ok[0].fromOffset;
  const today = new Date((Date.now() / 1000 + offset) * 1000).toISOString().slice(0, 10);
  const sent0 = (await getState<Record<string, Baseline>>(db, "alert_baseline")) ?? {};
  const baseline: Record<string, Baseline> = {};
  const changes: Change[] = [];
  for (const [index, row] of saved) {
    if (row.day < today) continue;
    const w = ok.find((x) => x.stage.index === index);
    const r = w && runFor(w, row.day, row.departure);
    if (!w || !r || r.verdict === "unknown") continue;
    const key = `${row.fromWp}|${row.day}`;
    const was: Baseline = sent0[key] ?? { verdict: (row.verdict as Verdict) ?? "go", wind: row.windKn ?? r.maxWind, gust: row.gustKn ?? r.maxGust };
    const now: Baseline = { verdict: r.verdict, wind: Math.round(r.maxWind), gust: Math.round(r.maxGust) };
    const verdictChanged = RANK[now.verdict] !== RANK[was.verdict];
    const windChanged = Math.abs(now.wind - was.wind) >= WIND_STEP || Math.abs(now.gust - was.gust) >= WIND_STEP;
    baseline[key] = verdictChanged || windChanged ? now : was;
    if (verdictChanged || windChanged) changes.push({ stage: w.stage, date: row.day, was, now, verdictChanged, windChanged });
  }
  await setState(db, "alert_baseline", baseline);

  let sent = 0;
  for (const c of changes) {
    sent += await sendPush(db, subs, (sub) => {
      const wantVerdict = sub.prefs.verdict !== false && c.verdictChanged;
      const wantWind = sub.prefs.wind !== false && c.windChanged;
      if (!wantVerdict && !wantWind) return null;
      const t = messagesFor(sub.locale as Locale);
      const parts = [`${c.stage.from.name} → ${c.stage.to.name}`];
      if (c.verdictChanged) parts.push(`${t[VKEY[c.was.verdict]]} → ${t[VKEY[c.now.verdict]]}`);
      if (Math.abs(c.now.wind - c.was.wind) >= WIND_STEP) parts.push(t.alertWind.replace("{v}", String(c.now.wind)).replace("{w}", String(Math.round(c.was.wind))));
      if (Math.abs(c.now.gust - c.was.gust) >= WIND_STEP) parts.push(t.alertGust.replace("{v}", String(c.now.gust)).replace("{w}", String(Math.round(c.was.gust))));
      return { title: t.alertChanged.replace("{day}", dayLabel(c.date, sub.locale as Locale)), body: parts.join(" · "), url: `/weather/day?stage=${c.stage.index + 1}&date=${c.date}`, tag: `wx-${c.stage.index}-${c.date}` };
    });
  }

  // Morning summary, once a day after 07:00 at the boat.
  const hour = new Date((Date.now() / 1000 + offset) * 1000).getUTCHours();
  const morningDone = (await getState<{ date: string }>(db, "morning"))?.date === today;
  let morning = 0;
  if (hour >= 7 && hour < 11 && !morningDone) {
    await setState(db, "morning", { date: today });
    const todayStages = [...saved.entries()].filter(([, r]) => r.day === today).map(([i]) => i);
    const first = ok.find((w) => w.stage.index === (todayStages[0] ?? ok[0].stage.index));
    morning = await sendPush(db, subs.filter((x) => x.prefs.morning), (sub) => {
      const t = messagesFor(sub.locale as Locale);
      const title = t.morningTitle.replace("{day}", dayLabel(today, sub.locale as Locale));
      if (first && todayStages.length) {
        const r = runFor(first, today, saved.get(first.stage.index)?.departure ?? null);
        if (r) return { title, body: `${first.stage.from.name} → ${first.stage.to.name}, ${clock(r.departure, first.fromOffset)}: ${compass(r.avgDir, sub.locale as Locale)} ${Math.round(r.avgWind)} (${Math.round(r.maxGust)}) kn · ${t[VKEY[r.verdict]]}`, url: `/weather/day?stage=${first.stage.index + 1}&date=${today}` };
      }
      const w = ok[0];
      const k = w.hourly.times.findIndex((x) => x >= Date.now() / 1000 + 5 * 3600);
      const wind = k >= 0 ? `${compass(w.hourly.dir[k] ?? 0, sub.locale as Locale)} ${Math.round(w.hourly.wind[k] ?? 0)} (${Math.round(w.hourly.gust[k] ?? 0)}) kn` : "";
      return { title, body: t.morningStay.replace("{h}", w.stage.from.name).replace("{wind}", wind), url: "/weather" };
    });
  }
  return { subs: subs.length, changes: changes.length, sent, morning, settings: s.weatherReachDays };
}
