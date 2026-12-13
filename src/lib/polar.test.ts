import { describe, expect, it } from "vitest";
import { HULL_SPEED_KN, speedTowards } from "./polar";

describe("speedTowards", () => {
  it("matches the table at a grid point", () => {
    expect(speedTowards(90, 10)).toBeCloseTo(6.14, 2);
  });
  it("interpolates between grid points", () => {
    expect(speedTowards(90, 11)).toBeCloseTo((6.14 + 6.41) / 2, 2);
  });
  it("uses beat VMG when the destination is upwind", () => {
    expect(speedTowards(20, 12)).toBeCloseTo(3.71, 2);
    expect(speedTowards(-20, 12)).toBeCloseTo(3.71, 2); // wind from the other side
  });
  it("caps at hull speed and applies the cruising factor", () => {
    expect(speedTowards(120, 20)).toBe(HULL_SPEED_KN);
    expect(speedTowards(90, 10, 0.85)).toBeCloseTo(6.14 * 0.85, 2);
  });
  it("slows down in very light air", () => {
    expect(speedTowards(90, 3)).toBeCloseTo(4.61 / 2, 2);
  });
});
