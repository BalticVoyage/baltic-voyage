// Point of sail from the course and the true wind: what the crew calls the course (Halbwind, raumschots, …).

export type PointOfSail = "beat" | "closeHauled" | "beamReach" | "broadReach" | "run";

/** `twa` 0 = dead upwind, 180 = dead downwind. Below ~50° a Vega can't point: it has to tack (beat). */
export function pointOfSail(twa: number): PointOfSail {
  const a = Math.min(180, Math.abs(twa));
  if (a < 50) return "beat";
  if (a < 75) return "closeHauled";
  if (a < 115) return "beamReach";
  if (a < 155) return "broadReach";
  return "run";
}

/** Which side the wind comes over: starboard (from the right) or port. Null when dead up- or downwind. */
export function windSide(course: number, windFrom: number): "starboard" | "port" | null {
  const rel = ((windFrom - course + 540) % 360) - 180; // −180..180, + = from the right
  if (Math.abs(rel) < 3 || Math.abs(rel) > 177) return null;
  return rel > 0 ? "starboard" : "port";
}

/** 0–359° → N, NNE, NE … */
export function compass(deg: number): string {
  const names = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return names[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

type T = { t: number; kn: number; tws: number; twa: number; gust: number; motoring: boolean; course: number; twd: number };

/** One row per full hour of the passage (plus departure and arrival), from the simulated trace. */
export function hourlyRows<P extends T>(trace: P[], departure: number, arrival: number): (P & { at: number })[] {
  if (!trace.length) return [];
  const times = [departure];
  for (let h = Math.ceil(departure / 3600 + 1e-9) * 3600; h < arrival - 600; h += 3600) if (h - departure >= 600) times.push(h);
  times.push(arrival);
  return times.map((at) => {
    let best = trace[0];
    for (const p of trace) if (Math.abs(p.t - at) < Math.abs(best.t - at)) best = p;
    return { ...best, at };
  });
}
