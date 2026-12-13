"""Route the sailing legs of the seeded plans around land and shallow water.

Depth: EMODnet Bathymetry DTM (mean depth, 1/16 arc-minute ≈ 115 m cells; land and lakes come back as elevation).
Each leg between two stops is searched on that grid (least-cost path that keeps off shallows), then simplified to
a few turn points. Legs the grid cannot handle are kept as straight lines and carry a note saying why:
canals, rivers and lakes (no sea depth), passages narrower than the grid, harbours outside the data, long detours.

THIS IS A PLANNING AID, NOT NAVIGATION: 115 m cells do not show small rocks, buoyed channels, bridges,
wind farms, restricted areas or traffic separation schemes. Always follow the official chart.

Usage: python3 supabase/seed/route_auto.py   (needs numpy, scipy, scikit-image, tifffile; caches tiles in .bathy-cache/)
Writes routes.sql (same format as gen_routes.py) and route_report.md next to this file.
"""
import hashlib
import json
import math
import os
import sys
import urllib.request

import numpy as np
import tifffile
from scipy import ndimage
from skimage.graph import MCP_Geometric

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gen_routes import plans, write_sql  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".bathy-cache")
CELL = 1 / 960  # degrees (3.75 arc-seconds)
WCS = "https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet__mean&format=image/tiff"

DRAFT = 1.2
MIN_DEPTH = 3.0  # wanted depth in the data (mean depth of a 115 m cell, so keep a generous margin over the draft)
FALLBACK_DEPTH = 2.0  # accepted, with a warning, when there is no way through at MIN_DEPTH
COMFORT_M = 500  # prefer to stay this far from shallow water when there is room
NARROW_M = 150  # less water than this on each side (passage under ~300 m) → grid too coarse to trust
POOL_CELLS = 400  # ignore enclosed pockets of deep water smaller than this (≈ 3 km²): harbour basins, lakes
SNAP_M = 4000  # how far a harbour may be from usable water in the data
ENDS_NM = 1.0  # narrow spots this close to a harbour count as its approach
NM = 1852.0

# Russian territorial sea off Kaliningrad: stay more than 12 nm off this coastline (with a margin).
KALININGRAD_COAST = [(54.36, 19.62), (54.45, 19.85), (54.65, 19.88), (54.90, 19.95), (54.96, 20.30), (54.96, 20.55), (55.05, 20.62), (55.28, 20.97)]
KALININGRAD_NM = 13.5


def fetch(lat0, lat1, lon0, lon1):
    """Depth grid (positive = elevation, negative = depth) and its top-left corner, snapped to the data grid."""
    lat0, lon0 = math.floor(lat0 / CELL) * CELL, math.floor(lon0 / CELL) * CELL
    lat1, lon1 = math.ceil(lat1 / CELL) * CELL, math.ceil(lon1 / CELL) * CELL
    key = hashlib.sha1(f"{lat0:.5f},{lat1:.5f},{lon0:.5f},{lon1:.5f}".encode()).hexdigest()[:16]
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, key + ".tif")
    if not os.path.exists(path):
        url = f"{WCS}&subset=Lat({lat0:.6f},{lat1:.6f})&subset=Long({lon0:.6f},{lon1:.6f})"
        with urllib.request.urlopen(url, timeout=120) as r, open(path + ".part", "wb") as f:
            f.write(r.read())
        os.replace(path + ".part", path)
    page = tifffile.TiffFile(path).pages[0]
    z = page.asarray().astype(np.float32)
    tr = page.tags["ModelTransformationTag"].value
    return z, tr[7], tr[3], tr[0], -tr[5]  # grid, top lat, left lon, d lon, d lat


def hav_nm(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 3440.065 * math.asin(math.sqrt(h))


def kaliningrad_mask(lats, lons):
    """True where the cell is within KALININGRAD_NM of the Kaliningrad coast."""
    la, lo = np.meshgrid(lats, lons, indexing="ij")
    k = math.cos(math.radians(54.8))
    best = np.full(la.shape, np.inf)
    for (a1, o1), (a2, o2) in zip(KALININGRAD_COAST, KALININGRAD_COAST[1:]):
        ax, ay, bx, by = o1 * k, a1, o2 * k, a2
        px, py = lo * k, la
        t = np.clip(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1)
        d = np.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay))) * 60
        best = np.minimum(best, d)
    return best < KALININGRAD_NM


