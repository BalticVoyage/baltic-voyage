"""Backup harbours along the active route: where to go in if the weather turns or something happens on board.

Candidates: the harbours of the other route plan, and marinas from Overture Maps places (see places_fetch.py).
A candidate counts when it lies within OFF_NM of a leg and the depth data shows water of at least FALLBACK_DEPTH m
connecting it to the route (EMODnet Bathymetry, 115 m cells: the harbour basin itself is too small for the data,
so the check is "deep water reaches to within APPROACH_M of the harbour"). Each harbour belongs to its closest leg.
Up to HOP_PER_LEG per leg, close to the line and part-way along it, are marked `hop`: the planner offers those as a
shorter day ("Short hop to ..."). All of them show on "Where can we go?".

A PLANNING AID from map data: the crew can hide one that turns out unsuitable.

Usage: python3 supabase/seed/fallbacks.py waypoints.json places.parquet out.json
  waypoints.json: [{plan, active, id, seq, name, lat, lon, kind, mode}, ...] for all plans
"""
import json
import math
import sys

import numpy as np
import pyarrow.parquet as pq
from scipy import ndimage

from route_auto import Grid, hav_nm, snap

OFF_NM = 15  # how far off the route a backup harbour may be
INLAND_OFF_NM = 6  # canals, rivers and lakes: no sea depth data, so only fairly close to the line
FALLBACK_DEPTH = 2.0  # m of water in the data (draft 1.2 m plus a margin)
APPROACH_M = 1500  # deep water must reach this close to the harbour
HOP_OFF_NM = 6  # a short hop goes to a harbour close to the line ...
HOP_END_NM = 4  # ... part-way along the leg, not next to where we leave or arrive
HOP_PER_LEG = 2
HOP_APART_NM = 5
NOT_A_HARBOUR = r"terminal|\b(?:oy|ab|as|gmbh|sp\. z o\.o\.|ltd|aps)\b|luotsi|pilot|shop|store|kauppa|rental|vuokra|charter|service|huolto|werft|varv|telakka|boat dock|tankstelle|fuel"


def legs_of(points):
    """Harbour-to-harbour legs: [(from, to, polyline)]."""
    out, cur = [], [points[0]]
    for p in points[1:]:
        cur.append(p)
        if p["kind"] == "harbour":
            out.append((cur[0], p, cur))
            cur = [p]
    return out


def along_and_off(line, q):
    """Distance along the polyline to the closest point to q, and how far q is from it (nm)."""
    k = math.cos(math.radians(q["lat"]))
    best, run, at = (1e9, 0.0), 0.0, 0.0
    for a, b in zip(line, line[1:]):
        ax, ay, bx, by = a["lon"] * k, a["lat"], b["lon"] * k, b["lat"]
        px, py = q["lon"] * k, q["lat"]
        dx, dy = bx - ax, by - ay
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        d = math.hypot(px - (ax + t * dx), py - (ay + t * dy)) * 60
        seg = hav_nm((a["lat"], a["lon"]), (b["lat"], b["lon"]))
        if d < best[0]:
            best, at = (d, 0), run + t * seg
        run += seg
    return at, best[0], run


