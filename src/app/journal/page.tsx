import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { PostCard } from "@/components/journal/PostCard";
import { TrackSvg } from "@/components/log/TrackSvg";
import { WindBars } from "@/components/log/WindBars";
import { LogLines } from "@/components/log/LogLines";
import { KIND_KEY, dayTitle } from "@/components/log/labels";
import { isCrewUser } from "@/lib/crew";
import { POST_COLS, toPosts } from "@/lib/posts";
import { hm, loadEvents, loadLogDays, logLines, voyageDay, type LogDayRow } from "@/lib/logView";
import { loadPlans, loadSettings } from "@/lib/planData";
import { buildStages, progressAlongRoute } from "@/lib/plan";
import { RouteRibbon } from "@/components/journal/RouteRibbon";
import { compass } from "@/lib/weather";
import { localDate } from "@/lib/tz";

const PAGE_DAYS = 10;
const isDay = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** The family's view of the voyage: one card per day, as a story (photos, words) or as a sea log (numbers). */
export default async function JournalPage({ searchParams }: { searchParams: Promise<{ view?: string; before?: string }> }) {
  const sp = await searchParams;
  const view = sp.view === "log" ? "log" : "story";
  const { locale, t } = await getMessages();
  const db = await createClient();
  const { data: auth } = await db.auth.getUser();
  const userId = auth.user?.id ?? "";
  const [isCrew, logDays, settings, { data: postDays }, plans, { data: trackRows }] = await Promise.all([
    isCrewUser(),
    loadLogDays(db),
    loadSettings(db),
    db.from("posts").select("id, day, created_at"),
    loadPlans(db),
    db.rpc("track_points", { p_bucket_minutes: 10 }),
  ]);

  // A post belongs to the day it was written for, else to the day it was written (boat time).
  const dayOfPost = (p: { day: string | null; created_at: string }) => p.day ?? localDate(Date.parse(p.created_at) / 1000, "Europe/Copenhagen");
  const logBy = new Map(logDays.map((d) => [d.day, d]));
  const allDays = [...new Set([...logDays.map((d) => d.day), ...(postDays ?? []).map(dayOfPost)])].sort().reverse();
  const before = isDay(sp.before) ? sp.before! : null;
  const pageDays = allDays.filter((d) => !before || d < before).slice(0, PAGE_DAYS);
  const postIds = (postDays ?? []).filter((p) => pageDays.includes(dayOfPost(p))).map((p) => p.id);

  const [{ data: rows }, events] = await Promise.all([
    postIds.length ? db.from("posts").select(POST_COLS).in("id", postIds).order("created_at") : Promise.resolve({ data: [] }),
    loadEvents(db, pageDays),
  ]);
  const posts = await toPosts(db, (rows ?? []) as never[], locale, userId);
  const postsBy = new Map<string, typeof posts>();
  for (const p of posts) {
    const d = dayOfPost({ day: p.day, created_at: p.createdAt });
    postsBy.set(d, [...(postsBy.get(d) ?? []), p]);
  }

  const startDate = settings?.startDate as string | undefined;
  // Where we are on the whole route: nm sailed along it, harbours reached and still to come.
  const active = plans.find((p) => p.isActive) ?? plans[0];
  const stages = active && settings ? buildStages(active.waypoints, settings) : [];
  const routeNm = stages.reduce((a, s) => a + s.nm, 0);
  const track = ((trackRows ?? []) as { lat: number; lon: number }[]).map((p) => ({ lat: p.lat, lon: p.lon }));
  const alongNm = active && settings && track.length ? Math.min(routeNm, progressAlongRoute(active.waypoints, track, settings).nm) : 0;
  const ends = stages.reduce<number[]>((acc, s) => [...acc, (acc.at(-1) ?? 0) + s.nm], [0]);
  const reached = ends.filter((e) => e <= alongNm + 0.5).length;
  const fmt = (n: number) => Math.round(n).toLocaleString(locale);
  const q = (v: string, b?: string | null) => `/journal?${new URLSearchParams({ ...(v === "log" ? { view: "log" } : {}), ...(b ? { before: b } : {}) })}`;
  const short = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { ...o, timeZone: "UTC" });

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto w-full max-w-2xl">
        <header className="flex flex-col gap-3.5 px-5 pt-6 pb-4">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-[32px] leading-tight font-semibold">{t.ourVoyage}</h1>
            <div className="flex rounded-full border border-rule p-[3px]" role="group" aria-label={t.viewWord}>
              {(["story", "log"] as const).map((v) => (
                <Link
                  key={v}
                  href={q(v, before)}
                  aria-current={view === v ? "true" : undefined}
                  className={`flex min-h-9 items-center rounded-full px-3.5 text-sm ${view === v ? "bg-ink font-bold text-white" : "text-ink"}`}
                >
                  {v === "story" ? t.viewStory : t.viewSeaLog}
                </Link>
              ))}
            </div>
          </div>
          {routeNm > 0 && (
            <div className="flex flex-col gap-1">
              <RouteRibbon
                done={alongNm / routeNm}
                harbours={ends.map((e) => e / routeNm)}
                label={t.ribbonLabel.replace("{h}", String(reached)).replace("{n}", String(ends.length)).replace("{nm}", fmt(alongNm)).replace("{total}", fmt(routeNm))}
              />
              <p className="text-sm text-muted">
                {alongNm >= 1
                  ? t.voyageOf.replace("{nm}", fmt(alongNm)).replace("{total}", fmt(routeNm)).replace("{h}", String(reached)).replace("{left}", String(ends.length - reached))
                  : t.routeAhead.replace("{total}", fmt(routeNm)).replace("{n}", String(ends.length))}
              </p>
            </div>
          )}
        </header>

        {pageDays.length === 0 && <p className="mx-5 rounded-2xl bg-mist p-6 text-center text-muted">{t.noPosts}</p>}

        {/* The voyage as one magenta thread, newest day on top */}
        <div className="relative flex flex-col gap-8 pt-1 pr-5 pb-6 pl-14">
          {pageDays.length > 0 && <div className="absolute top-2.5 bottom-0 left-[27px] w-[3px] rounded-sm bg-magenta" aria-hidden="true" />}
          {pageDays.map((d, i) => {
            const row = logBy.get(d);
            const dayPosts = postsBy.get(d) ?? [];
            const n = voyageDay(d, startDate);
            const sailed = row && row.nm >= 1 && (row.kind === "sail" || row.kind === "mixed");
            const ashore = row?.kind === "ashore";
            const ev = events.get(d) ?? [];
            const date = short(d, { weekday: "long", day: "numeric", month: "long" });
            const head = n ? t.dayDate.replace("{n}", String(n)).replace("{date}", date) : date;
            return (
              <section key={d} id={`d-${d}`} className="relative flex scroll-mt-3 flex-col gap-2.5">
                <span
                  className={`absolute top-1 -left-[36px] h-[13px] w-[13px] rounded-full ${i === 0 && !before ? "border-[3px] border-magenta bg-white" : "bg-magenta"}`}
                  aria-hidden="true"
                />
                <p className="text-[13px] text-muted">
                  {head}
                  {row && !sailed ? ` · ${t[KIND_KEY[row.kind]]}` : ""}
                </p>
                <h2 className="text-[26px] leading-tight font-medium italic">{row ? dayTitle(row, t) : date}</h2>
                {row && view === "story" && <StoryNumbers row={row} t={t} locale={locale} />}
                {row && (sailed || ashore || view === "log") && (
                  <div className="overflow-hidden rounded-[14px]">
                    <TrackSvg track={row.track} height={view === "log" ? 120 : 100} label={dayTitle(row, t)} />
                  </div>
                )}
                {row && view === "log" && <SeaLog row={row} lines={logLines(row, ev)} t={t} locale={locale} />}
                {view === "story" && dayPosts.map((p) => <PostCard key={p.id} post={p} t={t} locale={locale} isCrew={isCrew} />)}
                {isCrew && (
                  <p className="flex flex-wrap gap-x-4 text-sm">
                    <Link href={`/journal/new?day=${d}`} className="inline-flex min-h-11 items-center font-bold">
                      {t.addStory}
                    </Link>
                    {row && (
                      <Link href={`/log/${d}`} className="inline-flex min-h-11 items-center text-muted">
                        {t.openCrewLog}
                      </Link>
                    )}
                  </p>
                )}
              </section>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 px-5 pb-6">
          {allDays.length > 0 && pageDays.length === PAGE_DAYS && allDays[allDays.length - 1] < pageDays[pageDays.length - 1] && (
            <Link href={q(view, pageDays[pageDays.length - 1])} className="flex min-h-12 items-center justify-center rounded-[14px] border border-rule font-bold">
              {t.earlierDays}
            </Link>
          )}
          {before && (
            <Link href={q(view, null)} className="block text-center text-sm font-bold">
              {t.backToToday}
            </Link>
          )}
        </div>
      </div>
      {isCrew && (
        <Link
          href="/journal/new"
          className="fixed right-4 z-20 flex min-h-12 items-center rounded-full bg-magenta px-5 font-bold text-white shadow-lg"
          style={{ bottom: "calc(80px + env(safe-area-inset-bottom))" }}
        >
          {t.newPost}
        </Link>
      )}
      <Header t={t} locale={locale} active="journal" />
    </main>
  );
}

type T = Awaited<ReturnType<typeof getMessages>>["t"];
type L = Awaited<ReturnType<typeof getMessages>>["locale"];

/** One line of numbers under the story: distance, time, wind. */
function StoryNumbers({ row, t, locale }: { row: LogDayRow; t: T; locale: L }) {
  const w = row.weather;
  const wind = w?.windMax != null ? `${w.dir != null ? compass(w.dir, locale) + " " : ""}${Math.round(((w.windMin ?? w.windMax) + w.windMax) / 2)} kn` : null;
  const parts =
    row.nm >= 1 && (row.kind === "sail" || row.kind === "mixed")
      ? [`${row.nm.toFixed(0)} nm`, hm(row.underway_s), wind]
      : row.kind === "ashore"
        ? [`${row.land_km.toFixed(0)} km ${t.onLandWord}`, wind]
        : [wind ? `${t.windWord} ${wind}` : null, w?.tempMax != null ? `${Math.round(w.tempMax)} °C` : null];
  const s = parts.filter(Boolean).join(" · ");
  return s ? <p className="text-sm text-muted">{s}</p> : null;
}

/** The same day as a sea log: numbers, wind over the passage, the log lines. */
function SeaLog({ row, lines, t, locale }: { row: LogDayRow; lines: ReturnType<typeof logLines>; t: T; locale: L }) {
  const w = row.weather;
  const box = (v: string, l: string) => (
    <div>
      <div className="text-2xl font-bold">{v}</div>
      <div className="text-[13px] text-muted">{l}</div>
    </div>
  );
  return (
    <div className="space-y-2">
      {row.nm >= 1 ? (
        <div className="grid grid-cols-3 gap-2.5">
          {box(row.nm.toFixed(1), "nm")}
          {box(row.avg_kn != null ? row.avg_kn.toFixed(1) : "–", t.knAverage)}
          {box(hm(row.underway_s), t.underway)}
        </div>
      ) : null}
      {w && (
        <p className="text-sm text-slate-700">
          {[
            w.windMax != null ? `${t.windWord} ${w.dir != null ? compass(w.dir, locale) + " " : ""}${Math.round(w.windMin ?? w.windMax)}–${Math.round(w.windMax)} kn` : null,
            w.gust != null ? `${t.gustsWord} ${Math.round(w.gust)} kn` : null,
            w.wave != null ? `${t.wavesWord} ${w.wave.toFixed(1)} m` : null,
            w.tempMax != null ? `${Math.round(w.tempMax)} °C` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {row.hourly.length > 1 && (
        <>
          <WindBars winds={row.hourly.map((h) => h.wind)} label={t.windOverPassage} />
          <p className="flex justify-between text-xs text-slate-500">
            <span>{lines[0] ? new Date(lines[0].at * 1000).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: row.tz }) : ""}</span>
            <span>{t.windKn}</span>
            <span>{lines.at(-1) ? new Date(lines.at(-1)!.at * 1000).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: row.tz }) : ""}</span>
          </p>
        </>
      )}
      <LogLines lines={lines} tz={row.tz} from={row.from_name} to={row.to_name} t={t} locale={locale} />
    </div>
  );
}