class Grid:
    def __init__(self, a, b):
        pad = max(0.12, 0.35 * max(abs(a[0] - b[0]), abs(a[1] - b[1]) * 0.55))
        self.z, self.top, self.left, self.dlon, self.dlat = fetch(min(a[0], b[0]) - pad, max(a[0], b[0]) + pad, min(a[1], b[1]) - pad / 0.55, max(a[1], b[1]) + pad / 0.55)
        h, w = self.z.shape
        self.lats = self.top - (np.arange(h) + 0.5) * self.dlat
        self.lons = self.left + (np.arange(w) + 0.5) * self.dlon
        mid = math.radians(float(self.lats.mean()))
        self.dy = self.dlat * 60 * NM  # metres per row
        self.dx = self.dlon * 60 * NM * math.cos(mid)  # metres per column
        self.forbidden = kaliningrad_mask(self.lats, self.lons) if (self.lats.min() < 55.6 and self.lons.max() > 19.3 and self.lons.min() < 21.2) else np.zeros(self.z.shape, bool)

    def cell(self, p):
        return int((self.top - p[0]) / self.dlat), int((p[1] - self.left) / self.dlon)

    def latlon(self, rc):
        return float(self.lats[rc[0]]), float(self.lons[rc[1]])

    def nav(self, min_depth):
        water = (self.z <= -min_depth) & ~self.forbidden
        lab, n = ndimage.label(water, structure=np.ones((3, 3)))
        if n == 0:
            return water
        sizes = np.bincount(lab.ravel())
        sizes[0] = 0
        return sizes[lab] >= POOL_CELLS

    def clearance(self, nav):
        """Metres from each navigable cell to the nearest non-navigable one."""
        return ndimage.distance_transform_edt(nav, sampling=(self.dy, self.dx))


def snap(g, nav, p):
    """Nearest navigable cell to a harbour, and how far it is."""
    r, c = g.cell(p)
    h, w = nav.shape
    if not (0 <= r < h and 0 <= c < w):
        return None, None
    if nav[r, c]:
        return (r, c), 0.0
    _, idx = ndimage.distance_transform_edt(~nav, sampling=(g.dy, g.dx), return_indices=True)
    rc = (int(idx[0][r, c]), int(idx[1][r, c]))
    d = math.hypot((rc[0] - r) * g.dy, (rc[1] - c) * g.dx)
    return rc, d


def line_ok(ok, a, b):
    n = int(max(abs(b[0] - a[0]), abs(b[1] - a[1]))) + 1
    rr = np.rint(np.linspace(a[0], b[0], n * 2)).astype(int)
    cc = np.rint(np.linspace(a[1], b[1], n * 2)).astype(int)
    return bool(ok[rr, cc].all())


def simplify(path, ok):
    """Fewest straight lines through the path that stay in `ok` water."""
    out = [path[0]]
    i = 0
    while i < len(path) - 1:
        lo, hi = i + 1, len(path) - 1
        # furthest visible point (binary search on a monotone-ish visibility, then verify)
        best = lo
        step = 1
        j = i + 1
        while j <= hi and line_ok(ok, path[i], path[j]):
            best = j
            step *= 2
            j = i + step
        lo2, hi2 = best, min(hi, i + step)
        while lo2 < hi2:
            m = (lo2 + hi2 + 1) // 2
            if line_ok(ok, path[i], path[m]):
                lo2 = m
            else:
                hi2 = m - 1
        i = max(lo2, i + 1)
        out.append(path[i])
    return out


