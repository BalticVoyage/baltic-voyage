import { describe, expect, it } from "vitest";
import { forecastPoints, reachOptions, type NearHarbour, type NearbyData } from "./nearby";
import type { Limits, StageForecast } from "./weather";

const lim: Limits = {
  maxWindKn: 18, maxGustKn: 24, maxWaveM: 1.2, maxUpwindWindKn: 14, maxHoursPerDay: 6, hardMaxHoursPerDay: 8, arriveBeforeSunsetH: 1,
  nightSailing: false, preferredDeparture: "09:00", motorBelowKn: 3, motorSpeedKn: 4.75, canalSpeedKn: 2.5, polarFactor: 0.85, routeFactor: 1,
};
const T0 = Date.UTC(2027, 6, 1) / 1000;
const NOW = T0 + 9 * 3600;
const POS = { lat: 55, lon: 12 };
const k = Math.cos((55 * Math.PI) / 180);

function forecastAround(wind: number, dir: number): StageForecast {
  const times = Array.from({ length: 48 }, (_, i) => T0 + i * 3600);
  return { times, points: forecastPoints(POS).map((p) => ({ ...p, windKn: times.map(() => wind), gustKn: times.map(() => wind * 1.3), dirDeg: times.map(() => dir), waveM: times.map(() => 0.4), spreadKn: times.map(() => 2) })) };
}
const h = (id: string, dNorth: number, dEast: number, kind: NearHarbour["kind"] = "backup"): NearHarbour => ({ id, name: id, lat: 55 + dNorth / 60, lon: 12 + dEast / 60 / k, kind, ahead: kind === "route", depthM: 3 });
const data = (harbours: NearHarbour[], f: StageForecast | null = forecastAround(10, 0)): NearbyData => ({
  harbours,
  forecast: f,
  days: [{ date: "2027-07-01", start: T0, sunrise: T0 + 3 * 3600, sunset: T0 + 20 * 3600, tempMax: null, tempMin: null, uvMax: null, rainMm: null }],
  limits: lim,
  boat: { ...POS, t: NOW },
  next: { name: "north", lat: 55 + 12 / 60, lon: 12 },
  builtAt: NOW,
});

describe("where can we go", () => {
  it("leaves out harbours beyond 30 nm", () => {
    const o = reachOptions(data([h("near", 5, 0), h("far", 40, 0)]), POS, NOW);
    expect(o.map((x) => x.h.id)).toEqual(["near"]);
  });

  it("puts a harbour over our limits after the others, even when it is quicker", () => {
    // 16 kn from the north: beating north is over the upwind limit (14 kn); running south is fine.
    const o = reachOptions(data([h("north", 6, 0, "route"), h("south", -10, 0)], forecastAround(16, 0)), POS, NOW);
    const south = o.find((x) => x.h.id === "south")!;
    const north = o.find((x) => x.h.id === "north")!;
    expect(south.run!.pointOfSail).toBe("downwind");
    expect(north.run!.verdict).toBe("nogo");
    expect(south.run!.verdict).not.toBe("nogo");
    expect(o.map((x) => x.h.id)).toEqual(["south", "north"]);
  });

  it("sorts the ones within our limits by time to get there", () => {
    const o = reachOptions(data([h("far", 0, 12), h("near", 0, 5)], forecastAround(10, 0)), POS, NOW);
    expect(o.map((x) => x.h.id)).toEqual(["near", "far"]);
    expect(o[0].run!.hours).toBeLessThan(o[1].run!.hours);
  });

  it("tells what lies back the way we came and what is on our route", () => {
    const o = reachOptions(data([h("north", 12, 0, "route"), h("south", -8, 0)]), POS, NOW);
    expect(o.find((x) => x.h.id === "south")!.back).toBe(true);
    const north = o.find((x) => x.h.id === "north")!;
    expect(north.back).toBe(false);
    expect(north.onRoute).toBe(true);
  });

  it("gives distances only without a forecast for here, nearest first", () => {
    const o = reachOptions(data([h("b", 9, 0), h("a", 0, 4)], null), POS, NOW);
    expect(o.map((x) => [x.h.id, x.run])).toEqual([["a", null], ["b", null]]);
    expect(o[0].nm).toBeCloseTo(4, 1);
    expect(o[0].brg).toBeCloseTo(90, 0);
  });

  it("does not use a forecast fetched for somewhere far away", () => {
    const far = { lat: 56, lon: 12 };
    const o = reachOptions(data([{ ...h("x", 0, 0), lat: 56.05 }]), far, NOW);
    expect(o[0].run).toBeNull();
  });
});
