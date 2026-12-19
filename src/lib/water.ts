// The way by water: where the depth data shows at least 2 m (see supabase/seed/water_tiles.py), and the
// shortest way through it from one position to many harbours. Pure, so the phone can run it offline.
import { haversineNm } from "./track";

export type WaterIndex = { tileLat: number; tileLon: number; rows: number; cols: number; depth: number; tiles: string[] };
export type LatLon = { lat: number; lon: number };
/** A way by water: the points to sail through (start and harbour included) and its length. */
export type Way = { pts: LatLon[]; nm: number };
/**
 * water: a way was found. nodata: we are outside the depth data (a lake, a canal) so only a straight line.
 * blocked: in the data, but no way within reach (behind a lock, in a lake, or the data closes a channel).
 */
export type WayResult = { kind: "water"; way: Way } | { kind: "nodata" } | { kind: "blocked" };

/** Snap distances: the boat may lie in a harbour basin, a harbour sits just inside the coast. */
const START_SNAP_NM = 1;
const END_SNAP_NM = 0.8;

export const tileKey = (i: number, j: number, ix: WaterIndex) => `${(i * ix.tileLat).toFixed(1)}_${(j * ix.tileLon).toFixed(1)}`;

/** Tiles that cover a circle around a position. */
export function tilesAround(p: LatLon, radiusNm: number, ix: WaterIndex): string[] {
  const dLat = radiusNm / 60;
  const dLon = radiusNm / 60 / Math.cos((p.lat * Math.PI) / 180);
  const out: string[] = [];
  const have = new Set(ix.tiles);
  for (let i = Math.floor((p.lat - dLat) / ix.tileLat); i <= Math.floor((p.lat + dLat) / ix.tileLat); i++)
    for (let j = Math.floor((p.lon - dLon) / ix.tileLon); j <= Math.floor((p.lon + dLon) / ix.tileLon); j++) {
      const k = tileKey(i, j, ix);
      if (have.has(k)) out.push(k);
    }
  return out;
}

/** The water map over loaded tiles; cells are addressed from the south-west (i north, j east). */
export class WaterMap {
  readonly cellLat: number;
  readonly cellLon: number;
  constructor(
    readonly ix: WaterIndex,
    private tiles: Map<string, Uint8Array>,
  ) {
    this.cellLat = ix.tileLat / ix.rows;
    this.cellLon = ix.tileLon / ix.cols;
  }
  cellOf(p: LatLon): [number, number] {
    return [Math.floor(p.lat / this.cellLat + 1e-9), Math.floor(p.lon / this.cellLon + 1e-9)];
  }
  centre(i: number, j: number): LatLon {
    return { lat: (i + 0.5) * this.cellLat, lon: (j + 0.5) * this.cellLon };
  }
  water(i: number, j: number): boolean {
    const ti = Math.floor(i / this.ix.rows);
    const tj = Math.floor(j / this.ix.cols);
    const t = this.tiles.get(tileKey(ti, tj, this.ix));
    if (!t) return false;
    const r = this.ix.rows - 1 - (i - ti * this.ix.rows); // rows run from the north
    const c = j - tj * this.ix.cols;
    const k = r * this.ix.cols + c;
    return ((t[k >> 3] >> (7 - (k & 7))) & 1) === 1;
  }
}

/** Binary heap of cell indices by distance. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, key: number) {
    const a = this.ids;
    const k = this.keys;
    let i = a.length;
    a.push(id);
    k.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      a[i] = a[p];
      k[i] = k[p];
      i = p;
    }
    a[i] = id;
    k[i] = key;
  }
  pop(): [number, number] {
    const a = this.ids;
    const k = this.keys;
    const top: [number, number] = [a[0], k[0]];
    const lastId = a.pop()!;
    const lastKey = k.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && k[c + 1] < k[c]) c++;
        if (k[c] >= lastKey) break;
        a[i] = a[c];
        k[i] = k[c];
        i = c;
      }
      a[i] = lastId;
      k[i] = lastKey;
    }
    return top;
  }
}

/**
 * Shortest ways by water from `from` to each target, up to `maxNm` long: one search over the cells
 * around us (8 neighbours), then each way pulled straight where the water allows.
 */
