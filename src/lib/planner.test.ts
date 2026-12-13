import { describe, expect, it } from "vitest";
import { confidenceOf, formatFixes, parseFixes, planDays, rechain, summarisePlan, type StageWx } from "./planner";
import type { Stage, Waypoint } from "./plan";
import type { Run, Verdict } from "./weather";

const wp = (name: string, stayNights = 0): Waypoint => ({ id: name, seq: 0, name, lat: 55, lon: 12, kind: "harbour", mode: "sail", stayNights, targetDate: null, notes: null });
const H = ["A", "B", "C", "D", "E", "F"].map((n) => wp(n));
const stage = (i: number, hours = 4, to = H[i + 1]): Stage => ({ index: i, from: H[i], to, nm: hours * 5, hours, mode: "sail", startNm: 0, endNm: 0, status: "ok", notes: [], manual: false });
const DATES = ["2027-06-14", "2027-06-15", "2027-06-16", "2027-06-17", "2027-06-18"];
const day0 = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;
const run = (date: string, hour: number, verdict: Verdict, maxWind = 12, hours = 4): Run => ({
  departure: day0(date) + hour * 3600, arrival: day0(date) + (hour + hours) * 3600, hours, motorHours: 0, maxWind, maxGust: maxWind * 1.4, maxWave: 0.5,
  maxUpwindWind: 0, maxSpread: 2, avgWind: maxWind, avgDir: 270, pointOfSail: "reach", verdict, nogo: [], caution: [],
});
/** verdicts[day] for every departure 06–15 of that day */
const wx = (st: Stage, verdicts: Verdict[], wind = 12): StageWx => ({
  stage: st, overnight: false, fromOffset: 0,
  days: DATES.map((date, d) => ({ day: { date }, runs: Array.from({ length: 10 }, (_, h) => run(date, 6 + h, verdicts[d] ?? "go", wind, st.hours)) })),
});
const S = { maxHoursPerDay: 9, maxDaysInARow: 3, maxWindKn: 18, preferredDeparture: "08:00" };

describe("planDays", () => {
  it("waits in harbour on a bad day and sails the next stage afterwards", () => {
    const st = [stage(0), stage(1)];
    const m = new Map([[0, wx(st[0], ["go"])], [1, wx(st[1], ["go", "nogo", "go"])]]);
    const p = planDays(st, m, DATES.slice(0, 3), "steady", S);
    expect(p.map((d) => d.legs.map((l) => l.stage.index).join("") || d.stay?.why)).toEqual(["0", "weather", "1"]);
    expect(new Date(p[0].legs[0].run.departure * 1000).getUTCHours()).toBe(8);
  });
  it("sails two short stages in one day when making miles", () => {
    const st = [stage(0, 3), stage(1, 3), stage(2, 3)];
    const m = new Map(st.map((s) => [s.index, wx(s, ["go", "go", "go"])]));
    const p = planDays(st, m, DATES.slice(0, 2), "miles", S);
    expect(p[0].legs.map((l) => l.stage.index)).toEqual([0, 1]);
    expect(p[0].legs[1].run.departure).toBeGreaterThanOrEqual(p[0].legs[0].run.arrival + 45 * 60);
    expect(summarisePlan(p)).toMatchObject({ sailingDays: 2, harbourDays: 0, stages: 3 });
  });
  it("keeps the easy plan off windy days and leaves after nine", () => {
    const st = [stage(0)];
    const m = new Map([[0, wx(st[0], ["go", "go"], 15)]]);
    expect(planDays(st, m, DATES.slice(0, 1), "easy", S)[0].stay?.why).toBe("weather");
    const calm = new Map([[0, wx(st[0], ["go"], 10)]]);
    const p = planDays(st, calm, DATES.slice(0, 1), "easy", S);
    expect(new Date(p[0].legs[0].run.departure * 1000).getUTCHours()).toBe(9);
  });
  it("rests after the planned nights in a harbour and after too many days in a row", () => {
    const st = [stage(0, 4, wp("B", 1)), stage(1), stage(2), stage(3), stage(4)];
    const m = new Map(st.map((s) => [s.index, wx(s, ["go", "go", "go", "go", "go"])]));
    const p = planDays(st, m, DATES, "steady", S);
    expect(p.map((d) => d.legs.length ? "sail" : d.stay?.why)).toEqual(["sail", "planned", "sail", "sail", "sail"]);
    const p2 = planDays(st.slice(1), m, DATES, "steady", S);
    expect(p2.map((d) => d.legs.length ? "sail" : d.stay?.why)).toEqual(["sail", "sail", "sail", "rest", "sail"]);
  });
});

describe("days chosen by hand", () => {
  const st = [stage(0), stage(1), stage(2)];
  const m = new Map(st.map((s) => [s.index, wx(s, ["go", "caution", "go", "go"])]));
  it("stays when told to and sails the stage on the next day instead", () => {
    const p = planDays(st, m, DATES.slice(0, 3), "steady", S, parseFixes("2027-06-14~stay"));
    expect(p.map((d) => d.legs.map((l) => l.stage.index).join("") || d.stay?.why)).toEqual(["chosen", "weather", "0"]);
    expect(p[0].fixed).toBe(true);
  });
  it("sails a day the option would wait, at the chosen departure, and marks it", () => {
    const dep = day0("2027-06-15") + 11 * 3600;
    const p = planDays(st, m, DATES.slice(0, 3), "steady", S, parseFixes(`2027-06-15~${dep}`));
    expect(p.map((d) => d.legs.map((l) => l.stage.index).join(""))).toEqual(["0", "1", "2"]);
    expect(p[1].legs[0]).toMatchObject({ forced: true });
    expect(p[1].legs[0].run.departure).toBe(dep);
  });
  it("sails on a planned rest day when told to", () => {
    const st2 = [stage(0, 4, wp("B", 2)), stage(1)];
    const m2 = new Map(st2.map((s) => [s.index, wx(s, ["go", "go", "go", "go"])]));
    const p = planDays(st2, m2, DATES.slice(0, 3), "steady", S, parseFixes("2027-06-15~sail"));
    expect(p.map((d) => d.legs.map((l) => l.stage.index).join("") || d.stay?.why)).toEqual(["0", "1", "end"]);
  });
  it("reads and writes the choices in the address", () => {
    const f = parseFixes("2027-06-15~sail,junk,2027-06-14~stay,2027-06-16~1781600400,2027-06-17~x");
    expect(formatFixes(f)).toBe("2027-06-14~stay,2027-06-15~sail,2027-06-16~1781600400");
  });
});

describe("confidence and moving a stage", () => {
  it("rates model spread", () => {
    expect([1, 5, 9, null].map(confidenceOf)).toEqual(["high", "medium", "low", "unknown"]);
  });
  it("moves later stages along to the next good day", () => {
    const saved = new Map([[0, DATES[0]], [1, DATES[1]], [2, DATES[2]]]);
    const out = rechain([0, 1, 2], saved, 1, DATES[2], DATES, (k, d) => !(k === 2 && d === DATES[3]));
    expect([...out.entries()]).toEqual([[0, DATES[0]], [1, DATES[2]], [2, DATES[4]]]);
  });
});

describe("moving a stage when no good day is left", () => {
  it("leaves the later stages unplanned instead of putting them on a bad day", () => {
    const saved = new Map([[0, DATES[0]], [1, DATES[1]], [2, DATES[2]]]);
    const out = rechain([0, 1, 2], saved, 1, DATES[4], DATES, () => true);
    expect([...out.keys()]).toEqual([0, 1]);
  });
});
