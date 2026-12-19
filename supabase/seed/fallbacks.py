"""Propose fallback harbours for the longer legs of the active route: somewhere to go in if the weather turns.

Candidates: the harbours of the other route plan, and marinas from Overture Maps places (see places_fetch.py).
A candidate counts when it lies a few miles off the leg, part-way along it, and the depth data shows water of at
least FALLBACK_DEPTH m connecting it to the route (EMODnet Bathymetry, 115 m cells: the harbour basin itself is
too small for the data, so the check is "deep water reaches to within APPROACH_M of the harbour").

THIS IS A PLANNING AID: the crew confirms or deletes each proposal on the route page, with the chart and a pilot.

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

LONG_NM = 18  # legs from this length on get fallbacks (about 4 h at 4.5 kn)
OFF_NM = 6  # how far off the route a fallback may be
FALLBACK_DEPTH = 2.0  # m of water in the data (draft 1.2 m plus a margin)
APPROACH_M = 1500  # deep water must reach this close to the harbour
NEAR_STOP_NM = 4  # not just next to where we leave or arrive
PER_LEG = 2
APART_NM = 5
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
        if any(hav_nm((c["lat"], c["lon"]), (h["lat"], h["lon"])) < 1.0 for h in route_harbours):
            continue
        if any(hav_nm((c["lat"], c["lon"]), (k["lat"], k["lon"])) < 0.5 for k in kept):
            continue
        kept.append(c)
    print(len(kept), "candidates", flush=True)

    out = []
    for a, b, line in legs_of(active):
        if any(p["mode"] != "sail" for p in line[1:]):  # canals, rivers, lakes: no sea depth data
            continue
        total = sum(hav_nm((p["lat"], p["lon"]), (q["lat"], q["lon"])) for p, q in zip(line, line[1:]))
        if total < LONG_NM:
            continue
        near = []
        for c in kept:
            if abs(c["lat"] - (a["lat"] + b["lat"]) / 2) > 1.0 or abs(c["lon"] - (a["lon"] + b["lon"]) / 2) > 1.8:
                continue
            at, off, _ = along_and_off(line, c)
            if off <= OFF_NM and NEAR_STOP_NM <= at <= total - NEAR_STOP_NM:
                near.append({**c, "along": at, "off": off})
        if not near:
            print(f"{a['name']} -> {b['name']}: {total:.0f} nm, no candidates", flush=True)
            continue
        try:
            g = Grid((a["lat"], a["lon"]), (b["lat"], b["lon"]))
        except Exception as e:  # noqa: BLE001
            print("  depth data failed:", e, flush=True)
            continue
        nav = g.nav(FALLBACK_DEPTH)
        lab, _ = ndimage.label(nav, structure=np.ones((3, 3)))
        route_labels = set()
        for p in line:
            rc, d = snap(g, nav, (p["lat"], p["lon"]))
            if rc is not None and d is not None and d < 3000:
                route_labels.add(int(lab[rc]))
        ok = []
        for c in near:
            rc, d = snap(g, nav, (c["lat"], c["lon"]))
            if rc is None or d is None or d > APPROACH_M or int(lab[rc]) not in route_labels:
                continue
            depth = float(-g.z[rc])
            score = c["off"] + abs(c["along"] / total - 0.55) * 6 - (1.5 if c["source"] == "route" else c["conf"])
            ok.append({**c, "approach_m": round(d), "depth_m": round(depth, 1), "score": score})
        ok.sort(key=lambda x: x["score"])
        chosen = []
        for c in ok:
            if all(abs(c["along"] - x["along"]) >= APART_NM for x in chosen):
                chosen.append(c)
            if len(chosen) == PER_LEG:
                break
        print(f"{a['name']} -> {b['name']}: {total:.0f} nm, {len(near)} near, {len(ok)} deep enough: " + ", ".join(f"{c['name']} ({c['off']:.1f} off, {c['along']:.0f} nm)" for c in chosen), flush=True)
        for c in chosen:
            out.append({"from_wp": a["id"], "to_wp": b["id"], "name": c["name"], "lat": round(c["lat"], 5), "lon": round(c["lon"], 5), "off_nm": round(c["off"], 1), "along_nm": round(c["along"], 1), "depth_m": c["depth_m"], "approach_m": c["approach_m"], "source": c["source"]})
    json.dump(out, open(sys.argv[3], "w"), ensure_ascii=False, indent=1)
    print(len(out), "fallbacks")


if __name__ == "__main__":
    main()
