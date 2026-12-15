import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { loadBoatPosition, loadPlans, loadSettings } from "@/lib/planData";
import { buildStages } from "@/lib/plan";
import { passageFor, type Passage } from "@/lib/windows";
import { WindMap } from "@/components/WindMap";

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

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="weather" />
      <div className="mx-auto w-full max-w-3xl space-y-3 p-3 pb-16">
        <Link href="/weather" className="text-sm text-sky-800 underline">
          ← {t.backToWeather}
        </Link>
        {stage && (
          <h1 className="text-lg font-semibold text-slate-900">
            {t.windMap}: {stage.from.name} → {stage.to.name}
          </h1>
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
            labels={{
              play: t.play,
              pause: t.pause,
              boat: t.boat,
              wind: t.windWord,
              angle: t.angle,
              gust: t.gustWord,
              sailing: t.sailing,
              motoring: t.motoring,
              inHarbour: t.inHarbour,
              arrived: t.arrived,
              legend: t.windLegend,
              hourly: t.hourlyTitle,
              hourlyHint: t.hourlyHint,
              time: t.timeWord,
              course: t.courseWord,
              boatSpeed: t.boatSpeed,
              from: t.windFrom,
              motor: t.motorWord,
              starboard: t.starboardTack,
              port: t.portTack,
              points: { beat: t.posBeat, closeHauled: t.posCloseHauled, beamReach: t.posBeamReach, broadReach: t.posBroadReach, run: t.posRun },
            }}
          />
        ) : !inReach ? (
          <p className="rounded-xl bg-amber-50 p-4 text-amber-900">{t.mapOutOfReach}</p>
        ) : (
          <p className="rounded-xl bg-red-50 p-4 text-red-800">{t.weatherError}</p>
        )}
        <p className="text-xs text-slate-500">{t.windMapNote}</p>
      </div>
    </main>
  );
}
