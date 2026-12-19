import { Suspense } from "react";
import Link from "next/link";
import { createClient, currentUserId } from "@/lib/supabase/server";
import { getMessages, type Locale, type Messages } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { VoyageMap, type TrackPoint } from "@/components/VoyageMap";
import { toMapRoute } from "@/lib/mapRoute";
import { warningSpots } from "@/lib/legNotes";
import { loadPlans, loadSettings, type FullSettings } from "@/lib/planData";
import { buildStages, progressAlongRoute, type Stage, type Waypoint } from "@/lib/plan";
import { nowS, todayStatus, type TodayStatus } from "@/lib/today";
import { clockAt, localDate, tzFor } from "@/lib/tz";
import { POST_COLS, toPosts } from "@/lib/posts";
import { loadHops, loadStagePlan, stagePlanRows, type SavedHop } from "@/lib/stagePlans";
import { windowsFor } from "@/lib/windows";
import { bearing, trueWindAngle } from "@/lib/weather";
import { compass, pointOfSail } from "@/lib/pointOfSail";
import { signOut } from "@/app/login/actions";

const POS_KEY = { beat: "posBeatShort", closeHauled: "posCloseHauled", beamReach: "posBeamReach", broadReach: "posBroadReach", run: "posRun" } as const;

/** Today on board: the chart with our track, where we are on the stage, the next hours, the latest story. */
export default async function Home() {
  const { locale, t } = await getMessages();
  const db = await createClient();
  const auth = { user: await currentUserId().then((id) => (id ? { id } : null)) };
  const [{ data }, plans, settings, { data: postRows }] = await Promise.all([
    db.rpc("track_points", { p_bucket_minutes: 2 }),
    loadPlans(db),
    loadSettings(db),
    db.from("posts").select(POST_COLS).order("created_at", { ascending: false }).limit(1),
  ]);
  const track: TrackPoint[] = (data ?? []).map((p: { recorded_at: string; lat: number; lon: number; speed_kn: number | null }) => ({ t: p.recorded_at, lat: p.lat, lon: p.lon, kn: p.speed_kn }));
  const active = plans.find((p) => p.isActive);
  const routes = active ? [toMapRoute(active, true, warningSpots(active.waypoints, t))] : [];
  const stages = active && settings ? buildStages(active.waypoints, settings) : [];
  const last = track.at(-1);
  const now = nowS();
  const tz = last ? tzFor(last.lat, last.lon) : stages[0] ? tzFor(stages[0].from.lat, stages[0].from.lon) : "Europe/Copenhagen";
  const today = localDate(now, tz);
  const progressNm = active && settings && track.length ? progressAlongRoute(active.waypoints, track, settings).nm : 0;
  const status: TodayStatus | null = settings
    ? todayStatus({ stages, progressNm, last: last ? { t: Date.parse(last.t) / 1000, lat: last.lat, lon: last.lon, kn: last.kn } : null, now, today, startDate: settings.startDate, endDate: settings.endDate })
    : null;
  const tripDays = settings ? Math.round((Date.parse(settings.endDate) - Date.parse(settings.startDate)) / 86_400_000) + 1 : 0;
  const planRows = active && stages.length ? stagePlanRows(db, active.id) : null;
  const [saved, hops] = active && planRows ? await Promise.all([loadStagePlan(db, active.id, stages, planRows), loadHops(db, active.id, stages, planRows)]) : [new Map(), [] as SavedHop[]];
  const [post] = postRows?.length ? await toPosts(db, postRows as never[], locale, auth.user?.id ?? "") : [];

  const dateLine = new Date(`${today}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const dayLine =
    status?.phase === "before"
      ? status.daysToStart === 1
        ? t.startsTomorrow
        : t.castOffIn.replace("{n}", String(status.daysToStart))
      : status?.phase === "after"
        ? t.voyageOver
        : status
          ? t.dayNofM.replace("{n}", String(status.dayN)).replace("{m}", String(tripDays))
          : "";
  const place =
    status?.phase === "underway"
      ? { name: status.stage.to.name, note: t.tonightsHarbour }
      : status?.phase === "harbour"
        ? { name: status.at, note: t.inHarbourNow }
        : status?.phase === "before" && status.next
          ? { name: status.next.from.name, note: t.startHarbour }
          : null;
  const focus = status?.phase === "underway" ? status.stage : status?.phase === "harbour" || status?.phase === "before" ? status.next : null;
  const plannedFocus = focus ? saved.get(focus.index) : undefined;
  const threeDays = nextThreeDays(saved, hops, stages, now, today, t, locale);

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      {/* The chart, with the day and the harbour lettered on it */}
      <div className="relative h-[430px] overflow-hidden bg-mist">
        <VoyageMap track={track} routes={routes} fit={track.length > 1 ? "track" : "routes"} />
        <div className="pointer-events-none absolute top-4 left-5 [text-shadow:0_0_6px_#fff,0_0_3px_#fff]">
          <p className="text-[13px] text-muted">{dateLine}</p>
          <p className="mt-0.5 font-serif text-[22px] font-semibold">{dayLine}</p>
        </div>
        {place && (
          <div className="pointer-events-none absolute bottom-6 left-5 leading-none [text-shadow:0_0_8px_#fff,0_0_3px_#fff]">
            <p className="font-serif text-[34px] font-medium italic">{place.name}</p>
            <p className="mt-1.5 text-[13px] text-muted">{place.note}</p>
          </div>
        )}
      </div>

      {status?.phase === "underway" && <Underway s={status} tz={tzFor(status.stage.to.lat, status.stage.to.lon)} t={t} />}
      {focus && status?.phase !== "underway" && <NextStage stage={focus} planned={plannedFocus} t={t} locale={locale} />}
      {threeDays && (
        <Link href="/weather/plan" className="mx-5 mt-2 block rounded-[14px] bg-mist px-4 py-3 text-[15px] no-underline">
          {threeDays}
        </Link>
      )}

      {focus && active && settings && (
        <Suspense fallback={<HoursFrame t={t} title={status?.phase === "underway" ? t.nextHours : t.windAtHarbour.replace("{h}", focus.from.name)} />}>
          <NextHours stage={focus} wps={active.waypoints} settings={settings} underway={status?.phase === "underway" ? status : null} t={t} />
        </Suspense>
      )}

      {post && (
        <section className="mx-5 mt-7 flex flex-col gap-3 border-t border-rule pt-5">
          <h2 className="text-[22px] font-semibold">{t.fromTheJournal}</h2>
          {post.media[0]?.kind === "photo" && (
            // eslint-disable-next-line @next/next/no-img-element -- signed URLs from private storage
            <img src={post.media[0].preview} alt="" className="aspect-[3/2] w-full rounded-[14px] bg-shoal object-cover" />
          )}
          {post.body && <p className="line-clamp-4 font-serif text-lg leading-normal">{post.translation && post.lang !== locale ? post.translation : post.body}</p>}
          <Link href={`/journal#${post.id}`} className="text-sm font-bold">
            {t.openJournal}
          </Link>
        </section>
      )}

      <section className="mx-5 mt-8 mb-6 flex items-center justify-between gap-3 border-t border-rule pt-4">
        <span className="sr-only">{t.settingsWord}</span>
        <LanguageSwitcher current={locale} />
        <form action={signOut}>
          <button className="min-h-11 px-2 text-sm text-muted underline">{t.logout}</button>
        </form>
      </section>
    </main>
  );
}

