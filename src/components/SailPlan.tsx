import type { Messages } from "@/lib/i18n";
import type { Comfort, SailSeg } from "@/lib/weather";

/** Labels the wind rose and the comfort line need (all td* messages fit). */
export type SailLabels = Pick<
  Messages,
  | "tdHowSail" | "tdRoseNote" | "tdReef1" | "tdReef2" | "tdReefFrom"
  | "tdSecBeat" | "tdSecClose" | "tdSecReach" | "tdSecBroad" | "tdSecRun"
  | "tdSecBeatS" | "tdSecCloseS" | "tdSecReachS" | "tdSecBroadS" | "tdSecRunS"
  | "tdMostly" | "tdAnd" | "tdAllPort" | "tdAllStbd" | "tdBothTacks" | "tdMotorFor" | "tdNoMotorFor"
  | "tdMotorShort" | "tdWindAhead" | "tdPortSide" | "tdStbdSide"
  | "tdEasy" | "tdSome" | "tdLively" | "tdHeelSome" | "tdHeelLots" | "tdSeaAhead" | "tdSeaBeam" | "tdSeaBehind" | "tdFlat" | "tdNoWaves"
>;
/** A stretch sailed the same way, with local clock times and its minutes. */
export type PlanSeg = Omit<SailSeg, "start" | "end"> & { start: string; end: string; min: number };

export const COMFORT_DOT = ["#1f7a63", "#c98a12", "#b23a2a"];

/** Comfort level (0 easy, 1 some motion, 2 lively), its word, and the heel and sea detail. */
export function comfortText(c: Comfort, L: SailLabels) {
  const level = Math.max(c.heel, c.sea ?? 0);
  const w = c.waveM != null ? (Math.round(c.waveM * 10) / 10).toLocaleString() : "";
  const sea = c.sea == null ? L.tdNoWaves : c.sea === 0 ? L.tdFlat : (c.seaFrom === "ahead" ? L.tdSeaAhead : c.seaFrom === "beam" ? L.tdSeaBeam : L.tdSeaBehind).replace("{w}", w);
  const heel = c.heel === 2 ? L.tdHeelLots : c.heel === 1 ? L.tdHeelSome : null;
  return { level, word: [L.tdEasy, L.tdSome, L.tdLively][level], detail: [heel, sea].filter(Boolean).join(", ") };
}

type Kind = Exclude<SailSeg["kind"], "motor">;
/** Points of sail by true wind angle (0 = dead upwind). */
const SECTORS: { k: Kind; a: number; b: number; name: keyof SailLabels; say: keyof SailLabels }[] = [
  { k: "beat", a: 0, b: 45, name: "tdSecBeat", say: "tdSecBeatS" },
  { k: "close", a: 45, b: 70, name: "tdSecClose", say: "tdSecCloseS" },
  { k: "reach", a: 70, b: 110, name: "tdSecReach", say: "tdSecReachS" },
  { k: "broad", a: 110, b: 150, name: "tdSecBroad", say: "tdSecBroadS" },
  { k: "run", a: 150, b: 180, name: "tdSecRun", say: "tdSecRunS" },
];
const RAD = Math.PI / 180;
const r1 = (x: number) => Math.round(x * 10) / 10;
/** Point at an angle from the bow (0 = up, clockwise) and a radius. */
const pt = (deg: number, r: number) => [r1(Math.sin(deg * RAD) * r), r1(-Math.cos(deg * RAD) * r)] as const;
function wedge(a: number, b: number, ra: number, rb: number) {
  const [x0, y0] = pt(a, ra);
  const [x1, y1] = pt(b, ra);
  const [x2, y2] = pt(b, rb);
  const [x3, y3] = pt(a, rb);
  const big = b - a > 180 ? 1 : 0;
  return `M${x0} ${y0} A${ra} ${ra} 0 ${big} 1 ${x1} ${y1} L${x2} ${y2} A${rb} ${rb} 0 ${big} 0 ${x3} ${y3} Z`;
}
const HULL = "M0 -40 C 13 -27 15 2 11 34 L -11 34 C -15 2 -13 -27 0 -40 Z";

/**
 * How the passage is sailed, as a wind rose round the boat: the wind comes from the top, each sector a
 * point of sail (port tack on the left, starboard on the right), longer and darker for more of the time.
 * The engine is the ring round the boat.
 */
