import { describe, expect, it } from "vitest";
import { buildStages, progressAlongRoute, summarise, type PlanSettings, type Waypoint } from "./plan";

const S: PlanSettings = {
  startDate: "2027-06-15",
  endDate: "2027-09-30",
  maxHoursPerDay: 6,
  hardMaxHoursPerDay: 8,
  maxStageNm: 35,
  harbourDaysPerWeek: 2,
  sailSpeedKn: 5,
  motorSpeedKn: 5,
  canalSpeedKn: 2.5,
  routeFactor: 1,
};

let n = 0;
const wp = (name: string, lat: number, lon: number, kind: "harbour" | "turn" = "harbour", mode: Waypoint["mode"] = "sail"): Waypoint => ({
  id: name,
  seq: n++,
  name,
  lat,
  lon,
  kind,
  mode,
  stayNights: 0,
  targetDate: null,
  notes: null,
});

// Due north along 12°E: 1/60° latitude = 1 nm.
const route = [
  wp("A", 55, 12),
  wp("turn", 55 + 10 / 60, 12, "turn"),
  wp("B", 55 + 20 / 60, 12), // 20 nm: 4 h
  wp("C", 55 + 55 / 60, 12), // 35 nm: 7 h -> long
  wp("D", 56 + 40 / 60, 12), // 45 nm: 9 h -> overnight
  wp("E", 56 + 50 / 60, 12, "harbour", "canal"), // 10 nm canal: 4 h
];

describe("buildStages", () => {
  const st = buildStages(route, S);
  it("makes one stage per harbour-to-harbour day and skips turn points", () => {
    expect(st.map((s) => `${s.from.name}-${s.to.name}`)).toEqual(["A-B", "B-C", "C-D", "D-E"]);
    expect(st[0].nm).toBeCloseTo(20, 1);
    expect(st[3].endNm).toBeCloseTo(110, 0);
  });
  it("flags long days and days over the hard maximum", () => {
    expect(st.map((s) => s.status)).toEqual(["ok", "long", "too_long", "ok"]);
    expect(st[3].mode).toBe("canal");
    expect(st[3].hours).toBeCloseTo(4, 1);
  });
});

describe("progressAlongRoute", () => {
  it("measures distance made good along the route", () => {
    const track = [{ lat: 55.01, lon: 12.01 }, { lat: 55 + 30 / 60, lon: 12.02 }];
    expect(progressAlongRoute(route, track, S).nm).toBeCloseTo(30, 0);
  });
  it("does not jump to the end when start and finish are the same harbour", () => {
    const loop = [wp("Home", 55, 12), wp("Away", 55.5, 12), wp("Home", 55, 12.01)];
    expect(progressAlongRoute(loop, [{ lat: 55, lon: 12 }], S).nm).toBeLessThan(1);
    const back = [{ lat: 55, lon: 12 }, { lat: 55.25, lon: 12 }, { lat: 55.5, lon: 12 }, { lat: 55.25, lon: 12.005 }];
    expect(progressAlongRoute(loop, back, S).nm).toBeCloseTo(45, 0);
  });
  it("ignores fixes far off the route", () => {
    expect(progressAlongRoute(route, [{ lat: 60, lon: 25 }], S)).toEqual({ nm: 0, offRouteNm: null });
  });
});

describe("summarise", () => {
  const st = buildStages(route, S);
  it("before departure: full time and distance ahead", () => {
    const s = summarise(st, route, S, 0, new Date("2027-01-10"));
    expect(s.tripDays).toBe(108);
    expect(s.elapsedDays).toBe(0);
    expect(s.remainingStages).toBe(4);
    expect(s.status).toBe("good");
  });
  it("behind schedule when little distance is made late in the trip", () => {
    const s = summarise(st, route, S, 10, new Date("2027-09-28"));
    expect(s.remainingDays).toBe(3);
    expect(s.aheadDays).toBeLessThan(0);
    expect(s.status).toBe("behind");
  });
});

describe("routed legs", () => {
  const mk = (name: string, lat: number, extra: Partial<Waypoint> = {}): Waypoint => ({ ...wp(name, lat, 12), ...extra });
  it("uses the small auto factor on routed legs and the route factor on hand-drawn ones, and collects notes", () => {
    const s = { ...S, routeFactor: 1.5 };
    const pts = [
      mk("A", 55),
      mk("t", 55 + 5 / 60, { kind: "turn", source: "auto" }),
      mk("B", 55 + 10 / 60, { source: "auto", legNote: [{ kind: "narrow", spots: [{ at: [55.1, 12], m: 180 }] }] }),
      mk("C", 55 + 20 / 60, { source: "manual", legNote: [{ kind: "canal" }] }),
    ];
    const [ab, bc] = buildStages(pts, s);
    expect(ab.nm).toBeCloseTo(10 * 1.05, 1);
    expect(ab.notes.map((x) => x.kind)).toEqual(["narrow"]);
    expect(ab.manual).toBe(false);
    expect(bc.nm).toBeCloseTo(15, 1);
    expect(bc.manual).toBe(true);
    // progress uses the same distances
    expect(progressAlongRoute(pts, [{ lat: 55 + 10 / 60, lon: 12 }], s).nm).toBeCloseTo(10.5, 1);
  });
});
