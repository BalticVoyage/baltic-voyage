import { describe, expect, it } from "vitest";
import { compass, hourlyRows, pointOfSail, windSide } from "./pointOfSail";

describe("point of sail", () => {
  it("names the course from the wind angle", () => {
    expect([30, 55, 90, 130, 170].map(pointOfSail)).toEqual(["beat", "closeHauled", "beamReach", "broadReach", "run"]);
  });
  it("finds the side the wind comes over", () => {
    expect(windSide(0, 90)).toBe("starboard"); // heading north, wind from the east
    expect(windSide(0, 270)).toBe("port");
    expect(windSide(350, 20)).toBe("starboard");
    expect(windSide(90, 270)).toBeNull();
  });
  it("gives compass points", () => {
    expect([0, 44, 46, 180, 350].map(compass)).toEqual(["N", "NE", "NE", "S", "N"]);
  });
  it("makes a row per full hour plus departure and arrival", () => {
    const p = (t: number) => ({ t, kn: 5, tws: 10, twa: 90, gust: 14, motoring: false, course: 0, twd: 90 });
    const rows = hourlyRows([p(1000), p(4000), p(8000), p(11000)], 900, 11500);
    expect(rows.map((r) => r.at)).toEqual([900, 3600, 7200, 10800, 11500]);
    expect(rows[1].t).toBe(4000);
  });
});
