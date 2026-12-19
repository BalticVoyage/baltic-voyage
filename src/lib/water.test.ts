import { describe, expect, it } from "vitest";
import { WaterMap, tilesAround, waysFrom, type WaterIndex } from "./water";
import { haversineNm } from "./track";

const ix: WaterIndex = { tileLat: 0.5, tileLon: 1, rows: 240, cols: 240, depth: 2, tiles: ["55.0_12.0"] };
const cellLat = 0.5 / 240;
const cellLon = 1 / 240;

/** One tile, all water except where `land(lat, lon)` says so. */
function mapWith(land: (lat: number, lon: number) => boolean) {
  const bits = new Uint8Array((240 * 240) / 8);
  for (let r = 0; r < 240; r++)
    for (let c = 0; c < 240; c++) {
      const lat = 55.5 - (r + 0.5) * cellLat;
      const lon = 12 + (c + 0.5) * cellLon;
      if (land(lat, lon)) continue;
      const k = r * 240 + c;
      bits[k >> 3] |= 1 << (7 - (k & 7));
    }
  return new WaterMap(ix, new Map([["55.0_12.0", bits]]));
}

const A = { lat: 55.25, lon: 12.2 };
const B = { id: "b", lat: 55.25, lon: 12.8 }; // about 20.6 nm east

describe("ways by water", () => {
  it("lists only the tiles there are", () => {
    expect(tilesAround(A, 10, ix)).toEqual(["55.0_12.0"]);
  });

  it("goes straight across open water", () => {
    const w = waysFrom(mapWith(() => false), A, [B], 45).get("b")!;
    expect(w.kind).toBe("water");
    if (w.kind !== "water") return;
    expect(w.way.nm).toBeCloseTo(haversineNm(A.lat, A.lon, B.lat, B.lon), 0);
    expect(w.way.pts.length).toBeLessThanOrEqual(4);
  });

  it("goes round an island in the way", () => {
    // A wall of land from 55.15 to 55.35 between A and B.
    const map = mapWith((lat, lon) => lon > 12.45 && lon < 12.55 && lat > 55.15 && lat < 55.35);
    const w = waysFrom(map, A, [B], 45).get("b")!;
    expect(w.kind).toBe("water");
    if (w.kind !== "water") return;
    const direct = haversineNm(A.lat, A.lon, B.lat, B.lon);
    expect(w.way.nm).toBeGreaterThan(direct + 2);
    // Every turn point is in water and the way passes the wall at one of its ends.
    expect(w.way.pts.some((p) => p.lat <= 55.15 || p.lat >= 55.35)).toBe(true);
  });

  it("finds no way into a closed lagoon", () => {
    const ring = (lat: number, lon: number) => {
      const d = haversineNm(lat, lon, B.lat, B.lon);
      return d > 1.5 && d < 2.5;
    };
    const w = waysFrom(mapWith(ring), A, [B], 45).get("b")!;
    expect(w.kind).toBe("blocked");
  });

  it("says when we are outside the depth data", () => {
    const w = waysFrom(mapWith(() => false), { lat: 57, lon: 15 }, [B], 45).get("b")!;
    expect(w.kind).toBe("nodata");
  });
});
