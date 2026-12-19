"""Depth shading for the maps: EMODnet depth as vector tiles in one PMTiles file (public/depth.pmtiles).

Layers (extent 4096):
  depth     polygons where the water is at least `m` metres deep (m = 2, 5, 10, 20). The map's sea colour is the
            shallowest band, so anything not covered (under 2 m, or too small for the data) reads as shallow.
  contour   depth lines at the same depths.
  sounding  (zoom 11 only) the shallowest spot of each small block, away from the coast: `d` in metres.

Data: the EMODnet mean depth (cells of about 115 m). Zoom 5 to 8 use a coarse overview of the whole Baltic
(1/120 deg, fetched once in pieces); zoom 9 to 11 use the full grid of the tiles around the route (the same
cached grids as the water map) and the overview elsewhere. The map overzooms zoom 11 for closer views.

Usage: python3 supabase/seed/depth_tiles.py public/depth.pmtiles [workers]
"""
import gzip
import json
import math
import multiprocessing as mp
import os
import sys
import time
import urllib.request
from functools import lru_cache

import mapbox_vector_tile
import numpy as np
import tifffile
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from scipy.ndimage import binary_erosion, gaussian_filter, map_coordinates
from shapely.geometry import LineString, Point, Polygon, box
from skimage.measure import find_contours

import route_auto

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
LEVELS = [2, 5, 10, 20]
ZMIN, ZMAX = 5, 11
LAT0, LAT1, LON0, LON1 = 53.5, 61.0, 9.5, 30.5
OV_R = 120  # overview cells per degree
EXT = 4096
BUF = 80  # tile units drawn beyond the edge, so neighbouring tiles meet without seams
SOUND_BLOCK = 48  # pixels (of 512) per sounding block


def overview():
    """Coarse depth of the whole area (positive = elevation), fetched in 1.5 x 3 deg pieces and cached."""
    d = os.path.join(route_auto.CACHE, "overview")
    os.makedirs(d, exist_ok=True)
    out = np.full((round((LAT1 - LAT0) * OV_R), round((LON1 - LON0) * OV_R)), np.nan, np.float32)
    for la in np.arange(LAT0, LAT1, 1.5):
        for lo in np.arange(LON0, LON1, 3.0):
            p = os.path.join(d, f"{la:.1f}_{lo:.1f}.tif")
            if not os.path.exists(p):
                url = (
                    f"{route_auto.WCS}&subset=Lat({la},{la + 1.5})&subset=Long({lo},{lo + 3})"
                    f"&scalesize=i({round(3 * OV_R)}),j({round(1.5 * OV_R)})"
                )
                for _ in range(4):
                    try:
                        with urllib.request.urlopen(url, timeout=180) as r:
                            b = r.read()
                        if b[:2] in (b"II", b"MM"):
                            open(p, "wb").write(b)
                            break
                    except OSError as e:
                        print("  overview retry", la, lo, e, flush=True)
                    time.sleep(3)
            z = tifffile.TiffFile(p).pages[0].asarray().astype(np.float32)
            r0, c0 = round((LAT1 - (la + 1.5)) * OV_R), round((lo - LON0) * OV_R)
            out[r0 : r0 + z.shape[0], c0 : c0 + z.shape[1]] = z[: out.shape[0] - r0, : out.shape[1] - c0]
    return out


FINE = []  # (lat0, lon0) of the 0.5 x 1 deg tiles with the full grid
OV = {}  # zoom -> overview depth (positive = deep), smoothed for the zoom


def init(fine, ov_depth):
    FINE[:] = fine
    for z in range(ZMIN, ZMAX + 1):
        cells = 360 / 2**z / 256 * OV_R  # overview cells per pixel
        OV[z] = gaussian_filter(ov_depth, cells * 0.5) if cells > 1.5 else ov_depth


@lru_cache(maxsize=48)
def fine_grid(la, lo):
    z, top, left, dlon, dlat = route_auto.fetch(la, la + 0.5, lo, lo + 1.0)
    return -z, top, left, dlon, dlat


def tile_lonlat(z, x, y, n, m):
    """Lon of each pixel column and lat of each pixel row (pixel centres, m pixels of margin)."""
    t = (np.arange(-m, n + m) + 0.5) / n
    lons = (x + t) / 2**z * 360 - 180
    lats = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + t) / 2**z))))
    return lons, lats


def sample(z, lons, lats):
    """Depth in metres (positive = water, negative = land) at every pixel."""
    rr, cc = np.meshgrid((LAT1 - lats) * OV_R - 0.5, (lons - LON0) * OV_R - 0.5, indexing="ij")
    d = map_coordinates(OV[z], [rr, cc], order=1, mode="nearest")
    if z < 9:
        return d
    for la, lo in FINE:
        if lats.max() < la or lats.min() > la + 0.5 or lons.max() < lo or lons.min() > lo + 1:
            continue
        g, top, left, dlon, dlat = fine_grid(la, lo)
        inr = (lats >= la) & (lats < la + 0.5)
        inc = (lons >= lo) & (lons < lo + 1)
        if not inr.any() or not inc.any():
            continue
        r = (top - lats[inr]) / dlat - 0.5
        c = (lons[inc] - left) / dlon - 0.5
        R, C = np.meshgrid(r, c, indexing="ij")
        d[np.ix_(inr, inc)] = map_coordinates(g, [R, C], order=1, mode="nearest")
    return d


