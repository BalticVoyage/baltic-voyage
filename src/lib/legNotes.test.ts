import { describe, expect, it } from "vitest";
import { mergeNotes } from "./legNotes";

describe("mergeNotes", () => {
  it("keeps one note per kind, all narrow spots, and only unusual harbour approaches", () => {
    const m = mergeNotes([
      { kind: "narrow", spots: [{ at: [1, 1], m: 300 }] },
      { kind: "approach", m: 1200 },
      { kind: "narrow", spots: [{ at: [2, 2], m: 120 }] },
      { kind: "approach", m: 3900 },
      { kind: "canal" },
    ]);
    expect(m.map((n) => n.kind)).toEqual(["narrow", "approach", "canal"]);
    expect(m[0].kind === "narrow" && Math.min(...m[0].spots.map((s) => s.m))).toBe(120);
    expect(m[1].kind === "approach" && m[1].m).toBe(3900);
  });
});
