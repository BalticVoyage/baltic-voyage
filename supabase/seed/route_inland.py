"""Inland legs (canals, rivers, lakes) traced on OpenStreetMap water, via the Overture Maps open data on S3.

The sea-depth grid (route_auto.py) has nothing for canals, rivers and lakes. Here the water area comes from
OpenStreetMap: lake and river polygons, plus canal/river centre lines drawn a few cells wide so narrow canals
stay connected. Sea water from the depth grid is added, so legs that start at sea and end up a river work too.
The path prefers the canal/river centre line and keeps off lake shores where there is room.

No depths here: lakes like Vänern and Vättern have shoals that OpenStreetMap does not show. Follow the chart.
"""
import hashlib
import math
import os
import pickle

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import wkb
from skimage.graph import MCP_Geometric

import route_auto as ra

OVERTURE = "overturemaps-us-west-2/release/2026-11-18.0/theme=base/type=water"
CELL_LAT = 1 / 2000  # ≈ 56 m
LINE_CLASSES = {"canal", "river", "fairway"}
SKIP_SUBTYPES = {"physical", "human_made"}  # bays/straits are loose labels that cover land; pools
SNAP_M = 1500
SHORE_M = 200  # prefer this much room to the shore in lakes


def water_features(s, w, n, e):
    key = hashlib.sha1(f"ov{s:.4f},{w:.4f},{n:.4f},{e:.4f}".encode()).hexdigest()[:16]
    path = os.path.join(ra.CACHE, key + ".ov.pkl")
    if os.path.exists(path):
        return pickle.load(open(path, "rb"))
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs

    d = ds.dataset(OVERTURE, filesystem=fs.S3FileSystem(anonymous=True, region="us-west-2"), format="parquet")
    f = (pc.field("bbox", "xmax") >= w) & (pc.field("bbox", "xmin") <= e) & (pc.field("bbox", "ymax") >= s) & (pc.field("bbox", "ymin") <= n)
    tab = d.to_table(columns=["subtype", "class", "geometry"], filter=f)
    feats = [(st, cl, g) for st, cl, g in zip(tab["subtype"].to_pylist(), tab["class"].to_pylist(), tab["geometry"].to_pylist())]
    os.makedirs(ra.CACHE, exist_ok=True)
    pickle.dump(feats, open(path, "wb"))
    return feats


