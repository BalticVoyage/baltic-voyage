import { describe, expect, it } from "vitest";
import { checkFixes, haversineNm, parseFeature, type Fix } from "./track";

const fix = (minutes: number, lat: number, lon: number, extra: Partial<Fix> = {}): Fix => ({
  deviceId: "iphone",
  recordedAt: new Date(Date.UTC(2026, 5, 20, 8, minutes)),
  lat,
  lon,
  speedKn: null,
  courseDeg: null,
  accuracyM: 5,
  battery: null,
  motion: null,
  ...extra,
});

describe("haversineNm", () => {
  it("one minute of latitude is about one nautical mile", () => {
    expect(haversineNm(55.0, 12.0, 55 + 1 / 60, 12.0)).toBeCloseTo(1, 1);
  });
});

describe("parseFeature", () => {
  it("parses an Overland feature and converts speed to knots", () => {
    const f = parseFeature(
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [12.42, 55.63] },
        properties: { timestamp: "2026-06-20T08:00:00Z", speed: 2.5, course: 10, horizontal_accuracy: 5, device_id: "moritz", motion: ["driving", "stationary", "<b>"] },
      },
      "fallback",
    );
    expect(f).toMatchObject({ deviceId: "moritz", lat: 55.63, lon: 12.42, speedKn: 4.9, courseDeg: 10, motion: ["driving", "stationary"] });
  });

  it("treats -1 speed as unknown and rejects garbage", () => {
    const f = parseFeature(
      { type: "Feature", geometry: { type: "Point", coordinates: [12, 55] }, properties: { timestamp: "2026-06-20T08:00:00Z", speed: -1 } },
      "fallback",
    );
    expect(f?.speedKn).toBeNull();
    expect(f?.deviceId).toBe("fallback");
    expect(parseFeature({ type: "Feature", geometry: { type: "Point", coordinates: [500, 55] }, properties: { timestamp: "x" } }, "d")).toBeNull();
  });
});

describe("checkFixes", () => {
  it("accepts a normal sailing track", () => {
    // ~5 kn north: 0.0833 nm per minute
    const out = checkFixes([fix(0, 55.6, 12.4), fix(1, 55.6 + 0.0833 / 60, 12.4), fix(2, 55.6 + 0.1666 / 60, 12.4)], null);
    expect(out.every((f) => !f.flagged)).toBe(true);
  });

  it("flags a spoofed jump and keeps measuring from the last good fix", () => {
    const out = checkFixes(
      [fix(0, 59.4, 24.7), fix(1, 60.5, 28.0), fix(2, 59.4 + 0.08 / 60, 24.7)], // jump towards the east, then back
      null,
    );
    expect(out.map((f) => f.flagged)).toEqual([false, true, false]);
    expect(out[1].flagReason).toMatch(/jump/);
  });

  it("flags poor accuracy and uses the previous stored fix", () => {
    const prev = { recordedAt: new Date(Date.UTC(2026, 5, 20, 7, 59)), lat: 55.6, lon: 12.4 };
    const out = checkFixes([fix(0, 55.6, 12.4, { accuracyM: 900 }), fix(1, 57, 12.4)], prev);
    expect(out[0].flagReason).toMatch(/accuracy/);
    expect(out[1].flagged).toBe(true);
  });
});
