import { describe, expect, it } from "vitest";
import { engineSeconds, simplify, summariseDay, weatherOver, type LogFix, type Place } from "./logDay";

const T0 = Date.parse("2027-06-22T06:00:00Z") / 1000;
const A: Place = { name: "Helsingør", lat: 56.04, lon: 12.62 };
const B: Place = { name: "Höganäs", lat: 56.2, lon: 12.55 };
const H = [A, B];
/** Straight line from p to q at `kn`, one fix a minute, starting at t. */
function line(p: { lat: number; lon: number }, q: { lat: number; lon: number }, kn: number, t: number, motion: string[] | null = null): LogFix[] {
  const nm = Math.hypot(q.lat - p.lat, (q.lon - p.lon) * Math.cos((p.lat * Math.PI) / 180)) * 60;
  const n = Math.max(2, Math.round((nm / kn) * 60));
  return Array.from({ length: n + 1 }, (_, i) => ({ t: t + i * 60, lat: p.lat + ((q.lat - p.lat) * i) / n, lon: p.lon + ((q.lon - p.lon) * i) / n, sogKn: kn, cog: null, motion }));
}
const still = (p: { lat: number; lon: number }, t: number, minutes: number): LogFix[] =>
  Array.from({ length: minutes / 5 }, (_, i) => ({ t: t + i * 300, lat: p.lat + (i % 2) * 0.00003, lon: p.lon, sogKn: 0, cog: null, motion: ["stationary"] }));

describe("summariseDay", () => {
  it("finds a passage from harbour to harbour", () => {
    const sail = line(A, B, 4.8, T0 + 3600);
    const s = summariseDay([...still(A, T0, 60), ...sail, ...still(B, sail.at(-1)!.t + 300, 120)], H);
    expect(s.kind).toBe("sail");
    expect([s.fromName, s.toName]).toEqual(["Helsingør", "Höganäs"]);
    expect(s.nm).toBeGreaterThan(9.5);
    expect(s.avgKn).toBeCloseTo(4.8, 0);
    expect(s.departedAt).toBe(T0 + 3600);
    expect(s.hourly.length).toBeGreaterThanOrEqual(2);
    expect(s.track.sea[0].length).toBeLessThan(10); // a straight line needs only its ends
  });
  it("calls a long walk from the harbour a day ashore", () => {
    const town = { lat: A.lat + 0.02, lon: A.lon + 0.02 };
    const walk = [...line(A, town, 2.4, T0, ["walking"]), ...line(town, A, 2.4, T0 + 3000, ["walking"])];
    expect(summariseDay([...still(A, T0 - 3600, 60), ...walk], H).kind).toBe("ashore");
  });
  it("calls a train ride (fast, with a gap) a day ashore, not sailing", () => {
    const lund = { lat: 55.7, lon: 13.19 };
    const fx = [...still(A, T0, 30), ...still(lund, T0 + 2 * 3600, 120)];
    const s = summariseDay(fx, H);
    expect(s.kind).toBe("ashore");
    expect(s.nm).toBe(0);
    expect(s.landKm).toBeGreaterThan(40);
  });
  it("keeps sailing and the walk in town apart", () => {
    const sail = line(A, B, 5, T0);
    const town = { lat: B.lat + 0.015, lon: B.lon + 0.02 };
    const t1 = sail.at(-1)!.t + 1800;
    const walk = [...line(B, town, 2.6, t1, ["walking"]), ...line(town, B, 2.6, t1 + 2400, ["walking"])];
    const s = summariseDay([...sail, ...still(B, sail.at(-1)!.t + 60, 25), ...walk], H);
    expect(s.kind).toBe("mixed");
    expect(s.nm).toBeGreaterThan(9.5);
    expect(s.arrivedAt).toBe(sail.at(-1)!.t);
  });
  it("calls a day at the pontoon a harbour day", () => {
    const s = summariseDay(still(A, T0, 600), H);
    expect(s).toMatchObject({ kind: "harbour", fromName: "Helsingør", nm: 0, departedAt: null });
  });
  it("treats slow movement without motion data as a likely walk, marked unsure", () => {
    const town = { lat: A.lat + 0.02, lon: A.lon + 0.025 };
    const walk = [...line(A, town, 2.5, T0), ...line(town, A, 2.5, T0 + 3000)];
    const s = summariseDay(walk, H);
    expect(s.kind).toBe("ashore");
    expect(s.detection.segments[0].unsure).toBe(true);
  });
});

describe("engine, weather, track", () => {
  it("adds up engine time from the taps", () => {
    expect(engineSeconds([], 0)).toBeNull();
    expect(engineSeconds([{ at: 100, kind: "engine_on" }, { at: 700, kind: "engine_off" }, { at: 1000, kind: "engine_on" }], 1600)).toBe(1200);
  });
  it("sums up the weather of the passage", () => {
    const wx = [0, 1, 2].map((i) => ({ t: T0 + i * 3600, wind: 9 + i * 2, dir: 315, gust: 14 + i, wave: 0.5, temp: 16 + i, rain: 0 }));
    expect(weatherOver(wx, T0, T0 + 7200)).toMatchObject({ windMin: 9, windMax: 13, dir: 315, gust: 16, wave: 0.5, tempMin: 16, tempMax: 18, rainMm: 0 });
  });
  it("keeps the corners of a track", () => {
    const s = simplify([[12, 55], [12.05, 55], [12.1, 55], [12.1, 55.05], [12.1, 55.1]]);
    expect(s).toEqual([[12, 55], [12.1, 55], [12.1, 55.1]]);
  });
});
