import { describe, expect, it } from "vitest";
import { weatherReach } from "./reach";
import type { Stage } from "./plan";

const wp = (name: string, lat: number, lon: number) => ({ id: name, seq: 0, name, lat, lon, kind: "harbour" as const, mode: "sail" as const, stayNights: 0, targetDate: null, notes: null });
// A loop: east along 55° N for 10 stages of 30 nm, then straight back home in one long stage.
const pts = Array.from({ length: 11 }, (_, i) => wp(`P${i}`, 55, 12 + i * 0.87));
const stages: Stage[] = [...pts.slice(1).map((to, i) => ({ from: pts[i], to })), { from: pts[10], to: pts[0] }].map((x, index) => ({
  ...x, index, nm: 30, hours: 6, mode: "sail", startNm: index * 30, endNm: index * 30 + 30, status: "ok", notes: [], manual: false,
}));
const s = { maxStageNm: 35 };

describe("weatherReach", () => {
  it("keeps stages within five day trips of the boat", () => {
    const r = weatherReach(stages, s, { lat: 55, lon: 12 }, 0);
    expect(r.radiusNm).toBe(175);
    expect(r.stages).toEqual([0, 1, 2, 3, 4]);
  });
  it("does not show the far end of a loop near the start", () => {
    expect(weatherReach(stages, s, { lat: 55, lon: 12 }, 0).stages).not.toContain(10);
  });
  it("uses the area alone when the boat is off the route", () => {
    const r = weatherReach(stages, s, { lat: 55, lon: 20.7 }, null);
    expect(r.stages).toEqual([5, 6, 7, 8, 9]);
  });
  it("starts at the first harbour before there is any GPS fix", () => {
    const r = weatherReach(stages, s, null, null);
    expect(r.centre.fromGps).toBe(false);
    expect(r.stages[0]).toBe(0);
  });
});

describe("weatherReach setting", () => {
  it("follows the number of day trips from the plan settings", () => {
    const r = weatherReach(stages, { maxStageNm: 35, weatherReachDays: 2 }, { lat: 55, lon: 12 }, 0);
    expect(r.radiusNm).toBe(70);
    expect(r.stages).toEqual([0, 1]);
  });
});