def rings_to_polys(rings):
    """Rings from marching squares (exteriors and holes) to polygons with their holes."""
    polys = [Polygon(r) for r in rings if len(r) >= 4]
    polys = [p if p.is_valid else p.buffer(0) for p in polys]
    polys = [p for p in polys if p.area > 0]
    polys.sort(key=lambda p: -p.area)
    # Nesting depth decides: even = land of this band, odd = hole in it.
    out = []
    for i, p in enumerate(polys):
        pt = p.representative_point()
        depth = sum(1 for q in polys[:i] if q.contains(pt))
        if depth % 2 == 0:
            out.append([p, []])
        else:
            for o in reversed(out):
                if o[0].contains(pt):
                    o[1].append(p)
                    break
    res = []
    for ext, holes in out:
        g = ext
        for h in holes:
            g = g.difference(h)
        res.append(g)
    return res


def build(task):
    z, x, y = task
    n = 512 if z == ZMAX else 256
    m = max(2, math.ceil(BUF * n / EXT) + 2)
    lons, lats = tile_lonlat(z, x, y, n, m)
    d = sample(z, lons, lats)
    if d.max() < LEVELS[0]:
        return task, None  # land or shallow only: the sea colour already says it
    s = EXT / n
    to_tile = lambda c: np.column_stack([(c[:, 1] - m + 0.5) * s, (c[:, 0] - m + 0.5) * s])  # noqa: E731
    clip = box(-BUF, -BUF, EXT + BUF, EXT + BUF)
    tol = s * 0.6
    fills, lines = [], []
    for lev in LEVELS:
        if d.max() < lev:
            break
        pad = np.pad(d, 1, constant_values=-1e3)
        rings = [to_tile(c - 1) for c in find_contours(pad, lev)]
        for g in rings_to_polys(rings):
            g = g.simplify(tol).intersection(clip)
            if not g.is_empty and g.area > s * s * 2:
                fills.append({"geometry": g, "properties": {"m": lev}})
        for c in find_contours(d, lev):
            ln = LineString(to_tile(c)).simplify(tol).intersection(clip)
            if not ln.is_empty and ln.length > s * 3:
                lines.append({"geometry": ln, "properties": {"m": lev}})
    layers = [{"name": "depth", "features": fills}, {"name": "contour", "features": lines}]
    if z == ZMAX:
        core = d[m:-m, m:-m]
        open_water = binary_erosion(core > 0.3, iterations=6)
        pts = []
        for r0 in range(0, n, SOUND_BLOCK):
            for c0 in range(0, n, SOUND_BLOCK):
                blk = np.where(open_water[r0 : r0 + SOUND_BLOCK, c0 : c0 + SOUND_BLOCK], core[r0 : r0 + SOUND_BLOCK, c0 : c0 + SOUND_BLOCK], np.inf)
                i = np.unravel_index(np.argmin(blk), blk.shape)
                v = float(blk[i])
                if np.isfinite(v):
                    pts.append({"geometry": Point((c0 + i[1] + 0.5) * s, (r0 + i[0] + 0.5) * s), "properties": {"d": round(v, 1) if v < 10 else round(v)}})
        layers.append({"name": "sounding", "features": pts})
    data = mapbox_vector_tile.encode(layers, default_options={"y_coord_down": True, "extents": EXT, "quantize_bounds": None})
    return task, gzip.compress(data, 9)


def tiles_for(z):
    n = 2**z
    x0 = math.floor((LON0 + 180) / 360 * n)
    x1 = math.floor((LON1 + 180) / 360 * n)
    ty = lambda lat: math.floor((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)  # noqa: E731
    return [(z, x, y) for x in range(x0, x1 + 1) for y in range(ty(LAT1), ty(LAT0) + 1)]


def main():
    out = sys.argv[1]
    workers = int(sys.argv[2]) if len(sys.argv) > 2 else os.cpu_count()
    fine = [tuple(map(float, k.split("_"))) for k in json.load(open(os.path.join(ROOT, "public/water/index.json")))["tiles"]]
    ov = -overview()
    for la, lo in fine:  # download any missing grid once, before the workers share the cache
        route_auto.fetch(la, la + 0.5, lo, lo + 1.0)
    print(len(fine), "full-grid tiles, overview", ov.shape, flush=True)
    tasks = sorted((t for z in range(ZMIN, ZMAX + 1) for t in tiles_for(z)), key=lambda t: zxy_to_tileid(*t))
    print(len(tasks), "tiles to build", flush=True)
    results = {}
    with mp.Pool(workers, initializer=init, initargs=(fine, ov)) as pool:
        for i, (t, data) in enumerate(pool.imap_unordered(build, tasks, chunksize=8)):
            if data:
                results[zxy_to_tileid(*t)] = data
            if i % 500 == 0:
                print(f"  {i}/{len(tasks)}", flush=True)
    tmp = out + ".part"
    with open(tmp, "wb") as f:
        w = Writer(f)
        for tid in sorted(results):
            w.write_tile(tid, results[tid])
        w.finalize(
            {
                "tile_type": TileType.MVT,
                "tile_compression": Compression.GZIP,
                "min_lon_e7": int(LON0 * 1e7),
                "min_lat_e7": int(LAT0 * 1e7),
                "max_lon_e7": int(LON1 * 1e7),
                "max_lat_e7": int(LAT1 * 1e7),
                "center_zoom": 7,
                "center_lon_e7": int(14 * 1e7),
                "center_lat_e7": int(55.5 * 1e7),
            },
            {
                "name": "Baltic depth",
                "attribution": "Depth: EMODnet Bathymetry",
                "vector_layers": [
                    {"id": "depth", "fields": {"m": "Number"}},
                    {"id": "contour", "fields": {"m": "Number"}},
                    {"id": "sounding", "fields": {"d": "Number"}},
                ],
            },
        )
    os.replace(tmp, out)
    print(len(results), "tiles,", round(os.path.getsize(out) / 1e6, 1), "MB", flush=True)


if __name__ == "__main__":
    main()
