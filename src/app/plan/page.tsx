import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages, type Messages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { VoyageMap } from "@/components/VoyageMap";
import { toMapRoute } from "@/lib/mapRoute";
import { mergeNotes, noteText, warningSpots } from "@/lib/legNotes";
import { loadPlans, loadSettings } from "@/lib/planData";
import { buildStages, progressAlongRoute, summarise, type PlanSummary } from "@/lib/plan";
import { StageList } from "@/components/plan/StageList";
import { SettingsForm } from "@/components/plan/SettingsForm";
import { MakeActiveButton } from "@/components/plan/MakeActiveButton";
import { FixedDates } from "@/components/plan/FixedDates";
import { indicativeSchedule, type TripEvent } from "@/lib/schedule";

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan: planParam } = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", auth.user?.id ?? "").maybeSingle();
  const isCrew = me?.role === "crew";

  const [settings, plans, trackRes, eventsRes] = await Promise.all([
    loadSettings(supabase),
    loadPlans(supabase),
    supabase.rpc("track_points", { p_bucket_minutes: 30 }),
    supabase.from("trip_events").select("id, title, starts, ends, kind, destination").order("starts"),
  ]);
  const events = (eventsRes.data ?? []) as TripEvent[];
  if (!settings || plans.length === 0) {
    return (
      <main className="flex min-h-dvh flex-col">
        <Header t={t} locale={locale} active="plan" />
        <p className="p-6 text-slate-600">No plan yet.</p>
      </main>
    );
  }

  const track = (trackRes.data ?? []).map((p: { recorded_at: string; lat: number; lon: number; speed_kn: number | null }) => ({ t: p.recorded_at, lat: p.lat, lon: p.lon, kn: p.speed_kn }));
  const now = new Date();
  const computed = plans.map((p) => {
    const stages = buildStages(p.waypoints, settings);
    const progress = progressAlongRoute(p.waypoints, track, settings);
    return { plan: p, stages, progress, summary: summarise(stages, p.waypoints, settings, progress.nm, now) };
  });
  const selected = computed.find((c) => c.plan.id === planParam) ?? computed.find((c) => c.plan.isActive) ?? computed[0];
  const routes = computed.map((c) => toMapRoute(c.plan, c === selected, c === selected ? warningSpots(c.plan.waypoints, t) : []));
  // Indicative dates from the plan settings: from the start, or from today and the next stage once under way.
  const todayDay = now.toISOString().slice(0, 10);
  const underway = todayDay > settings.startDate;
  const nextStage = selected.stages.findIndex((st) => st.endNm > selected.summary.progressNm + 1);
  const schedule = indicativeSchedule(selected.stages, settings, events, underway ? todayDay : settings.startDate, underway ? Math.max(0, nextStage) : 0);
  const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const sortedEvents = [...events].sort((a, b) => a.starts.localeCompare(b.starts));
  const pins = schedule.events.map((p) => ({
    lat: p.at.lat,
    lon: p.at.lon,
    label: `${sortedEvents.findIndex((e) => e.id === p.event.id) + 1} 💍`,
    text: `${p.event.title}: ${shortDay(p.event.starts)} – ${shortDay(p.event.ends)} · ${p.at.name}`,
  }));
  const eventAtStage = new Map<number, string>();
  for (const p of schedule.events) if (p.stagesDone > 0) eventAtStage.set(p.stagesDone - 1, p.event.title);
  const daysToStart = Math.ceil((Date.parse(`${settings.startDate}T00:00:00Z`) - now.getTime()) / 86_400_000);

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="plan" />
      <div className="mx-auto w-full max-w-3xl space-y-4 p-3 pb-16">
        <div className="grid gap-2 sm:grid-cols-2">
          {computed.map((c) => (
            <Link
              key={c.plan.id}
              href={`/plan?plan=${c.plan.id}`}
              className={`rounded-xl border-2 bg-white p-3 shadow-sm ${c === selected ? "" : "border-transparent opacity-80"}`}
              style={c === selected ? { borderColor: c.plan.color } : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold" style={{ color: c.plan.color }}>
                  {c.plan.name}
                </p>
                {c.plan.isActive && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{t.activePlan}</span>}
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {Math.round(c.summary.totalNm)} nm · {c.summary.stages} {t.stagesCount} · {t.buffer} {fmtDays(c.summary.slackDays)}
              </p>
              <StatusBadge s={c.summary} t={t} />
            </Link>
          ))}
        </div>

        <div className="relative h-[45vh] overflow-hidden rounded-xl shadow-sm">
          <VoyageMap track={track} routes={routes} fit="routes" pins={pins} />
        </div>
        <p className="text-xs text-slate-500">{t.routedNote}</p>
        {selected.plan.description && <p className="text-sm text-slate-700">{selected.plan.description}</p>}
        {isCrew && !selected.plan.isActive && <MakeActiveButton planId={selected.plan.id} label={t.makeActive} />}

        <SummaryCards s={selected.summary} t={t} daysToStart={daysToStart} />

        <FixedDates
          schedule={schedule}
          events={events}
          start={settings.startDate}
          end={settings.endDate}
          color={selected.plan.color}
          stagesTotal={selected.stages.length}
          settings={settings}
          isCrew={isCrew}
          locale={locale}
          t={t}
        />

        <section>
          <h2 className="mb-2 text-lg font-semibold text-sky-950">{t.stagesTitle}</h2>
          <StageList
            stages={selected.stages.map((st) => ({
              index: st.index,
              from: st.from.name,
              to: st.to.name,
              toId: st.to.id,
              nm: st.nm,
              hours: st.hours,
              mode: st.mode,
              status: st.status,
              stayNights: st.to.stayNights,
              done: st.endNm <= selected.summary.progressNm + 1,
              notes: mergeNotes(st.notes).map((n) => noteText(n, t)),
              manual: st.manual,
              date: schedule.arrivals[st.index] ? shortDay(schedule.arrivals[st.index]!) : undefined,
              event: eventAtStage.get(st.index),
            }))}
            isCrew={isCrew}
            labels={{ longDay: t.longDay, overMax: t.overMax, hours: t.hours, stayNights: t.stayNights, notRouted: t.notRouted }}
          />
        </section>

        {isCrew && <SettingsForm settings={settings} locale={locale} labels={{ title: t.settingsTitle, save: t.save, saved: t.saved }} />}
      </div>
    </main>
  );
}

