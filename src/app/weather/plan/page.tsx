import { createClient, currentUserId } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { loadWeather } from "@/lib/weatherData";
import { buildThreeDays } from "@/lib/threeDays";
import { nowS } from "@/lib/today";
import { vapidPublicKey } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";
import { PushSettings } from "@/components/PushSettings";
import { AsOf } from "../ui";
import { Planner, type TdLabels } from "./Planner";

/** Weather: plan the next 3 days (crew), or see the crew's plan (family). */
export default async function PlanPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const userId = await currentUserId();
  const [ctx, publicKey] = await Promise.all([
    loadWeather(supabase, { userId: userId ?? undefined }).catch((e) => {
      console.error("plan page failed", e);
      return null;
    }),
    vapidPublicKey(createAdminClient()).catch(() => null),
  ]);
  const d = ctx ? buildThreeDays(ctx, t, locale, nowS()) : null;
  const L = Object.fromEntries(Object.entries(t).filter(([k]) => k.startsWith("td"))) as TdLabels;
  const startDay = Math.max(0, d?.days.findIndex((x) => x.date === sp.day) ?? 0);

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      {!ctx || !d ? (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-[22px]">
          <h1 className="font-serif text-[38px] leading-none font-semibold">{t.tdTitle}</h1>
          <p className="rounded-2xl bg-nogo-pale p-4 text-nogo">{t.weatherError}</p>
        </div>
      ) : !ctx.isCrew && !d.saved ? (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-[22px]">
          <h1 className="font-serif text-[38px] leading-none font-semibold">{t.tdTitle}</h1>
          <p className="rounded-2xl bg-rest-pale p-4">{t.tdNotPlanned}</p>
        </div>
      ) : (
        <Planner d={d} L={L} crew={ctx.isCrew} startDay={startDay} />
      )}

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 pt-6 pb-8">
        {ctx && <AsOf at={ctx.fetchedAt} stale={ctx.stale} t={t} locale={locale} />}
        {publicKey && (
          <section className="border-t border-rule pt-5">
            <PushSettings
              publicKey={publicKey}
              labels={{
                title: t.tdAlertsTitle,
                enable: t.pushEnable,
                on: t.pushOn,
                off: t.pushOff,
                ios: t.pushIos,
                unsupported: t.pushUnsupported,
                denied: t.pushDenied,
                verdict: t.prefVerdict,
                wind: t.prefWind,
                test: t.pushTest,
              }}
            />
          </section>
        )}
        <p className="text-xs text-muted">{t.modelNote}</p>
      </div>
    </main>
  );
}
