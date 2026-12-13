import { describe, expect, it } from "vitest";
import { bestRun, samplePoints, simulate, stageSteps, trueWindAngle, weatherAt, type Limits, type Run, type StageForecast } from "./weather";
import { speedTowards } from "./polar";
import type { Waypoint } from "./plan";

const wp = (seq: number, lat: number, lon: number, mode: Waypoint["mode"] = "sail"): Waypoint => ({ id: String(seq), seq, name: `P${seq}`, lat, lon, kind: "harbour", mode, stayNights: 0, targetDate: null, notes: null });
// 10 nm due north
const route = [wp(0, 55, 12), wp(1, 55 + 10 / 60, 12)];
const lim: Limits = {
  maxWindKn: 18, maxGustKn: 24, maxWaveM: 1.2, maxUpwindWindKn: 14, maxHoursPerDay: 6, hardMaxHoursPerDay: 8, arriveBeforeSunsetH: 1,
  nightSailing: false, preferredDeparture: "09:00", motorBelowKn: 3, motorSpeedKn: 4.75, canalSpeedKn: 2.5, polarFactor: 0.85, routeFactor: 1,
};
const T0 = Date.UTC(2027, 6, 1) / 1000;
function forecast(wind: number, dir: number, hours = 48, wave: number | null = 0.5): StageForecast {
  const times = Array.from({ length: hours }, (_, i) => T0 + i * 3600);
  const pt = (lat: number) => ({ lat, lon: 12, windKn: times.map(() => wind), gustKn: times.map(() => wind * 1.3), dirDeg: times.map(() => dir), waveM: times.map(() => wave), spreadKn: times.map(() => 2) });
  return { times, points: [pt(55), pt(55.17)] };
}
const longDay = () => ({ date: "2027-07-01", sunrise: T0 + 3 * 3600, sunset: T0 + 20 * 3600, tempMax: 22, tempMin: 14, uvMax: 5, rainMm: 0 });
const run = (f: StageForecast, dep = T0 + 8 * 3600, l = lim) => {
  const steps = stageSteps(route, l.routeFactor);
  return simulate(steps, samplePoints(steps), f, dep, l, longDay(), { overnight: false, nominalHours: 2 });
};

describe("weather windows", () => {
  it("measures the true wind angle against the course", () => {
    expect(trueWindAngle(0, 0)).toBe(0);
    expect(trueWindAngle(0, 180)).toBe(180);
    expect(trueWindAngle(350, 80)).toBe(90);
  });

  it("interpolates wind direction across north without spinning through south", () => {
    const f = forecast(10, 350, 3);
    f.points[0].dirDeg[1] = 10;
    expect(weatherAt(f, f.points[0], T0 + 1800)!.dir).toBeCloseTo(0, 0);
  });

  it("sails a beam reach at polar speed and calls it good", () => {
    const r = run(forecast(10, 90));
    expect(r.hours).toBeCloseTo(10 / speedTowards(90, 10, 0.85), 1);
    expect(r.pointOfSail).toBe("reach");
    expect(r.verdict).toBe("go");
    expect(r.motorHours).toBe(0);
  });

  it("stays in port above the wind limit and when beating into a fresh breeze", () => {
    expect(run(forecast(22, 90)).nogo.map((x) => x.k)).toEqual(expect.arrayContaining(["wind", "gust"]));
    const beat = run(forecast(15, 0));
    expect(beat.nogo.map((x) => x.k)).toContain("upwind");
  });

  it("motors in light air", () => {
    const r = run(forecast(1, 90));
    expect(r.motorHours).toBeCloseTo(r.hours, 5);
    expect(r.hours).toBeCloseTo(10 / 4.75, 1);
  });

  it("refuses an arrival after sunset and flags one inside the safety margin", () => {
    expect(run(forecast(10, 90), T0 + 19 * 3600).nogo.map((x) => x.k)).toContain("sunset");
    const r = run(forecast(10, 90), T0 + 17.5 * 3600);
    expect(r.verdict).toBe("caution");
    expect(r.caution.map((x) => x.k)).toContain("sunset");
  });

  it("counts an arrival after midnight as after sunset", () => {
    expect(run(forecast(10, 90, 60), T0 + 23 * 3600).nogo.map((x) => x.k)).toContain("sunset");
  });

  it("allows a stage planned longer than the hard maximum up to 25 % over plan", () => {
    const steps = stageSteps(route, 1);
    const slow = { ...lim, hardMaxHoursPerDay: 1.5, maxHoursPerDay: 1 };
    const sim = (nominalHours: number) => simulate(steps, samplePoints(steps), forecast(1, 90), T0 + 8 * 3600, slow, longDay(), { overnight: false, nominalHours });
    expect(sim(1).nogo.map((x) => x.k)).toContain("hours"); // 2.1 h > 1.5 h hard max
    expect(sim(2).caution.map((x) => x.k)).toContain("hours"); // planned 2 h, 2.1 h is fine but long
  });

  it("says unknown when the forecast ends before arrival", () => {
    expect(run(forecast(10, 90, 10), T0 + 8 * 3600).verdict).toBe("unknown");
  });

  it("prefers a good departure, then the shorter one, then the preferred time", () => {
    const mk = (departure: number, verdict: Run["verdict"], hours: number) => ({ departure, verdict, hours, motorHours: 0 }) as Run;
    const pref = T0 + 9 * 3600;
    expect(bestRun([mk(T0 + 6 * 3600, "caution", 3), mk(T0 + 12 * 3600, "go", 4)], pref)!.verdict).toBe("go");
    expect(bestRun([mk(T0 + 6 * 3600, "go", 4), mk(T0 + 9 * 3600, "go", 4)], pref)!.departure).toBe(pref);
  });
});
