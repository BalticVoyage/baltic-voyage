// The voyage so far as a thin ribbon: the whole route dotted grey, the part sailed magenta,
// a dot for every harbour reached and a ring where the boat is now. Not to scale: a picture of progress.

const W = 350;
const H = 44;
// Two gentle curves across the width (as on the design board).
const SEGS: [number, number][][] = [
  [
    [6, 30],
    [60, 6],
    [110, 40],
    [170, 22],
  ],
  [
    [170, 22],
    [230, 6],
    [280, 34],
    [344, 18],
  ],
];
const D = "M6 30 C60 6 110 40 170 22 C230 6 280 34 344 18";

function bez(p: [number, number][], t: number): [number, number] {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
}

// The curve sampled evenly by length, so a fraction of the voyage maps to a fraction of the ribbon.
const PTS: [number, number][] = SEGS.flatMap((s, i) => Array.from({ length: 101 }, (_, k) => bez(s, k / 100)).slice(i ? 1 : 0));
const CUM = PTS.reduce<number[]>((acc, p, i) => [...acc, i ? acc[i - 1] + Math.hypot(p[0] - PTS[i - 1][0], p[1] - PTS[i - 1][1]) : 0], []);
const LEN = CUM[CUM.length - 1];
function at(f: number): [number, number] {
  const want = Math.max(0, Math.min(1, f)) * LEN;
  let i = 1;
  while (i < CUM.length - 1 && CUM[i] < want) i++;
  const k = (want - CUM[i - 1]) / Math.max(1e-9, CUM[i] - CUM[i - 1]);
  return [PTS[i - 1][0] + (PTS[i][0] - PTS[i - 1][0]) * k, PTS[i - 1][1] + (PTS[i][1] - PTS[i - 1][1]) * k];
}

/** `done`: fraction of the route sailed (0–1); `harbours`: fractions where the harbours reached lie. */
export function RouteRibbon({ done, harbours, label }: { done: number; harbours: number[]; label: string }) {
  const f = Math.max(0, Math.min(1, done));
  const sailed = PTS.filter((_, i) => CUM[i] <= f * LEN);
  const boat = at(f);
  const line = [...sailed, boat].map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      <path d={D} fill="none" stroke="#d5dee8" strokeWidth="3" strokeDasharray="2 5" strokeLinecap="round" />
      {f > 0 && <path d={line} fill="none" stroke="#a3176b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
      {harbours
        .filter((h) => h <= f + 1e-6)
        .map((h, i) => {
          const [x, y] = at(h);
          return <circle key={i} cx={x} cy={y} r={i === 0 ? 4 : 3} fill="#a3176b" />;
        })}
      <circle cx={boat[0]} cy={boat[1]} r="5" fill="#fff" stroke="#a3176b" strokeWidth="3" />
    </svg>
  );
}