export function waysFrom(map: WaterMap, from: LatLon, targets: { id: string; lat: number; lon: number }[], maxNm: number): Map<string, WayResult> {
  const out = new Map<string, WayResult>();
  const [ci, cj] = map.cellOf(from);
  const k = Math.cos((from.lat * Math.PI) / 180);
  const dy = map.cellLat * 60; // nm per row
  const dx = map.cellLon * 60 * k; // nm per column
  const span = maxNm * 0.75; // the window: ways may bend, but not much beyond this
  const hi = Math.ceil(span / dy);
  const hj = Math.ceil(span / dx);
  const H = 2 * hi + 1;
  const W = 2 * hj + 1;
  const at = (i: number, j: number) => (i - ci + hi) * W + (j - cj + hj);
  const inWin = (i: number, j: number) => Math.abs(i - ci) <= hi && Math.abs(j - cj) <= hj;
  const wet = new Uint8Array(H * W);
  for (let i = ci - hi; i <= ci + hi; i++) for (let j = cj - hj; j <= cj + hj; j++) if (map.water(i, j)) wet[at(i, j)] = 1;

  const nearestWet = (p: LatLon, snapNm: number, ok: (id: number) => boolean) => {
    const [pi, pj] = map.cellOf(p);
    const ri = Math.ceil(snapNm / dy);
    const rj = Math.ceil(snapNm / dx);
    let best = -1;
    let bestD = Infinity;
    for (let i = pi - ri; i <= pi + ri; i++)
      for (let j = pj - rj; j <= pj + rj; j++) {
        if (!inWin(i, j)) continue;
        const id = at(i, j);
        if (!wet[id] || !ok(id)) continue;
        const d = Math.hypot((i - pi) * dy, (j - pj) * dx);
        if (d < bestD && d <= snapNm) {
          bestD = d;
          best = id;
        }
      }
    return best;
  };

  const start = nearestWet(from, START_SNAP_NM, () => true);
  if (start < 0) {
    for (const t of targets) out.set(t.id, { kind: "nodata" });
    return out;
  }
  const dist = new Float64Array(H * W).fill(Infinity);
  const prev = new Int32Array(H * W).fill(-1);
  dist[start] = 0;
  const heap = new Heap();
  heap.push(start, 0);
  const diag = Math.hypot(dx, dy);
  const nb: [number, number, number][] = [
    [1, 0, dy], [-1, 0, dy], [0, 1, dx], [0, -1, dx], [1, 1, diag], [1, -1, diag], [-1, 1, diag], [-1, -1, diag],
  ];
  while (heap.size) {
    const [id, d] = heap.pop();
    if (d > dist[id]) continue;
    if (d > maxNm) break;
    const i = Math.floor(id / W);
    const j = id - i * W;
    for (const [di, dj, cost] of nb) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= H || nj >= W) continue;
      const nid = ni * W + nj;
      if (!wet[nid]) continue;
      // No cutting a corner between two land cells.
      if (di && dj && !wet[i * W + nj] && !wet[ni * W + j]) continue;
      const nd = d + cost;
      if (nd < dist[nid]) {
        dist[nid] = nd;
        prev[nid] = id;
        heap.push(nid, nd);
      }
    }
  }

  const toLatLon = (id: number): LatLon => {
    const i = Math.floor(id / W);
    return map.centre(i - hi + ci, id - i * W - hj + cj);
  };
  /** Whether the straight line between two points stays in water (checked every quarter cell). */
  const clear = (a: LatLon, b: LatLon) => {
    const n = Math.ceil(Math.max(Math.abs(b.lat - a.lat) / map.cellLat, Math.abs(b.lon - a.lon) / map.cellLon) * 4) + 1;
    for (let s = 1; s < n; s++) {
      const p = { lat: a.lat + ((b.lat - a.lat) * s) / n, lon: a.lon + ((b.lon - a.lon) * s) / n };
      const [i, j] = map.cellOf(p);
      if (!inWin(i, j) || !wet[at(i, j)]) return false;
    }
    return true;
  };

  for (const t of targets) {
    const end = nearestWet(t, END_SNAP_NM, (id) => Number.isFinite(dist[id]));
    if (end < 0) {
      out.set(t.id, { kind: "blocked" });
      continue;
    }
    const cells: LatLon[] = [];
    for (let id = end; id >= 0; id = prev[id]) cells.push(toLatLon(id));
    cells.reverse();
    // Pull the cell path straight: from each point, jump to the furthest one in clear water.
    const pts: LatLon[] = [from];
    let i = 0;
    while (i < cells.length - 1) {
      let j = i + 1;
      while (j + 1 < cells.length && clear(cells[i], cells[j + 1])) j++;
      pts.push(cells[j]);
      i = j;
    }
    pts.push({ lat: t.lat, lon: t.lon });
    let nm = 0;
    for (let s = 1; s < pts.length; s++) nm += haversineNm(pts[s - 1].lat, pts[s - 1].lon, pts[s].lat, pts[s].lon);
    out.set(t.id, { kind: "water", way: { pts, nm } });
  }
  return out;
}