def route_leg(a, b, mode):
    """Returns (points between a and b, source, note). note = dict with kind and details, or None."""
    if mode == "canal":
        return [], "manual", {"kind": "canal"}
    g = Grid(a, b)
    note = None
    for depth in (MIN_DEPTH, FALLBACK_DEPTH):
        nav = g.nav(depth)
        clear = g.clearance(nav)
        sa, da = snap(g, nav, a)
        sb, db = snap(g, nav, b)
        if sa is None or sb is None or da > SNAP_M or db > SNAP_M:
            far = a if (sa is None or da > SNAP_M) else b
            return [], "manual", {"kind": "no_water", "near": [round(far[0], 3), round(far[1], 3)]}
        cost = np.where(nav, 1.0 + 3.0 * np.clip(1 - clear / COMFORT_M, 0, 1), np.inf)
        mcp = MCP_Geometric(cost, sampling=(g.dy, g.dx))
        acc, _ = mcp.find_costs([sa], [sb])
        if np.isfinite(acc[sb]):
            path = mcp.traceback(sb)
            if depth == FALLBACK_DEPTH:
                note = {"kind": "shallow", "depth": FALLBACK_DEPTH}
            break
    else:
        return [], "manual", {"kind": "no_connection"}

    # Lines between turn points may cut corners, but only through water with some room.
    ok = nav & (clear >= min(NARROW_M, 2 * g.dy))
    ok[tuple(np.array(path).T)] = True
    pts = simplify(path, ok)
    inner = [g.latlon(rc) for rc in pts[1:-1]]
    # keep the snapped water points next to the harbours so approaches do not cut over land
    if da > 150:
        inner.insert(0, g.latlon(sa))
    if db > 150:
        inner.append(g.latlon(sb))

    # Narrow places along the found path.
    along = np.array([clear[rc] for rc in path])
    narrow = []
    for k in np.where(along < NARROW_M)[0]:
        p = g.latlon(path[k])
        if hav_nm(p, a) < ENDS_NM or hav_nm(p, b) < ENDS_NM:
            continue
        if not narrow or hav_nm(narrow[-1]["at"], p) > 1.5:
            narrow.append({"at": [round(p[0], 3), round(p[1], 3)], "m": int(along[k] * 2)})
    poly = [a] + inner + [b]
    routed = sum(hav_nm(p, q) for p, q in zip(poly, poly[1:]))
    straight = hav_nm(a, b)
    issues = []
    if note:
        issues.append(note)
    if narrow:
        issues.append({"kind": "narrow", "spots": narrow[:5]})
    if routed > 1.6 * straight and routed - straight > 8:
        issues.append({"kind": "detour", "routed": round(routed, 1), "straight": round(straight, 1)})
    if max(da, db) > 1000:
        issues.append({"kind": "approach", "m": int(max(da, db))})
    return inner, "auto", (issues or None)


def main():
    out_plans = []
    report = ["# Auto-routing report", "", "Generated by route_auto.py. Legs marked ✋ are straight lines: follow the chart or a canal/harbour guide there.", ""]
    for name, desc, color, active, pts in plans:
        # Stops: harbours, turn points that are not plain bends in open water (canal ends, river mouths…),
        # and the bend just before such a point (the canal or river entrance), so the sea part before it is routed.
        idx = [i for i, p in enumerate(pts) if p[3] == "harbour" or p[4] != "sail" or (i + 1 < len(pts) and pts[i + 1][4] != "sail")]
        stops = [pts[i] for i in idx]
        out = [stops[0] + ("manual", None)]
        report += [f"## {name}", ""]
        for (ia, prev), (ib, nxt) in zip(zip(idx, stops), zip(idx[1:], stops[1:])):
            a, b, mode = (prev[1], prev[2]), (nxt[1], nxt[2]), nxt[4]
            try:
                inner, source, note = route_leg(a, b, mode)
            except Exception as e:  # network or data trouble: keep the straight line and say so
                inner, source, note = [], "manual", {"kind": "error", "msg": str(e)[:120]}
            notes = note if isinstance(note, list) else ([note] if note else [])
            if source == "manual" and notes and notes[0]["kind"] in ("canal", "no_water", "no_connection"):
                # canals, rivers, lakes: trace them on OpenStreetMap water instead
                try:
                    from route_inland import route_inland

                    res = route_inland(a, b, mode)
                except Exception as e:
                    print("  inland routing failed:", e, flush=True)
                    res = None
                if res:
                    inner, source, notes = res
                else:
                    print("  inland:", getattr(route_inland, "why", "?"), flush=True)
            if source == "manual":  # keep the hand-placed bends of the old line, with their own modes
                out.extend(p[:5] + ("manual", None) for p in pts[ia + 1 : ib])
                inner = []
            for k, p in enumerate(inner):
                out.append((f"{prev[0]} – {nxt[0]} ({k + 1})", round(p[0], 5), round(p[1], 5), "turn", mode, source, None))
            out.append(nxt[:5] + (source, notes or None))
            flag = "✋" if source == "manual" else ("⚠️" if notes else "✅")
            report.append(f"- {flag} {prev[0]} → {nxt[0]}: {source}, {len(inner)} turns" + (f" — {json.dumps(notes, ensure_ascii=False)}" if notes else ""))
            print(report[-1], flush=True)
        out_plans.append((name, desc, color, active, out))
        report.append("")
    write_sql(out_plans)
    open(os.path.join(HERE, "route_report.md"), "w").write("\n".join(report) + "\n")


if __name__ == "__main__":
    main()
