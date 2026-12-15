import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadBoatPosition, loadPlans, loadSettings } from "@/lib/planData";
import { buildStages } from "@/lib/plan";
import { passageFor, type Passage } from "@/lib/windows";
import { WindMap } from "@/components/WindMap";
import { clock, windMapLabels } from "../ui";

export default async function WindMapPage({ searchParams }: { searchParams: Promise<{ stage?: string; dep?: string }> }) {
  const sp = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const [settings, plans] = await Promise.all([loadSettings(supabase), loadPlans(supabase)]);
  const plan = plans.find((p) => p.isActive) ?? plans[0];
  const stages = settings && plan ? buildStages(plan.waypoints, settings) : [];
  const idx = Math.min(Math.max(1, Number.parseInt(sp.stage ?? "1", 10) || 1), Math.max(1, stages.length)) - 1;
  const dep = Number.parseInt(sp.dep ?? "", 10);
  const stage = stages[idx];

  // Stages far from the boat are never fetched (keeps Open-Meteo requests to the area around us).
  const inReach = stage && settings && plan ? (await loadBoatPosition(supabase, stages, plan.waypoints, settings)).reach.stages.includes(idx) : false;
  let passage: Passage | null = null;
  if (stage && settings && plan && inReach) {
    try {
      passage = await passageFor(stage, plan.waypoints, settings, Number.isFinite(dep) ? dep : undefined);
    } catch (e) {
      console.error("wind map failed", e, (e as { cause?: unknown })?.cause);
    }
  }
  const date = passage ? new Date((passage.run.departure + passage.fromOffset) * 1000).toISOString().slice(0, 10) : null;

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-3xl flex-col px-5 pt-3.5 pb-6">
        <Link href={date ? `/weather/day?stage=${idx + 1}&date=${date}` : "/weather/plan"} className="inline-flex min-h-11 items-center self-start text-sm font-bold">
          {t.nextDaysTitle.replace("{n}", "5")}
        </Link>
        {stage && <h1 className="mt-0.5 text-[32px] leading-[1.1] font-medium italic">{t.stageLine.replace("{from}", stage.from.name).replace("{to}", stage.to.name)}</h1>}
        {passage && (
          <p className="mt-2 mb-4 text-[17px]">
            {t.leaveInAt.replace("{dep}", clock(passage.run.departure, passage.fromOffset)).replace("{arr}", clock(passage.run.arrival, passage.toOffset)).replace("{nm}", passage.stage.nm.toFixed(0))}
          </p>
        )}
        {passage ? (
          <WindMap
            grid={passage.grid}
            line={passage.line}
            trace={passage.run.trace ?? []}
            departure={passage.run.departure}
            arrival={passage.run.arrival}
            offset={passage.fromOffset}
            locale={locale}
            labels={windMapLabels(t)}
          />
        ) : !inReach ? (
          <p className="mt-4 rounded-2xl bg-caution-pale p-4 text-caution">{t.mapOutOfReach}</p>
        ) : (
          <p className="mt-4 rounded-2xl bg-nogo-pale p-4 text-nogo">{t.weatherError}</p>
        )}
        <p className="mt-4 text-xs text-muted">{t.windMapNote}</p>
      </div>
      <Header t={t} locale={locale} active="weather" />
    </main>
  );
}
