import Link from "next/link";
import { createClient, currentUserId } from "@/lib/supabase/server";
import { getMessages, type Messages } from "@/lib/i18n";
import { VoyageMap } from "@/components/VoyageMap";
import { routeColour, toMapRoute } from "@/lib/mapRoute";
import { mergeNotes, noteText, warningSpots } from "@/lib/legNotes";
import { loadPlans, loadSettings } from "@/lib/planData";
import { buildStages, progressAlongRoute, summarise, type PlanSummary } from "@/lib/plan";
import { StageList } from "@/components/plan/StageList";
import { SettingsForm } from "@/components/plan/SettingsForm";
import { MakeActiveButton } from "@/components/plan/MakeActiveButton";
import { FixedDates } from "@/components/plan/FixedDates";
import { indicativeSchedule, type TripEvent } from "@/lib/schedule";
import { hiddenFallbacks, loadFallbacks } from "@/lib/fallbacks";
import { Fallbacks } from "@/components/plan/Fallbacks";

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan: planParam } = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const auth = { user: await currentUserId().then((id) => (id ? { id } : null)) };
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
      <main className="with-tabs flex min-h-dvh flex-col">
        <p className="p-6 text-muted">No plan yet.</p>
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
  const [fallbacks, hiddenCount] = await Promise.all([loadFallbacks(supabase, selected.plan.id), hiddenFallbacks(supabase, selected.plan.id)]);
  const backups = fallbacks.map((f) => ({ lat: f.lat, lon: f.lon, text: `${t.fbTitle}: ${f.name}` }));
  const daysToStart = Math.ceil((Date.parse(`${settings.startDate}T00:00:00Z`) - now.getTime()) / 86_400_000);

  const endLabel = new Date(`${settings.endDate}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 pt-6 pb-6">
        <header>
          <h1 className="text-[32px] leading-tight font-semibold">{t.theRoute}</h1>
          <p className="mt-1.5 text-[15px] text-muted">
            {t.routeSub
              .replace("{name}", selected.plan.name)
              .replace("{nm}", Math.round(selected.summary.totalNm).toLocaleString(locale))
              .replace("{n}", String(selected.summary.stages))
              .replace("{end}", endLabel)}
          </p>
        </header>

        {computed.length > 1 && (
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t.theRoute}>
            {computed.map((c) => (
              <Link
                key={c.plan.id}
                href={`/plan?plan=${c.plan.id}`}
                role="radio"
                aria-checked={c === selected}
                className={`flex flex-col gap-1 rounded-2xl p-3.5 ${c === selected ? "border-2 border-ink" : "border border-rule"}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-bold">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: routeColour(c === selected) }} aria-hidden="true" />
                    {c.plan.name}
                  </span>
                  <StatusBadge s={c.summary} t={t} />
                </span>
                <span className="text-sm text-muted">
                  {Math.round(c.summary.totalNm)} nm, {c.summary.stages} {t.stagesCount}, {t.buffer} {fmtDays(c.summary.slackDays)}
                  {c.plan.isActive ? `. ${t.activePlan}` : ""}
                </span>
              </Link>
            ))}
          </div>
        )}

        <div className="relative h-[380px] overflow-hidden rounded-2xl bg-mist">
          <VoyageMap track={track} routes={routes} fit="routes" pins={pins} backups={backups} />
        </div>
        <p className="-mt-3 text-xs text-muted">{t.routedNote}</p>
        {selected.plan.description && <p className="text-sm">{selected.plan.description}</p>}
        {isCrew && !selected.plan.isActive && <MakeActiveButton planId={selected.plan.id} label={t.makeActive} />}

        <SummaryCards s={selected.summary} t={t} daysToStart={daysToStart} />

        <FixedDates
          schedule={schedule}
          events={events}
          start={settings.startDate}
          end={settings.endDate}
          color={routeColour(true)}
          stagesTotal={selected.stages.length}
          settings={settings}
          isCrew={isCrew}
          locale={locale}
          t={t}
        />

        <Fallbacks
          legs={selected.stages.map((st) => ({ index: st.index, fromId: st.from.id, from: st.from.name, to: st.to.name, done: st.endNm <= selected.summary.progressNm + 1 }))}
          fallbacks={fallbacks}
          hidden={hiddenCount}
          isCrew={isCrew}
          t={t}
        />

        <section>
          <h2 className="mb-2 text-[22px] font-semibold">{t.stagesTitle}</h2>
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
    good: ["bg-go-pale text-go", t.statusGood],
    tight: ["bg-caution-pale text-caution", t.statusTight],
    behind: ["bg-nogo-pale text-nogo", t.statusBehind],
  } as const;
  const [cls, label] = map[s.status];
  return <span className={`rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ${cls}`}>{label}</span>;
}

function SummaryCards({ s, t, daysToStart }: { s: PlanSummary; t: Messages; daysToStart: number }) {
  const card = (label: string, value: string, hint?: string) => (
    <div className="border-t border-hair pt-2.5">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-0.5 text-2xl font-bold">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
  const started = s.elapsedDays > 0;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
      {card(t.totalDistance, `${Math.round(s.totalNm)} nm`, `${s.stages} ${t.stagesCount} · ${t.longDay} ${s.longStages} · ${t.overMax} ${s.tooLongStages}`)}
      {card(t.progress, `${Math.round(s.progressNm)} nm`, `${t.remaining} ${Math.round(s.remainingNm)} nm`)}
      {started ? card(t.daysLeft, `${s.remainingDays}`, `/ ${s.tripDays}`) : card(t.startsIn, `${daysToStart} ${t.days}`, `${s.tripDays} ${t.days}`)}
      {card(t.buffer, fmtDays(s.slackDays), t.bufferHint)}
      {card(t.pace, `${s.nmPerSailingDay.toFixed(1)} nm`, t.neededPerDay)}
      {started && card(t.pace, `${Math.abs(s.aheadDays).toFixed(1)} d`, s.aheadDays >= 0 ? t.ahead : t.behind)}
    </div>
  );
}