export function WindRose({ plan, motorMin, totalMin, dur, L }: { plan: PlanSeg[]; motorMin: number; totalMin: number; dur: string; L: SailLabels }) {
  const sail = plan.filter((g): g is PlanSeg & { kind: Kind } => g.kind !== "motor");
  const sailMin = sail.reduce((a, g) => a + g.min, 0);
  if (!sailMin && !motorMin) return null;
  const total = Math.max(totalMin, sailMin + motorMin, 1);
  const motor = Math.min(motorMin, total);
  const sailPart = (total - motor) / total;
  const side = (g: PlanSeg) => (g.kind === "beat" || g.kind === "run" ? "both" : g.tack === "starboard" ? "stbd" : "port");
  const minOf = (k: Kind, sd: "both" | "port" | "stbd") => sail.filter((g) => g.kind === k && side(g) === sd).reduce((a, g) => a + g.min, 0);
  const shareOf = (m: number) => (sailMin ? (m / sailMin) * sailPart : 0);
  const cells = SECTORS.flatMap((s) => {
    if (s.k === "beat") return [{ s, a: -45, b: 45, m: minOf("beat", "both") }];
    if (s.k === "run") return [{ s, a: 150, b: 210, m: minOf("run", "both") }];
    return [
      { s, a: -s.b, b: -s.a, m: minOf(s.k, "port") },
      { s, a: s.a, b: s.b, m: minOf(s.k, "stbd") },
    ];
  });
  const maxShare = Math.max(...cells.map((c) => shareOf(c.m)), 0.01);
  const pct = (x: number) => Math.round(x * 100);

  // The line above: what we mostly sail, on which tack, how long and how much under motor.
  const byKind = SECTORS.map((s) => ({ s, m: sail.filter((g) => g.kind === s.k).reduce((a, g) => a + g.min, 0) })).sort((a, b) => b.m - a.m);
  const top = byKind.filter((x, i) => x.m > 0 && (i === 0 || x.m >= sailMin * 0.25)).slice(0, 2);
  const tacked = sail.filter((g) => side(g) !== "both");
  const beatMin = sail.filter((g) => g.kind === "beat").reduce((a, g) => a + g.min, 0);
  // Beating means tacking, so "all on port" would be wrong then: leave the tack out.
  const tack = beatMin >= sailMin * 0.1 ? "" : !tacked.length ? L.tdBothTacks : tacked.every((g) => side(g) === "port") ? L.tdAllPort : tacked.every((g) => side(g) === "stbd") ? L.tdAllStbd : L.tdBothTacks;
  const mostly = top.length ? L.tdMostly.replace("{a}", top.map((x) => L[x.s.say]).join(` ${L.tdAnd} `)) : "";
  const time = motor ? L.tdMotorFor.replace("{d}", dur).replace("{m}", String(motor)) : L.tdNoMotorFor.replace("{d}", dur);
  const head = mostly ? `${[mostly, tack].filter(Boolean).join(", ")}. ` : "";
  const reef = plan.find((g) => g.reef > 0);
  const reef2 = plan.find((g) => g.reef === 2);

  const R0 = 76;
  const SPAN = 64;
  const ring = 62;
  const circ = 2 * Math.PI * ring;
  return (
    <div className="mt-5">
      <h3 className="text-[15px] font-bold">{L.tdHowSail}</h3>
      <p className="mt-0.5 text-[15px]">
        {head}
        {time}.
      </p>
      <svg viewBox="-226 -198 452 378" className="mx-auto mt-1 block w-full max-w-[400px]" role="img" aria-label={`${head}${time}.`}>
        <text x="0" y="-186" textAnchor="middle" fontSize="13" fill="#4a5d78">
          {L.tdWindAhead}
        </text>
        <text x="-222" y="-174" textAnchor="start" fontSize="13" fill="#4a5d78">
          {L.tdPortSide}
        </text>
        <text x="222" y="-174" textAnchor="end" fontSize="13" fill="#4a5d78">
          {L.tdStbdSide}
        </text>
        {cells.map((c, i) => {
          const sh = shareOf(c.m);
          const out = R0 + 14 + (SPAN - 14) * (sh / maxShare);
          const mid = (c.a + c.b) / 2;
          const [tx, ty] = pt(mid, out + 14);
          const anchor = Math.abs(tx) < 30 ? "middle" : tx < 0 ? "end" : "start";
          return (
            <g key={i}>
              <path d={wedge(c.a, c.b, R0, R0 + SPAN)} fill="none" stroke="#d5dee8" />
              {sh > 0 && (
                <>
                  <path d={wedge(c.a + 1, c.b - 1, R0 + 2, out)} fill="#a3176b" fillOpacity={r1(0.25 + 0.75 * (sh / maxShare))} />
                  <text x={tx} y={r1(ty - 3)} textAnchor={anchor} fontSize="13" fill="#4a5d78">
                    {L[c.s.name]}
                  </text>
                  <text x={tx} y={r1(ty + 14)} textAnchor={anchor} fontSize="16" fontWeight="700" fill="#13294b">
                    {Math.max(1, pct(sh))} %
                  </text>
                </>
              )}
            </g>
          );
        })}
        {/* The engine: a dashed ring round the boat, solid for its share of the time. */}
        <circle r={ring} fill="none" stroke="#13294b" strokeOpacity=".25" strokeWidth="1.5" strokeDasharray="3 4" />
        {motor > 0 && <circle r={ring} fill="none" stroke="#13294b" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${r1(Math.max(4, circ * (motor / total)))} ${r1(circ)}`} transform="rotate(-90)" />}
        <g transform="translate(0 -10) scale(.8)">
          <path d={HULL} fill="#fff" stroke="#13294b" strokeWidth="2" />
          <line x1="0" y1="-12" x2="0" y2="20" stroke="#13294b" strokeWidth="1.5" />
          <circle cy="-12" r="2.8" fill="#13294b" />
        </g>
        <text x="0" y="36" textAnchor="middle" fontSize="13" fontWeight="700" fill="#13294b">
          {L.tdMotorShort}
        </text>
        <text x="0" y="51" textAnchor="middle" fontSize="13" fill="#13294b">
          {motor ? `${motor} min` : "–"}
        </text>
      </svg>
      {reef && (
        <p className="text-sm">
          {[L.tdReefFrom.replace("{r}", L.tdReef1).replace("{t}", reef.start), reef2 && L.tdReefFrom.replace("{r}", L.tdReef2).replace("{t}", reef2.start)].filter(Boolean).join(", ")}
        </p>
      )}
      <p className="mt-1 text-[12px] text-muted">{L.tdRoseNote}</p>
    </div>
  );
}