/** "Next 3 days: Sun Rødvig, Mon Klintholm, Tue harbour day", from our saved plan; null when nothing is planned. */
function nextThreeDays(saved: Map<number, { day: string; departure: string | null }>, hops: SavedHop[], stages: Stage[], now: number, today: string, t: Messages, locale: Locale) {
  const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const leavesToday = [...saved.values(), ...hops].some((v) => v.day === today && v.departure && Date.parse(v.departure) / 1000 > now);
  const start = leavesToday ? today : addDay(today, 1);
  const dates = [0, 1, 2].map((n) => addDay(start, n));
  const byDay = new Map<string, number[]>();
  for (const [i, v] of saved) if (dates.includes(v.day)) byDay.set(v.day, [...(byDay.get(v.day) ?? []), i]);
  const hopOn = new Map(hops.filter((h) => dates.includes(h.day)).map((h) => [h.day, h.stopName ?? ""]));
  if (!byDay.size && !hopOn.size) return null;
  const items = dates.map((d) => {
    const label = new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" });
    const last = Math.max(...(byDay.get(d) ?? [-1]));
    return `${label} ${hopOn.get(d) || (last >= 0 ? stages[last].to.name : t.tdTodayStay)}`;
  });
  return t.tdTodayLine.replace("{x}", items.join(", "));
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div>
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-0.5 text-[30px] leading-tight font-bold">
        {value}
        {unit && <span className="text-[15px] font-medium"> {unit}</span>}
      </p>
    </div>
  );
}

