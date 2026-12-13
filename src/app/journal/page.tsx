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
import { loadSettings } from "@/lib/planData";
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
  const [isCrew, logDays, settings, { data: postDays }] = await Promise.all([isCrewUser(), loadLogDays(db), loadSettings(db), db.from("posts").select("id, day, created_at")]);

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
  const voyage = logDays.filter((d) => voyageDay(d.day, startDate) != null);
  const nmTotal = voyage.reduce((a, d) => a + (d.kind === "sail" || d.kind === "mixed" ? d.nm : 0), 0);
  const harbours = new Set(voyage.flatMap((d) => [d.from_name, d.to_name]).filter(Boolean)).size;
  const sailingDays = voyage.filter((d) => d.kind === "sail" || d.kind === "mixed").length;
  const q = (v: string, b?: string | null) => `/journal?${new URLSearchParams({ ...(v === "log" ? { view: "log" } : {}), ...(b ? { before: b } : {}) })}`;
  const short = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { ...o, timeZone: "UTC" });
  const SHORT = { sail: t.kindSailShort, mixed: t.kindSailShort, harbour: t.kindHarbourShort, ashore: t.kindAshoreShort } as const;

  return (
    <main className="flex min-h-dvh flex-col bg-slate-100">
      <Header t={t} locale={locale} active="journal" />
      <div className="mx-auto w-full max-w-2xl">
        <div className="space-y-3 bg-sky-900 px-4 pt-4 pb-4 text-white">
          <h1 className="text-3xl leading-tight font-semibold">{t.ourDays}</h1>
          <div className="grid grid-cols-2 rounded-xl bg-sky-950 p-1" role="group" aria-label={t.viewWord}>
            {(["story", "log"] as const).map((v) => (
              <Link key={v} href={q(v, before)} aria-current={view === v ? "true" : undefined} className={`flex min-h-11 items-center justify-center rounded-lg font-semibold ${view === v ? "bg-white text-sky-900" : "text-white"}`}>
                {v === "story" ? t.viewStory : t.viewSeaLog}
              </Link>
            ))}
          </div>
          <p className="text-sm text-sky-100">{view === "story" ? t.viewStoryNote : t.viewSeaLogNote}</p>
          {voyage.length > 0 && (
            <div className="grid grid-cols-4 gap-1 text-center">
              {[
                [voyage.length, t.daysWord],
                [Math.round(nmTotal), t.nmSailed],
                [sailingDays, t.sailingDays],
                [harbours, t.harboursWord],
              ].map(([v, l]) => (
                <div key={String(l)}>
                  <div className="text-xl font-bold">{v}</div>
                  <div className="text-xs text-sky-100">{l}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4 p-3 pb-24">
          {pageDays.length > 1 && (
            <nav className="flex gap-1.5 overflow-x-auto pb-1" aria-label={t.daysWord}>
              {pageDays.map((d) => {
                const k = logBy.get(d)?.kind;
                return (
                  <a key={d} href={`#d-${d}`} className="w-12 shrink-0 rounded-lg bg-white py-1.5 text-center leading-tight shadow-sm">
                    <span className="block text-xs text-slate-600">{short(d, { weekday: "short" })}</span>
                    <span className="block font-bold text-slate-900">{short(d, { day: "numeric" })}</span>
                    <span className="block text-[11px] text-slate-600">{k ? SHORT[k] : "✎"}</span>
                  </a>
                );
              })}
            </nav>
          )}
          {pageDays.length === 0 && <p className="rounded-xl bg-white p-6 text-center text-slate-600">{t.noPosts}</p>}

          {pageDays.map((d) => {
            const row = logBy.get(d);
            const dayPosts = postsBy.get(d) ?? [];
            const n = voyageDay(d, startDate);
            const sailed = row && row.nm >= 1 && (row.kind === "sail" || row.kind === "mixed");
            const ashore = row?.kind === "ashore";
            const ev = events.get(d) ?? [];
            const head = [n ? t.dayN.replace("{n}", String(n)) : null, short(d, { weekday: "short", day: "numeric", month: "long" }), row ? t[KIND_KEY[row.kind]] : null].filter(Boolean).join(" · ");
            return (
              <section key={d} id={`d-${d}`} className="scroll-mt-3 space-y-2">
                <div className={`overflow-hidden rounded-2xl bg-white shadow-sm ${ashore ? "border border-dashed border-sky-700" : ""}`}>
                  {row && (sailed || ashore || view === "log") && <TrackSvg track={row.track} height={view === "log" ? 120 : 100} label={dayTitle(row, t)} />}
                  <div className="space-y-2 px-4 py-3">
                    <p className="text-xs text-slate-600">{head}</p>
                    <h2 className="text-xl leading-tight font-semibold text-slate-900">{row ? dayTitle(row, t) : short(d, { weekday: "long", day: "numeric", month: "long" })}</h2>
                    {row && view === "story" && <StoryNumbers row={row} t={t} locale={locale} />}
                    {row && view === "log" && <SeaLog row={row} lines={logLines(row, ev)} t={t} locale={locale} />}
                    {isCrew && (
                      <p className="flex flex-wrap gap-x-4 text-sm">
                        <Link href={`/journal/new?day=${d}`} className="font-semibold text-sky-800 underline">
                          + {t.addStory}
                        </Link>
                        {row && (
                          <Link href={`/log/${d}`} className="text-sky-800 underline">
                            {t.openCrewLog}
                          </Link>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                {view === "story" && dayPosts.map((p) => <PostCard key={p.id} post={p} t={t} locale={locale} isCrew={isCrew} />)}
              </section>
            );
          })}

          {allDays.length > 0 && pageDays.length === PAGE_DAYS && allDays[allDays.length - 1] < pageDays[pageDays.length - 1] && (
            <Link href={q(view, pageDays[pageDays.length - 1])} className="flex min-h-12 items-center justify-center rounded-xl bg-white font-semibold text-sky-900 shadow-sm">
              {t.earlierDays}
            </Link>
          )}
          {before && (
            <Link href={q(view, null)} className="block text-center text-sm font-semibold text-sky-800 underline">
              {t.backToToday}
            </Link>
          )}
        </div>
      </div>
      {isCrew && (
        <Link
          href="/journal/new"
          className="fixed right-4 rounded-full bg-sky-800 px-5 py-3 font-medium text-white shadow-lg hover:bg-sky-900"
          style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          + {t.newPost}
        </Link>
      )}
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
  return s ? <p className="text-sm font-semibold text-sky-800">{s}</p> : null;
}

/** The same day as a sea log: numbers, wind over the passage, the log lines. */
function SeaLog({ row, lines, t, locale }: { row: LogDayRow; lines: ReturnType<typeof logLines>; t: T; locale: L }) {
  const w = row.weather;
  const box = (v: string, l: string) => (
    <div className="rounded-lg bg-sky-50 px-1 py-1.5 text-center">
      <div className="text-lg font-bold text-slate-900">{v}</div>
      <div className="text-xs text-slate-600">{l}</div>
    </div>
  );
  return (
    <div className="space-y-2">
      {row.nm >= 1 ? (
        <div className="grid grid-cols-3 gap-1.5">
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
