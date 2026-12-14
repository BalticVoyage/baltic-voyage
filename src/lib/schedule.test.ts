import { describe, expect, it } from "vitest";
import { indicativeSchedule, type TripEvent } from "./schedule";
import type { Stage, Waypoint } from "./plan";

const wp = (name: string, stayNights = 0) => ({ id: name, name, lat: 55, lon: 12, stayNights }) as unknown as Waypoint;
const stages = (n: number, stayAt = -1) =>
  Array.from({ length: n }, (_, i) => ({ index: i, from: wp(`H${i}`), to: wp(`H${i + 1}`, i === stayAt ? 2 : 0) }) as unknown as Stage);
const s = { startDate: "2027-06-15", endDate: "2027-09-30", harbourDaysPerWeek: 2, maxDaysInARow: 5 };

describe("indicative schedule", () => {
  it("sails five days in seven on average", () => {
    const r = indicativeSchedule(stages(10), s, []);
    expect(r.days.slice(0, 7).map((d) => d.kind)).toEqual(["sail", "sail", "sail", "rest", "sail", "sail", "sail"]);
    expect(r.arrivals[0]).toBe("2027-06-15");
    expect(r.home).toBe(r.days.findLast((d) => d.kind === "sail")!.date);
    expect(r.days.filter((d) => d.kind === "sail")).toHaveLength(10);
  });
  it("waits in harbour during a fixed event and says where", () => {
    const ev: TripEvent = { id: "w", title: "Wedding", starts: "2027-06-18", ends: "2027-06-20", kind: "away", destination: "Paris" };
    const r = indicativeSchedule(stages(10), s, [ev]);
    expect(r.days.slice(3, 6).map((d) => d.kind)).toEqual(["event", "event", "event"]);
    expect(r.events[0]).toMatchObject({ at: { name: "H3" }, dayOfTrip: 4, stagesDone: 3 });
    // the event already gave the harbour days, so sailing goes on straight after it
    expect(r.days[6].kind).toBe("sail");
  });
  it("keeps planned nights in a harbour", () => {
    const r = indicativeSchedule(stages(3, 0), { ...s, harbourDaysPerWeek: 0 }, []);
    expect(r.days.map((d) => d.kind)).toEqual(["sail", "stay", "stay", "sail", "sail"]);
  });
  it("starts from today and the next stage once under way", () => {
    const r = indicativeSchedule(stages(5), s, [], "2027-07-01", 3);
    expect(r.days[0]).toMatchObject({ date: "2027-07-01", kind: "sail", stage: 3 });
    expect(r.arrivals.slice(0, 3)).toEqual([null, null, null]);
  });
});
