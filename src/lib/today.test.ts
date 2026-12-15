import { describe, expect, it } from "vitest";
import { todayStatus } from "./today";
import type { Stage, Waypoint } from "./plan";

const wp = (name: string, seq: number): Waypoint => ({ id: name, seq, name, lat: 55, lon: 12, kind: "harbour", mode: "sail", stayNights: 0, targetDate: null, notes: null });
const stage = (i: number, from: string, to: string, startNm: number, nm: number): Stage => ({
  index: i,
  from: wp(from, i),
  to: wp(to, i + 1),
  nm,
  hours: nm / 5,
  mode: "sail",
  startNm,
  endNm: startNm + nm,
  status: "ok",
  notes: [],
  manual: false,
});
const stages = [stage(0, "Brøndby", "Rødvig", 0, 27), stage(1, "Rødvig", "Klintholm", 27, 24), stage(2, "Klintholm", "Barhöft", 51, 41)];
const base = { stages, now: 1_000_000, startDate: "2027-06-15", endDate: "2027-09-30" };

describe("todayStatus", () => {
  it("counts down before the start", () => {
    const s = todayStatus({ ...base, progressNm: 0, last: null, today: "2027-06-10" });
    expect(s).toMatchObject({ phase: "before", daysToStart: 5 });
    if (s.phase === "before") expect(s.next?.to.name).toBe("Rødvig");
  });

  it("is in the last harbour reached between stages", () => {
    const s = todayStatus({ ...base, progressNm: 51, last: { t: base.now - 4 * 3600, lat: 0, lon: 0, kn: 0 }, today: "2027-06-17" });
    expect(s).toMatchObject({ phase: "harbour", dayN: 3, at: "Klintholm" });
    if (s.phase === "harbour") expect(s.next?.to.name).toBe("Barhöft");
  });

  it("is under way with a recent, fast fix past the harbour", () => {
    const s = todayStatus({ ...base, progressNm: 78, last: { t: base.now - 300, lat: 0, lon: 0, kn: 5 }, today: "2027-06-17" });
    expect(s.phase).toBe("underway");
    if (s.phase !== "underway") return;
    expect(s.stage.to.name).toBe("Barhöft");
    expect(s.doneNm).toBeCloseTo(27);
    expect(s.toGoNm).toBeCloseTo(14);
    expect(s.eta).toBe(base.now + Math.round((14 / 5) * 3600));
  });

  it("is not under way on an old fix", () => {
    const s = todayStatus({ ...base, progressNm: 78, last: { t: base.now - 3 * 3600, lat: 0, lon: 0, kn: 5 }, today: "2027-06-17" });
    expect(s.phase).toBe("harbour");
  });

  it("is home after the last stage", () => {
    expect(todayStatus({ ...base, progressNm: 92, last: null, today: "2027-09-30" }).phase).toBe("after");
  });
});
