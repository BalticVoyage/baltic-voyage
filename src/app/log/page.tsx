import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { CrewTabs } from "@/components/CrewTabs";
import { loadLogDays, voyageDay } from "@/lib/logView";
import { loadSettings } from "@/lib/planData";
import { boatToday } from "@/lib/logbook";
import { KIND_KEY, dayTitle } from "@/components/log/labels";

const DOT = { sail: "#a3176b", mixed: "#a3176b", harbour: "#d5dee8", ashore: "#13294b" } as const;

export default async function LogPage({ searchParams }: { searchParams: Promise<{ today?: string }> }) {
  const { today: goToday } = await searchParams;
  const { locale, t } = await getMessages();
  const db = await createClient();
  const [days, settings, today] = await Promise.all([loadLogDays(db), loadSettings(db), boatToday(createAdminClient())]);
  if (goToday !== undefined && today) redirect(`/log/${today.day}`);
  const sail = days.filter((d) => d.kind === "sail" || d.kind === "mixed");
  const nm = sail.reduce((a, d) => a + d.nm, 0);
  const underway = sail.reduce((a, d) => a + d.underway_s, 0);
  const harbours = new Set(days.flatMap((d) => [d.from_name, d.to_name]).filter(Boolean)).size;

  return (
    <main className="with-tabs flex min-h-dvh flex-col bg-white">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-4 pb-6">
        <CrewTabs t={t} active="log" />
        <header>
          <p className="text-[13px] text-muted">{t.crewOnlyLog}</p>
          <h1 className="text-[32px] leading-tight font-semibold">{t.logTitle}</h1>
          <p className="mt-1 text-sm text-muted">{t.logIntro}</p>
        </header>
        {today && (
          <Link href={`/log/${today.day}`} className="flex min-h-16 items-center justify-center rounded-2xl bg-ink text-base font-bold text-white">
            {t.logToday}
          </Link>
        )}
        <div className="grid grid-cols-4 gap-2">
          {[
            [days.length, t.daysWord],
            [Math.round(nm), t.nmSailed],
            [Math.round(underway / 3600), t.hoursUnderway],
            [harbours, t.harboursWord],
          ].map(([v, l]) => (
            <div key={String(l)}>
              <div className="text-2xl font-bold">{v}</div>
              <div className="text-xs text-muted">{l}</div>
            </div>
          ))}
        </div>
        {days.length === 0 ? (
          <p className="rounded-2xl bg-mist p-4 text-muted">{t.logEmpty}</p>
        ) : (
          <ul className="flex flex-col">
            {days.map((d) => {
              const n = voyageDay(d.day, settings?.startDate as string | undefined);
              return (
                <li key={d.day} className="border-t border-hair">
                  <Link href={`/log/${d.day}`} className="flex min-h-14 items-center gap-3 py-2.5">
                    <span className="w-12 shrink-0 leading-tight">
                      <span className="block text-xs text-muted">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" })}</span>
                      <span className="block font-bold">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" })}</span>
                    </span>
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: DOT[d.kind] }} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-serif text-lg italic">{dayTitle(d, t)}</span>
                      <span className="block text-[13px] text-muted">
                        {[n ? t.dayN.replace("{n}", String(n)) : null, t[KIND_KEY[d.kind]], d.nm >= 1 ? `${d.nm.toFixed(1)} nm` : null, d.land_km >= 2 ? `${d.land_km.toFixed(0)} km ${t.onLandWord}` : null]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <Header t={t} locale={locale} active="log" />
    </main>
  );
}
