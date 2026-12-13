import { describe, expect, it } from "vitest";
import { clockAt, dayStart, localDate, offsetS, tzFor } from "./tz";

describe("time at the boat", () => {
  it("picks the zone by area", () => {
    expect(tzFor(55.68, 12.57)).toBe("Europe/Copenhagen"); // Copenhagen
    expect(tzFor(59.33, 18.07)).toBe("Europe/Copenhagen"); // Stockholm
    expect(tzFor(60.1, 19.94)).toBe("Europe/Helsinki"); // Mariehamn
    expect(tzFor(59.44, 24.75)).toBe("Europe/Helsinki"); // Tallinn
  });
  it("finds local dates, offsets and midnight in summer", () => {
    const t = Date.parse("2027-06-22T22:30:00Z") / 1000;
    expect(localDate(t, "Europe/Copenhagen")).toBe("2027-06-23");
    expect(offsetS(t, "Europe/Copenhagen")).toBe(7200);
    expect(offsetS(t, "Europe/Helsinki")).toBe(10800);
    expect(dayStart("2027-06-23", "Europe/Copenhagen")).toBe(Date.parse("2027-06-22T22:00:00Z") / 1000);
    expect(clockAt(t, "Europe/Copenhagen")).toBe("00:30");
  });
});