def route_inland(a, b, mode):
    """Like route_auto.route_leg, on OpenStreetMap water. Returns (inner points, 'auto', notes) or None."""
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    pad = max(0.06, 0.3 * max(abs(a[0] - b[0]), abs(a[1] - b[1]) * k))
    s, n = min(a[0], b[0]) - pad, max(a[0], b[0]) + pad
    w, e = min(a[1], b[1]) - pad / k, max(a[1], b[1]) + pad / k
    dlat, dlon = CELL_LAT, CELL_LAT / k
    H, W = int(math.ceil((n - s) / dlat)), int(math.ceil((e - w) / dlon))
    xy = lambda lon, lat: ((lon - w) / dlon, (n - lat) / dlat)

    poly = Image.new("L", (W, H), 0)
    ocean = Image.new("L", (W, H), 0)
    do = ImageDraw.Draw(ocean)
    holes = Image.new("L", (W, H), 0)
    lines = Image.new("L", (W, H), 0)
    dp, dh, dl = ImageDraw.Draw(poly), ImageDraw.Draw(holes), ImageDraw.Draw(lines)
    for subtype, cls, g in water_features(s, w, n, e):
        if subtype in SKIP_SUBTYPES:
            continue
        geom = wkb.loads(g)
        if geom.geom_type in ("Polygon", "MultiPolygon"):
            for p in getattr(geom, "geoms", [geom]):
                dp.polygon([xy(*c) for c in p.exterior.coords], fill=1)
                if subtype == "ocean":
                    do.polygon([xy(*c) for c in p.exterior.coords], fill=1)
                for r in p.interiors:
                    dh.polygon([xy(*c) for c in r.coords], fill=1)
        elif geom.geom_type in ("LineString", "MultiLineString") and (subtype in LINE_CLASSES or cls in LINE_CLASSES):
            for l in getattr(geom, "geoms", [geom]):
                dl.line([xy(*c) for c in l.coords], fill=1, width=3)
    lake = (np.array(poly) > 0) & ~(np.array(holes) > 0)
    line = np.array(lines) > 0

    # Sea from the depth grid, so coastal ends (river mouths, harbour approaches) connect.
    z, top, left, gdlon, gdlat = ra.fetch(s, n, w, e)
    lats = n - (np.arange(H) + 0.5) * dlat
    lons = w + (np.arange(W) + 0.5) * dlon
    ri = np.clip(((top - lats) / gdlat).astype(int), 0, z.shape[0] - 1)
    ci = np.clip(((lons - left) / gdlon).astype(int), 0, z.shape[1] - 1)
    sea = z[np.ix_(ri, ci)] <= -1.0  # any sea: river mouths are shallow in the coarse grid
    deep = z[np.ix_(ri, ci)] <= -ra.MIN_DEPTH

    water = lake | line | sea | (np.array(ocean) > 0)
    if not water.any():
        return None
    lab, nlab = ndimage.label(water, structure=np.ones((3, 3)))
    sizes = np.bincount(lab.ravel())
    sizes[0] = 0
    water = sizes[lab] >= 300  # drop ponds and pools (< ~1 km²) so harbours do not snap into them
    dy, dx = dlat * 60 * ra.NM, dlon * 60 * ra.NM * k
    clear = ndimage.distance_transform_edt(water, sampling=(dy, dx))
    cost = np.where(water, 1.0 + 1.5 * np.clip(1 - clear / SHORE_M, 0, 1), np.inf)
    cost[line] = np.minimum(cost[line], 0.8)  # follow the canal/river line
    cost[water & ~deep & ~line & ~lake] += 1.0  # sea the depth grid calls shallow or unknown: only if needed

    def snap(p):
        r, c = int((n - p[0]) / dlat), int((p[1] - w) / dlon)
        if water[r, c]:
            return (r, c), 0.0
        _, idx = ndimage.distance_transform_edt(~water, sampling=(dy, dx), return_indices=True)
        rc = (int(idx[0][r, c]), int(idx[1][r, c]))
        return rc, math.hypot((rc[0] - r) * dy, (rc[1] - c) * dx)

    sa, da = snap(a)
    sb, db = snap(b)
    if da > SNAP_M or db > SNAP_M:
        route_inland.why = f"harbour {max(da, db):.0f} m from water"
        return None
    mcp = MCP_Geometric(cost, sampling=(dy, dx))
    acc, _ = mcp.find_costs([sa], [sb])
    if not np.isfinite(acc[sb]):
        route_inland.why = "no water connection"
        return None
    path = mcp.traceback(sb)

    ok = (water & (clear >= 1.5 * dy)) | line
    ok[tuple(np.array(path).T)] = True
    pts = ra.simplify(path, ok)
    latlon = lambda rc: (float(lats[rc[0]]), float(lons[rc[1]]))
    inner = [latlon(rc) for rc in pts[1:-1]]
    if da > 150:
        inner.insert(0, latlon(sa))
    if db > 150:
        inner.append(latlon(sb))

    on_line = float(np.mean([line[rc] for rc in path]))
    sea_all = sea | (np.array(ocean) > 0)
    shallow_sea = float(np.mean([sea_all[rc] and not deep[rc] and not line[rc] and not lake[rc] for rc in path]))
    on_lake = float(np.mean([lake[rc] and not line[rc] and not sea_all[rc] for rc in path]))
    notes = []
    if mode == "canal" or on_line > 0.15:
        notes.append({"kind": "canal_osm"})
    if on_lake > 0.2:
        notes.append({"kind": "lake_osm"})
    if not notes or shallow_sea > 0.05:
        notes.append({"kind": "coast_osm"})
    return inner, "auto", notes
