import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadLogDays, voyageDay } from "@/lib/logView";
import { loadSettings } from "@/lib/planData";
import { boatToday } from "@/lib/logbook";
import { KIND_KEY, dayTitle } from "@/components/log/labels";

const DOT = { sail: "#e0703a", mixed: "#e0703a", harbour: "#64748b", ashore: "#0b4f6c" } as const;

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
    <main className="flex min-h-dvh flex-col bg-slate-100">
      <Header t={t} locale={locale} active="log" />
      <div className="mx-auto w-full max-w-2xl space-y-3 p-3 pb-16">
        <div className="rounded-xl bg-sky-900 p-4 text-white">
          <p className="text-xs text-sky-100">{t.crewOnlyLog}</p>
          <h1 className="text-2xl font-semibold">{t.logTitle}</h1>
          <p className="mt-1 text-sm text-sky-100">{t.logIntro}</p>
          {today && (
            <Link href={`/log/${today.day}`} className="mt-3 flex min-h-12 items-center justify-center rounded-lg bg-white font-semibold text-sky-900">
              {t.logToday}
            </Link>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2 rounded-xl bg-white p-3 text-center shadow-sm">
          {[
            [days.length, t.daysWord],
            [Math.round(nm), t.nmSailed],
            [Math.round(underway / 3600), t.hoursUnderway],
            [harbours, t.harboursWord],
          ].map(([v, l]) => (
            <div key={String(l)}>
              <div className="text-2xl font-bold text-slate-900">{v}</div>
              <div className="text-xs text-slate-600">{l}</div>
            </div>
          ))}
        </div>
        {days.length === 0 ? (
          <p className="rounded-xl bg-white p-4 text-slate-600">{t.logEmpty}</p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white shadow-sm">
            {days.map((d) => {
              const n = voyageDay(d.day, settings?.startDate as string | undefined);
              return (
                <li key={d.day}>
                  <Link href={`/log/${d.day}`} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-slate-50">
                    <span className="w-14 shrink-0 text-center leading-tight">
                      <span className="block text-xs text-slate-500">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" })}</span>
                      <span className="block font-bold">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" })}</span>
                    </span>
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: DOT[d.kind] }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-900">{dayTitle(d, t)}</span>
                      <span className="block text-xs text-slate-600">
                        {n ? `${t.dayN.replace("{n}", String(n))} · ` : ""}
                        {t[KIND_KEY[d.kind]]}
                        {d.nm >= 1 && ` · ${d.nm.toFixed(1)} nm`}
                        {d.land_km >= 2 && ` · ${d.land_km.toFixed(0)} km ${t.onLandWord}`}
                      </span>
                    </span>
                    <span className="text-slate-400">›</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
