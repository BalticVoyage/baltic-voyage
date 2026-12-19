import Link from "next/link";
import type { Messages } from "@/lib/i18n";
import type { Fallback } from "@/lib/fallbacks";
import { hideFallback, showHiddenFallbacks } from "@/app/plan/actions";

type Leg = { index: number; fromId: string; from: string; to: string; done: boolean };

/** Backup harbours per leg ahead, folded per leg; the crew can hide one that does not suit. */
export function Fallbacks({ legs, fallbacks, hidden, isCrew, t }: { legs: Leg[]; fallbacks: Fallback[]; hidden: number; isCrew: boolean; t: Messages }) {
  const groups = legs.map((l) => ({ leg: l, list: fallbacks.filter((f) => f.fromWp === l.fromId).sort((a, b) => a.alongNm - b.alongNm) })).filter((g) => g.list.length && !g.leg.done);
  if (!groups.length && !hidden) return null;
  const n1 = (x: number) => (Math.round(x * 10) / 10).toString();
  return (
    <section id="fallbacks" className="scroll-mt-4">
      <h2 className="text-[22px] font-semibold">{t.fbTitle}</h2>
      <p className="mt-1 text-sm text-muted">{t.fbIntro}</p>
      <Link href="/nearby" className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-magenta">
        {t.fbNearby}
      </Link>
      <ul className="mt-3 border-b border-hair">
        {groups.map(({ leg, list }) => {
          const hops = list.filter((f) => f.hop).length;
          return (
            <li key={leg.index} className="border-t border-hair">
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-baseline justify-between gap-3 py-3 [&::-webkit-details-marker]:hidden">
                  <span className="font-serif text-[19px] italic">{t.fbLeg.replace("{a}", leg.from).replace("{b}", leg.to)}</span>
                  <span className="shrink-0 text-right text-[13px] text-muted">
                    {list.length === 1 ? t.fbLegOne : t.fbLegCount.replace("{n}", String(list.length))}
                    {hops > 0 && <span className="block">{t.fbLegHops.replace("{n}", String(hops))}</span>}
                  </span>
                </summary>
                <ul className="mb-3 flex flex-col">
                  {list.map((f) => (
                    <li key={f.id} className="flex items-start justify-between gap-3 border-t border-hair/70 py-2.5 first:border-t-0">
                      <div className="min-w-0">
                        <p className="font-bold">
                          {f.name}
                          {f.hop && <span className="ml-2 rounded-full bg-mist px-2 py-0.5 align-[2px] text-[12px] font-bold text-plum">{t.fbHop}</span>}
                        </p>
                        <p className="text-sm">{t.fbWhere.replace("{off}", n1(f.offNm)).replace("{along}", Math.round(f.alongNm).toString()).replace("{a}", leg.from)}</p>
                        <p className="text-[13px] text-muted">
                          {f.depthM != null ? t.fbDepth.replace("{d}", n1(f.depthM)).replace("{m}", String(Math.max(100, Math.round((f.approachM ?? 0) / 50) * 50))) : t.fbNoDepth}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end">
                        <a href={`https://www.openstreetmap.org/?mlat=${f.lat}&mlon=${f.lon}#map=15/${f.lat}/${f.lon}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm font-bold text-magenta">
                          OpenStreetMap
                        </a>
                        {isCrew && (
                          <form action={hideFallback}>
                            <input type="hidden" name="id" value={f.id} />
                            <button className="min-h-10 text-sm font-bold text-muted underline underline-offset-2">{t.fbHide}</button>
                          </form>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 text-[13px] text-muted">
        <p>{t.fbNoneNote}</p>
        {hidden > 0 && (
          <form action={showHiddenFallbacks} className="flex items-baseline gap-2">
            <span>{t.fbHidden.replace("{n}", String(hidden))}</span>
            {isCrew && <button className="min-h-10 font-bold text-ink underline underline-offset-2">{t.fbShowHidden}</button>}
          </form>
        )}
      </div>
    </section>
  );
}
