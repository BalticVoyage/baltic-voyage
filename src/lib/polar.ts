// Albin Vega polar: estimated by SailboatPerformance.com (model, not measured).
// https://sailboatperformance.com/sailboats/albin-vega/
// Boat speed in knots by true wind angle (rows) and true wind speed (columns).

export const POLAR = {
  tws: [6, 8, 10, 12, 14, 16, 20],
  twa: [52, 60, 75, 90, 110, 120, 135, 150],
  speed: [
    [3.88, 4.63, 5.23, 5.61, 5.92, 6.0, 6.03],
    [4.13, 4.95, 5.58, 5.95, 6.12, 6.23, 6.29],
    [4.44, 5.24, 5.89, 6.18, 6.39, 6.61, 6.77],
    [4.61, 5.49, 6.14, 6.41, 6.51, 6.72, 7.12],
    [4.72, 5.58, 6.16, 6.55, 6.89, 7.2, 7.57],
    [4.44, 5.33, 5.95, 6.44, 6.78, 7.13, 7.83],
    [4.07, 4.98, 5.74, 6.27, 6.64, 6.92, 7.66],
    [3.42, 4.36, 5.17, 5.89, 6.28, 6.66, 7.16],
  ],
  beatVmg: [2.49, 3.02, 3.37, 3.71, 3.93, 4.02, 4.02],
  runVmg: [3.02, 3.84, 4.52, 5.04, 5.56, 5.93, 6.54],
};

/** Hull speed of the Vega (LWL 7.01 m): 1.34 * sqrt(23 ft). Polar values above it are capped. */
export const HULL_SPEED_KN = 6.4;

function interp(xs: number[], x: number): [number, number, number] {
  if (x <= xs[0]) return [0, 0, 0];
  if (x >= xs[xs.length - 1]) return [xs.length - 1, xs.length - 1, 0];
  let i = 0;
  while (xs[i + 1] < x) i++;
  return [i, i + 1, (x - xs[i]) / (xs[i + 1] - xs[i])];
}

function bilinear(twa: number, tws: number): number {
  const [r0, r1, fr] = interp(POLAR.twa, twa);
  const [c0, c1, fc] = interp(POLAR.tws, tws);
  const s = POLAR.speed;
  const top = s[r0][c0] * (1 - fc) + s[r0][c1] * fc;
  const bot = s[r1][c0] * (1 - fc) + s[r1][c1] * fc;
  return top * (1 - fr) + bot * fr;
}

function vmgAt(table: number[], tws: number): number {
  const [c0, c1, fc] = interp(POLAR.tws, tws);
  return table[c0] * (1 - fc) + table[c1] * fc;
}

/**
 * Speed made good towards a destination, in knots.
 * twa: angle between the course to the destination and the true wind (0 = dead upwind, 180 = dead downwind).
 * Upwind of the closest sailable angle the boat tacks (beat VMG); deep downwind it gybes (run VMG).
 * Below 4 kn of wind the table is scaled down linearly (very light air).
 */
export function speedTowards(twaDeg: number, twsKn: number, factor = 1): number {
  const twa = Math.min(180, Math.abs(((twaDeg + 540) % 360) - 180));
  const tws = Math.max(0, twsKn);
  const light = tws < POLAR.tws[0] ? tws / POLAR.tws[0] : 1;
  const w = Math.max(tws, POLAR.tws[0]);
  let v: number;
  if (twa < POLAR.twa[0]) {
    v = vmgAt(POLAR.beatVmg, w);
  } else if (twa > POLAR.twa[POLAR.twa.length - 1]) {
    v = Math.max(vmgAt(POLAR.runVmg, w), bilinear(POLAR.twa[POLAR.twa.length - 1], w) * Math.cos(((twa - 150) * Math.PI) / 180));
  } else {
    v = bilinear(twa, w);
  }
  return Math.min(HULL_SPEED_KN, v) * light * factor;
}
