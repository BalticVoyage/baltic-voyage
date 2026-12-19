"""Water map for "Where can we go?": where the depth data shows at least DEPTH m, as small bit tiles the phone keeps.

Grid: cells of 2 x 4 EMODnet cells (1/480 deg latitude x 1/240 deg longitude, about 230 x 250 m); a cell counts as
water when any of its EMODnet cells is deep enough, so narrow channels stay open. Kaliningrad's waters are closed.
Tiles of 0.5 deg x 1 deg (240 x 240 cells, one bit each, rows from the north), for every tile within REACH_NM of
the active route. Lakes and canals outside the sea data have no water here: the app falls back to a direct line.

Usage: python3 supabase/seed/water_tiles.py waypoints.json out_dir [cache_dir]
Writes out_dir/<lat0>_<lon0>.bin (lat0, lon0: south-west corner) and out_dir/index.json.
"""
import json
import math
import os
import sys

import numpy as np

import route_auto
from route_auto import hav_nm, kaliningrad_mask

DEPTH = 2.0
REACH_NM = 35
TILE_LAT, TILE_LON = 0.5, 1.0
SUB_LAT, SUB_LON = 2, 4  # EMODnet cells per grid cell
CELL_LAT, CELL_LON = route_auto.CELL * SUB_LAT, route_auto.CELL * SUB_LON
N_LAT, N_LON = round(TILE_LAT / CELL_LAT), round(TILE_LON / CELL_LON)


def tiles_near(points):
    """South-west corners of the tiles within REACH_NM of any point (points every few nm along the route)."""
    out = set()
    for p in points:
        dlat = REACH_NM / 60
        dlon = REACH_NM / 60 / math.cos(math.radians(p[0]))
        for la in np.arange(math.floor((p[0] - dlat) / TILE_LAT) * TILE_LAT, p[0] + dlat, TILE_LAT):
            for lo in np.arange(math.floor((p[1] - dlon) / TILE_LON) * TILE_LON, p[1] + dlon, TILE_LON):
                out.add((round(float(la), 2), round(float(lo), 2)))
    return sorted(out)


def densify(route, step_nm=5):
    pts = []
    for a, b in zip(route, route[1:]):
        n = max(1, int(hav_nm(a, b) / step_nm))
        pts += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
    return pts + [route[-1]]


def tile(la, lo):
    z, top, left, dlon, dlat = route_auto.fetch(la, la + TILE_LAT, lo, lo + TILE_LON)
    # Place the fetched grid on the tile's own EMODnet raster (rows from the north).
    full = np.full((N_LAT * SUB_LAT, N_LON * SUB_LON), np.nan, np.float32)
    r0 = round((top - (la + TILE_LAT)) / dlat)
    c0 = round((lo - left) / dlon)
    src = z[max(0, r0) : max(0, r0) + full.shape[0], max(0, c0) : max(0, c0) + full.shape[1]]
    full[: src.shape[0], : src.shape[1]] = src
    deep = (full <= -DEPTH) & np.isfinite(full)
    water = deep.reshape(N_LAT, SUB_LAT, N_LON, SUB_LON).any(axis=(1, 3))
    lats = la + TILE_LAT - (np.arange(N_LAT) + 0.5) * CELL_LAT
    lons = lo + (np.arange(N_LON) + 0.5) * CELL_LON
    if lats.min() < 55.6 and lons.max() > 19.3 and lons.min() < 21.2:
        water &= ~kaliningrad_mask(lats, lons)
    return water


def main():
    wps = json.load(open(sys.argv[1]))
    out_dir = sys.argv[2]
    if len(sys.argv) > 3:
        route_auto.CACHE = sys.argv[3]
    route = [(w["lat"], w["lon"]) for w in sorted((w for w in wps if w["active"]), key=lambda w: w["seq"])]
    corners = tiles_near(densify(route))
    print(len(corners), "tiles", flush=True)
    os.makedirs(out_dir, exist_ok=True)
    done = []
    for i, (la, lo) in enumerate(corners):
        try:
            w = tile(la, lo)
        except Exception as e:  # noqa: BLE001
            print("  failed", la, lo, e, flush=True)
            continue
        if not w.any():
            continue  # all land or outside the data: leave the tile out
        key = f"{la:.1f}_{lo:.1f}"
        np.packbits(w, axis=None).tofile(os.path.join(out_dir, key + ".bin"))
        done.append(key)
        if i % 10 == 0:
            print(f"  {i + 1}/{len(corners)} {key}: {w.mean() * 100:.0f} % water", flush=True)
    json.dump({"tileLat": TILE_LAT, "tileLon": TILE_LON, "rows": N_LAT, "cols": N_LON, "depth": DEPTH, "tiles": sorted(done)}, open(os.path.join(out_dir, "index.json"), "w"))
    print(len(done), "tiles written")


if __name__ == "__main__":
    main()
