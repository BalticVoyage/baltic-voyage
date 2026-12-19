import type { Messages } from "@/lib/i18n";
import type { Fallback } from "@/lib/fallbacks";
import { deleteFallback, keepFallback } from "@/app/plan/actions";

type Leg = { index: number; fromId: string; from: string; to: string; done: boolean };

/** Fallback harbours per leg, for the crew to keep (after checking the chart) or delete. */
export function Fallbacks({ legs, fallbacks, isCrew, t }: { legs: Leg[]; fallbacks: Fallback[]; isCrew: boolean; t: Messages }) {
  const groups = legs.map((l) => ({ leg: l, list: fallbacks.filter((f) => f.fromWp === l.fromId) })).filter((g) => g.list.length && !g.leg.done);
  if (!groups.length) return null;
  const n1 = (x: number) => (Math.round(x * 10) / 10).toString();
  return (
    <section id="fallbacks" className="scroll-mt-4">
      <h2 className="text-[22px] font-semibold">{t.fbTitle}</h2>
      <p className="mt-1 text-sm text-muted">{t.fbIntro}</p>
      <ol className="mt-3 flex flex-col gap-4">
        {groups.map(({ leg, list }) => (
          <li key={leg.index} className="border-t border-hair pt-3">
            <h3 className="font-serif text-[19px] italic">{t.fbLeg.replace("{a}", leg.from).replace("{b}", leg.to)}</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {list.map((f) => (
                <li key={f.id} className={`rounded-2xl px-4 py-3 ${f.kept ? "bg-go-pale" : "border border-rule bg-white"}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-bold">{f.name}</p>
                    <span className={`shrink-0 text-[12px] font-bold ${f.kept ? "text-go" : "text-caution"}`}>{f.kept ? t.fbKept : t.fbProposed}</span>
                  </div>
                  <p className="mt-0.5 text-sm">{t.fbWhere.replace("{off}", n1(f.offNm)).replace("{along}", Math.round(f.alongNm).toString()).replace("{a}", leg.from)}</p>
                  {f.depthM != null && (
                    <p className="text-[13px] text-muted">
                      {t.fbDepth.replace("{d}", n1(f.depthM)).replace("{m}", String(Math.max(100, Math.round((f.approachM ?? 0) / 50) * 50)))}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <a href={`https://www.openstreetmap.org/?mlat=${f.lat}&mlon=${f.lon}#map=15/${f.lat}/${f.lon}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center pr-2 text-sm font-bold text-magenta">
                      OpenStreetMap
                    </a>
                    {isCrew && !f.kept && (
                      <form action={keepFallback}>
                        <input type="hidden" name="id" value={f.id} />
                        <button className="min-h-11 rounded-full bg-ink px-4 text-sm font-bold text-white">{t.fbKeep}</button>
                      </form>
                    )}
                    {isCrew && (
                      <form action={deleteFallback}>
                        <input type="hidden" name="id" value={f.id} />
                        <button className="min-h-11 rounded-full border border-rule px-4 text-sm font-bold">{t.fbDelete}</button>
                      </form>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[13px] text-muted">{t.fbNoneNote}</p>
    </section>
  );
}