const fmtDays = (d: number) => `${d >= 0 ? "" : "−"}${Math.abs(d).toFixed(0)} d`;

function StatusBadge({ s, t }: { s: PlanSummary; t: Messages }) {
  const map = {
    good: ["bg-emerald-100 text-emerald-800", t.statusGood],
    tight: ["bg-amber-100 text-amber-800", t.statusTight],
    behind: ["bg-red-100 text-red-800", t.statusBehind],
  } as const;
  const [cls, label] = map[s.status];
  return <span className={`mt-2 inline-block rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}

function SummaryCards({ s, t, daysToStart }: { s: PlanSummary; t: Messages; daysToStart: number }) {
  const card = (label: string, value: string, hint?: string) => (
    <div className="rounded-xl bg-white p-3 shadow-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-xl font-semibold text-sky-950">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
  const started = s.elapsedDays > 0;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {card(t.totalDistance, `${Math.round(s.totalNm)} nm`, `${s.stages} ${t.stagesCount} · ${t.longDay} ${s.longStages} · ${t.overMax} ${s.tooLongStages}`)}
      {card(t.progress, `${Math.round(s.progressNm)} nm`, `${t.remaining} ${Math.round(s.remainingNm)} nm`)}
      {started ? card(t.daysLeft, `${s.remainingDays}`, `/ ${s.tripDays}`) : card(t.startsIn, `${daysToStart} ${t.days}`, `${s.tripDays} ${t.days}`)}
      {card(t.buffer, fmtDays(s.slackDays), t.bufferHint)}
      {card(t.pace, `${s.nmPerSailingDay.toFixed(1)} nm`, t.neededPerDay)}
      {started && card(t.pace, `${Math.abs(s.aheadDays).toFixed(1)} d`, s.aheadDays >= 0 ? t.ahead : t.behind)}
    </div>
  );
}