def main():
    wps = json.load(open(sys.argv[1]))
    active = [w for w in wps if w["active"]]
    others = [w for w in wps if not w["active"] and w["kind"] == "harbour"]
    route_harbours = [w for w in active if w["kind"] == "harbour"]

    t = pq.read_table(sys.argv[2]).to_pandas()
    t = t[(t.cat == "marina") & (t.conf >= 0.5) & t.name.notna()]
    # Businesses listed as marinas (yards, shops, terminals, pilots) are no place to shelter.
    t = t[~t.name.str.contains(NOT_A_HARBOUR, case=False, regex=True)]
    cands = [{"name": o["name"], "lat": o["lat"], "lon": o["lon"], "source": "route", "conf": 1.0} for o in others]
    for r in t.itertuples():
        cands.append({"name": r.name, "lat": float(r.y), "lon": float(r.x), "source": "overture", "conf": float(r.conf)})
    # One per spot (marinas are often listed several times), never a harbour of the route itself.
    kept = []
    for c in cands:
        if any(hav_nm((c["lat"], c["lon"]), (h["lat"], h["lon"])) < 1.0 or c["name"].lower() == h["name"].lower() for h in route_harbours):
            continue
        if any(hav_nm((c["lat"], c["lon"]), (k["lat"], k["lon"])) < 0.5 for k in kept):
            continue
        kept.append(c)
    print(len(kept), "candidates", flush=True)

    best = {}  # candidate index -> its closest leg's entry
    for a, b, line in legs_of(active):
        inland = any(p["mode"] != "sail" for p in line[1:])
        total = sum(hav_nm((p["lat"], p["lon"]), (q["lat"], q["lon"])) for p, q in zip(line, line[1:]))
        lats, lons = [p["lat"] for p in line], [p["lon"] for p in line]
        near = []
        for i, c in enumerate(kept):
            if not (min(lats) - 0.3 <= c["lat"] <= max(lats) + 0.3 and min(lons) - 0.55 <= c["lon"] <= max(lons) + 0.55):
                continue
            at, off, _ = along_and_off(line, c)
            if off <= OFF_NM and (i not in best or off < best[i]["off"]):
                near.append({**c, "i": i, "along": at, "off": off})
        if not near:
            print(f"{a['name']} -> {b['name']}: {total:.0f} nm, no candidates", flush=True)
            continue
        ok = []
        try:
            # Wide enough for harbours OFF_NM either side of the line.
            g = Grid((min(lats) - 0.16, min(lons) - 0.29), (max(lats) + 0.16, max(lons) + 0.29))
            nav = g.nav(FALLBACK_DEPTH)
            lab, _ = ndimage.label(nav, structure=np.ones((3, 3)))
            route_labels = set()
            for p in line:
                rc, d = snap(g, nav, (p["lat"], p["lon"]))
                if rc is not None and d is not None and d < 3000:
                    route_labels.add(int(lab[rc]))
            inland = inland or not route_labels  # a lake: the sea depth data does not reach it
            for c in near:
                rc, d = snap(g, nav, (c["lat"], c["lon"]))
                if rc is not None and d is not None and d <= APPROACH_M and int(lab[rc]) in route_labels:
                    ok.append({**c, "approach_m": round(d), "depth_m": round(float(-g.z[rc]), 1)})
                elif inland and c["off"] <= INLAND_OFF_NM:
                    ok.append({**c, "approach_m": None, "depth_m": None})  # river or lake: depth not checked
        except Exception as e:  # noqa: BLE001
            print("  depth data failed:", e, flush=True)
            continue
        for c in ok:
            best[c["i"]] = {**c, "from_wp": a["id"], "to_wp": b["id"], "total": total}
        print(f"{a['name']} -> {b['name']}: {total:.0f} nm, {len(near)} near, {len(ok)} deep enough", flush=True)

    # Short hops: per leg, the best placed ones close to the line.
    by_leg = {}
    for c in best.values():
        by_leg.setdefault(c["from_wp"], []).append(c)
    out = []
    for leg in by_leg.values():
        total = leg[0]["total"]
        hop_ok = [c for c in leg if c["off"] <= HOP_OFF_NM and HOP_END_NM <= c["along"] <= total - HOP_END_NM and c["depth_m"] is not None]
        hop_ok.sort(key=lambda c: c["off"] + abs(c["along"] / total - 0.55) * 6 - (1.5 if c["source"] == "route" else c["conf"]))
        hops = []
        for c in hop_ok:
            if all(abs(c["along"] - x["along"]) >= HOP_APART_NM for x in hops):
                hops.append(c)
            if len(hops) == HOP_PER_LEG:
                break
        hop_ids = {c["i"] for c in hops}
        for c in leg:
            out.append({"from_wp": c["from_wp"], "to_wp": c["to_wp"], "name": c["name"], "lat": round(c["lat"], 5), "lon": round(c["lon"], 5), "off_nm": round(c["off"], 1), "along_nm": round(c["along"], 1), "depth_m": c["depth_m"], "approach_m": c["approach_m"], "source": c["source"], "hop": c["i"] in hop_ids})
    json.dump(out, open(sys.argv[3], "w"), ensure_ascii=False, indent=1)
    print(len(out), "backup harbours,", sum(o["hop"] for o in out), "short hops")


if __name__ == "__main__":
    main()