function Underway({ s, tz, t }: { s: Extract<TodayStatus, { phase: "underway" }>; tz: string; t: Messages }) {
  const pct = Math.round((s.doneNm / Math.max(0.1, s.stage.nm)) * 100);
  return (
    <section className="flex flex-col gap-4 px-5 pt-5 pb-2">
      <div className="grid grid-cols-3 gap-3">
        <Stat label={t.toGo} value={s.toGoNm.toFixed(0)} unit="nm" />
        <Stat label={t.speed} value={s.kn.toFixed(1)} unit="kn" />
        <Stat label={t.arriving} value={s.eta ? clockAt(s.eta, tz) : "–"} />
      </div>
      <div className="relative h-1.5 rounded-full bg-shoal" role="progressbar" aria-label={t.progressLabel} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="absolute inset-y-0 left-0 rounded-full bg-magenta" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-sm text-muted">
        {t.sailedSince.replace("{done}", s.doneNm.toFixed(0)).replace("{total}", s.stage.nm.toFixed(0)).replace("{from}", s.stage.from.name)}
      </p>
      <Link href="/nearby" className="flex min-h-14 flex-col justify-center rounded-[14px] border border-ink/20 bg-white px-4 py-2.5 no-underline">
        <span className="font-serif text-[19px] italic">{t.nbButton}</span>
        <span className="text-[13px] text-muted">{t.nbButtonNote}</span>
      </Link>
    </section>
  );
}

function NextStage({ stage, planned, t, locale }: { stage: Stage; planned?: { day: string; departure: string | null }; t: Messages; locale: Locale }) {
  const tz = tzFor(stage.from.lat, stage.from.lon);
  const dep = planned?.departure ? Date.parse(planned.departure) / 1000 : null;
  return (
    <section className="flex flex-col gap-1 px-5 pt-5 pb-2">
      <p className="text-[13px] text-muted">{t.nextStage}</p>
      <h2 className="text-[26px] leading-tight font-medium italic">{t.stageLine.replace("{from}", stage.from.name).replace("{to}", stage.to.name)}</h2>
      <p className="text-[15px]">{t.stageFacts.replace("{nm}", stage.nm.toFixed(0)).replace("{h}", stage.hours.toFixed(1))}</p>
      <p className="text-sm text-muted">
        {planned && dep
          ? t.plannedLeave
              .replace("{day}", new Date(`${planned.day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }))
              .replace("{time}", clockAt(dep, tz))
          : t.notPlannedYet}
      </p>
    </section>
  );
}

function HoursFrame({ t, title, children }: { t: Messages; title: string; children?: React.ReactNode }) {
  return (
    <section className="mx-5 mt-4 border-t border-rule pt-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[22px] font-semibold">{title}</h2>
        <Link href="/weather/plan" className="text-sm font-bold">
          {t.wholePassage}
        </Link>
      </div>
      <div className="mt-3.5 grid min-h-[104px] grid-cols-4 gap-2">{children}</div>
    </section>
  );
}

/** The forecast for the next four hours on (or at the start of) the stage, with the point of sail. */
async function NextHours({ stage, wps, settings, underway, t }: { stage: Stage; wps: Waypoint[]; settings: FullSettings; underway: Extract<TodayStatus, { phase: "underway" }> | null; t: Messages }) {
  const title = underway ? t.nextHours : t.windAtHarbour.replace("{h}", stage.from.name);
  const [w] = await windowsFor([stage], wps, settings).catch(() => []);
  if (!w || "failed" in w) return <HoursFrame t={t} title={title} />;
  const tz = tzFor(stage.from.lat, stage.from.lon);
  const course = bearing(stage.from.lat, stage.from.lon, stage.to.lat, stage.to.lon);
  const nowH = Math.ceil(nowS() / 3600) * 3600;
  const hours = [0, 1, 2, 3]
    .map((i) => nowH + i * 3600)
    .map((at) => ({ at, j: w.hourly.times.indexOf(at) }))
    .filter((h) => h.j >= 0)
    .map(({ at, j }) => ({ at, kn: w.hourly.wind[j], dir: w.hourly.dir[j] }));
  const cells = hours.filter((h) => !underway?.eta || h.at < underway.eta).slice(0, underway?.eta ? 3 : 4);
  return (
    <HoursFrame t={t} title={title}>
      {cells.map((h) => (
        <div key={h.at} className="rounded-xl bg-mist px-2 py-2.5">
          <p className="text-[13px] text-muted">{clockAt(h.at, tz)}</p>
          <p className="mt-1 text-xl font-bold">{h.kn != null ? Math.round(h.kn) : "–"}</p>
          <p className="text-xs text-muted">kn {h.dir != null ? compass(h.dir) : ""}</p>
          {h.dir != null && <p className="mt-1.5 text-xs font-bold">{t[POS_KEY[pointOfSail(trueWindAngle(course, h.dir))]]}</p>}
        </div>
      ))}
      {underway?.eta && (
        <div className="rounded-xl bg-magenta-pale px-2 py-2.5 text-magenta-dark">
          <p className="text-[13px]">{clockAt(underway.eta, tzFor(stage.to.lat, stage.to.lon))}</p>
          <p className="mt-1 text-xl font-bold">{t.inWord}</p>
          <p className="truncate text-xs">{stage.to.name}</p>
          <p className="mt-1.5 text-xs font-bold">{t.moorWord}</p>
        </div>
      )}
    </HoursFrame>
  );
}
